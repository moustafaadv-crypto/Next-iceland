//! Windows' own blur in any outline, behind every Bloom window.
//!
//! A composition tree sits in the window, below the webview, and holds one host
//! backdrop brush clipped to the outline the webview draws. The webview keeps
//! its own tint, edges and shadows on top. Acrylic, which Settings and the
//! Launcher had, fills a whole window, caps its corners at 8px and turns solid
//! without focus.
use std::cell::RefCell;
use std::collections::HashMap;
use std::mem::ManuallyDrop;

use windows::core::{implement, w, Interface, Result};
use windows::Graphics::{IGeometrySource2D, IGeometrySource2D_Impl};
use windows::System::{DispatcherQueue, DispatcherQueueController};
use windows::Win32::Foundation::{ERROR_SUCCESS, E_NOTIMPL, HWND, RECT};
use windows::Win32::Graphics::Direct2D::Common::{
    D2D1_BEZIER_SEGMENT, D2D1_FIGURE_BEGIN_FILLED, D2D1_FIGURE_END_CLOSED, D2D1_FILL_MODE_WINDING,
    D2D_SIZE_F,
};
use windows::Win32::Graphics::Direct2D::{
    D2D1CreateFactory, ID2D1Factory, ID2D1Geometry, D2D1_ARC_SEGMENT, D2D1_ARC_SIZE_SMALL,
    D2D1_COMBINE_MODE_INTERSECT, D2D1_FACTORY_TYPE_SINGLE_THREADED, D2D1_SWEEP_DIRECTION_CLOCKWISE,
    D2D1_SWEEP_DIRECTION_COUNTER_CLOCKWISE,
};
use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_USE_HOSTBACKDROPBRUSH};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows::Win32::System::WinRT::Composition::ICompositorDesktopInterop;
use windows::Win32::System::WinRT::Graphics::Direct2D::{
    IGeometrySource2DInterop, IGeometrySource2DInterop_Impl,
};
use windows::Win32::System::WinRT::{
    CreateDispatcherQueueController, DispatcherQueueOptions, DQTAT_COM_NONE, DQTYPE_THREAD_CURRENT,
};
use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, IsWindow};
use windows::UI::Color;
use windows::UI::Composition::Desktop::DesktopWindowTarget;
use windows::UI::Composition::{
    CompositionColorBrush, CompositionPath, CompositionPathGeometry, Compositor, SpriteVisual,
};
use windows_numerics::{Vector2, Vector3};

/// One step of an outline, in the window's CSS pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Step {
    Move(f32, f32),
    Line(f32, f32),
    Curve([f32; 6]),
    Arc {
        radii: (f32, f32),
        clockwise: bool,
        x: f32,
        y: f32,
    },
    Close,
}

/// Reads the outlines Bloom draws: absolute M, L, C, A (small, unturned) and Z.
/// Anything else is refused rather than guessed.
fn parse(path: &str) -> Option<Vec<Step>> {
    let spaced: String = path
        .chars()
        .flat_map(|c| match c {
            'M' | 'L' | 'C' | 'A' | 'Z' => vec![' ', c, ' '],
            ',' => vec![' '],
            c => vec![c],
        })
        .collect();
    let mut words = spaced.split_ascii_whitespace();
    let mut steps = Vec::new();
    while let Some(word) = words.next() {
        let mut number = || words.next()?.parse::<f32>().ok().filter(|n| n.is_finite());
        steps.push(match word {
            "M" => Step::Move(number()?, number()?),
            "L" => Step::Line(number()?, number()?),
            "C" => Step::Curve([
                number()?,
                number()?,
                number()?,
                number()?,
                number()?,
                number()?,
            ]),
            "A" => {
                let (rx, ry) = (number()?, number()?);
                let (turn, large, sweep) = (number()?, number()?, number()?);
                if rx < 0.0 || ry < 0.0 || turn != 0.0 || large != 0.0 {
                    return None;
                }
                Step::Arc {
                    radii: (rx, ry),
                    clockwise: sweep != 0.0,
                    x: number()?,
                    y: number()?,
                }
            }
            "Z" => Step::Close,
            _ => return None,
        });
    }
    let starts = steps.iter().filter(|s| matches!(s, Step::Move(..))).count();
    let ends = steps.iter().filter(|s| matches!(s, Step::Close)).count();
    let whole = steps.is_empty()
        || (matches!(steps[0], Step::Move(..)) && steps.last() == Some(&Step::Close));
    (whole && starts == ends && steps.len() <= 512).then_some(steps)
}

#[implement(IGeometrySource2D, IGeometrySource2DInterop)]
struct Outline(ID2D1Geometry);
impl IGeometrySource2D_Impl for Outline_Impl {}
impl IGeometrySource2DInterop_Impl for Outline_Impl {
    fn GetGeometry(&self) -> Result<ID2D1Geometry> {
        Ok(self.0.clone())
    }
    fn TryGetGeometryUsingFactory(
        &self,
        _: windows::core::Ref<'_, ID2D1Factory>,
    ) -> Result<ID2D1Geometry> {
        Err(E_NOTIMPL.into())
    }
}

fn outline(factory: &ID2D1Factory, steps: &[Step]) -> Result<ID2D1Geometry> {
    let at = |x, y| Vector2 { X: x, Y: y };
    unsafe {
        let geometry = factory.CreatePathGeometry()?;
        let sink = geometry.Open()?;
        sink.SetFillMode(D2D1_FILL_MODE_WINDING);
        for step in steps {
            match *step {
                Step::Move(x, y) => sink.BeginFigure(at(x, y), D2D1_FIGURE_BEGIN_FILLED),
                Step::Line(x, y) => sink.AddLine(at(x, y)),
                Step::Curve([a, b, c, d, e, f]) => sink.AddBezier(&D2D1_BEZIER_SEGMENT {
                    point1: at(a, b),
                    point2: at(c, d),
                    point3: at(e, f),
                }),
                Step::Arc {
                    radii: (width, height),
                    clockwise,
                    x,
                    y,
                } => sink.AddArc(&D2D1_ARC_SEGMENT {
                    point: at(x, y),
                    size: D2D_SIZE_F { width, height },
                    rotationAngle: 0.0,
                    sweepDirection: if clockwise {
                        D2D1_SWEEP_DIRECTION_CLOCKWISE
                    } else {
                        D2D1_SWEEP_DIRECTION_COUNTER_CLOCKWISE
                    },
                    arcSize: D2D1_ARC_SIZE_SMALL,
                }),
                Step::Close => sink.EndFigure(D2D1_FIGURE_END_CLOSED),
            }
        }
        sink.Close()?;
        geometry.cast()
    }
}

/// What two outlines share.
fn shared_part(
    factory: &ID2D1Factory,
    a: &ID2D1Geometry,
    b: &ID2D1Geometry,
) -> Result<ID2D1Geometry> {
    unsafe {
        let geometry = factory.CreatePathGeometry()?;
        let sink = geometry.Open()?;
        a.CombineWithGeometry(b, D2D1_COMBINE_MODE_INTERSECT, None, 0.1, &sink)?;
        sink.Close()?;
        geometry.cast()
    }
}

struct Shared {
    /// Composition needs a dispatcher queue on its thread for its lifetime.
    _queue: Option<DispatcherQueueController>,
    compositor: Compositor,
    factory: ID2D1Factory,
}
/// Acrylic evens out what it blurs, so that text stays readable over any page.
/// These bring the plain blur near it, measured beside the Acrylic that Settings had (2027-01-02).
const DARK_VEIL: Color = Color {
    A: 120,
    R: 40,
    G: 40,
    B: 40,
};
const LIGHT_VEIL: Color = Color {
    A: 125,
    R: 212,
    G: 212,
    B: 212,
};
struct Glass {
    _target: DesktopWindowTarget,
    visual: SpriteVisual,
    veil: CompositionColorBrush,
    shape: CompositionPathGeometry,
    last: Option<ID2D1Geometry>,
}
#[derive(Default)]
struct State {
    shared: Option<Shared>,
    windows: HashMap<isize, Glass>,
}
// Composition objects belong to the UI thread, where synchronous commands run.
// Never dropped: they must not be released while the process is being torn down.
thread_local!(static STATE: ManuallyDrop<RefCell<State>> = ManuallyDrop::default());

/// Keeps the blur inside `path`, in the calling window's CSS pixels; an empty
/// path removes it. False where Windows cannot do it or transparency is off.
#[tauri::command]
pub fn set_glass(window: tauri::WebviewWindow, path: String, dark: bool) -> bool {
    let (Ok(hwnd), Ok(scale)) = (window.hwnd(), window.scale_factor()) else {
        return false;
    };
    let key = hwnd.0 as isize;
    if !STATE.with(|state| state.borrow().windows.contains_key(&key)) {
        // Settings and the Launcher are destroyed when they close, and Windows
        // may give their handle to a later window.
        window.on_window_event(move |event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                forget(key);
            }
        });
    }
    apply(hwnd, &path, scale as f32, dark)
}

fn forget(key: isize) {
    STATE.with(|state| {
        if let Ok(mut state) = state.try_borrow_mut() {
            state.windows.remove(&key);
        }
    });
}

/// Transparency effects in Windows settings. On unless switched off.
fn transparency_on() -> bool {
    let mut value = 1u32;
    let mut size = std::mem::size_of::<u32>() as u32;
    let read = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("EnableTransparency"),
            RRF_RT_REG_DWORD,
            None,
            Some((&mut value as *mut u32).cast()),
            Some(&mut size),
        )
    };
    read != ERROR_SUCCESS || value != 0
}

impl Shared {
    fn new() -> Result<Self> {
        let queue = if DispatcherQueue::GetForCurrentThread().is_ok() {
            None
        } else {
            Some(unsafe {
                CreateDispatcherQueueController(DispatcherQueueOptions {
                    dwSize: std::mem::size_of::<DispatcherQueueOptions>() as u32,
                    threadType: DQTYPE_THREAD_CURRENT,
                    apartmentType: DQTAT_COM_NONE,
                })?
            })
        };
        Ok(Self {
            _queue: queue,
            compositor: Compositor::new()?,
            factory: unsafe { D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)? },
        })
    }
}

impl Glass {
    fn new(shared: &Shared, hwnd: HWND) -> Result<Self> {
        let on = 1i32;
        unsafe {
            DwmSetWindowAttribute(hwnd, DWMWA_USE_HOSTBACKDROPBRUSH, (&raw const on).cast(), 4)?;
            // `false`: below the window's children, so below the webview.
            let target = shared
                .compositor
                .cast::<ICompositorDesktopInterop>()?
                .CreateDesktopWindowTarget(hwnd, false)?;
            let visual = shared.compositor.CreateSpriteVisual()?;
            visual.SetBrush(&shared.compositor.CreateHostBackdropBrush()?)?;
            visual.SetIsVisible(false)?;
            let veil = shared.compositor.CreateColorBrush()?;
            let cover = shared.compositor.CreateSpriteVisual()?;
            cover.SetRelativeSizeAdjustment(Vector2 { X: 1.0, Y: 1.0 })?;
            cover.SetBrush(&veil)?;
            visual.Children()?.InsertAtTop(&cover)?;
            let shape = shared.compositor.CreatePathGeometry()?;
            visual.SetClip(&shared.compositor.CreateGeometricClipWithGeometry(&shape)?)?;
            target.SetRoot(&visual)?;
            Ok(Self {
                _target: target,
                visual,
                veil,
                shape,
                last: None,
            })
        }
    }

    /// The blur reaches the screen one frame before or with the webview's own
    /// drawing of the same outline. What the last two outlines share is inside
    /// either, so it never shows as a bright rim beside a moving surface.
    fn show(
        &mut self,
        shared: &Shared,
        hwnd: HWND,
        steps: &[Step],
        scale: f32,
        dark: bool,
    ) -> Result<()> {
        let now = (!steps.is_empty())
            .then(|| outline(&shared.factory, steps))
            .transpose()?;
        let last = std::mem::replace(&mut self.last, now.clone());
        let (Some(now), Some(last)) = (now, last) else {
            return self.visual.SetIsVisible(false);
        };
        let source: IGeometrySource2D = Outline(shared_part(&shared.factory, &now, &last)?).into();
        let mut client = RECT::default();
        unsafe { GetClientRect(hwnd, &mut client)? };
        self.veil
            .SetColor(if dark { DARK_VEIL } else { LIGHT_VEIL })?;
        self.shape.SetPath(&CompositionPath::Create(&source)?)?;
        self.visual.SetScale(Vector3 {
            X: scale,
            Y: scale,
            Z: 1.0,
        })?;
        self.visual.SetSize(Vector2 {
            X: client.right as f32 / scale,
            Y: client.bottom as f32 / scale,
        })?;
        self.visual.SetIsVisible(true)
    }
}

/// Blurs what is behind `hwnd` inside `path`; an empty path removes it. Must
/// run on the window's own thread. Returns whether the blur is there.
pub fn apply(hwnd: HWND, path: &str, scale: f32, dark: bool) -> bool {
    let Some(steps) = parse(path).filter(|_| scale > 0.0) else {
        return false;
    };
    STATE.with(|state| {
        let Ok(mut state) = state.try_borrow_mut() else {
            return false;
        };
        let state = &mut *state;
        let mut draw = || -> Result<()> {
            if state.shared.is_none() {
                if !transparency_on() {
                    return Err(E_NOTIMPL.into());
                }
                state.shared = Some(Shared::new()?);
            }
            let shared = state.shared.as_ref().unwrap();
            let key = hwnd.0 as isize;
            if !state.windows.contains_key(&key) {
                // Displays come and go, and their windows with them.
                state
                    .windows
                    .retain(|&other, _| unsafe { IsWindow(Some(HWND(other as *mut _))).as_bool() });
                state.windows.insert(key, Glass::new(shared, hwnd)?);
            }
            match state.windows.get_mut(&key) {
                Some(glass) => glass.show(shared, hwnd, &steps, scale, dark),
                None => Ok(()),
            }
        };
        match draw() {
            Ok(()) => true,
            Err(error) => {
                eprintln!("[Bloom] Glass unavailable: {error}");
                false
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_outlines_bloom_draws() {
        let steps = parse("M1 2L3,4C1 2 3 4 5 -6A18 9 0 0 1 20.5 30Z").unwrap();
        assert_eq!(
            steps,
            vec![
                Step::Move(1.0, 2.0),
                Step::Line(3.0, 4.0),
                Step::Curve([1.0, 2.0, 3.0, 4.0, 5.0, -6.0]),
                Step::Arc {
                    radii: (18.0, 9.0),
                    clockwise: true,
                    x: 20.5,
                    y: 30.0
                },
                Step::Close,
            ]
        );
        assert_eq!(parse(""), Some(vec![]));
    }

    #[test]
    fn refuses_anything_else() {
        for path in [
            "L1 2Z",
            "M1 2L3 4",
            "M1 2",
            "M1Z",
            "M1 2L3 NaNZ",
            "M1 2Q1 2 3 4Z",
            "M1 2A5 5 0 1 1 3 4Z",
            "M1 2A-5 5 0 0 1 3 4Z",
            "M1 2m3 4Z",
        ] {
            assert_eq!(parse(path), None, "{path}");
        }
        let long = format!("M0 0{}Z", "L1 1".repeat(600));
        assert_eq!(parse(&long), None);
    }

    #[test]
    fn a_moving_outline_stays_inside_both_of_its_frames() {
        unsafe {
            let factory: ID2D1Factory =
                D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None).unwrap();
            let shape = |path| outline(&factory, &parse(path).unwrap()).unwrap();
            // Two overlapping parts, as a pill and its flares are.
            let wide = shape("M0 0L100 0L100 20L0 20ZM90 0L110 0L110 20L90 20Z");
            let tall = shape("M0 0L50 0L50 80L0 80Z");
            let shared = shared_part(&factory, &wide, &tall).unwrap();
            assert!((shared.ComputeArea(None, 0.1).unwrap() - 1000.0).abs() < 1.0);
            let same = shared_part(&factory, &wide, &wide).unwrap();
            assert!((same.ComputeArea(None, 0.1).unwrap() - 2200.0).abs() < 1.0);
        }
    }
}
