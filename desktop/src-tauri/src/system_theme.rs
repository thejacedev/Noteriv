//! Whether the desktop is set to light or to dark, on Linux.
//!
//! "Follow the system" in Settings shows one theme while the system is light
//! and another while it is dark. On Windows and macOS the page can ask its
//! web view (`prefers-color-scheme`) and the answer is the system's. On Linux
//! the web view answers from GTK 3's settings, and GTK 3 does not read where
//! desktops keep this choice now: `color-scheme` in `org.freedesktop.appearance`,
//! served by the settings portal. On GNOME with its own theme, switching
//! Settings to "Dark" changes that value and nothing GTK 3 looks at, so the
//! web view goes on answering "light".
//!
//! So the value is read here, from the portal, and the page is told when it
//! changes. Where there is no portal, or it has no preference, the page falls
//! back on what its web view says.

use std::sync::Mutex;

/// The event the page hears when the answer changes. Its payload is what
/// `system_color_scheme` returns.
#[cfg(target_os = "linux")]
const CHANGED: &str = "system:color-scheme";

/// What the portal last said: "dark", "light", or nothing when it has no
/// preference or there is no portal to ask.
#[derive(Default)]
pub struct SystemTheme(Mutex<Option<&'static str>>);

/// The desktop's own answer, for the page. Nothing on Windows and macOS,
/// where the web view's answer is already the system's.
#[tauri::command]
pub fn system_color_scheme(state: tauri::State<SystemTheme>) -> Option<&'static str> {
    *state.0.lock().unwrap_or_else(|e| e.into_inner())
}

/// The portal's number for the setting: 1 asks for dark, 2 for light, and 0
/// (or a number from a later version) is no preference.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn scheme_name(value: u32) -> Option<&'static str> {
    match value {
        1 => Some("dark"),
        2 => Some("light"),
        _ => None,
    }
}

/// Starts following the portal, on a thread of its own: the portal may have
/// to be started first, and a desktop without one answers only after a while.
#[cfg(target_os = "linux")]
pub fn watch(app: tauri::AppHandle) {
    let spawned = std::thread::Builder::new().name("system-theme".into()).spawn(move || {
        if let Err(e) = linux::follow(&app) {
            log::info!("the system's light or dark setting is not read from the settings portal: {e}");
        }
    });
    if let Err(e) = spawned {
        log::warn!("could not start following the system's light or dark setting: {e}");
    }
}

#[cfg(not(target_os = "linux"))]
pub fn watch(_app: tauri::AppHandle) {}

#[cfg(target_os = "linux")]
mod linux {
    use super::{scheme_name, SystemTheme, CHANGED};
    use tauri::{AppHandle, Emitter, Manager};
    use zbus::blocking::{proxy::Builder, Connection, Proxy};
    use zbus::proxy::CacheProperties;
    use zbus::zvariant::{OwnedValue, Value};

    const NAMESPACE: &str = "org.freedesktop.appearance";
    const KEY: &str = "color-scheme";

    /// The number in an answer. `Read` wraps it in one variant more than
    /// `ReadOne` and the change signal do.
    pub(super) fn number(value: &Value<'_>) -> Option<u32> {
        match value {
            Value::U32(n) => Some(*n),
            Value::Value(inner) => number(inner),
            _ => None,
        }
    }

    fn tell(app: &AppHandle, value: &Value<'_>) {
        let scheme = number(value).and_then(scheme_name);
        *app.state::<SystemTheme>().0.lock().unwrap_or_else(|e| e.into_inner()) = scheme;
        let _ = app.emit(CHANGED, scheme);
    }

    pub(super) fn follow(app: &AppHandle) -> zbus::Result<()> {
        let connection = Connection::session()?;
        let portal: Proxy<'_> = Builder::new(&connection)
            .destination("org.freedesktop.portal.Desktop")?
            .path("/org/freedesktop/portal/desktop")?
            .interface("org.freedesktop.portal.Settings")?
            .cache_properties(CacheProperties::No)
            .build()?;

        // Listen before asking, so that a change between the two is heard.
        let changes = portal.receive_signal("SettingChanged")?;

        // `ReadOne` came with version 2 of the interface. An older portal
        // only has `Read`.
        let first: OwnedValue = portal
            .call("ReadOne", &(NAMESPACE, KEY))
            .or_else(|_| portal.call("Read", &(NAMESPACE, KEY)))?;
        tell(app, &first);

        for message in changes {
            let body = message.body();
            let Ok((namespace, key, value)) = body.deserialize::<(String, String, Value<'_>)>() else {
                continue;
            };
            if namespace == NAMESPACE && key == KEY {
                tell(app, &value);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_portals_numbers() {
        assert_eq!(scheme_name(0), None);
        assert_eq!(scheme_name(1), Some("dark"));
        assert_eq!(scheme_name(2), Some("light"));
        assert_eq!(scheme_name(3), None);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn reads_the_number_however_deep_it_is_wrapped() {
        use zbus::zvariant::Value;
        let plain = Value::U32(1);
        let wrapped = Value::Value(Box::new(Value::U32(2)));
        let twice = Value::Value(Box::new(Value::Value(Box::new(Value::U32(1)))));
        assert_eq!(linux::number(&plain), Some(1));
        assert_eq!(linux::number(&wrapped), Some(2));
        assert_eq!(linux::number(&twice), Some(1));
        assert_eq!(linux::number(&Value::from("dark")), None);
    }
}
