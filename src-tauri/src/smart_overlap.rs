//! Smart hiding: one look over the open windows answers, for every display,
//! whether a window covers the resting Notch or Dock there. Focus plays no
//! part, so a window keeps its Notch and Dock hidden while another display or
//! a small window in front of it is in use.
//! Runs on the existing monitoring worker and never asks the UI thread.
use crate::activation::Footprint;
use std::{
    collections::BTreeMap,
    sync::{LazyLock, Mutex},
};
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::RECT;

/// How far into the strip a window must reach, in physical pixels.
const TOUCH: i32 = 4;

/// The band a resting Notch or Dock occupies on its own display.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Strip {
    left: i32,
    right: i32,
    top: i32,
    bottom: i32,
}

impl Strip {
    fn new(footprint: &Footprint, bloom_scale: f64) -> Self {
        let (_, y, _, height) = footprint.monitor;
        let scale = footprint.dpi * bloom_scale;
        let (left, right) = footprint.span;
        if footprint.kind == "dock" {
            let bottom = y.saturating_add(height);
            Self {
                left,
                right,
                top: bottom - (56.0 * scale) as i32,
                bottom,
            }
        } else {
            Self {
                left,
                right,
                top: y,
                bottom: y + (36.0 * scale) as i32,
            }
        }
    }
    fn covered_by(&self, window: &RECT) -> bool {
        window.left < self.right - TOUCH
            && window.right > self.left + TOUCH
            && window.top < self.bottom - TOUCH
            && window.bottom > self.top + TOUCH
    }
}

/// Answers by window label. Kept so a surface whose geometry is being measured
/// again keeps its last answer instead of flashing.
type Answers = BTreeMap<String, bool>;
static LAST: LazyLock<Mutex<Answers>> = LazyLock::new(|| Mutex::new(Answers::new()));

fn answer(
    footprints: Vec<(String, Option<Footprint>)>,
    previous: &Answers,
    bloom_scale: f64,
    windows: impl FnOnce(&mut dyn FnMut(&RECT) -> bool),
) -> Answers {
    let mut answers = Answers::new();
    let mut open = Vec::new();
    for (label, footprint) in footprints {
        match footprint {
            Some(footprint) => {
                open.push((label.clone(), Strip::new(&footprint, bloom_scale)));
                answers.insert(label, false);
            }
            None => {
                let kept = previous.get(&label).copied().unwrap_or(false);
                answers.insert(label, kept);
            }
        }
    }
    if !open.is_empty() {
        // Returns false once every strip has its answer.
        windows(&mut |window| {
            open.retain(|(label, strip)| {
                let covered = strip.covered_by(window);
                if covered {
                    answers.insert(label.clone(), true);
                }
                !covered
            });
            !open.is_empty()
        });
    }
    answers
}

/// Checks every display and tells the webviews when an answer changed.
pub fn scan(app: &AppHandle) {
    let footprints = crate::activation::footprints();
    let bloom_scale = crate::utils::get_bloom_scale(app);
    let previous = LAST.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let answers = answer(
        footprints,
        &previous,
        bloom_scale,
        crate::services::each_app_window,
    );
    if answers != previous {
        *LAST.lock().unwrap_or_else(|e| e.into_inner()) = answers;
        send(app);
    }
}

/// Repeats the current answers, for a webview that was not listening yet.
pub fn send(app: &AppHandle) {
    let answers = LAST.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let _ = app.emit("smart-overlap", answers);
}

/// Displays filled by a standard maximized window: the strip beside a Fixed Dock
/// is empty there, so that Dock may take the full width. As with hiding, focus
/// plays no part. A full-screen app in front covers the strip itself.
pub fn maximized_displays() -> Vec<usize> {
    maximized_on(
        &crate::multi_monitor::known_bounds(),
        crate::services::each_app_window_state,
    )
}

fn maximized_on(
    displays: &[(i32, i32, i32, i32)],
    windows: impl FnOnce(&mut dyn FnMut(&RECT, bool, bool) -> bool),
) -> Vec<usize> {
    let mut answers: Vec<Option<bool>> = vec![None; displays.len()];
    if !answers.is_empty() {
        // Front to back; returns false once every display has its answer.
        windows(&mut |window, maximized, caption| {
            let x = window.left + (window.right - window.left) / 2;
            let y = window.top + (window.bottom - window.top) / 2;
            let Some(index) = displays.iter().position(|&(left, top, width, height)| {
                x >= left && x < left + width && y >= top && y < top + height
            }) else {
                return true;
            };
            let (left, top, width, height) = displays[index];
            let covers = window.left <= left
                && window.top <= top
                && window.right >= left + width
                && window.bottom >= top + height;
            if answers[index].is_none() {
                if covers && !(maximized && caption) {
                    answers[index] = Some(false);
                } else if maximized {
                    answers[index] = Some(true);
                }
            }
            answers.iter().any(Option::is_none)
        });
    }
    answers
        .iter()
        .enumerate()
        .filter(|(_, answer)| **answer == Some(true))
        .map(|(index, _)| index + 1)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const ABOVE: (i32, i32, i32, i32) = (0, 0, 1920, 1080);
    const BELOW: (i32, i32, i32, i32) = (0, 1080, 1920, 1080);
    const THIRD: (i32, i32, i32, i32) = (1920, 0, 2560, 1440);

    fn footprint(kind: &'static str, monitor: (i32, i32, i32, i32), dpi: f64) -> Footprint {
        let middle = monitor.0 + monitor.2 / 2;
        let half = if kind == "dock" { 400 } else { 130 };
        Footprint {
            kind,
            span: (middle - half, middle + half),
            dpi,
            monitor,
        }
    }
    fn surfaces() -> Vec<(String, Option<Footprint>)> {
        [
            ("main", "main", ABOVE),
            ("dock", "dock", ABOVE),
            ("main-secondary", "main", BELOW),
            ("dock-secondary", "dock", BELOW),
            ("main-display-3", "main", THIRD),
            ("dock-display-3", "dock", THIRD),
        ]
        .into_iter()
        .map(|(label, kind, monitor)| (label.into(), Some(footprint(kind, monitor, 1.0))))
        .collect()
    }
    fn covered(windows: &[RECT]) -> Vec<String> {
        answer(surfaces(), &Answers::new(), 1.0, |visit| {
            for window in windows {
                if !visit(window) {
                    break;
                }
            }
        })
        .into_iter()
        .filter_map(|(label, covered)| covered.then_some(label))
        .collect()
    }
    fn rect(left: i32, top: i32, right: i32, bottom: i32) -> RECT {
        RECT {
            left,
            top,
            right,
            bottom,
        }
    }

    fn maximized(windows: &[(RECT, bool, bool)]) -> Vec<usize> {
        maximized_on(&[ABOVE, BELOW, THIRD], |visit| {
            for (window, zoomed, caption) in windows {
                if !visit(window, *zoomed, *caption) {
                    break;
                }
            }
        })
    }

    #[test]
    fn each_dock_follows_the_maximized_window_on_its_own_display() {
        let above = (rect(0, 0, 1920, 1024), true, true);
        let below = (rect(0, 1080, 1920, 2104), true, true);
        assert!(maximized(&[]).is_empty());
        assert_eq!(maximized(&[above]), [1]);
        assert_eq!(maximized(&[below]), [2]);
        assert_eq!(maximized(&[below, above]), [1, 2]);
        // A small window in front, on either display, changes nothing.
        let small = (rect(500, 1300, 900, 1700), false, true);
        assert_eq!(maximized(&[small, below, above]), [1, 2]);
    }

    #[test]
    fn a_full_screen_app_in_front_keeps_the_dock_narrow() {
        let behind = (rect(0, 1080, 1920, 2104), true, true);
        let video = (rect(0, 1080, 1920, 2160), false, false);
        let borderless = (rect(0, 1080, 1920, 2160), true, false);
        assert!(maximized(&[video, behind]).is_empty());
        assert!(maximized(&[borderless, behind]).is_empty());
        // Maximized with a title bar, where nothing reserves the edge.
        assert_eq!(maximized(&[(rect(0, 1080, 1920, 2160), true, true)]), [2]);
    }

    #[test]
    fn each_display_answers_for_its_own_notch_and_dock() {
        assert!(covered(&[]).is_empty());
        assert_eq!(covered(&[rect(0, 0, 1920, 1080)]), ["dock", "main"]);
        assert_eq!(
            covered(&[rect(0, 1080, 1920, 2160)]),
            ["dock-secondary", "main-secondary"]
        );
        assert_eq!(
            covered(&[rect(1920, 0, 4480, 1440)]),
            ["dock-display-3", "main-display-3"]
        );
    }

    #[test]
    fn a_small_window_in_front_does_not_bring_the_notch_back() {
        // Front to back: a small window, then the maximized one behind it.
        assert_eq!(
            covered(&[rect(500, 300, 900, 700), rect(0, 0, 1920, 1080)]),
            ["dock", "main"]
        );
        // Focus on the other display changes nothing on this one.
        assert_eq!(
            covered(&[rect(300, 1300, 900, 1700), rect(0, 0, 1920, 1080)]),
            ["dock", "main"]
        );
    }

    #[test]
    fn a_shared_edge_never_covers_the_other_display() {
        // Reaches the line both displays share, or a few pixels past it.
        assert_eq!(covered(&[rect(0, 200, 1920, 1084)]), ["dock"]);
        assert_eq!(covered(&[rect(0, 1076, 1920, 1900)]), ["main-secondary"]);
    }

    #[test]
    fn only_windows_beside_or_away_from_the_bar_leave_it_shown() {
        assert!(covered(&[rect(0, 0, 834, 500)]).is_empty());
        assert_eq!(covered(&[rect(0, 0, 835, 500)]), ["main"]);
        assert!(covered(&[rect(600, 32, 1300, 900)]).is_empty());
        assert_eq!(covered(&[rect(600, 31, 1300, 900)]), ["main"]);
    }

    #[test]
    fn the_strip_follows_display_scale_and_bloom_scale() {
        let plain = Strip::new(&footprint("dock", ABOVE, 1.0), 1.0);
        assert_eq!((plain.top, plain.bottom), (1024, 1080));
        let larger = Strip::new(&footprint("dock", ABOVE, 1.0), 1.1);
        assert_eq!((larger.top, larger.bottom), (1019, 1080));
        let notch = Strip::new(&footprint("main", BELOW, 1.5), 1.2);
        assert_eq!((notch.top, notch.bottom), (1080, 1080 + 64));
        // The gap the old 56px limit left at a Bloom scale of 1.1.
        let window = rect(0, 100, 1920, 1025);
        assert!(!plain.covered_by(&window));
        assert!(larger.covered_by(&window));
    }

    #[test]
    fn a_surface_being_measured_keeps_its_answer_and_a_closed_one_is_dropped() {
        let previous: Answers = [("main".into(), true), ("dock-display-3".into(), true)].into();
        let answers = answer(
            vec![("main".into(), None), ("dock".into(), None)],
            &previous,
            1.0,
            |_| panic!("no strip to check"),
        );
        assert_eq!(
            answers,
            [("main".into(), true), ("dock".into(), false)].into()
        );
    }

    /// `cargo test look_over_real_windows -- --ignored --nocapture`
    #[test]
    #[ignore = "reads the windows of the desktop it runs on"]
    fn look_over_real_windows() {
        let mut seen = 0;
        let started = std::time::Instant::now();
        for _ in 0..50 {
            seen = 0;
            crate::services::each_app_window(&mut |_| {
                seen += 1;
                true
            });
        }
        println!("{seen} windows, {:?} per look", started.elapsed() / 50);
    }
}
