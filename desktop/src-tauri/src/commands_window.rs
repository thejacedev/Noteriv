use tauri::{Manager, WebviewWindow};

fn main_win(app: &tauri::AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

#[tauri::command]
pub async fn window_minimize(app: tauri::AppHandle) {
    if let Some(w) = main_win(&app) {
        let _ = w.minimize();
    }
}

#[tauri::command]
pub async fn window_maximize(app: tauri::AppHandle) -> bool {
    if let Some(w) = main_win(&app) {
        let max = w.is_maximized().unwrap_or(false);
        if max {
            let _ = w.unmaximize();
        } else {
            let _ = w.maximize();
        }
        return w.is_maximized().unwrap_or(false);
    }
    false
}

/// Closes the window that asks: the main one from its title bar, a pop-out
/// from Vim's `:q` in it (issue 146).
#[tauri::command]
pub async fn window_close(window: tauri::WebviewWindow) {
    let _ = window.close();
}

/// Zoom the calling window's page to `percent` (issue 78): all of it, as a
/// browser zooms a page. Kept between 50% and 300%.
#[tauri::command]
pub fn window_set_zoom(window: tauri::WebviewWindow, percent: u32) -> Result<(), String> {
    window
        .set_zoom(f64::from(percent.clamp(50, 300)) / 100.0)
        .map_err(|e| e.to_string())
}

// ============================================================
// Full screen (issue 101)
// ============================================================

/// A second toggle this soon after the last one is the same key press.
const FULLSCREEN_REPEAT: std::time::Duration = std::time::Duration::from_millis(400);

/// When a window last went in or out of full screen, by window label.
static FULLSCREEN_TOGGLED: std::sync::Mutex<Option<(String, std::time::Instant)>> = std::sync::Mutex::new(None);

/// Whether a toggle of `label` at `now` is a new one, not the other owner of
/// F11 hearing the press `last` came from.
fn is_new_fullscreen_toggle(last: Option<&(String, std::time::Instant)>, label: &str, now: std::time::Instant) -> bool {
    match last {
        Some((l, at)) if l == label => now.saturating_duration_since(*at) >= FULLSCREEN_REPEAT,
        _ => true,
    }
}

/// Puts the window in or out of full screen the way the window manager does
/// it. F11 used to run the page's own fullscreen call, and the WebKitGTK
/// that the AppImage carries (2.50) never asked the window manager and
/// aborted the app ten seconds later (issue 101). F11 has two owners, the
/// menu's accelerator where the menu is in use and the page's shortcut, so a
/// second toggle within FULLSCREEN_REPEAT is dropped: one press never toggles
/// twice. Returns whether the window is now in full screen.
pub fn toggle_fullscreen(window: &WebviewWindow) -> bool {
    let full = window.is_fullscreen().unwrap_or(false);
    if let Ok(mut last) = FULLSCREEN_TOGGLED.lock() {
        let now = std::time::Instant::now();
        if !is_new_fullscreen_toggle(last.as_ref(), window.label(), now) {
            return full;
        }
        *last = Some((window.label().to_string(), now));
    }
    match window.set_fullscreen(!full) {
        Ok(()) => !full,
        Err(_) => full,
    }
}

/// F11 and the command palette's Toggle Fullscreen, for the calling window.
#[tauri::command]
pub fn window_toggle_fullscreen(window: tauri::WebviewWindow) -> bool {
    toggle_fullscreen(&window)
}

// ============================================================
// Closing a window whose page has unsaved work
// ============================================================

/// Windows whose page decides when they close (issue 79), and the ones it
/// has said may close now. A window that never asked closes as before, so a
/// page that fails to load cannot keep its window open.
#[derive(Default)]
pub struct CloseGuards {
    guarded: std::collections::BTreeSet<String>,
    allowed: std::collections::BTreeSet<String>,
}

impl CloseGuards {
    /// The page in `label` asks to be told before its window closes.
    pub fn guard(&mut self, label: &str) {
        self.guarded.insert(label.to_string());
    }

    /// The page in `label` is done: the next close goes ahead.
    pub fn allow(&mut self, label: &str) {
        self.allowed.insert(label.to_string());
    }

    /// For a close request on `label`: true when it must wait for the page.
    /// A close the page allowed goes ahead once; the one after asks again.
    pub fn holds(&mut self, label: &str) -> bool {
        if self.allowed.remove(label) {
            return false;
        }
        self.guarded.contains(label)
    }

    /// The window is gone; a new one with the same label starts unguarded.
    pub fn forget(&mut self, label: &str) {
        self.guarded.remove(label);
        self.allowed.remove(label);
    }
}

pub static CLOSE_GUARDS: std::sync::Mutex<CloseGuards> = std::sync::Mutex::new(CloseGuards {
    guarded: std::collections::BTreeSet::new(),
    allowed: std::collections::BTreeSet::new(),
});

/// The event a guarded window's page hears instead of its window closing.
/// The payload is the window's label, since every page hears every event.
pub const CLOSE_REQUESTED_EVENT: &str = "window:close-requested";

/// Called with `on` by a page that looks after unsaved work before its window
/// closes: from then on the window's close button, the window manager's close
/// and `window_close` ask the page first. Called without it when the page
/// stops listening, so the window closes as before.
#[tauri::command]
pub fn window_guard_close(window: tauri::WebviewWindow, on: bool) {
    if let Ok(mut guards) = CLOSE_GUARDS.lock() {
        if on {
            guards.guard(window.label());
        } else {
            guards.forget(window.label());
        }
    }
}

/// Called by a page when its window may close: the window closes now.
#[tauri::command]
pub fn window_close_now(window: tauri::WebviewWindow) {
    if let Ok(mut guards) = CLOSE_GUARDS.lock() {
        guards.allow(window.label());
    }
    let _ = window.close();
}

#[tauri::command]
pub async fn window_is_maximized(app: tauri::AppHandle) -> bool {
    main_win(&app)
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false)
}

#[tauri::command]
pub async fn window_set_title(app: tauri::AppHandle, title: String) {
    if let Some(w) = main_win(&app) {
        let _ = w.set_title(&title);
    }
}

#[tauri::command]
pub async fn window_platform() -> &'static str {
    // Match Electron's process.platform values
    if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "win32"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "unknown"
    }
}

// ============================================================
// Pop-out windows: one note in a window of its own
// ============================================================

static POPOUT_COUNTER: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);

/// The labels of pop-out windows start with this. The capability file
/// (`capabilities/default.json`) lists the same pattern.
pub const POPOUT_PREFIX: &str = "popout-";

/// Open a note in a window of its own. The window loads the same app and is
/// told which note to show before any of the page runs.
#[tauri::command]
pub async fn window_open_popout(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let allowed = app
        .state::<crate::AppState>()
        .scope
        .is_allowed(std::path::Path::new(&path));
    if !allowed {
        log::warn!("[window] refused to open a pop-out outside the permitted scope: {path}");
        return Err("That file is not in an open vault.".into());
    }
    let n = POPOUT_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let label = format!("{POPOUT_PREFIX}{n}");
    let name = std::path::Path::new(&path)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Note".into());
    // As JSON, so no path can break out of the script it is written into.
    let target = serde_json::to_string(&path).map_err(|e| e.to_string())?;
    let init = format!("window.__NOTERIV_POPOUT__ = {{ path: {target} }};");

    let builder = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("index.html".into()))
        .title(format!("{name} - Noteriv"))
        .inner_size(900.0, 700.0)
        .min_inner_size(420.0, 320.0)
        .initialization_script(&init)
        .initialization_script(crate::shim::SHIM_JS);
    // On Windows the app's own taking of file drops stops every drag inside
    // the page from being dropped. The page takes dropped pictures itself
    // there. `tauri.windows.conf.json` does the same for the main window.
    #[cfg(target_os = "windows")]
    let builder = builder.disable_drag_drop_handler();
    builder
        .build()
        .map_err(|e| format!("The window could not be opened: {e}"))
        .map(|window| {
            // The app's menu drives the main window; on a note of its own it would only mislead.
            let _ = window.remove_menu();
            crate::clipboard::watch_paste_keys(&window);
        })
}

/// Close every pop-out window. They belong to the main window: when it
/// goes, a note left floating on its own would keep the app running with no
/// way back to the rest of it.
pub fn close_popouts(app: &tauri::AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(POPOUT_PREFIX) {
            let _ = window.close();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{is_new_fullscreen_toggle, CloseGuards, FULLSCREEN_REPEAT};
    use std::time::{Duration, Instant};

    #[test]
    fn one_f11_press_heard_twice_toggles_full_screen_once() {
        let t0 = Instant::now();
        assert!(is_new_fullscreen_toggle(None, "main", t0), "the first toggle goes through");
        let last = ("main".to_string(), t0);
        assert!(!is_new_fullscreen_toggle(Some(&last), "main", t0 + Duration::from_millis(30)));
        assert!(is_new_fullscreen_toggle(Some(&last), "main", t0 + FULLSCREEN_REPEAT), "a press later on toggles again");
        assert!(is_new_fullscreen_toggle(Some(&last), "popout-2", t0), "another window is its own");
    }

    #[test]
    fn a_window_whose_page_never_asked_closes_at_once() {
        let mut guards = CloseGuards::default();
        assert!(!guards.holds("main"));
        guards.guard("popout-1");
        assert!(!guards.holds("main"));
    }

    #[test]
    fn a_guarded_window_waits_until_its_page_allows_one_close() {
        let mut guards = CloseGuards::default();
        guards.guard("main");
        assert!(guards.holds("main"));
        assert!(guards.holds("main"), "asking again still waits");
        guards.allow("main");
        assert!(!guards.holds("main"), "the close the page allowed goes ahead");
        assert!(guards.holds("main"), "the next one asks again");
    }

    #[test]
    fn a_page_that_stops_listening_or_a_window_that_is_gone_no_longer_holds_it() {
        let mut guards = CloseGuards::default();
        guards.guard("popout-2");
        guards.allow("popout-2");
        guards.forget("popout-2");
        assert!(!guards.holds("popout-2"));
        guards.guard("popout-2");
        assert!(guards.holds("popout-2"), "nothing allowed is left over from before");
    }
}
