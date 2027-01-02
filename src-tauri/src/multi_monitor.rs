//! Copies of the notch, dock and HUD on selected displays.
//! The primary windows continue to own global hooks and system state.
use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder};

static APPBARS: LazyLock<Mutex<HashSet<isize>>> = LazyLock::new(|| Mutex::new(HashSet::new()));
static SECONDARY_BOUNDS: Mutex<Option<(i32, i32, i32, i32)>> = Mutex::new(None);
static SECONDARY_FULLSCREEN: AtomicBool = AtomicBool::new(false);
static SECONDARY_TOP_HOVER: AtomicBool = AtomicBool::new(false);
static SECONDARY_BOTTOM_HOVER: AtomicBool = AtomicBool::new(false);
static SECONDARY_LEFT_HOVER: AtomicBool = AtomicBool::new(false);
static SECONDARY_RIGHT_HOVER: AtomicBool = AtomicBool::new(false);
static SECONDARY_LEFT_EXPIRY_MS: std::sync::atomic::AtomicI64 =
    std::sync::atomic::AtomicI64::new(0);
static SECONDARY_RIGHT_EXPIRY_MS: std::sync::atomic::AtomicI64 =
    std::sync::atomic::AtomicI64::new(0);
static PRIMARY_NOTCH_HIDDEN: AtomicBool = AtomicBool::new(false);
static PRIMARY_DOCK_HIDDEN: AtomicBool = AtomicBool::new(false);
static OTHER_BOUNDS: LazyLock<Mutex<HashMap<usize, (i32, i32, i32, i32)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static OTHER_HOVERS: LazyLock<Mutex<HashMap<usize, (bool, bool)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
/// How one screen edge decides that the pointer means to open something there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct EdgeRule {
    pub band: f64,
    pub release: f64,
    pub delay: i64,
    /// Set where the pointer is not stopped by the edge, or is easily there by
    /// accident: how far it may still drift during the delay. Anything faster is
    /// passing through.
    pub drift: Option<f64>,
}
const OPEN_EDGE_BAND: f64 = 24.0;
const OPEN_EDGE_REST_MS: i64 = 300;
const OPEN_EDGE_DRIFT: f64 = 48.0;

/// The Notch's edge. Over a full-screen app, or with a display above, the
/// pointer has to slow down or rest in a taller band. Elsewhere the screen stops
/// it, and the saved delay is enough.
pub(crate) fn notch_edge_rule(fullscreen: bool, shared: bool, delay: i64) -> EdgeRule {
    if fullscreen || shared {
        EdgeRule {
            band: OPEN_EDGE_BAND,
            release: OPEN_EDGE_BAND,
            delay: delay.max(OPEN_EDGE_REST_MS),
            drift: Some(OPEN_EDGE_DRIFT),
        }
    } else {
        EdgeRule {
            band: 8.0,
            release: 8.0,
            delay,
            drift: None,
        }
    }
}

/// The Dock's edge: the same rule when another display continues below it.
pub(crate) fn dock_edge_rule(shared: bool, delay: i64) -> EdgeRule {
    if shared {
        EdgeRule {
            band: OPEN_EDGE_BAND,
            release: OPEN_EDGE_BAND + 8.0,
            delay: delay.max(OPEN_EDGE_REST_MS),
            drift: Some(OPEN_EDGE_DRIFT),
        }
    } else {
        EdgeRule {
            band: 16.0,
            release: 24.0,
            delay,
            drift: None,
        }
    }
}

/// Where the pointer slowed down inside a band, and since when.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Rest {
    at: (i32, i32),
    since: i64,
}
impl Rest {
    /// A pointer that travelled further than `limit` starts again from here.
    fn follow(previous: Option<Self>, cursor: (i32, i32), limit: f64, now: i64) -> Self {
        previous
            .filter(|rest| {
                let x = f64::from(cursor.0) - f64::from(rest.at.0);
                let y = f64::from(cursor.1) - f64::from(rest.at.1);
                x.hypot(y) <= limit
            })
            .unwrap_or(Self {
                at: cursor,
                since: now,
            })
    }
    /// The delay left for the dwell gate: none once rested, otherwise not yet.
    fn delay(&self, rule: &EdgeRule, now: i64) -> i64 {
        if now - self.since >= rule.delay {
            0
        } else {
            i64::MAX
        }
    }
}
/// By surface and display. Held only to read or write a plain value.
static EDGE_RESTS: Mutex<Option<HashMap<(&'static str, usize), Rest>>> = Mutex::new(None);

/// What the dwell gate has to wait for at this edge now.
pub(crate) fn edge_delay(
    kind: &'static str,
    index: usize,
    rule: &EdgeRule,
    in_band: bool,
    cursor: windows::Win32::Foundation::POINT,
    dpi: f64,
    now: i64,
) -> i64 {
    let Some(drift) = rule.drift.filter(|_| in_band) else {
        forget_rest(kind, index);
        return rule.delay;
    };
    let mut rests = EDGE_RESTS.lock().unwrap_or_else(|e| e.into_inner());
    let rests = rests.get_or_insert_with(HashMap::new);
    let rest = Rest::follow(
        rests.get(&(kind, index)).copied(),
        (cursor.x, cursor.y),
        drift * dpi,
        now,
    );
    rests.insert((kind, index), rest);
    rest.delay(rule, now)
}

pub(crate) fn forget_rest(kind: &'static str, index: usize) {
    if let Some(rests) = EDGE_RESTS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
    {
        rests.remove(&(kind, index));
    }
}

/// Whether the pointer leaves `display` for another one through its top or
/// bottom edge at `x`, instead of being stopped there.
fn continues_past(bounds: &[MonitorBounds], display: MonitorBounds, x: i32, top: bool) -> bool {
    let y = if top {
        display.1 - 1
    } else {
        display.1.saturating_add(display.3)
    };
    display_index_in_bounds(bounds, x, y).is_some()
}

/// The same for the displays the monitoring worker saw last: the pointer path
/// must not ask the UI thread for them.
pub(crate) fn edge_is_shared(display: MonitorBounds, x: i32, top: bool) -> bool {
    let bounds = MONITOR_BOUNDS.lock().unwrap_or_else(|e| e.into_inner());
    continues_past(&bounds.1, display, x, top)
}

struct DockEdgeDwell {
    generation: u64,
    entered_ms: i64,
    last_contact_ms: i64,
    armed: bool,
}
impl Default for DockEdgeDwell {
    fn default() -> Self {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        Self {
            generation: NEXT.fetch_add(1, Ordering::Relaxed),
            entered_ms: 0,
            last_contact_ms: 0,
            armed: false,
        }
    }
}
impl DockEdgeDwell {
    fn update(&mut self, in_band: bool, in_release: bool, now: i64, delay: i64) -> bool {
        if in_band {
            if self.entered_ms == 0 {
                self.entered_ms = now;
            }
            self.last_contact_ms = now;
            if now - self.entered_ms >= delay {
                self.armed = true;
            }
        } else if !self.armed || !in_release || now - self.last_contact_ms > 90 {
            *self = Self::default();
        }
        self.armed && in_release
    }
}
static DOCK_EDGE_DWELLS: LazyLock<Mutex<HashMap<usize, DockEdgeDwell>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static NOTCH_EDGE_DWELLS: LazyLock<Mutex<HashMap<usize, DockEdgeDwell>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn reset_pending_edges() {
    *EDGE_RESTS.lock().unwrap_or_else(|e| e.into_inner()) = None;
    NOTCH_EDGE_DWELLS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
    DOCK_EDGE_DWELLS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
}

pub fn reset_edge_dwell(window_label: &str) {
    for kind in ["main", "dock"] {
        let index = if window_label == format!("{kind}-secondary") {
            Some(2)
        } else {
            window_label
                .strip_prefix(&format!("{kind}-display-"))
                .and_then(|s| s.parse::<usize>().ok())
        };
        if let Some(index) = index {
            let states = if kind == "main" {
                &NOTCH_EDGE_DWELLS
            } else {
                &DOCK_EDGE_DWELLS
            };
            forget_rest(kind, index);
            states
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&index);
        }
    }
}

fn point_in_bounds(bounds: (i32, i32, i32, i32), point: windows::Win32::Foundation::POINT) -> bool {
    bounds.2 > 0
        && bounds.3 > 0
        && point.x >= bounds.0
        && point.x < bounds.0.saturating_add(bounds.2)
        && point.y >= bounds.1
        && point.y < bounds.1.saturating_add(bounds.3)
}
fn notch_edge_hover(
    app: &AppHandle,
    index: usize,
    cursor: windows::Win32::Foundation::POINT,
    bounds: MonitorBounds,
    now: i64,
) -> bool {
    if !point_in_bounds(bounds, cursor) || crate::services::capture_ui_active() {
        NOTCH_EDGE_DWELLS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&index);
        forget_rest("main", index);
        return false;
    }
    let name = label("main", index);
    let (inside, dpi) = crate::activation::contains_with_dpi(app, &name, cursor.x, cursor.y);
    let delay = crate::utils::get_setting_str(app, "bloom-notch-edge-delay")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(150)
        .clamp(0, 2000);
    let shared = edge_is_shared(bounds, cursor.x, true);
    let rule = notch_edge_rule(display_fullscreen(index), shared, delay);
    let within =
        inside && cursor.y >= bounds.1 && cursor.y < bounds.1 + (rule.band * dpi).ceil() as i32;
    let delay = edge_delay("main", index, &rule, within, cursor, dpi, now);
    NOTCH_EDGE_DWELLS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entry(index)
        .or_default()
        .update(within, within, now, delay)
}
static OTHER_OVERLAY_HOVERS: LazyLock<Mutex<HashMap<usize, (bool, bool)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
pub(crate) type MonitorBounds = (i32, i32, i32, i32);
type CachedMonitorBounds = (Option<Instant>, Vec<MonitorBounds>);
static MONITOR_BOUNDS: LazyLock<Mutex<CachedMonitorBounds>> =
    LazyLock::new(|| Mutex::new((None, Vec::new())));

/// Full-screen state of displays 3 and up, as last reported to their windows.
static OTHER_FULLSCREEN: Mutex<Vec<usize>> = Mutex::new(Vec::new());

fn display_fullscreen(index: usize) -> bool {
    if index == 2 {
        return SECONDARY_FULLSCREEN.load(Ordering::Relaxed);
    }
    OTHER_FULLSCREEN
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains(&index)
}

pub fn set_display_fullscreen(app: &AppHandle, index: usize, active: bool) {
    {
        let mut displays = OTHER_FULLSCREEN.lock().unwrap_or_else(|e| e.into_inner());
        displays.retain(|other| *other != index);
        if active {
            displays.push(index);
        }
    }
    let _ = app.emit(
        "display-fullscreen-change",
        serde_json::json!({ "screen": index, "active": active }),
    );
}

pub fn set_secondary_fullscreen(app: &AppHandle, active: bool) {
    if SECONDARY_FULLSCREEN.swap(active, Ordering::Relaxed) != active {
        let _ = app.emit("secondary-fullscreen-change", active);
        if !active {
            SECONDARY_TOP_HOVER.store(false, Ordering::Relaxed);
            SECONDARY_BOTTOM_HOVER.store(false, Ordering::Relaxed);
            let _ = app.emit("secondary-notch-edge-hover", false);
            let _ = app.emit("secondary-dock-edge-hover", false);
        }
    }
}

pub fn update_cursor(app: &AppHandle, cursor: windows::Win32::Foundation::POINT, now: i64) {
    update_overlay_cursor(app, cursor, now);
    update_other_display_cursor(app, cursor, now);
    let bounds = *SECONDARY_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let Some((x, y, width, height)) = bounds else {
        return;
    };
    let top = notch_edge_hover(app, 2, cursor, (x, y, width, height), now);
    let secondary_dock = app.get_webview_window("dock-secondary");
    let bottom = dock_edge_hover(
        app,
        2,
        cursor,
        (x, y, width, height),
        point_in_bounds((x, y, width, height), cursor) && secondary_dock.is_some(),
        now,
    );
    if SECONDARY_TOP_HOVER.swap(top, Ordering::Relaxed) != top {
        if top {
            if let Some(hwnd) = app
                .get_webview_window("main-secondary")
                .and_then(|w| w.hwnd().ok())
            {
                crate::utils::re_assert_topmost(hwnd);
            }
        }
        let _ = app.emit("secondary-notch-edge-hover", top);
    }
    if SECONDARY_BOTTOM_HOVER.swap(bottom, Ordering::Relaxed) != bottom {
        if bottom {
            if let Some(hwnd) = app
                .get_webview_window("dock-secondary")
                .and_then(|w| w.hwnd().ok())
            {
                crate::utils::re_assert_topmost(hwnd);
            }
        }
        let _ = app.emit("secondary-dock-edge-hover", bottom);
    }
}

/// A dwell to finish, or an open edge to close, on another monitor while the
/// cursor is stationary.
pub fn edges_in_use() -> bool {
    let pending =
        |states: &HashMap<usize, DockEdgeDwell>| states.values().any(|s| s.entered_ms != 0);
    SECONDARY_TOP_HOVER.load(Ordering::Relaxed)
        || SECONDARY_BOTTOM_HOVER.load(Ordering::Relaxed)
        || OTHER_HOVERS
            .lock()
            .is_ok_and(|hovers| hovers.values().any(|&(top, bottom)| top || bottom))
        || NOTCH_EDGE_DWELLS
            .lock()
            .is_ok_and(|states| pending(&states))
        || DOCK_EDGE_DWELLS.lock().is_ok_and(|states| pending(&states))
}

// Input sampling can synchronously reenter a window callback. Only the final
// plain-state update holds the dwell mutex; never wrap the sampler in it.
fn sample_ticket(states: &Mutex<HashMap<usize, DockEdgeDwell>>, index: usize) -> u64 {
    states
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entry(index)
        .or_default()
        .generation
}
fn sample_dwell(
    states: &Mutex<HashMap<usize, DockEdgeDwell>>,
    index: usize,
    now: i64,
    cancelled: &AtomicBool,
    sample: impl FnOnce() -> (bool, bool, i64),
) -> bool {
    if cancelled.load(Ordering::Acquire) {
        return false;
    }
    let ticket = sample_ticket(states, index);
    let (band, release, delay) = sample();
    let mut states = states.lock().unwrap_or_else(|e| e.into_inner());
    if cancelled.load(Ordering::Acquire) {
        return false;
    }
    let Some(state) = states
        .get_mut(&index)
        .filter(|state| state.generation == ticket)
    else {
        return false;
    };
    state.update(band, release, now, delay)
}

fn dock_edge_hover(
    app: &AppHandle,
    index: usize,
    cursor: windows::Win32::Foundation::POINT,
    bounds: MonitorBounds,
    enabled: bool,
    now: i64,
) -> bool {
    if !enabled {
        DOCK_EDGE_DWELLS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&index);
        forget_rest("dock", index);
        return false;
    }
    sample_dwell(
        &DOCK_EDGE_DWELLS,
        index,
        now,
        &crate::state::SHUTTING_DOWN,
        || {
            let (x, y, width, height) = bounds;
            let (in_span, scale) = if point_in_bounds(bounds, cursor)
                && !crate::services::capture_ui_active()
            {
                crate::activation::contains_with_dpi(app, &label("dock", index), cursor.x, cursor.y)
            } else {
                (false, 1.0)
            };
            let within_x = cursor.x >= x && cursor.x < x + width && in_span;
            let distance = y + height - 1 - cursor.y;
            let delay = crate::utils::get_setting_str(app, "bloom-dock-edge-delay")
                .and_then(|value| value.parse::<i64>().ok())
                .unwrap_or(150)
                .clamp(0, 2000);
            let rule = dock_edge_rule(edge_is_shared(bounds, cursor.x, false), delay);
            let band = (rule.band * scale).round() as i32;
            let release = (rule.release * scale).round() as i32;
            let in_band = within_x && (0..band).contains(&distance);
            let in_release = within_x && (0..release).contains(&distance);
            let delay = edge_delay("dock", index, &rule, in_band, cursor, scale, now);
            (in_band, in_release, delay)
        },
    )
}

fn update_other_display_cursor(
    app: &AppHandle,
    cursor: windows::Win32::Foundation::POINT,
    now: i64,
) {
    let bounds = OTHER_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .clone();
    let volume_on_right =
        crate::utils::get_setting_str(app, "bloom-volume-side").as_deref() != Some("left");
    for (index, (x, y, width, height)) in bounds {
        let top = notch_edge_hover(app, index, cursor, (x, y, width, height), now);
        let dock_window = app.get_webview_window(&label("dock", index));
        let bottom = dock_edge_hover(
            app,
            index,
            cursor,
            (x, y, width, height),
            point_in_bounds((x, y, width, height), cursor) && dock_window.is_some(),
            now,
        );
        let old = OTHER_HOVERS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(index, (top, bottom))
            .unwrap_or((false, false));
        if old.0 != top {
            if top {
                if let Some(window) = app.get_webview_window(&label("main", index)) {
                    if let Ok(hwnd) = window.hwnd() {
                        crate::utils::re_assert_topmost(hwnd);
                    }
                }
            }
            let _ = app.emit(
                "display-notch-edge-hover",
                serde_json::json!({ "screen": index, "hovered": top }),
            );
        }
        if old.1 != bottom {
            if bottom {
                if let Some(window) = app.get_webview_window(&label("dock", index)) {
                    if let Ok(hwnd) = window.hwnd() {
                        crate::utils::re_assert_topmost(hwnd);
                    }
                }
            }
            let _ = app.emit(
                "display-dock-edge-hover",
                serde_json::json!({ "screen": index, "hovered": bottom }),
            );
        }
        let overlay_enabled = app.get_webview_window(&label("overlay", index)).is_some()
            && !crate::services::capture_ui_active();
        let previous = OTHER_OVERLAY_HOVERS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&index)
            .copied()
            .unwrap_or((false, false));
        let overlay_label = label("overlay", index);
        let scale = crate::activation::hud_scale_when(
            app,
            &overlay_label,
            (x, y, width, height),
            overlay_enabled && point_in_bounds((x, y, width, height), cursor),
        );
        let card_height = (196.0 * scale) as i32;
        let card_width = (42.0 * scale) as i32;
        let card_top = y + (height - card_height) / 2;
        let in_card = cursor.y >= card_top && cursor.y < card_top + card_height;
        let left_edge = overlay_enabled
            && crate::activation::hud_edge((x, y, width, height), cursor.x, cursor.y, scale, false);
        let right_edge = overlay_enabled
            && crate::activation::hud_edge((x, y, width, height), cursor.x, cursor.y, scale, true);
        let in_mixer =
            crate::services::volume_mixer_physical_rect_for(app, &label("overlay", index))
                .is_some_and(|(mx, my, mw, mh)| {
                    cursor.x >= mx && cursor.x < mx + mw && cursor.y >= my && cursor.y < my + mh
                });
        let left_retained = in_mixer && !volume_on_right
            || previous.0 && in_card && cursor.x >= x && cursor.x < x + card_width;
        let right_retained = in_mixer && volume_on_right
            || previous.1 && in_card && cursor.x >= x + width - card_width && cursor.x < x + width;
        crate::activation::contact(
            app,
            &overlay_label,
            false,
            if volume_on_right {
                "brightness"
            } else {
                "volume"
            },
            left_edge,
            overlay_enabled && left_retained,
        );
        crate::activation::contact(
            app,
            &overlay_label,
            true,
            if volume_on_right {
                "volume"
            } else {
                "brightness"
            },
            right_edge,
            overlay_enabled && right_retained,
        );
        let left = overlay_enabled && (left_edge || left_retained);
        let right = overlay_enabled && (right_edge || right_retained);
        OTHER_OVERLAY_HOVERS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(index, (left, right));
        if left != previous.0 {
            if left {
                if let Some(hwnd) = app
                    .get_webview_window(&label("overlay", index))
                    .and_then(|w| w.hwnd().ok())
                {
                    crate::utils::re_assert_topmost(hwnd);
                }
            }
            let kind = if volume_on_right {
                "brightness"
            } else {
                "volume"
            };
            let _ = app.emit(
                "display-overlay-edge-hover",
                serde_json::json!({ "screen": index, "kind": kind, "hovered": left }),
            );
        }
        if right != previous.1 {
            if right {
                if let Some(hwnd) = app
                    .get_webview_window(&label("overlay", index))
                    .and_then(|w| w.hwnd().ok())
                {
                    crate::utils::re_assert_topmost(hwnd);
                }
            }
            let kind = if volume_on_right {
                "volume"
            } else {
                "brightness"
            };
            let _ = app.emit(
                "display-overlay-edge-hover",
                serde_json::json!({ "screen": index, "kind": kind, "hovered": right }),
            );
        }
    }
}

fn update_overlay_cursor(app: &AppHandle, cursor: windows::Win32::Foundation::POINT, now: i64) {
    let volume_on_right =
        crate::utils::get_setting_str(app, "bloom-volume-side").as_deref() != Some("left");
    let bounds = *SECONDARY_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let enabled = app.get_webview_window("overlay-secondary").is_some()
        && !crate::services::capture_ui_active();
    let (left, top, width, height) = bounds.unwrap_or((0, 0, 0, 0));
    let inside = enabled
        && cursor.x >= left
        && cursor.x < left + width
        && cursor.y >= top
        && cursor.y < top + height;
    let dpi = if inside {
        crate::activation::dpi("overlay-secondary").unwrap_or(1.0)
    } else {
        1.0
    };
    let scale = crate::utils::get_bloom_scale(app) * dpi;
    let card_width = (42.0 * scale) as i32;
    let card_height = (196.0 * scale) as i32;
    let card_top = top + (height - card_height) / 2;
    let over_card = cursor.y >= card_top && cursor.y < card_top + card_height;
    let in_mixer = crate::services::volume_mixer_physical_rect_for(app, "overlay-secondary")
        .is_some_and(|(x, y, w, h)| {
            cursor.x >= x && cursor.x < x + w && cursor.y >= y && cursor.y < y + h
        });
    let activation_scale = crate::activation::hud_scale_when(
        app,
        "overlay-secondary",
        (left, top, width, height),
        inside,
    );
    let left_edge = enabled
        && crate::activation::hud_edge(
            (left, top, width, height),
            cursor.x,
            cursor.y,
            activation_scale,
            false,
        );
    let right_edge = enabled
        && crate::activation::hud_edge(
            (left, top, width, height),
            cursor.x,
            cursor.y,
            activation_scale,
            true,
        );
    let left_retained = inside
        && (in_mixer && !volume_on_right
            || SECONDARY_LEFT_HOVER.load(Ordering::Relaxed)
                && over_card
                && cursor.x < left + card_width);
    let right_retained = inside
        && (in_mixer && volume_on_right
            || SECONDARY_RIGHT_HOVER.load(Ordering::Relaxed)
                && over_card
                && cursor.x >= left + width - card_width);
    crate::activation::contact(
        app,
        "overlay-secondary",
        false,
        if volume_on_right {
            "brightness"
        } else {
            "volume"
        },
        left_edge,
        left_retained,
    );
    crate::activation::contact(
        app,
        "overlay-secondary",
        true,
        if volume_on_right {
            "volume"
        } else {
            "brightness"
        },
        right_edge,
        right_retained,
    );
    let left_contact = left_edge || left_retained;
    let right_contact = right_edge || right_retained;
    if left_contact {
        SECONDARY_LEFT_EXPIRY_MS.store(now + 500, Ordering::Relaxed);
    }
    if right_contact {
        SECONDARY_RIGHT_EXPIRY_MS.store(now + 500, Ordering::Relaxed);
    }
    let left_hover = enabled && now < SECONDARY_LEFT_EXPIRY_MS.load(Ordering::Relaxed);
    let right_hover = enabled && now < SECONDARY_RIGHT_EXPIRY_MS.load(Ordering::Relaxed);
    if SECONDARY_LEFT_HOVER.swap(left_hover, Ordering::Relaxed) != left_hover {
        if left_hover {
            if let Some(hwnd) = app
                .get_webview_window("overlay-secondary")
                .and_then(|w| w.hwnd().ok())
            {
                crate::utils::re_assert_topmost(hwnd);
            }
        }
        let _ = app.emit(
            if volume_on_right {
                "secondary-brightness-edge-hover"
            } else {
                "secondary-volume-edge-hover"
            },
            left_hover,
        );
    }
    if SECONDARY_RIGHT_HOVER.swap(right_hover, Ordering::Relaxed) != right_hover {
        if right_hover {
            if let Some(hwnd) = app
                .get_webview_window("overlay-secondary")
                .and_then(|w| w.hwnd().ok())
            {
                crate::utils::re_assert_topmost(hwnd);
            }
        }
        let _ = app.emit(
            if volume_on_right {
                "secondary-volume-edge-hover"
            } else {
                "secondary-brightness-edge-hover"
            },
            right_hover,
        );
    }
}

fn monitors(app: &AppHandle) -> Vec<tauri::Monitor> {
    let primary = app.primary_monitor().ok().flatten();
    let mut all = app.available_monitors().unwrap_or_default();
    all.sort_by_key(|m| {
        let is_primary = primary
            .as_ref()
            .is_some_and(|p| p.position() == m.position() && p.size() == m.size());
        (
            if is_primary { 0 } else { 1 },
            m.position().x,
            m.position().y,
        )
    });
    all
}

fn bounds_for(monitors: &[tauri::Monitor]) -> Vec<MonitorBounds> {
    monitors
        .iter()
        .map(|monitor| {
            let p = monitor.position();
            let s = monitor.size();
            (p.x, p.y, s.width as i32, s.height as i32)
        })
        .collect()
}

fn monitor_bounds(app: &AppHandle) -> Vec<MonitorBounds> {
    let now = Instant::now();
    {
        let cached = MONITOR_BOUNDS
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if cached
            .0
            .is_some_and(|updated| now.duration_since(updated) < Duration::from_secs(1))
        {
            return cached.1.clone();
        }
    }
    let bounds = bounds_for(&monitors(app));
    *MONITOR_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner()) = (Some(now), bounds.clone());
    bounds
}

#[tauri::command]
pub fn get_display_count(app: AppHandle) -> usize {
    monitor_bounds(&app).len().max(1)
}

pub fn display_index_at(app: &AppHandle, x: i32, y: i32) -> Option<usize> {
    display_index_in_bounds(&monitor_bounds(app), x, y)
}

/// Like `display_index_at`, from the displays already known: no UI thread.
pub(crate) fn known_display_index_at(x: i32, y: i32) -> Option<usize> {
    let bounds = MONITOR_BOUNDS.lock().unwrap_or_else(|e| e.into_inner());
    display_index_in_bounds(&bounds.1, x, y)
}

/// Bounds of the displays already known, in display order.
pub(crate) fn known_bounds() -> Vec<MonitorBounds> {
    MONITOR_BOUNDS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .1
        .clone()
}

fn display_index_in_bounds(bounds: &[MonitorBounds], x: i32, y: i32) -> Option<usize> {
    bounds
        .iter()
        .position(|&(left, top, width, height)| {
            x >= left && x < left + width && y >= top && y < top + height
        })
        .map(|index| index + 1)
}

pub fn selected(app: &AppHandle, kind: &str, index: usize) -> bool {
    let setting = crate::utils::get_setting_str(app, &format!("bloom-{kind}-displays"));
    selected_from_setting(setting.as_deref(), index)
}

fn selected_from_setting(setting: Option<&str>, index: usize) -> bool {
    match setting {
        // Every display until the user picks some.
        None | Some("both") => true,
        Some("primary") => index == 1,
        Some(list) => list
            .split(',')
            .any(|part| part.trim().parse::<usize>().ok() == Some(index)),
    }
}

/// The Dock window of a display, the primary one included.
pub(crate) fn dock_label(index: usize) -> String {
    if index == 1 {
        "dock".into()
    } else {
        label("dock", index)
    }
}

fn label(kind: &str, index: usize) -> String {
    if index == 2 {
        format!("{kind}-secondary")
    } else {
        format!("{kind}-display-{index}")
    }
}

fn ensure_window(
    app: &AppHandle,
    template: &str,
    label: &str,
    monitor: &tauri::Monitor,
) -> Result<WebviewWindow, String> {
    if crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
        return Err("Shutdown cancelled display reconciliation".into());
    }
    if let Some(window) = app.get_webview_window(label) {
        return Ok(window);
    }
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == template)
        .ok_or_else(|| format!("Missing {template} window template"))?
        .clone();
    config.label = label.to_string();
    config.visible = false;
    config.x = Some(monitor.position().x as f64);
    config.y = Some(monitor.position().y as f64);
    config.width = monitor.size().width as f64 / monitor.scale_factor();
    let _initialization = crate::diagnostics::stage("secondary_window_initialization");
    let window = WebviewWindowBuilder::from_config(app, &config)
        .map_err(|error| error.to_string())?
        .build()
        .map_err(|error| error.to_string())?;
    if crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
        let _ = window.destroy();
        return Err("Shutdown cancelled display creation".into());
    }
    crate::activation::watch(&window);
    // Window regions keep transparent areas click-through; painted controls on
    // the secondary display must remain interactive without the primary hook.
    let _ = window.set_ignore_cursor_events(false);
    // Start with no hit-test area while WebView2 is loading. The frontend
    // replaces this region as soon as it measures the actual controls.
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            use windows::Win32::Graphics::Gdi::{CreateRectRgn, DeleteObject, SetWindowRgn};
            let empty = CreateRectRgn(0, 0, 0, 0);
            if SetWindowRgn(hwnd, Some(empty), false) == 0 {
                let _ = DeleteObject(empty.into());
            }
        }
    }
    if template == "overlay" {
        // A hidden WebView2 window does not always accept its first move.
        let _ = crate::startup_gate::show(&window);
        let _ = window.hide();
    }
    Ok(window)
}

fn unregister(window: &WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        let handle = hwnd.0 as isize;
        let registered = APPBARS
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(&handle);
        if registered {
            crate::services::unregister_appbar_native(hwnd);
        }
    }
}

fn reserve_edge(window: &WebviewWindow, monitor: &tauri::Monitor, top: bool, pixels: i32) {
    if !crate::utils::prepare_taskbar_takeover() {
        return;
    }
    let Ok(hwnd) = window.hwnd() else { return };
    unsafe {
        use windows::Win32::Foundation::RECT;
        use windows::Win32::UI::Shell::{
            SHAppBarMessage, ABE_BOTTOM, ABE_TOP, ABM_NEW, ABM_QUERYPOS, ABM_SETPOS, APPBARDATA,
        };
        use windows::Win32::UI::WindowsAndMessaging::RegisterWindowMessageW;
        let position = monitor.position();
        let size = monitor.size();
        let mut data = APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: hwnd,
            uCallbackMessage: RegisterWindowMessageW(windows::core::w!("BloomNextSecondaryAppBar")),
            ..Default::default()
        };
        let registered = APPBARS
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .contains(&(hwnd.0 as isize));
        if !registered {
            if SHAppBarMessage(ABM_NEW, &mut data) == 0 {
                return;
            }
            APPBARS
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .insert(hwnd.0 as isize);
        }
        if crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
            unregister(window);
            return;
        }
        data.uEdge = if top { ABE_TOP } else { ABE_BOTTOM };
        data.rc = if top {
            RECT {
                left: position.x,
                top: position.y,
                right: position.x + size.width as i32,
                bottom: position.y + pixels,
            }
        } else {
            RECT {
                left: position.x,
                top: position.y + size.height as i32 - pixels,
                right: position.x + size.width as i32,
                bottom: position.y + size.height as i32,
            }
        };
        let _ = SHAppBarMessage(ABM_QUERYPOS, &mut data);
        let _ = SHAppBarMessage(ABM_SETPOS, &mut data);
    }
}

fn position(window: &WebviewWindow, monitor: &tauri::Monitor, notch: bool, mode: &str, scale: f64) {
    let display = monitor.size();
    let origin = monitor.position();
    let dpi = monitor.scale_factor();
    let height = ((if notch { 420.0 } else { 600.0 }) * dpi * scale).round() as u32;
    if mode == "fixed" {
        let reservation = ((if notch { 40.0 } else { 56.0 }) * dpi * scale).round() as i32;
        reserve_edge(window, monitor, notch, reservation);
    } else {
        unregister(window);
    }
    let y = if notch {
        origin.y
    } else {
        origin.y + display.height as i32 - height as i32
    };
    let _ = window.set_position(tauri::PhysicalPosition::new(origin.x, y));
    let _ = window.set_size(tauri::PhysicalSize::new(display.width, height));
    let _ = crate::startup_gate::show(&window);
    if let Ok(hwnd) = window.hwnd() {
        crate::utils::re_assert_topmost(hwnd);
    }
}

fn remove(app: &AppHandle, label: &str) {
    crate::activation::forget(app, label);
    if label == "overlay-secondary" {
        if let Ok(mut rect) = crate::state::SECONDARY_VOLUME_MIXER_RECT.lock() {
            *rect = None;
        }
    }
    if label.starts_with("overlay-display-") {
        if let Ok(mut rects) = crate::state::DISPLAY_VOLUME_MIXER_RECTS.lock() {
            rects.remove(label);
        }
    }
    if let Some(window) = app.get_webview_window(label) {
        unregister(&window);
        let _ = window.destroy();
    }
}

pub fn needs_recovery(app: &AppHandle) -> bool {
    for (offset, _) in monitors(app).iter().enumerate().skip(1) {
        let index = offset + 1;
        for (kind, template) in [("notch", "main"), ("dock", "dock"), ("overlay", "overlay")] {
            if selected(app, kind, index) && (kind != "dock" || crate::utils::dock_enabled()) {
                let missing =
                    app.get_webview_window(&label(template, index))
                        .is_none_or(|window| {
                            kind != "overlay" && !window.is_visible().unwrap_or(false)
                        });
                if missing {
                    return true;
                }
            }
        }
    }
    false
}

/// Reconcile after a setting, mode, scale or display-topology change.
pub fn sync(app: &AppHandle) {
    let owner = app.clone();
    crate::ui_reconcile::schedule_displays(move || sync_serialized(&owner));
}
fn sync_serialized(app: &AppHandle) {
    let _stage = crate::diagnostics::stage("display_reconciliation");
    if crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
        return;
    }
    let all = monitors(app);
    *MONITOR_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner()) = (Some(Instant::now()), bounds_for(&all));
    *OTHER_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner()) = all
        .iter()
        .enumerate()
        .skip(2)
        .map(|(offset, monitor)| {
            let p = monitor.position();
            let s = monitor.size();
            (offset + 1, (p.x, p.y, s.width as i32, s.height as i32))
        })
        .collect();
    OTHER_HOVERS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .retain(|index, _| *index <= all.len());
    DOCK_EDGE_DWELLS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .retain(|index, _| *index <= all.len());
    OTHER_OVERLAY_HOVERS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .retain(|index, _| *index <= all.len());
    let monitor = all.get(1).cloned();
    if monitor.is_none() {
        set_secondary_fullscreen(app, false);
        // Nothing updates these without a second display; left set, the first
        // approach after it is plugged back in would not be reported.
        for hover in [
            &SECONDARY_TOP_HOVER,
            &SECONDARY_BOTTOM_HOVER,
            &SECONDARY_LEFT_HOVER,
            &SECONDARY_RIGHT_HOVER,
        ] {
            hover.store(false, Ordering::Relaxed);
        }
    }
    OTHER_FULLSCREEN
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .retain(|index| *index <= all.len());
    *SECONDARY_BOUNDS
        .lock()
        .unwrap_or_else(|error| error.into_inner()) = monitor.as_ref().map(|monitor| {
        let position = monitor.position();
        let size = monitor.size();
        (
            position.x,
            position.y,
            size.width as i32,
            size.height as i32,
        )
    });
    let scale = crate::utils::get_bloom_scale(app);
    for (offset, monitor) in all.iter().enumerate().skip(1) {
        if crate::state::SHUTTING_DOWN.load(Ordering::Relaxed) {
            return;
        }
        let index = offset + 1;
        let notch_label = label("main", index);
        if selected(app, "notch", index) {
            match ensure_window(app, "main", &notch_label, monitor) {
                Ok(window) => {
                    let mode = crate::utils::get_setting_str(app, "bloom-notch-mode")
                        .unwrap_or_else(|| "fixed".into());
                    position(&window, monitor, true, &mode, scale);
                }
                Err(error) => crate::diagnostics::record(
                    "display_window_failed",
                    &format!("{notch_label}: {error}"),
                ),
            }
        } else {
            remove(app, &notch_label);
        }

        let dock_label = label("dock", index);
        if selected(app, "dock", index) && crate::utils::dock_enabled() {
            match ensure_window(app, "dock", &dock_label, monitor) {
                Ok(window) => {
                    let mode = crate::utils::get_setting_str(app, "bloom-dock-mode")
                        .unwrap_or_else(|| "smart".into());
                    position(&window, monitor, false, &mode, scale);
                }
                Err(error) => crate::diagnostics::record(
                    "display_window_failed",
                    &format!("{dock_label}: {error}"),
                ),
            }
        } else {
            remove(app, &dock_label);
        }

        let overlay_label = label("overlay", index);
        if selected(app, "overlay", index) {
            match ensure_window(app, "overlay", &overlay_label, monitor) {
                Ok(window) => {
                    let origin = monitor.position();
                    let size = monitor.size();
                    let _ = window.set_position(tauri::PhysicalPosition::new(origin.x, origin.y));
                    let _ = window.set_size(tauri::PhysicalSize::new(size.width, size.height));
                    let _ = crate::startup_gate::show(&window);
                    if let Ok(hwnd) = window.hwnd() {
                        crate::utils::re_assert_topmost(hwnd);
                    }
                }
                Err(error) => crate::diagnostics::record(
                    "display_window_failed",
                    &format!("{overlay_label}: {error}"),
                ),
            }
        } else {
            remove(app, &overlay_label);
        }
    }
    NOTCH_EDGE_DWELLS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .retain(|index, _| *index <= all.len());
    // Remove windows from displays that were disconnected.
    for old_label in app.webview_windows().keys() {
        for kind in ["main", "dock", "overlay"] {
            if old_label.starts_with(&format!("{kind}-display-"))
                || old_label == &format!("{kind}-secondary")
            {
                let still_connected =
                    (2..=all.len()).any(|index| label(kind, index).as_str() == old_label.as_str());
                if !still_connected {
                    remove(app, old_label);
                }
            }
        }
    }
    if !selected(app, "overlay", 2) {
        if SECONDARY_LEFT_HOVER.swap(false, Ordering::Relaxed) {
            let _ = app.emit("secondary-volume-edge-hover", false);
        }
        if SECONDARY_RIGHT_HOVER.swap(false, Ordering::Relaxed) {
            let _ = app.emit("secondary-brightness-edge-hover", false);
        }
    }
    if let Some(main) = app.get_webview_window("main") {
        if selected(app, "notch", 1) {
            if PRIMARY_NOTCH_HIDDEN.swap(false, Ordering::Relaxed) {
                let _ = crate::startup_gate::show(&main);
                crate::services::reconcile_main_appbar(app);
            }
        } else {
            if !PRIMARY_NOTCH_HIDDEN.swap(true, Ordering::Relaxed) {
                crate::services::reset_activation_dwell("main");
                crate::services::apply_main_appbar_mode(app, false);
            }
            let _ = main.hide();
        }
    }
    if let Some(dock) = app.get_webview_window("dock") {
        if selected(app, "dock", 1) && crate::utils::dock_enabled() {
            if PRIMARY_DOCK_HIDDEN.swap(false, Ordering::Relaxed) {
                if crate::utils::get_setting_str(app, "bloom-dock-mode").as_deref() == Some("fixed")
                {
                    crate::services::register_dock_appbar(dock);
                } else {
                    let _ = crate::startup_gate::show(&dock);
                }
            }
        } else if !PRIMARY_DOCK_HIDDEN.swap(true, Ordering::Relaxed) {
            crate::services::reset_activation_dwell("dock");
            crate::services::disable_dock_appbar(dock);
        }
    }
    // The original taskbar function also handles crash recovery. Running it
    // after window placement makes a primary-only dock leave secondary bars visible.
    if crate::state::NATIVE_TASKBAR_HIDDEN.load(std::sync::atomic::Ordering::Relaxed) {
        let _ = crate::utils::set_taskbar_visibility(false, false);
    }
}

pub fn unregister_all(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.contains("-secondary") || label.contains("-display-") {
            unregister(&window);
        }
    }
}

pub fn forget_appbars_after_explorer_restart() {
    APPBARS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .clear();
}

#[cfg(test)]
mod tests {
    use super::{display_index_in_bounds, selected_from_setting, DockEdgeDwell};

    #[test]
    fn monitor_eligibility_is_half_open_and_resets_at_exit() {
        use windows::Win32::Foundation::POINT;
        assert!(super::point_in_bounds(
            (-1920, 0, 1920, 1080),
            POINT { x: -1, y: 1079 }
        ));
        assert!(!super::point_in_bounds(
            (-1920, 0, 1920, 1080),
            POINT { x: 0, y: 0 }
        ));
        assert!(!super::point_in_bounds(
            (0, 0, 1920, 1080),
            POINT { x: 1, y: 1080 }
        ));
    }
    #[test]
    fn geometry_sampling_allows_reentrant_layout_cancellation() {
        let states = std::sync::Mutex::new(std::collections::HashMap::new());
        let cancelled = std::sync::atomic::AtomicBool::new(false);
        assert!(!super::sample_dwell(&states, 2, 1000, &cancelled, || {
            let mut callback = states
                .try_lock()
                .expect("UI callback must not wait for the sampling worker");
            callback.clear();
            // A replacement layout cannot inherit a pending old sample.
            callback
                .entry(2)
                .or_insert_with(super::DockEdgeDwell::default);
            (true, true, 0)
        }));
        assert_eq!(states.lock().unwrap()[&2].entered_ms, 0);
        assert!(!super::sample_dwell(&states, 2, 1100, &cancelled, || (
            true, true, 100
        )));
        assert!(super::sample_dwell(&states, 2, 1200, &cancelled, || (
            true, true, 100
        )));
    }
    #[test]
    fn shutdown_discards_an_inflight_dwell_sample() {
        let states = std::sync::Mutex::new(std::collections::HashMap::new());
        let cancelled = std::sync::atomic::AtomicBool::new(false);
        assert!(!super::sample_dwell(&states, 2, 1000, &cancelled, || {
            cancelled.store(true, std::sync::atomic::Ordering::Release);
            (true, true, 0)
        }));
        assert_eq!(states.lock().unwrap()[&2].entered_ms, 0);
        assert!(!super::sample_dwell(
            &states,
            2,
            1100,
            &cancelled,
            || panic!("no sampling after shutdown")
        ));
    }

    #[test]
    fn pending_exit_cancels_but_confirmed_dock_retains_release_grace() {
        let mut dwell = DockEdgeDwell::default();
        assert!(!dwell.update(true, true, 1_000, 100));
        assert!(!dwell.update(false, true, 1_040, 100));
        assert!(!dwell.update(true, true, 1_080, 100));
        assert!(!dwell.update(true, true, 1_100, 100));
        assert!(dwell.update(true, true, 1_180, 100));
        assert!(dwell.update(false, true, 1_200, 100));
        assert!(!dwell.update(false, false, 1_201, 100));
        assert!(!dwell.update(true, true, 1_210, 100));
        assert!(dwell.update(true, true, 1_210, 0));
    }

    #[test]
    fn independent_pending_displays_and_disconnect_cancel_state() {
        let mut states = std::collections::HashMap::<usize, DockEdgeDwell>::new();
        assert!(!states.entry(2).or_default().update(true, true, 1000, 200));
        assert!(!states.entry(3).or_default().update(true, true, 1100, 200));
        assert!(states.get_mut(&2).unwrap().update(true, true, 1200, 200));
        assert!(!states.get_mut(&3).unwrap().update(true, true, 1200, 200));
        states.remove(&3);
        assert!(!states.entry(3).or_default().update(true, true, 1400, 200));
        assert!(!states.get_mut(&2).unwrap().update(false, false, 1400, 200));
    }

    #[test]
    fn an_open_edge_is_followed_until_the_pointer_leaves_it() {
        let _guard = EDGE_STATE.lock().unwrap_or_else(|e| e.into_inner());
        super::reset_pending_edges();
        let step = |inside, now| {
            super::DOCK_EDGE_DWELLS
                .lock()
                .unwrap()
                .entry(7)
                .or_default()
                .update(inside, inside, now, 100)
        };
        assert!(!step(true, 1000));
        assert!(step(true, 1100));
        assert!(super::edges_in_use(), "closing it must not need the hook");
        assert!(!step(false, 1200));
        assert!(!super::edges_in_use());
    }

    /// Two tests share the real statics.
    static EDGE_STATE: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn capture_transition_clears_pending_intent_on_every_display() {
        let _guard = EDGE_STATE.lock().unwrap_or_else(|e| e.into_inner());
        super::NOTCH_EDGE_DWELLS
            .lock()
            .unwrap()
            .entry(2)
            .or_default()
            .update(true, true, 1000, 200);
        super::DOCK_EDGE_DWELLS
            .lock()
            .unwrap()
            .entry(3)
            .or_default()
            .update(true, true, 1000, 100);
        assert!(super::edges_in_use());
        super::reset_pending_edges();
        assert!(!super::edges_in_use());
        assert!(super::NOTCH_EDGE_DWELLS.lock().unwrap().is_empty());
        assert!(super::DOCK_EDGE_DWELLS.lock().unwrap().is_empty());
    }

    /// The owner's desk: display 2 directly below display 1.
    const STACKED: [(i32, i32, i32, i32); 2] = [(0, 0, 1920, 1080), (0, 1080, 1920, 1080)];

    /// Runs a pointer path, sampled every `step` ms, through the whole gate.
    fn opens(rule: super::EdgeRule, step: i64, path: &[(i32, i32)], band: (i32, i32)) -> bool {
        let mut dwell = DockEdgeDwell::default();
        let mut rest = None;
        path.iter().enumerate().any(|(sample, &cursor)| {
            let now = 1_000 + sample as i64 * step;
            let inside = cursor.1 >= band.0 && cursor.1 < band.1;
            let delay = match rule.drift.filter(|_| inside) {
                Some(drift) => {
                    let next = super::Rest::follow(rest, cursor, drift, now);
                    rest = Some(next);
                    next.delay(&rule, now)
                }
                None => {
                    rest = None;
                    rule.delay
                }
            };
            dwell.update(inside, inside, now, delay)
        })
    }

    #[test]
    fn an_edge_is_shared_only_where_another_display_continues() {
        let [above, below] = STACKED;
        assert!(super::continues_past(&STACKED, below, 960, true));
        assert!(super::continues_past(&STACKED, above, 960, false));
        assert!(!super::continues_past(&STACKED, above, 960, true));
        assert!(!super::continues_past(&STACKED, below, 960, false));
        // A narrower display above covers only part of the edge.
        let partial = [(0, 0, 1280, 720), (0, 720, 1920, 1080)];
        assert!(super::continues_past(&partial, partial[1], 1279, true));
        assert!(!super::continues_past(&partial, partial[1], 1280, true));
        let side_by_side = [(0, 0, 1920, 1080), (1920, 0, 1920, 1080)];
        assert!(!super::continues_past(
            &side_by_side,
            side_by_side[1],
            2000,
            true
        ));
        assert!(!super::continues_past(
            &side_by_side,
            side_by_side[0],
            960,
            false
        ));
    }

    #[test]
    fn an_ordinary_edge_keeps_its_band_and_saved_delay() {
        for delay in [0, 150, 900] {
            let notch = super::notch_edge_rule(false, false, delay);
            assert_eq!((notch.band, notch.delay, notch.drift), (8.0, delay, None));
            let dock = super::dock_edge_rule(false, delay);
            assert_eq!((dock.band, dock.release), (16.0, 24.0));
            assert_eq!((dock.delay, dock.drift), (delay, None));
        }
    }

    #[test]
    fn full_screen_and_shared_edges_wait_for_the_pointer_to_settle() {
        for rule in [
            super::notch_edge_rule(true, false, 0),
            super::notch_edge_rule(false, true, 0),
            super::dock_edge_rule(true, 0),
        ] {
            assert_eq!((rule.band, rule.delay), (24.0, 300));
            assert!(rule.drift.is_some());
        }
        // A longer saved delay is still respected.
        assert_eq!(super::notch_edge_rule(true, true, 900).delay, 900);
    }

    #[test]
    fn crossing_between_displays_opens_neither_surface() {
        let down: Vec<_> = (0..60).map(|i| (960, 1000 + i * 4)).collect();
        let up: Vec<_> = down.iter().rev().copied().collect();
        // Nearly level with the edge, so it stays in the band much longer.
        let skimming: Vec<_> = (0..120).map(|i| (600 + i * 6, 1080 + i / 6)).collect();
        for path in [down, up, skimming] {
            let notch = super::notch_edge_rule(false, true, 150);
            assert!(!opens(notch, 10, &path, (1080, 1104)));
            let dock = super::dock_edge_rule(true, 150);
            assert!(!opens(dock, 10, &path, (1056, 1080)));
        }
    }

    #[test]
    fn slowing_down_or_resting_near_the_edge_opens_it() {
        let rule = super::notch_edge_rule(true, true, 150);
        let resting = [(960, 1092); 32];
        assert!(opens(rule, 10, &resting, (1080, 1104)));
        assert!(!opens(rule, 10, &resting[..30], (1080, 1104)));
        // Comes in fast, then slows to a crawl without ever standing still.
        let mut slowing: Vec<_> = (0..10).map(|i| (500 + i * 40, 1100 - i)).collect();
        slowing.extend((0..40).map(|i| (900 + i, 1090)));
        assert!(opens(rule, 10, &slowing, (1080, 1104)));
    }

    #[test]
    fn display_selection_supports_legacy_and_individual_screens() {
        assert!(selected_from_setting(None, 1));
        assert!(selected_from_setting(None, 2));
        assert!(!selected_from_setting(Some("primary"), 2));
        assert!(selected_from_setting(Some("both"), 3));
        assert!(selected_from_setting(Some("1,3"), 3));
        assert!(!selected_from_setting(Some("1,3"), 2));
        assert!(!selected_from_setting(Some(""), 1));
    }

    #[test]
    fn display_lookup_handles_negative_virtual_desktop_coordinates() {
        let bounds = [(0, 0, 1920, 1080), (-1280, -200, 1280, 1024)];
        assert_eq!(display_index_in_bounds(&bounds, 0, 0), Some(1));
        assert_eq!(display_index_in_bounds(&bounds, -1, 0), Some(2));
        assert_eq!(display_index_in_bounds(&bounds, -1280, -200), Some(2));
        assert_eq!(display_index_in_bounds(&bounds, -1281, 0), None);
    }
}
