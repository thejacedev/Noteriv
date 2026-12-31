use std::path::Path;
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

use crate::AppState;

/// Whether a link may be handed to the system to open: a web page, or a mail
/// or phone link, which open the mail program or the dialler. Nothing else
/// is let through. `file:` and the schemes programs register for themselves
/// can start a program with what the link says, and a link comes from a note
/// or a web page, not from the user.
pub(crate) fn is_openable_url(url: &str) -> bool {
    if url.chars().any(char::is_control) {
        return false;
    }
    let Some((scheme, rest)) = url.split_once(':') else {
        return false;
    };
    match scheme.to_ascii_lowercase().as_str() {
        "http" | "https" => rest.len() > 2 && rest.starts_with("//"),
        "mailto" | "tel" => !rest.is_empty(),
        _ => false,
    }
}

#[tauri::command]
pub async fn shell_open_external(app: tauri::AppHandle, url: String) {
    if is_openable_url(&url) {
        let _ = app.opener().open_url(url, None::<&str>);
    } else {
        log::warn!("[shell] refused to open a link that is not a web, mail or phone link");
    }
}

/// Hand a path to the OS opener.
///
/// The opener resolves the file's registered handler and starts it, so an
/// unrestricted version of this command turns any write primitive in the
/// webview into process execution. Only the exact paths the user named in a
/// native dialog this session are accepted; neither vault membership nor
/// sitting inside a picked folder is enough, because a file can reach either
/// place without the user ever choosing it — through sync, the web clipper, the
/// MCP server, or a write from the renderer itself.
#[tauri::command]
pub async fn shell_open_path(app: tauri::AppHandle, file_path: String) -> Result<(), String> {
    let state = app.state::<AppState>();
    if !state.scope.is_openable(Path::new(&file_path)) {
        log::warn!("[shell] refused open_path for a path the user did not select: {file_path}");
        return Err("refusing to open a path that was not selected by the user".into());
    }
    app.opener()
        .open_path(&file_path, None::<&str>)
        .map_err(|e| e.to_string())
}

/// Show a note or folder in the system's file manager, selected in its
/// folder (issue 86: "Open File Location" did nothing).
///
/// Unlike `shell_open_path` this starts nothing the file names: on Linux it
/// asks the file manager over D-Bus (`org.freedesktop.FileManager1`, then the
/// desktop portal), on Windows and macOS it calls the system's own reveal. So
/// any path inside the vault may be shown, not only paths picked in a dialog.
/// No program is started from here either, so an AppImage's library paths do
/// not reach the file manager.
#[tauri::command]
pub async fn shell_reveal_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let state = app.state::<AppState>();
    if !state.scope.is_allowed(Path::new(&path)) {
        log::warn!("[shell] refused to reveal a path outside the permitted scope: {path}");
        return Err("refusing to show a path outside the vault".into());
    }
    if !Path::new(&path).exists() {
        return Err("it is not there any more".into());
    }
    // The Linux route makes blocking D-Bus calls.
    let target = path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let shown = app.opener().reveal_item_in_dir(&target);
        let Err(e) = shown else { return Ok(()) };
        log::warn!("[shell] the file manager did not show {target}: {e}");
        reveal_fallback(Path::new(&target))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// When no file manager answers over D-Bus, open the folder the item is in.
/// The opener plugin's own fallback asks the desktop portal under a wrong
/// name and never works.
#[cfg(all(unix, not(target_os = "macos")))]
fn reveal_fallback(item: &Path) -> Result<(), String> {
    open_with_xdg(item.parent().unwrap_or(item))
}

/// Opens a folder of the app's own making, such as the vault's fonts folder,
/// in the system's file manager. The caller sees to it that it is a real
/// folder: a link can lead to a program.
pub(crate) fn open_own_folder(app: &tauri::AppHandle, folder: &Path) -> Result<(), String> {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = app;
        open_with_xdg(folder)
    }
    #[cfg(not(all(unix, not(target_os = "macos"))))]
    {
        // Put together anew: on Windows a vault's path can have both kinds of slash in it.
        let folder: std::path::PathBuf = folder.components().collect();
        app.opener()
            .open_path(folder.to_string_lossy(), None::<&str>)
            .map_err(|e| e.to_string())
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn open_with_xdg(folder: &Path) -> Result<(), String> {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    let mut cmd = Command::new("xdg-open");
    cmd.arg(folder)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Ok(appdir) = std::env::var("APPDIR") {
        for (name, value) in outside_appimage(&appdir, std::env::vars()) {
            match value {
                Some(value) => cmd.env(name, value),
                None => cmd.env_remove(name),
            };
        }
    }
    #[cfg(target_os = "linux")]
    if std::env::var_os("FONTCONFIG_FILE").is_some_and(|file| crate::appimage_emoji::is_own_config(&file)) {
        cmd.env_remove("FONTCONFIG_FILE");
    }
    let mut child = cmd.spawn().map_err(|e| {
        log::warn!("[shell] xdg-open could not start: {e}");
        NO_FILE_MANAGER.to_string()
    })?;
    // xdg-open can stay until the file manager it started is closed, so only
    // a quick end says how it went.
    let until = Instant::now() + Duration::from_secs(3);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(status)) => {
                log::warn!("[shell] xdg-open ended with {status} for {}", folder.display());
                return Err(NO_FILE_MANAGER.into());
            }
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(100)),
            Ok(None) => {
                std::thread::spawn(move || {
                    let _ = child.wait();
                });
                return Ok(());
            }
            Err(e) => {
                log::warn!("[shell] xdg-open could not be waited for: {e}");
                return Err(NO_FILE_MANAGER.into());
            }
        }
    }
}

#[cfg(not(all(unix, not(target_os = "macos"))))]
fn reveal_fallback(_item: &Path) -> Result<(), String> {
    Err(NO_FILE_MANAGER.into())
}

const NO_FILE_MANAGER: &str = "no file manager answered";

/// The environment a program started from an AppImage unpacked at `appdir`
/// needs: every variable with its entries inside `appdir` taken out (and its
/// empty entries), or `None` for one that has nothing left. Unchanged
/// variables are not listed. Beside `LD_LIBRARY_PATH` the AppImage's start-up
/// script points GTK, GIO and pixbuf variables into itself, and a file
/// manager started with those loads the AppImage's modules instead of its own.
#[cfg_attr(not(all(unix, not(target_os = "macos"))), allow(dead_code))]
fn outside_appimage(
    appdir: &str,
    vars: impl Iterator<Item = (String, String)>,
) -> Vec<(String, Option<String>)> {
    let appdir = appdir.trim_end_matches('/');
    // An empty or relative APPDIR, or "/", would match too much: leave all as it is.
    if !appdir.starts_with('/') {
        return Vec::new();
    }
    let inside = |entry: &str| entry == appdir || entry.starts_with(&format!("{appdir}/"));
    vars.filter(|(name, _)| name != "APPDIR" && name != "APPIMAGE" && name != "OWD")
        .filter_map(|(name, value)| {
            if !value.split(':').any(inside) {
                return None;
            }
            let kept = value
                .split(':')
                .filter(|e| !e.is_empty() && !inside(e))
                .collect::<Vec<_>>()
                .join(":");
            Some((name, (!kept.is_empty()).then_some(kept)))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{is_openable_url, outside_appimage};

    fn env(appdir: &str, vars: &[(&str, &str)]) -> Vec<(String, Option<String>)> {
        let mut out = outside_appimage(
            appdir,
            vars.iter().map(|(n, v)| (n.to_string(), v.to_string())),
        );
        out.sort();
        out
    }

    #[test]
    fn a_file_manager_started_from_an_appimage_gets_the_systems_paths() {
        let a = "/tmp/.mount_NoterivX";
        let changes = env(
            a,
            &[
                ("LD_LIBRARY_PATH", &format!("{a}/usr/lib/:{a}/usr/lib/x86_64-linux-gnu/:")),
                ("XDG_DATA_DIRS", &format!("{a}/usr/share/:/usr/local/share:/usr/share")),
                ("GDK_PIXBUF_MODULE_FILE", &format!("{a}/usr/lib/gdk-pixbuf-2.0/loaders.cache")),
                ("GIO_EXTRA_MODULES", &format!("{a}/usr/lib/gio/modules")),
                ("PATH", &format!("{a}/usr/bin:/usr/bin:/bin")),
                ("HOME", "/home/someone"),
                ("APPDIR", a),
                ("APPIMAGE", "/home/someone/Noteriv.AppImage"),
            ],
        );
        assert_eq!(
            changes,
            vec![
                ("GDK_PIXBUF_MODULE_FILE".to_string(), None),
                ("GIO_EXTRA_MODULES".to_string(), None),
                ("LD_LIBRARY_PATH".to_string(), None),
                ("PATH".to_string(), Some("/usr/bin:/bin".to_string())),
                ("XDG_DATA_DIRS".to_string(), Some("/usr/local/share:/usr/share".to_string())),
            ]
        );
    }

    #[test]
    fn nothing_changes_outside_an_appimage_or_for_a_strange_appdir() {
        let vars = [("LD_LIBRARY_PATH", "/opt/lib"), ("PATH", "/usr/bin")];
        assert!(env("/tmp/.mount_NoterivX", &vars).is_empty());
        // A look-alike folder is not inside.
        assert!(env("/tmp/.mount_N", &[("PATH", "/tmp/.mount_Nother/bin")]).is_empty());
        for appdir in ["", "/", "relative/dir"] {
            assert!(env(appdir, &[("PATH", "/usr/bin:relative/dir/bin")]).is_empty(), "{appdir:?}");
        }
    }

    #[test]
    fn web_mail_and_phone_links_open() {
        for url in [
            "https://example.com",
            "http://localhost:3000/page?x=1#top",
            "HTTPS://Example.com/",
            "mailto:someone@example.com",
            "mailto:someone@example.com?subject=Hello%20there&body=Hi",
            "MAILTO:someone@example.com",
            "tel:+15551234567",
        ] {
            assert!(is_openable_url(url), "{url} should open");
        }
    }

    #[test]
    fn other_links_do_not_open() {
        for url in [
            "",
            "example.com",
            "mailto:",
            "tel:",
            "https://",
            "http:/example.com",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "noteriv://open?file=Note",
            "vscode://file/etc/passwd",
            "data:text/html,<script>alert(1)</script>",
            " mailto:someone@example.com",
            "mailto:someone@example.com\nBcc: other@example.com",
            "https://example.com/\u{0}",
            "-mailto:someone@example.com",
        ] {
            assert!(!is_openable_url(url), "{url:?} should not open");
        }
    }
}
