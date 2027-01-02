//! Stable reveal geometry only. Never changes input regions, focus or AppBars.
use serde::Deserialize;
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
};
use tauri::{AppHandle, Emitter, Manager, Window};

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Span {
    pub x: f64,
    pub width: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub viewport_width: f64,
    pub viewport_height: f64,
    pub pixel_ratio: f64,
    pub spans: Vec<Span>,
    pub layout: String,
}

use crate::native_frame::{Frame, Registration};
// HWNDs are registered at window initialization; worker reads never ask Tauri
// for a handle/geometry while a UI callback may need an interaction mutex.
static HANDLES: LazyLock<Mutex<HashMap<String, Registration>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
fn current_frame(label: &str) -> Option<Frame> {
    if crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Acquire) {
        return None;
    }
    let registration = HANDLES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(label)
        .copied()?;
    registration.read()
}
pub fn dpi(label: &str) -> Option<f64> {
    if crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Acquire) {
        return None;
    }
    let registration = HANDLES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(label)
        .copied()?;
    registration.dpi()
}
impl Frame {
    fn read(window: &Window) -> Option<Self> {
        let registration = HANDLES
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(window.label())
            .copied()?;
        if registration.handle != window.hwnd().ok()?.0 as isize {
            return None;
        }
        registration.read()
    }
}

#[derive(Clone, Debug, PartialEq)]
struct Entry {
    frame: Frame,
    report: Report,
}
#[derive(Default)]
struct Geometry {
    entries: HashMap<String, Entry>,
}
static GEOMETRY: LazyLock<Mutex<Geometry>> = LazyLock::new(|| Mutex::new(Geometry::default()));

pub fn surface(label: &str) -> Option<&'static str> {
    for kind in ["main", "dock"] {
        if label == kind
            || label == format!("{kind}-secondary")
            || label
                .strip_prefix(&format!("{kind}-display-"))
                .and_then(|s| s.parse::<usize>().ok())
                .is_some_and(|n| n >= 3)
        {
            return Some(kind);
        }
    }
    None
}

fn inside_monitor(frame: Frame, x: i32, y: i32) -> bool {
    let (mx, my, w, h) = frame.monitor;
    x >= mx && x < mx.saturating_add(w) && y >= my && y < my.saturating_add(h)
}

fn valid(frame: Frame, report: &Report) -> bool {
    frame.dpi.is_finite()
        && frame.dpi > 0.0
        && report.viewport_width.is_finite()
        && report.viewport_width > 0.0
        && report.viewport_height.is_finite()
        && report.viewport_height > 0.0
        && report.pixel_ratio.is_finite()
        && (report.pixel_ratio - frame.dpi).abs() < 0.01
        && (report.viewport_width * frame.dpi - f64::from(frame.size.0)).abs() <= 2.0
        && (report.viewport_height * frame.dpi - f64::from(frame.size.1)).abs() <= 2.0
        && report.layout.len() <= 128
        && !report.spans.is_empty()
        && report.spans.len() <= 8
        && report.spans.iter().all(|s| {
            s.x.is_finite()
                && s.width.is_finite()
                && s.width > 0.0
                && s.x >= 0.0
                && s.x + s.width <= report.viewport_width + 0.01
        })
}

impl Geometry {
    fn store(&mut self, label: &str, frame: Frame, report: Report) -> bool {
        if surface(label).is_none() {
            return false;
        }
        if !valid(frame, &report) {
            return self.entries.remove(label).is_some();
        }
        let entry = Entry { frame, report };
        if self.entries.get(label) == Some(&entry) {
            return false;
        }
        self.entries.insert(label.into(), entry);
        true
    }
    fn footprint(&self, label: &str, kind: &'static str, frame: Frame) -> Option<Footprint> {
        let entry = self.entries.get(label).filter(|e| e.frame == frame)?;
        let edges = entry.report.spans.iter().map(|s| (s.x, s.x + s.width));
        let (left, right) = edges.reduce(|a, b| (a.0.min(b.0), a.1.max(b.1)))?;
        Some(Footprint {
            kind,
            span: (
                frame.origin.0 + (left * frame.dpi).floor() as i32,
                frame.origin.0 + (right * frame.dpi).ceil() as i32,
            ),
            dpi: frame.dpi,
            monitor: frame.monitor,
        })
    }
    fn contains(&mut self, label: &str, frame: Frame, x: i32, y: i32) -> bool {
        let Some(entry) = self.entries.get(label) else {
            return false;
        };
        if entry.frame != frame {
            self.entries.remove(label);
            return false;
        }
        inside_monitor(frame, x, y)
            && entry.report.spans.iter().any(|s| {
                let left = frame.origin.0 + (s.x * frame.dpi).floor() as i32;
                let right = frame.origin.0 + ((s.x + s.width) * frame.dpi).ceil() as i32;
                x >= left && x < right
            })
    }
}

/// Existing rect IPC supplies metadata; a missing optional field leaves it alone.
/// Invalid data clears automatic reveal rather than substituting a full edge.
pub fn record(window: &Window, report: Option<Report>) {
    let Some(report) = report else {
        return;
    };
    if surface(window.label()).is_none() {
        return;
    }
    let Some(frame) = Frame::read(window) else {
        return;
    };
    let changed =
        GEOMETRY
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .store(window.label(), frame, report);
    if changed {
        crate::services::reset_activation_dwell(window.label());
    }
}

/// The real pointer in the calling Dock's own CSS pixels. Reads the registered
/// window, never the UI thread.
#[tauri::command]
pub fn dock_pointer(window: Window) -> Option<(f64, f64)> {
    if surface(window.label()) != Some("dock") {
        return None;
    }
    let frame = current_frame(window.label())?;
    let mut point = windows::Win32::Foundation::POINT::default();
    unsafe { windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut point) }.ok()?;
    (frame.dpi > 0.0).then(|| {
        (
            f64::from(point.x - frame.origin.0) / frame.dpi,
            f64::from(point.y - frame.origin.1) / frame.dpi,
        )
    })
}

pub fn contains(app: &AppHandle, label: &str, x: i32, y: i32) -> bool {
    contains_with_dpi(app, label, x, y).0
}
pub fn contains_with_dpi(app: &AppHandle, label: &str, x: i32, y: i32) -> (bool, f64) {
    let Some(frame) = current_frame(label).filter(|frame| frame.visible()) else {
        return (false, 1.0);
    };
    let mut geometry = GEOMETRY.lock().unwrap_or_else(|e| e.into_inner());
    let stale = geometry
        .entries
        .get(label)
        .is_some_and(|entry| entry.frame != frame);
    let inside = geometry.contains(label, frame, x, y);
    drop(geometry);
    if stale {
        let _ = app.emit_to(label, "activation-geometry-invalidated", ());
    }
    (inside, frame.dpi)
}

/// Where a Notch or Dock rests on its display, in physical pixels.
#[derive(Clone, Debug, PartialEq)]
pub struct Footprint {
    pub kind: &'static str,
    pub span: (i32, i32),
    pub dpi: f64,
    pub monitor: (i32, i32, i32, i32),
}

/// Every Notch and Dock on screen, by window label. `None` means its geometry
/// is being measured again. Reads registered windows only, never the UI thread.
pub fn footprints() -> Vec<(String, Option<Footprint>)> {
    let labels: Vec<_> = HANDLES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .keys()
        .filter_map(|label| Some((label.clone(), surface(label)?)))
        .collect();
    labels
        .into_iter()
        .filter_map(|(label, kind)| {
            let frame = current_frame(&label).filter(|frame| frame.visible())?;
            let geometry = GEOMETRY.lock().unwrap_or_else(|e| e.into_inner());
            let footprint = geometry.footprint(&label, kind, frame);
            Some((label, footprint))
        })
        .collect()
}

/// Window movement/DPI changes invalidate intent immediately, even without mouse movement.
/// Uses native window events; no worker or polling is added.
pub fn watch(window: &tauri::WebviewWindow) {
    let owned = window.clone();
    // Install the native lifetime token/observer on the window owner thread;
    // secondary creation workers post this operation without waiting for it.
    if window
        .run_on_main_thread(move || watch_on_ui(&owned))
        .is_err()
    {
        crate::diagnostics::record("activation_watch_failed", "owner-thread dispatch rejected");
    }
}
fn watch_on_ui(window: &tauri::WebviewWindow) {
    let _stage = crate::diagnostics::stage("activation_registration");
    if crate::state::SHUTTING_DOWN.load(std::sync::atomic::Ordering::Acquire) {
        return;
    }
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    let Some(handle) = window.hwnd().ok().map(|hwnd| hwnd.0 as isize) else {
        return;
    };
    let Some(registration) = Registration::register(handle) else {
        return;
    };
    HANDLES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(label.clone(), registration);
    let previous = Mutex::new(registration.read());
    window.on_window_event(move |event| {
        if HANDLES
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&label)
            != Some(&registration)
        {
            return;
        }
        if matches!(event, tauri::WindowEvent::Destroyed) {
            let mut handles = HANDLES.lock().unwrap_or_else(|e| e.into_inner());
            if handles.get(&label) != Some(&registration) {
                return;
            }
            handles.remove(&label);
            drop(handles);
            registration.retire();
            forget(&app, &label);
        } else if matches!(
            event,
            tauri::WindowEvent::Moved(_)
                | tauri::WindowEvent::Resized(_)
                | tauri::WindowEvent::ScaleFactorChanged { .. }
        ) {
            let frame = registration.read();
            let mut old = previous.lock().unwrap_or_else(|e| e.into_inner());
            if *old == frame {
                return;
            }
            *old = frame;
            drop(old);
            forget(&app, &label);
            if surface(&label).is_some() {
                let _ = app.emit_to(&label, "activation-geometry-invalidated", ());
            }
        }
    });
}

/// Hidden HUD windows still own their intended anchored geometry. Visibility of
/// the native window is not a reveal gate: the renderer hides it in idle mode.
fn sample_if<T>(eligible: bool, read: impl FnOnce() -> Option<T>) -> Option<T> {
    if eligible {
        read()
    } else {
        None
    }
}
pub fn hud_scale(app: &AppHandle, label: &str, bounds: (i32, i32, i32, i32)) -> f64 {
    hud_scale_when(app, label, bounds, true)
}
pub fn hud_scale_when(
    app: &AppHandle,
    label: &str,
    bounds: (i32, i32, i32, i32),
    eligible: bool,
) -> f64 {
    let Some(frame) = sample_if(eligible, || current_frame(label)) else {
        return 0.0;
    };
    if !hud_frame_matches(frame, bounds) {
        return 0.0;
    }
    frame.dpi * crate::utils::get_bloom_scale(app)
}

fn hud_frame_matches(frame: Frame, bounds: (i32, i32, i32, i32)) -> bool {
    bounds.2 > 0
        && bounds.3 > 0
        && frame.dpi.is_finite()
        && frame.dpi > 0.0
        && frame.monitor == bounds
        && frame.origin == (bounds.0, bounds.1)
        && frame.size == (bounds.2 as u32, bounds.3 as u32)
}

/// Actual 42x196 HUD card span. Edge depth remains the existing 8 physical px.
pub fn hud_edge(bounds: (i32, i32, i32, i32), x: i32, y: i32, scale: f64, right: bool) -> bool {
    let (mx, my, w, h) = bounds;
    if !scale.is_finite()
        || scale <= 0.0
        || w <= 0
        || h <= 0
        || x < mx
        || x >= mx.saturating_add(w)
        || y < my
        || y >= my.saturating_add(h)
    {
        return false;
    }
    let top = f64::from(my) + (f64::from(h) - 196.0 * scale) / 2.0;
    let vertical = f64::from(y) >= top.floor() && f64::from(y) < (top + 196.0 * scale).ceil();
    vertical
        && if right {
            x >= mx.saturating_add(w) - 8
        } else {
            x < mx + 8
        }
}

type Contact = (&'static str, bool, bool);

#[derive(Default)]
struct Contacts {
    values: HashMap<String, [Option<Contact>; 2]>,
}
impl Contacts {
    fn changed(
        &mut self,
        label: &str,
        right: bool,
        kind: &'static str,
        touching: bool,
        retained: bool,
    ) -> bool {
        let index = usize::from(right);
        let value = (kind, touching, retained);
        if self
            .values
            .get(label)
            .and_then(|s| s[index])
            .is_some_and(|old| old == value)
        {
            return false;
        }
        self.values.entry(label.to_owned()).or_default()[index] = Some(value);
        true
    }
}
static CONTACTS: LazyLock<Mutex<Contacts>> = LazyLock::new(|| Mutex::new(Contacts::default()));

/// Raw contact cancels unconfirmed frontend dwell; retained contact is separate.
/// Events are targeted and sent only on changes, never every pointer sample.
pub fn contact(
    app: &AppHandle,
    label: &str,
    right: bool,
    kind: &'static str,
    touching: bool,
    retained: bool,
) {
    let mut state = CONTACTS.lock().unwrap_or_else(|e| e.into_inner());
    if !state.changed(label, right, kind, touching, retained) {
        return;
    }
    drop(state);
    let _ = app.emit_to(
        label,
        "overlay-edge-contact",
        serde_json::json!({
            "kind": kind, "contact": touching, "retained": retained
        }),
    );
}

/// Capture transitions cancel already-pending frontend dwell without waiting for a mouse move.
pub fn cancel_contacts(app: &AppHandle) {
    let mut state = CONTACTS.lock().unwrap_or_else(|e| e.into_inner());
    let previous = std::mem::take(&mut state.values);
    drop(state);
    for (label, sides) in previous {
        for (kind, _, _) in sides.into_iter().flatten() {
            let _ = app.emit_to(
                &label,
                "overlay-edge-contact",
                serde_json::json!({
                    "kind":kind,"contact":false,"retained":false
                }),
            );
        }
    }
}

pub fn forget(app: &AppHandle, label: &str) {
    GEOMETRY
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entries
        .remove(label);
    let mut state = CONTACTS.lock().unwrap_or_else(|e| e.into_inner());
    state.values.remove(label);
    drop(state);
    if label == "overlay" || label.starts_with("overlay-") {
        for kind in ["volume", "brightness"] {
            let _ = app.emit_to(
                label,
                "overlay-edge-contact",
                serde_json::json!({"kind":kind,"contact":false,"retained":false}),
            );
        }
    }
    crate::services::reset_activation_dwell(label);
}

#[cfg(test)]
mod tests {
    use super::*;
    fn frame() -> Frame {
        Frame {
            handle: 1,
            generation: 1,
            origin: (-1920, -200),
            size: (1920, 1080),
            dpi: 1.5,
            monitor: (-1920, -200, 1920, 1080),
        }
    }
    fn report() -> Report {
        Report {
            viewport_width: 1280.0,
            viewport_height: 720.0,
            pixel_ratio: 1.5,
            spans: vec![
                Span {
                    x: 500.0,
                    width: 100.0,
                },
                Span {
                    x: 700.0,
                    width: 80.0,
                },
            ],
            layout: "resting".into(),
        }
    }
    #[test]
    fn ineligible_monitor_performs_zero_snapshot_reads() {
        let reads = std::cell::Cell::new(0);
        assert_eq!(
            sample_if(false, || {
                reads.set(reads.get() + 1);
                Some(7)
            }),
            None
        );
        assert_eq!(reads.get(), 0);
        assert_eq!(
            sample_if(true, || {
                reads.set(reads.get() + 1);
                Some(7)
            }),
            Some(7)
        );
        assert_eq!(reads.get(), 1);
    }
    #[test]
    fn missing_startup_and_full_edge_are_rejected() {
        let mut g = Geometry::default();
        let f = frame();
        assert!(!g.contains("main", f, -1100, -200));
        assert!(g.store("main", f, report()));
        assert!(!g.contains("main", f, -1920, -200));
        assert!(!g.contains("main", f, -1, -200));
    }
    #[test]
    fn mixed_dpi_endpoints_and_gaps_are_half_open() {
        let mut g = Geometry::default();
        let f = frame();
        g.store("main", f, report());
        assert!(!g.contains("main", f, -1171, -200));
        assert!(g.contains("main", f, -1170, -200));
        assert!(g.contains("main", f, -1021, -200));
        assert!(!g.contains("main", f, -1020, -200));
        assert!(!g.contains("main", f, -900, -200));
        assert!(g.contains("main", f, -870, -200));
        assert!(!g.contains("main", f, -750, -200));
    }
    #[test]
    fn monitor_bounds_reject_shared_boundaries_and_other_displays() {
        let mut g = Geometry::default();
        let f = frame();
        let mut r = report();
        r.spans = vec![Span {
            x: 0.0,
            width: 1280.0,
        }];
        g.store("main", f, r);
        assert!(g.contains("main", f, -1920, -200));
        assert!(!g.contains("main", f, 0, -200));
        assert!(!g.contains("main", f, -1170, -201));
        assert!(!g.contains("main", f, -1170, 880));
    }
    #[test]
    fn stale_generation_position_dpi_size_and_monitor_fail_closed() {
        for delta in 0..5 {
            let mut g = Geometry::default();
            let f = frame();
            g.store("main", f, report());
            let mut stale = f;
            match delta {
                0 => stale.handle += 1,
                1 => stale.origin.0 += 1,
                2 => stale.dpi = 2.0,
                3 => stale.size.0 += 1,
                _ => stale.monitor.1 += 1,
            }
            assert!(!g.contains("main", stale, -1170, -200));
            assert!(!g.contains("main", f, -1170, -200));
        }
    }
    #[test]
    fn invalid_disabled_and_layout_changes_invalidate_pending_geometry() {
        for delta in 0..7 {
            let mut g = Geometry::default();
            let f = frame();
            g.store("dock", f, report());
            let mut r = report();
            match delta {
                0 => r.spans.clear(),
                1 => r.pixel_ratio = 2.0,
                2 => r.viewport_width = 0.0,
                3 => r.spans[0].x = f64::NAN,
                4 => r.spans[0].width = -1.0,
                5 => r.spans[0].width = 2000.0,
                _ => r.viewport_height = 600.0,
            }
            assert!(g.store("dock", f, r));
            assert!(!g.contains("dock", f, -1170, -200));
        }
        let mut g = Geometry::default();
        let f = frame();
        assert!(g.store("main", f, report()));
        assert!(!g.store("main", f, report()));
        let mut r = report();
        r.layout = "peek".into();
        assert!(g.store("main", f, r));
    }
    #[test]
    fn a_footprint_is_physical_and_only_for_the_current_frame() {
        let mut g = Geometry::default();
        let f = frame();
        assert_eq!(g.footprint("main", "main", f), None);
        g.store("main", f, report());
        let footprint = g.footprint("main", "main", f).unwrap();
        assert_eq!(footprint.span, (-1170, -750));
        assert_eq!(footprint.monitor, f.monitor);
        let mut moved = f;
        moved.origin.0 += 1;
        assert_eq!(g.footprint("main", "main", moved), None);
    }
    #[test]
    fn natural_width_updates_and_displays_remain_independent() {
        let mut g = Geometry::default();
        let f = frame();
        g.store("main", f, report());
        g.store("main-secondary", f, report());
        let mut r = report();
        r.spans = vec![Span {
            x: 450.0,
            width: 200.0,
        }];
        g.store("main", f, r);
        assert!(g.contains("main", f, -1245, -200));
        assert!(!g.contains("main-secondary", f, -1245, -200));
        g.entries.remove("main");
        assert!(!g.contains("main", f, -1170, -200));
        assert!(g.contains("main-secondary", f, -1170, -200));
    }
    #[test]
    fn hud_left_right_actual_vertical_span_and_negative_portrait_origin() {
        let b = (-1080, -1920, 1080, 1920);
        let top = -1920 + (1920 - 294) / 2;
        for right in [false, true] {
            let x = if right { -1 } else { -1080 };
            assert!(!hud_edge(b, x, top - 1, 1.5, right));
            assert!(hud_edge(b, x, top, 1.5, right));
            assert!(hud_edge(b, x, top + 293, 1.5, right));
            assert!(!hud_edge(b, x, top + 294, 1.5, right));
            assert!(!hud_edge(b, x, -1920, 1.5, right));
            assert!(!hud_edge(b, 0, top, 1.5, right));
            assert!(!hud_edge(b, x, top, 0.0, right));
            assert!(!hud_edge(b, x, top, f64::NAN, right));
        }
        assert!(hud_edge((0, 0, 5120, 1440), 5119, 720, 2.0, true));
        assert!(!hud_edge((0, 0, 5120, 1440), 5111, 720, 2.0, true));
    }
    #[test]
    fn hud_requires_current_anchored_frame_even_when_idle_window_is_hidden() {
        let mut f = frame();
        assert!(hud_frame_matches(f, f.monitor));
        let b = f.monitor;
        f.origin.0 += 1;
        assert!(!hud_frame_matches(f, b));
        f = frame();
        f.size.1 -= 1;
        assert!(!hud_frame_matches(f, b));
        f = frame();
        f.dpi = 0.0;
        assert!(!hud_frame_matches(f, b));
        assert!(!hud_frame_matches(frame(), (0, 0, 1920, 1080)));
    }

    #[test]
    fn contact_events_are_coalesced_and_side_mapping_changes_are_not_lost() {
        let mut contacts = Contacts::default();
        assert!(contacts.changed("overlay", false, "volume", true, false));
        assert!(!contacts.changed("overlay", false, "volume", true, false));
        assert!(contacts.changed("overlay", false, "volume", false, false));
        assert!(contacts.changed("overlay", false, "brightness", false, false));
        assert!(contacts.changed("overlay-secondary", false, "volume", true, false));
        contacts.values.remove("overlay-secondary");
        assert_eq!(contacts.values.len(), 1);
    }

    #[test]
    fn only_existing_surface_labels_are_accepted() {
        for name in ["main", "dock", "main-secondary", "dock-display-3"] {
            assert!(surface(name).is_some());
        }
        for name in [
            "settings",
            "launcher",
            "clipboard",
            "overlay",
            "main-display-2",
            "dock-display-0",
        ] {
            assert!(surface(name).is_none());
        }
    }
}
