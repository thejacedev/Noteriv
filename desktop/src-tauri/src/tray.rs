//! The icon in the system tray (issue 189), there while Settings > General >
//! Tray icon is on.
//!
//! The window is only ever hidden from the icon's own menu, so there is
//! always an icon to bring it back with. Starting the app again does too.

use std::panic::{catch_unwind, AssertUnwindSafe};

use tauri::menu::{MenuBuilder, MenuItem, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager};

const ID: &str = "noteriv";
const OPEN: &str = "Open Noteriv";
const HIDE: &str = "Hide to Tray";

/// The menu's first row, which says what it will do.
struct ShowRow(MenuItem<tauri::Wry>);

fn window_hidden(app: &AppHandle) -> bool {
    app.get_webview_window("main").is_some_and(|window| !window.is_visible().unwrap_or(true))
}

/// Say in the menu whether the window can be hidden or opened. The caller
/// says which: a window that was just hidden may still count as shown.
pub fn update(app: &AppHandle, hidden: bool) {
    if let Some(row) = app.try_state::<ShowRow>() {
        let _ = row.0.set_text(if hidden { OPEN } else { HIDE });
    }
}

fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        crate::window_state::put_away(&window);
        update(app, true);
    }
}

fn chosen(app: &AppHandle, id: &str) {
    match id {
        "tray:show" if window_hidden(app) => crate::app_requests::bring_forward(app),
        "tray:show" => hide(app),
        "tray:new-note" => {
            crate::app_requests::bring_forward(app);
            crate::emit_to_main(app, "menu:new-file", ());
        }
        "tray:settings" => {
            crate::app_requests::bring_forward(app);
            crate::emit_to_main(app, "menu:settings", ());
        }
        "tray:quit" => {
            // The page may have a question about unsaved notes, and a hidden
            // window cannot ask one.
            if window_hidden(app) {
                crate::app_requests::bring_forward(app);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.close();
            }
        }
        _ => {}
    }
}

fn add(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItemBuilder::with_id("tray:show", HIDE).build(app)?;
    let menu = MenuBuilder::new(app)
        .item(&show)
        .text("tray:new-note", "New Note")
        .separator()
        .text("tray:settings", "Settings…")
        .separator()
        .text("tray:quit", "Quit Noteriv")
        .build()?;
    let mut tray = TrayIconBuilder::with_id(ID)
        .menu(&menu)
        .tooltip("Noteriv")
        // On Windows a click opens the app and a right-click the menu. On
        // macOS a click opens the menu; on Linux the desktop decides.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| chosen(app, event.id().0.as_str()));
    #[cfg(target_os = "windows")]
    {
        use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
        tray = tray.on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                crate::app_requests::bring_forward(tray.app_handle());
            }
        });
    }
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.manage(ShowRow(show));
    update(app, window_hidden(app));
    Ok(())
}

/// Show the icon, or take it away. An error says why there is none.
/// Not async: the icon has to be made on the main thread.
#[tauri::command]
pub fn tray_show(app: AppHandle, shown: bool) -> Result<(), String> {
    let failed = |e: tauri::Error| format!("The tray icon could not be shown: {e}.");
    // Made once and then only hidden: on Linux a second icon under the same
    // name is not seen by the desktop.
    if let Some(tray) = app.tray_by_id(ID) {
        return tray.set_visible(shown).map_err(failed);
    }
    if !shown {
        return Ok(());
    }
    // On Linux the icon needs a library of the system's, and the code that
    // loads it panics when it is not installed.
    match catch_unwind(AssertUnwindSafe(|| add(&app))) {
        Ok(added) => added.map_err(failed),
        Err(_) => Err("The tray icon needs the library libayatana-appindicator, which is not installed.".into()),
    }
}
