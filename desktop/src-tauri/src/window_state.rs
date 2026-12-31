//! The main window opens where it was, as large as it was, and maximized if
//! it was (issue 141).
//!
//! The size and place kept are always those of the window as a normal one.
//! While it is maximized, in full screen or minimized they stay as they were,
//! so a window that opens maximized still has a size to go back to. Full
//! screen and minimized are not brought back: an app that starts minimized
//! looks like one that did not start.
//!
//! On Wayland a program is not told where its window is and cannot choose it.
//! There only the size and whether it was maximized come back.
//!
//! The window is made hidden (`visible` in `tauri.conf.json`) and shown here,
//! once it has its size, so it is never seen jumping to it.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{LogicalSize, WebviewWindow, Window};
#[cfg(not(target_os = "linux"))]
use tauri::{LogicalPosition, PhysicalPosition};

/// The sizes in `tauri.conf.json`: a window that was never moved, and the
/// smallest there is.
const DEFAULT_SIZE: (u32, u32) = (1200, 800);
const MIN_SIZE: (u32, u32) = (640, 500);
/// How much of the window has to be on a screen, so that it can be taken hold of.
const REACHABLE: (u32, u32) = (160, 60);
/// A window being dragged or resized is written down once it has been still for this long.
const SETTLED: Duration = Duration::from_millis(500);
/// macOS places its screens and windows in points. The pixels it is asked for
/// there are those points times the scale of the one screen in question, so
/// between a sharp screen and a plain one they say nothing: a window at 2000
/// on the first would be put at 2000 on the second.
const IN_POINTS: bool = cfg!(target_os = "macos");

/// What is kept in `window-state.json`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
struct Kept {
    /// Without the screen's scale, so that the window is as large on another screen.
    width: u32,
    height: u32,
    /// The top left corner in the screen's own pixels, or in points on macOS, where it is known.
    #[serde(default)]
    position: Option<(i32, i32)>,
    #[serde(default)]
    maximized: bool,
}

/// A screen, in its own pixels, or in points with a scale of 1.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Screen {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
}

impl Screen {
    fn new(place: (i32, i32), size: (u32, u32), scale: f64, in_points: bool) -> Self {
        let scale = if scale > 0.0 { scale } else { 1.0 };
        if !in_points {
            return Self { x: place.0, y: place.1, width: size.0, height: size.1, scale };
        }
        let points = |pixels: f64| (pixels / scale).round();
        Self {
            x: points(place.0.into()) as i32,
            y: points(place.1.into()) as i32,
            width: points(size.0.into()) as u32,
            height: points(size.1.into()) as u32,
            scale: 1.0,
        }
    }
}

/// The window as it is now.
struct Now {
    size: (u32, u32),
    position: Option<(i32, i32)>,
    maximized: bool,
    /// In full screen or minimized: says nothing about the window as a normal one.
    away: bool,
}

/// What to keep, given what was kept and how the window is now.
fn keep(before: Option<Kept>, now: &Now) -> Option<Kept> {
    if now.away {
        return before;
    }
    if now.maximized {
        let normal = before.unwrap_or(Kept { width: DEFAULT_SIZE.0, height: DEFAULT_SIZE.1, position: None, maximized: true });
        return Some(Kept { maximized: true, ..normal });
    }
    if now.size.0 == 0 || now.size.1 == 0 {
        return before;
    }
    Some(Kept { width: now.size.0, height: now.size.1, position: now.position, maximized: false })
}

/// How far two stretches overlap.
fn overlap(a: i64, a_len: i64, b: i64, b_len: i64) -> i64 {
    ((a + a_len).min(b + b_len) - a.max(b)).max(0)
}

/// The kept size and place, made to fit the screens there are now: a screen
/// may have been unplugged since, or be a smaller one. A window that is on
/// none of them is given no place, and the system chooses one.
fn fit(kept: Kept, screens: &[Screen]) -> Kept {
    let pixels = |points: u32, scale: f64| (f64::from(points) * scale).round() as i64;
    let on = kept.position.and_then(|(x, y)| {
        screens
            .iter()
            .map(|s| {
                let shared = overlap(x.into(), pixels(kept.width, s.scale), s.x.into(), s.width.into())
                    * overlap(y.into(), pixels(kept.height, s.scale), s.y.into(), s.height.into());
                (shared, s)
            })
            .filter(|(shared, _)| *shared > 0)
            .max_by_key(|(shared, _)| *shared)
            .map(|(_, s)| (x, y, s))
    });
    let mut fitted = Kept {
        width: kept.width.max(MIN_SIZE.0),
        height: kept.height.max(MIN_SIZE.1),
        position: None,
        ..kept
    };
    if let Some(screen) = on.map(|(_, _, s)| s).or(screens.first()) {
        let points = |pixels: u32| (f64::from(pixels) / screen.scale).round() as u32;
        fitted.width = fitted.width.min(points(screen.width).max(MIN_SIZE.0));
        fitted.height = fitted.height.min(points(screen.height).max(MIN_SIZE.1));
    }
    if let Some((x, y, s)) = on {
        let (left, top) = (i64::from(s.x), i64::from(s.y));
        let (right, bottom) = (left + i64::from(s.width), top + i64::from(s.height));
        let width = pixels(fitted.width, s.scale);
        let (reach_x, reach_y) = (pixels(REACHABLE.0, s.scale), pixels(REACHABLE.1, s.scale));
        // The title bar is at the top, so the top edge is never above the screen.
        let x = i64::from(x).max(left + reach_x - width).min(right - reach_x);
        let y = i64::from(y).max(top).min((bottom - reach_y).max(top));
        fitted.position = Some((x as i32, y as i32));
    }
    fitted
}

/// What is in the file now, so that it is written only when that changes.
static KEPT: Mutex<Option<Kept>> = Mutex::new(None);
/// Whether a window has a place a program can ask for and choose.
static HAS_PLACE: AtomicBool = AtomicBool::new(true);
/// Counts the window's moves and changes of size.
static CHANGES: AtomicU64 = AtomicU64::new(0);
/// Whether a thread is waiting for them to stop.
static WAITING: AtomicBool = AtomicBool::new(false);

fn file() -> std::path::PathBuf {
    crate::paths::ensure_user_data_dir().join("window-state.json")
}

fn read_file() -> Option<Kept> {
    serde_json::from_str(&std::fs::read_to_string(file()).ok()?).ok()
}

/// Gives the main window the size and place it had, and shows it. Called
/// once, on the main thread, before anything else shows it.
///
/// On Linux this has to come before the menu is made. The menu is hidden
/// there, and showing the window the way Tauri does shows all that is in it.
/// On Windows it has to come after, since the menu bar takes from the
/// window's inner size.
pub fn open(window: &WebviewWindow) {
    #[cfg(target_os = "linux")]
    HAS_PLACE.store(places_windows(), Ordering::Relaxed);
    let kept = read_file();
    if let Ok(mut last) = KEPT.lock() {
        *last = kept;
    }
    let screens: Vec<Screen> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| Screen::new((*m.position()).into(), (*m.size()).into(), m.scale_factor(), IN_POINTS))
        .collect();
    let wanted = kept.map(|k| {
        let mut wanted = fit(k, &screens);
        if !HAS_PLACE.load(Ordering::Relaxed) {
            wanted.position = None;
        }
        wanted
    });
    show(window, wanted);
}

/// Whether this desktop lets a program place its own window: X11 does, Wayland does not.
#[cfg(target_os = "linux")]
fn places_windows() -> bool {
    use gtk::prelude::*;
    gtk::gdk::Display::default().is_some_and(|display| display.backend().is_x11())
}

#[cfg(target_os = "linux")]
fn show(window: &WebviewWindow, wanted: Option<Kept>) {
    use gtk::prelude::*;
    let Ok(gtk_window) = window.gtk_window() else {
        let _ = window.show();
        return;
    };
    if let Some(wanted) = wanted {
        gtk_window.resize(wanted.width as i32, wanted.height as i32);
        if let Some((x, y)) = wanted.position {
            // GTK counts in points, and has one scale for the whole desktop.
            let scale = gtk_window.scale_factor().max(1);
            gtk_window.move_(x / scale, y / scale);
        }
        if wanted.maximized {
            gtk_window.maximize();
        }
    }
    gtk_window.show_all();
}

#[cfg(not(target_os = "linux"))]
fn show(window: &WebviewWindow, wanted: Option<Kept>) {
    if let Some(wanted) = wanted {
        // The place first: on a screen with another scale the size changes with it.
        if let Some((x, y)) = wanted.position {
            let _ = if IN_POINTS {
                window.set_position(LogicalPosition::new(x, y))
            } else {
                window.set_position(PhysicalPosition::new(x, y))
            };
        }
        let _ = window.set_size(LogicalSize::new(wanted.width, wanted.height));
        if wanted.maximized {
            let _ = window.maximize();
        }
    }
    let _ = window.show();
    let _ = window.set_focus();
}

/// Where the window was when it was hidden. A desktop may place it anew when it is back.
#[cfg(target_os = "linux")]
static HIDDEN_AT: Mutex<Option<(i32, i32)>> = Mutex::new(None);

/// Take the window off the screen, for the tray (issue 189).
pub fn put_away(window: &WebviewWindow) {
    #[cfg(target_os = "linux")]
    if let (Ok(gtk_window), Ok(mut place)) = (window.gtk_window(), HIDDEN_AT.lock()) {
        use gtk::prelude::*;
        *place = (!gtk_window.is_maximized()).then(|| gtk_window.position());
    }
    let _ = window.hide();
}

/// Show a window that is hidden. Tauri's own `show` also shows the menu bar
/// the app keeps hidden on Linux, and only once the event loop comes to it.
#[cfg(target_os = "linux")]
pub fn bring_back(window: &WebviewWindow) {
    use gtk::prelude::*;
    let on_main = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(gtk_window) = on_main.gtk_window() else {
            let _ = on_main.show();
            return;
        };
        gtk_window.show();
        if let Some((x, y)) = HIDDEN_AT.lock().ok().and_then(|mut place| place.take()) {
            gtk_window.move_(x, y);
        }
    });
}

#[cfg(not(target_os = "linux"))]
pub fn bring_back(window: &WebviewWindow) {
    let _ = window.show();
}

fn now(window: &Window) -> Option<Now> {
    let scale = window.scale_factor().ok().filter(|scale| *scale > 0.0)?;
    let size: LogicalSize<f64> = window.inner_size().ok()?.to_logical(scale);
    let position = HAS_PLACE
        .load(Ordering::Relaxed)
        .then(|| window.outer_position().ok())
        .flatten()
        .map(|place| if IN_POINTS { place.to_logical::<i32>(scale).into() } else { place.into() });
    Some(Now {
        size: (size.width.round() as u32, size.height.round() as u32),
        position,
        maximized: window.is_maximized().unwrap_or(false),
        away: window.is_fullscreen().unwrap_or(false) || window.is_minimized().unwrap_or(false),
    })
}

/// Writes down how the main window is now. Called as it closes, and once it
/// has settled after a change: an update restarts the app without closing it.
pub fn save(window: &Window) {
    // Asked for before the lock is taken: away from the main thread the
    // answer comes from there, and it may be waiting for the lock.
    let Some(now) = now(window) else { return };
    let Ok(mut last) = KEPT.lock() else { return };
    let next = keep(*last, &now);
    if next == *last {
        return;
    }
    *last = next;
    if let Some(text) = next.and_then(|kept| serde_json::to_string(&kept).ok()) {
        if let Err(e) = std::fs::write(file(), text) {
            log::warn!("the window's size and place were not kept: {e}");
        }
    }
}

/// The main window moved or changed size. While it is being dragged this is
/// called many times a second; it is written down once that has stopped.
pub fn changed(window: &Window) {
    CHANGES.fetch_add(1, Ordering::Relaxed);
    if WAITING.swap(true, Ordering::AcqRel) {
        return;
    }
    let window = window.clone();
    let started = std::thread::Builder::new().name("window-state".into()).spawn(move || {
        loop {
            let seen = CHANGES.load(Ordering::Relaxed);
            std::thread::sleep(SETTLED);
            if CHANGES.load(Ordering::Relaxed) == seen {
                break;
            }
        }
        WAITING.store(false, Ordering::Release);
        save(&window);
    });
    if started.is_err() {
        WAITING.store(false, Ordering::Release);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAPTOP: Screen = Screen { x: 0, y: 0, width: 1920, height: 1080, scale: 1.0 };
    const BESIDE: Screen = Screen { x: 1920, y: 0, width: 2560, height: 1440, scale: 1.0 };

    fn kept(width: u32, height: u32, position: Option<(i32, i32)>) -> Kept {
        Kept { width, height, position, maximized: false }
    }

    fn normal(size: (u32, u32), position: Option<(i32, i32)>) -> Now {
        Now { size, position, maximized: false, away: false }
    }

    #[test]
    fn the_sizes_are_the_ones_the_window_is_made_with() {
        for file in [include_str!("../tauri.conf.json"), include_str!("../tauri.windows.conf.json")] {
            let config: serde_json::Value = serde_json::from_str(file).unwrap();
            let main = &config["app"]["windows"][0];
            assert_eq!((main["width"].as_u64(), main["height"].as_u64()), (Some(DEFAULT_SIZE.0.into()), Some(DEFAULT_SIZE.1.into())));
            assert_eq!((main["minWidth"].as_u64(), main["minHeight"].as_u64()), (Some(MIN_SIZE.0.into()), Some(MIN_SIZE.1.into())));
            assert_eq!(main["visible"], false, "it is shown by `open`, once it has its size");
        }
    }

    #[test]
    fn a_normal_window_is_kept_as_it_is() {
        let was = keep(None, &normal((900, 700), Some((40, 300))));
        assert_eq!(was, Some(kept(900, 700, Some((40, 300)))));
        assert_eq!(fit(was.unwrap(), &[LAPTOP]), was.unwrap(), "and comes back exactly so");
    }

    #[test]
    fn a_maximized_window_keeps_the_size_it_goes_back_to() {
        let was = kept(900, 700, Some((40, 300)));
        let maximized = Now { size: (1920, 1080), position: Some((0, 0)), maximized: true, away: false };
        assert_eq!(keep(Some(was), &maximized), Some(Kept { maximized: true, ..was }));
        assert_eq!(
            keep(None, &maximized),
            Some(Kept { width: 1200, height: 800, position: None, maximized: true }),
            "one maximized from the start goes back to the usual size"
        );
        assert_eq!(keep(Some(Kept { maximized: true, ..was }), &normal((900, 700), Some((40, 300)))), Some(was));
    }

    #[test]
    fn full_screen_and_minimized_change_nothing() {
        let was = Some(Kept { maximized: true, ..kept(900, 700, Some((40, 300))) });
        // Windows puts a minimized window here.
        let away = Now { size: (160, 28), position: Some((-32000, -32000)), maximized: false, away: true };
        assert_eq!(keep(was, &away), was);
        assert_eq!(keep(None, &away), None);
        assert_eq!(keep(was, &normal((0, 0), Some((0, 0)))), was, "nor does a window with no size");
    }

    #[test]
    fn a_window_on_a_screen_that_is_gone_is_placed_by_the_system() {
        let beside = kept(1000, 800, Some((2400, 200)));
        assert_eq!(fit(beside, &[LAPTOP, BESIDE]), beside);
        assert_eq!(fit(beside, &[LAPTOP]), Kept { position: None, ..beside });
        assert_eq!(fit(beside, &[]), Kept { position: None, ..beside });
    }

    #[test]
    fn a_window_is_never_larger_than_its_screen_or_smaller_than_it_may_be() {
        let large = kept(2500, 1400, Some((1930, 10)));
        assert_eq!(fit(large, &[LAPTOP, BESIDE]), large);
        assert_eq!((fit(large, &[LAPTOP]).width, fit(large, &[LAPTOP]).height), (1920, 1080));
        assert_eq!((fit(kept(10, 10, None), &[LAPTOP]).width, fit(kept(10, 10, None), &[LAPTOP]).height), MIN_SIZE);
        let small = Screen { width: 600, height: 400, ..LAPTOP };
        assert_eq!((fit(large, &[small]).width, fit(large, &[small]).height), MIN_SIZE);
        // At twice the scale a screen holds half as many points.
        let sharp = Screen { width: 2560, height: 1600, scale: 2.0, ..LAPTOP };
        assert_eq!((fit(large, &[sharp]).width, fit(large, &[sharp]).height), (1280, 800));
    }

    #[test]
    fn a_window_can_always_be_taken_hold_of() {
        let at = |x, y| fit(kept(1000, 800, Some((x, y))), &[LAPTOP]).position;
        assert_eq!(at(300, 1000), Some((300, 1000)), "mostly below the screen is fine");
        assert_eq!(at(300, 1079), Some((300, 1020)), "but not its title bar");
        assert_eq!(at(1915, 100), Some((1760, 100)));
        assert_eq!(at(-990, 100), Some((-840, 100)));
        assert_eq!(at(300, -50), Some((300, 0)), "the title bar is not above the screen");
        assert_eq!(at(-8, 0), Some((-8, 0)), "Windows counts an unseen border");
    }

    /// As tao gives them on macOS, with a plain screen as the main one and a
    /// laptop's at twice the scale to its right, which starts at 1920 points.
    #[test]
    fn on_macos_places_are_in_points() {
        let screens = [
            Screen::new((0, 0), (1920, 1080), 1.0, true),
            Screen::new((3840, 0), (2880, 1800), 2.0, true),
        ];
        assert_eq!(screens[1], Screen { x: 1920, y: 0, width: 1440, height: 900, scale: 1.0 });
        let on_the_laptop = kept(900, 700, Some((2000, 100)));
        assert_eq!(fit(on_the_laptop, &screens), on_the_laptop);
        assert_eq!(fit(on_the_laptop, &screens[..1]).position, None);
        assert_eq!(fit(kept(3000, 2000, Some((2000, 100))), &screens).width, 1440);
        // Elsewhere a screen's own pixels are kept.
        assert_eq!(Screen::new((3840, 0), (2880, 1800), 2.0, false), Screen { x: 3840, y: 0, width: 2880, height: 1800, scale: 2.0 });
    }

    #[test]
    fn a_file_that_cannot_be_read_is_no_state() {
        assert!(serde_json::from_str::<Kept>("{\"width\":-5}").is_err());
        assert!(serde_json::from_str::<Kept>("").is_err());
        let least: Kept = serde_json::from_str("{\"width\":900,\"height\":700}").unwrap();
        assert_eq!(least, kept(900, 700, None));
    }
}
