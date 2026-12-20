//! Platform-independent M2 lifecycle and physical-pixel placement policy.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, serde::Serialize)]
pub enum Phase {
    #[default]
    Closed,
    Creating,
    Open,
    Closing,
    Failed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct FocusTarget {
    pub hwnd: isize,
    pub pid: u32,
}

pub fn valid_session(label: &str, expected: u64, requested: u64, stopping: bool) -> bool {
    label == "launcher" && expected > 0 && expected == requested && !stopping
}

#[derive(Default)]
pub struct ActivationGate {
    last: u64,
}
impl ActivationGate {
    pub fn accept(
        &mut self,
        sequence: u64,
        counted: u64,
        registered: bool,
        running: bool,
        stopping: bool,
    ) -> bool {
        if sequence <= self.last || sequence != counted || !registered || !running || stopping {
            return false;
        }
        self.last = sequence;
        true
    }
}

pub fn may_focus(
    previous: FocusTarget,
    current: FocusTarget,
    launcher: FocusTarget,
    previous_valid: bool,
) -> bool {
    previous_valid
        && previous.hwnd != 0
        && (current == previous || (launcher.hwnd != 0 && current == launcher))
}
pub fn may_restore(
    previous: FocusTarget,
    current: FocusTarget,
    launcher: FocusTarget,
    previous_valid: bool,
) -> bool {
    previous_valid
        && previous.hwnd != 0
        && launcher.hwnd != 0
        && current == launcher
        && previous != launcher
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[cfg(test)]
pub fn place(work: Rect, scale: f64) -> Result<Rect, String> {
    place_height(work, scale, 252.0)
}

#[cfg(test)]
pub fn place_rows(work: Rect, scale: f64, rows: u8) -> Result<Rect, String> {
    if rows == 0 {
        return place(work, scale);
    }
    place_height(work, scale, 224.0 + f64::from(rows.min(7)) * 46.0)
}
fn place_height(work: Rect, scale: f64, height_dip: f64) -> Result<Rect, String> {
    if work.width == 0 || work.height == 0 || !scale.is_finite() || !(0.5..=8.0).contains(&scale) {
        return Err("Invalid monitor work area or DPI.".into());
    }
    let margin = (16.0 * scale).round() as u32;
    let width = ((520.0 * scale).round() as u32).min(work.width.saturating_sub(margin * 2).max(1));
    let height =
        ((height_dip * scale).round() as u32).min(work.height.saturating_sub(margin * 2).max(1));
    let x = work.x as i64 + ((work.width - width) / 2) as i64;
    let available_y = work.height - height;
    let y = work.y as i64 + ((available_y as f64 * 0.28).round() as u32).min(available_y) as i64;
    Ok(Rect {
        x: x.clamp(i32::MIN as i64, i32::MAX as i64) as i32,
        y: y.clamp(i32::MIN as i64, i32::MAX as i64) as i32,
        width,
        height,
    })
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CommandView {
    #[default]
    Apps,
    Clipboard,
}
/// Fixed session bounds, independent of view, result count and pin rows.
pub fn place_command(work: Rect, scale: f64) -> Result<Rect, String> {
    let mut rect = place_height(work, scale, 520.0)?;
    let margin = (16.0 * scale).round() as u32;
    rect.width = ((680.0 * scale).round() as u32).min(work.width.saturating_sub(margin * 2).max(1));
    rect.x = (work.x as i64 + ((work.width - rect.width) / 2) as i64)
        .clamp(i32::MIN as i64, i32::MAX as i64) as i32;
    Ok(rect)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Effect {
    Create(u64),
    Show(u64),
    Destroy(u64),
    Reposition(u64),
    Navigate(u64, CommandView),
}
#[derive(Clone, Copy, Debug)]
pub enum Event {
    Enabled(bool),
    Activate(FocusTarget),
    Created(u64),
    Ready(u64),
    InputReady(u64),
    Shown(u64),
    Dismiss(u64, bool),
    Blur(u64),
    Destroyed(u64),
    Failed(u64),
    CleanupFailed(u64),
    DisplayChanged(u64),
    LaunchFinished(u64, u64, bool),
    Shutdown,
}

#[derive(Default)]
pub struct Model {
    pub view: CommandView,
    pub phase: Phase,
    pub generation: u64,
    pub previous: FocusTarget,
    pub restore: bool,
    pub resource: bool,
    pub enabled: bool,
    pub stopping: bool,
    pub input_ready: bool,
    pub launch: crate::launcher_launch::Gate,
    created: bool,
    ready: bool,
    show_queued: bool,
    pending_open: Option<FocusTarget>,
    failed: bool,
}
impl Model {
    /// Renderer navigation cannot turn a dismissed/stale session into a new open.
    /// Called while the coordinator holds the model lock, alongside launch gating.
    pub fn navigate_view(
        &mut self,
        generation: u64,
        view: CommandView,
    ) -> Result<Vec<Effect>, String> {
        if !self.current(generation, Phase::Creating) && !self.current(generation, Phase::Open) {
            return Err("Stale command session.".into());
        }
        Ok(self.request_view(view, self.previous, false))
    }

    pub fn request_view(
        &mut self,
        view: CommandView,
        previous: FocusTarget,
        toggle: bool,
    ) -> Vec<Effect> {
        if self.stopping {
            return vec![];
        }
        self.enabled = true;
        if matches!(self.phase, Phase::Creating | Phase::Open) {
            if !self.launch.destination_available() {
                return vec![];
            }
            if self.view == view && toggle {
                return self.event(Event::Activate(previous));
            }
            self.view = view;
            return vec![Effect::Navigate(self.generation, view)];
        }
        self.view = view;
        self.event(Event::Activate(previous))
    }

    pub fn waiting_for_input(&self, generation: u64) -> bool {
        self.generation == generation
            && matches!(self.phase, Phase::Creating | Phase::Open)
            && !self.input_ready
            && !self.stopping
    }
    pub fn current(&self, generation: u64, phase: Phase) -> bool {
        self.generation == generation && self.phase == phase && !self.stopping
    }
    fn create(&mut self, previous: FocusTarget) -> Vec<Effect> {
        self.generation += 1;
        self.phase = Phase::Creating;
        self.previous = previous;
        self.restore = false;
        self.created = false;
        self.ready = false;
        self.show_queued = false;
        self.input_ready = false;
        self.failed = false;
        self.launch = Default::default();
        vec![Effect::Create(self.generation)]
    }
    fn close(&mut self, restore: bool, failed: bool) -> Vec<Effect> {
        if matches!(self.phase, Phase::Closed) || (self.phase == Phase::Failed && !self.resource) {
            return vec![];
        }
        self.restore = restore && !self.launch.prevents_restore();
        self.failed |= failed;
        if self.phase == Phase::Closing {
            return vec![];
        }
        self.phase = Phase::Closing;
        vec![Effect::Destroy(self.generation)]
    }
    pub fn event(&mut self, event: Event) -> Vec<Effect> {
        match event {
            Event::Enabled(enabled) => {
                self.enabled = enabled;
                if !enabled {
                    self.pending_open = None;
                    return self.close(false, false);
                }
            }
            Event::Shutdown => {
                self.stopping = true;
                self.enabled = false;
                self.pending_open = None;
                return self.close(false, false);
            }
            Event::Activate(previous) if self.enabled && !self.stopping => {
                return match self.phase {
                    Phase::Closed => self.create(previous),
                    Phase::Failed if !self.resource => self.create(previous),
                    Phase::Closing => {
                        self.pending_open = Some(previous);
                        vec![]
                    }
                    Phase::Failed => {
                        self.pending_open = Some(previous);
                        self.close(false, false)
                    }
                    _ => self.close(true, false),
                };
            }
            Event::Created(generation) if generation == self.generation => {
                self.resource = true;
                if self.phase != Phase::Creating {
                    return vec![Effect::Destroy(generation)];
                }
                self.created = true;
            }
            Event::Ready(generation) if self.current(generation, Phase::Creating) => {
                self.ready = true
            }
            Event::Shown(generation) if self.current(generation, Phase::Creating) => {
                self.phase = Phase::Open
            }
            Event::InputReady(generation) if self.current(generation, Phase::Open) => {
                self.input_ready = true
            }
            Event::Dismiss(generation, restore) if generation == self.generation => {
                return self.close(restore, false)
            }
            Event::Blur(generation)
                if generation == self.generation && self.phase == Phase::Open =>
            {
                return self.close(false, false)
            }
            Event::Failed(generation) if generation == self.generation => {
                self.pending_open = None;
                if !self.resource && self.phase != Phase::Creating {
                    self.phase = Phase::Failed;
                }
                return self.close(false, true);
            }
            Event::CleanupFailed(generation) if generation == self.generation => {
                self.phase = Phase::Failed;
                self.resource = true;
                self.pending_open = None;
            }
            Event::Destroyed(generation) if generation == self.generation => {
                self.resource = false;
                self.phase = if self.failed {
                    Phase::Failed
                } else {
                    Phase::Closed
                };
                if self.enabled && !self.stopping {
                    if let Some(previous) = self.pending_open.take() {
                        return self.create(previous);
                    }
                }
            }
            Event::DisplayChanged(generation) if self.current(generation, Phase::Open) => {
                return vec![Effect::Reposition(generation)]
            }
            Event::LaunchFinished(generation, id, accepted) if generation == self.generation => {
                return match (self.launch.finish(id, accepted), accepted) {
                    (true, true) => self.close(false, false),
                    _ => vec![],
                };
            }
            _ => {}
        }
        if self.phase == Phase::Creating
            && self.created
            && self.ready
            && !self.show_queued
            && !self.stopping
        {
            self.show_queued = true;
            return vec![Effect::Show(self.generation)];
        }
        vec![]
    }
}

#[cfg(test)]
#[path = "launcher_lifecycle_tests.rs"]
mod tests;
