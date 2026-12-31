//! The vaults in the menu of the app's icon (issue 174), on Linux: a right
//! click on Noteriv in the launcher or the dock lists them, and each opens
//! its vault. A desktop reads that list from the `Actions` of the app's menu
//! entry, its `.desktop` file.
//!
//! Which file that is depends on how the app was installed:
//! - A package's entry is in `/usr/share/applications`, which the app cannot
//!   write to. A file of the same name in the user's own folder takes its
//!   place, so a copy goes there. It is made anew from the package's file at
//!   each start, and removed when the setting is turned off.
//! - An AppImage's entry was made in the user's own folder, by a manager such
//!   as AppManager or Gear Lever. The vaults are added to that file, and
//!   nothing else in it is touched.
//!
//! An AppImage without an entry has no icon to right-click, and gets none
//! here. Neither does a Flatpak: its entry is not the app's to change.

use crate::store::Vault;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// What this file adds is known by its name: an action is `noteriv-vault-<id>`.
const ACTION: &str = "noteriv-vault-";
/// Marks a copy of a package's entry, with a digest of the text it was given.
/// When the digest no longer fits, somebody has edited the copy (a menu
/// editor does), and it is theirs: not made anew and not removed.
const COPY_KEY: &str = "X-Noteriv-Copy";
const MAIN_GROUP: &str = "[Desktop Entry]";
/// No menu entry is this large.
const MAX_BYTES: u64 = 256 * 1024;

/// Where menu entries are, and what starts this app.
pub struct Places {
    /// The user's own folder.
    user: PathBuf,
    /// The system's, the ones that come first counting for more.
    system: Vec<PathBuf>,
    /// The programs that are this app.
    programs: Vec<PathBuf>,
    /// Where a program is looked for that is named without its folder.
    path: Vec<PathBuf>,
}

impl Places {
    /// Those of this computer, or None where a menu entry is not the app's to change.
    pub fn here() -> Option<Self> {
        if crate::paths::is_flatpak() || std::env::var_os("SNAP").is_some() {
            return None;
        }
        let folder = |name: &str| std::env::var_os(name).map(PathBuf::from).filter(|path| path.is_absolute());
        let folders = |name: &str, default: &str| -> Vec<PathBuf> {
            let value = std::env::var_os(name).filter(|value| !value.is_empty()).unwrap_or_else(|| default.into());
            std::env::split_paths(&value).filter(|path| path.is_absolute()).collect()
        };
        let user = folder("XDG_DATA_HOME").or_else(|| Some(crate::paths::home_dir()?.join(".local/share")))?;
        let exe = std::env::current_exe().and_then(fs::canonicalize).ok()?;
        // `<folder>/usr/bin/noteriv`, in an AppImage or in one that was unpacked.
        let unpacked = exe.ancestors().nth(3).filter(|root| root.join("AppRun").exists()).map(Path::to_path_buf);
        // An AppImage is started by its file. What is inside it is only there
        // while it runs, its own menu entry too. A program started from
        // another AppImage has that one's name in APPIMAGE.
        let programs = match (folder("APPIMAGE"), &unpacked) {
            (Some(image), Some(_)) => vec![fs::canonicalize(&image).unwrap_or(image)],
            (None, Some(root)) => vec![exe.clone(), root.join("AppRun")],
            (_, None) => vec![exe.clone()],
        };
        let outside = |path: &PathBuf| unpacked.as_ref().is_none_or(|root| !path.starts_with(root));
        Some(Self {
            user: user.join("applications"),
            system: folders("XDG_DATA_DIRS", "/usr/local/share:/usr/share")
                .into_iter()
                .filter(outside)
                .map(|path| path.join("applications"))
                .collect(),
            programs,
            path: folders("PATH", "/usr/local/bin:/usr/bin"),
        })
    }

    /// Whether an entry is one that shows this app in a menu.
    fn is_ours(&self, text: &str) -> bool {
        let value = |key| value_of(text, key);
        if value("NoDisplay") == Some("true") || value("Hidden") == Some("true") {
            return false;
        }
        let Some(program) = value("Exec").and_then(program_of) else { return false };
        let file = if program.contains('/') {
            fs::canonicalize(&program).ok()
        } else {
            self.path.iter().find_map(|dir| fs::canonicalize(dir.join(&program)).ok())
        };
        file.is_some_and(|file| self.programs.contains(&file))
    }

    fn entry(&self) -> Option<Entry> {
        let mut own = HashSet::new();
        for name in entry_names(&self.user) {
            let file = self.user.join(&name);
            let Some(text) = read(&file).filter(|text| self.is_ours(text)) else {
                own.insert(name);
                continue;
            };
            let bare = without_vaults(&text);
            if !is_untouched_copy(&bare) {
                return Some(Entry { file, text: bare, copy: false });
            }
            let package = self.system.iter().find_map(|dir| read(&dir.join(&name)).filter(|text| self.is_ours(text)));
            return Some(Entry { file, text: package.map_or(bare, |text| as_copy(&text)), copy: true });
        }
        // A file of the user's takes the place of the system's with its name.
        for dir in &self.system {
            for name in entry_names(dir) {
                if own.contains(&name) {
                    continue;
                }
                if let Some(text) = read(&dir.join(&name)).filter(|text| self.is_ours(text)) {
                    return Some(Entry { file: self.user.join(&name), text: as_copy(&text), copy: true });
                }
                own.insert(name);
            }
        }
        None
    }
}

/// The app's menu entry, without the vaults.
struct Entry {
    /// The file in the user's own folder. A copy may not be there yet.
    file: PathBuf,
    text: String,
    copy: bool,
}

/// Whether there is an entry the vaults can be added to.
pub fn has_entry(places: &Places) -> bool {
    places.entry().is_some()
}

/// Lists the vaults in the app's menu entry, or takes them out of it again.
pub fn apply(places: &Places, vaults: Option<&[Vault]>) -> io::Result<()> {
    let Some(entry) = places.entry() else { return Ok(()) };
    let vaults: Vec<&Vault> = vaults.into_iter().flatten().filter(|vault| is_plain_id(&vault.id)).collect();
    if !vaults.is_empty() {
        return write(&entry.file, &with_vaults(&entry.text, &vaults));
    }
    if !entry.copy {
        return write(&entry.file, &entry.text);
    }
    match fs::remove_file(&entry.file) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// `apply` for this computer and what is set now, away from the window's thread.
pub fn refresh() {
    std::thread::spawn(|| {
        // Two changes right after each other: the later one finds the file as the first left it.
        static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _turn = ONE_AT_A_TIME.lock();
        let Some(places) = Places::here() else { return };
        let vaults = is_on(&crate::store::load_settings()).then(crate::store::get_vaults);
        if let Err(e) = apply(&places, vaults.as_deref()) {
            log::warn!("the vaults could not be put into the app's menu entry: {e}");
        }
    });
}

/// The same after the list of vaults has changed, for those who use this.
pub fn vaults_changed() {
    if is_on(&crate::store::load_settings()) {
        refresh();
    }
}

pub fn is_on(settings: &serde_json::Map<String, serde_json::Value>) -> bool {
    settings.get("vaultActions") == Some(&serde_json::Value::Bool(true))
}

/// An id as the app makes them. It is written into a command, so nothing else is.
fn is_plain_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn entry_names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|file| file.file_name().into_string().ok())
        .filter(|name| name.ends_with(".desktop"))
        .collect();
    names.sort();
    names
}

fn read(file: &Path) -> Option<String> {
    if fs::metadata(file).ok()?.len() > MAX_BYTES {
        return None;
    }
    fs::read_to_string(file).ok()
}

/// Writes the file if that changes it, all at once: a desktop reads it as
/// soon as it changes.
fn write(file: &Path, text: &str) -> io::Result<()> {
    if fs::read_to_string(file).is_ok_and(|now| now == text) {
        return Ok(());
    }
    // A link stays a link.
    let file = fs::canonicalize(file).unwrap_or_else(|_| file.to_path_buf());
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    // Not a name a desktop takes for an entry.
    let part = file.with_extension("noteriv-part");
    let written = fs::write(&part, text).and_then(|()| {
        if let Ok(before) = fs::metadata(&file) {
            fs::set_permissions(&part, before.permissions())?;
        }
        fs::rename(&part, &file)
    });
    if written.is_err() {
        let _ = fs::remove_file(&part);
    }
    written
}

// ============================================================
// The text of a menu entry
// ============================================================

/// The lines of the main group, by their place in the file.
fn main_group(lines: &[&str]) -> std::ops::Range<usize> {
    let start = lines.iter().position(|line| line.trim() == MAIN_GROUP).map_or(0, |at| at + 1);
    let end = lines[start..].iter().position(|line| line.starts_with('[')).map_or(lines.len(), |at| start + at);
    start..end
}

fn split_key<'l>(line: &'l str) -> Option<(&'l str, &'l str)> {
    let (key, value) = line.split_once('=')?;
    Some((key.trim(), value.trim()))
}

fn value_of<'t>(text: &'t str, key: &str) -> Option<&'t str> {
    let lines: Vec<&str> = text.lines().collect();
    let group = main_group(&lines);
    lines[group].iter().filter_map(|line| split_key(line)).find(|(name, _)| *name == key).map(|(_, value)| value)
}

/// The program an `Exec` line starts, past an `env NAME=value` before it.
fn program_of(exec: &str) -> Option<String> {
    let mut words = Vec::new();
    let mut word = String::new();
    let (mut quoted, mut started) = (false, false);
    let mut letters = exec.replace("\\\\", "\\").chars().collect::<Vec<_>>().into_iter();
    while let Some(letter) = letters.next() {
        match letter {
            '"' => (quoted, started) = (!quoted, true),
            '\\' if quoted => word.extend(letters.next()),
            ' ' | '\t' if !quoted => {
                if started {
                    words.push(std::mem::take(&mut word));
                }
                started = false;
            }
            _ => {
                word.push(letter);
                started = true;
            }
        }
    }
    if started {
        words.push(word);
    }
    let mut words = words.into_iter().peekable();
    if words.peek().is_some_and(|first| first == "env" || first.ends_with("/env")) {
        words.next();
        while let Some(word) = words.next_if(|word| word.starts_with('-') || word.contains('=')) {
            // These two have what they are about in a word of its own.
            if word == "-u" || word == "-C" {
                words.next();
            }
        }
    }
    words.next()
}

/// An entry's command without what stands for the files to open (`%u`).
fn command_of(exec: &str) -> String {
    let is_code = |word: &str| word.len() == 2 && word.starts_with('%') && word != "%%";
    exec.split(' ').filter(|word| !is_code(word)).collect::<Vec<_>>().join(" ").trim_end().to_string()
}

/// A name as it is written into an entry: on its own line, and nothing more.
fn escaped(name: &str) -> String {
    let line: String = name.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    line.trim().replace('\\', "\\\\")
}

/// The actions of an entry that are not the vaults'.
fn other_actions(value: &str) -> Vec<&str> {
    value.split(';').map(str::trim).filter(|name| !name.is_empty() && !name.starts_with(ACTION)).collect()
}

fn joined(lines: &[String]) -> String {
    let mut text = lines.join("\n");
    text.push('\n');
    text
}

fn without_vaults(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let main = main_group(&lines);
    let mut kept: Vec<String> = Vec::new();
    let mut in_vault = false;
    for (at, line) in lines.iter().enumerate() {
        if line.starts_with('[') {
            let starts = line.starts_with(&format!("[Desktop Action {ACTION}"));
            // The empty line between the groups was added with it.
            if starts && !in_vault && kept.last().is_some_and(|line| line.trim().is_empty()) {
                kept.pop();
            }
            in_vault = starts;
            if !starts && kept.last().is_some_and(|line| !line.trim().is_empty()) && lines[at - 1].trim().is_empty() {
                kept.push(String::new());
            }
        }
        if in_vault {
            continue;
        }
        match split_key(line) {
            Some(("Actions", value)) if main.contains(&at) && value.contains(ACTION) => {
                let others = other_actions(value);
                if !others.is_empty() {
                    kept.push(format!("Actions={};", others.join(";")));
                }
            }
            _ => kept.push(line.to_string()),
        }
    }
    joined(&kept)
}

/// The entry with the vaults in it. `text` is one without them.
fn with_vaults(text: &str, vaults: &[&Vault]) -> String {
    let Some(exec) = value_of(text, "Exec").map(command_of) else { return text.to_string() };
    let icon = value_of(text, "Icon").map(|icon| format!("Icon={icon}\n")).unwrap_or_default();
    let mut names: Vec<String> = vaults.iter().map(|vault| format!("{ACTION}{}", vault.id)).collect();
    names.extend(other_actions(value_of(text, "Actions").unwrap_or_default()).into_iter().map(str::to_string));
    let actions = format!("Actions={};", names.join(";"));

    let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
    let main = main_group(&text.lines().collect::<Vec<_>>());
    match main.clone().find(|&at| split_key(&lines[at]).is_some_and(|(key, _)| key == "Actions")) {
        Some(at) => lines[at] = actions,
        None => {
            // After the group's last line, before the empty ones that end it.
            let at = main.clone().rev().find(|&at| !lines[at].trim().is_empty()).map_or(main.start, |at| at + 1);
            lines.insert(at, actions);
        }
    }
    let mut text = joined(&lines);
    for vault in vaults {
        let name = Some(escaped(&vault.name)).filter(|name| !name.is_empty()).unwrap_or_else(|| "Vault".into());
        text.push_str(&format!("\n[Desktop Action {ACTION}{}]\nName={name}\n{icon}Exec={exec} --vault {}\n", vault.id, vault.id));
    }
    text
}

fn digest(text: &str) -> String {
    Sha256::digest(text).iter().take(8).map(|byte| format!("{byte:02x}")).collect()
}

/// A package's entry as the copy in the user's own folder. It is hidden once
/// the package is gone (`TryExec`).
fn as_copy(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let main = main_group(&lines);
    let end = main.clone().rev().find(|&at| !lines[at].trim().is_empty()).map_or(main.start, |at| at + 1);
    let mut lines: Vec<String> = lines.iter().map(|line| line.to_string()).collect();
    if value_of(text, "TryExec").is_none() {
        if let Some(program) = value_of(text, "Exec").and_then(program_of) {
            lines.insert(end, format!("TryExec={}", program.replace('\\', "\\\\")));
        }
    }
    let mark = format!("{COPY_KEY}={}", digest(&joined(&lines)));
    lines.insert(end, mark);
    joined(&lines)
}

/// Whether a text is a copy as `as_copy` made it. The vaults are taken out before.
fn is_untouched_copy(text: &str) -> bool {
    let Some(mark) = value_of(text, COPY_KEY) else { return false };
    let rest: Vec<String> =
        text.lines().filter(|line| split_key(line).is_none_or(|(key, _)| key != COPY_KEY)).map(str::to_string).collect();
    digest(&joined(&rest)) == mark
}

#[cfg(test)]
mod tests {
    use super::*;

    const PACKAGE: &str = "[Desktop Entry]\nCategories=Office;\nExec=noteriv %u\nStartupWMClass=noteriv\nIcon=noteriv\nName=Noteriv\nTerminal=false\nType=Application\nMimeType=x-scheme-handler/noteriv;\n";

    fn vault(id: &str, name: &str) -> Vault {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": name, "path": format!("/home/me/{name}"), "gitRemote": null, "gitBranch": "main", "autoSync": false, "lastOpened": 1
        }))
        .unwrap()
    }

    /// Folders of a test's own, with the app in them. Nothing of the user's is read or written.
    struct Home(PathBuf);
    impl Home {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir().join(format!("noteriv-actions-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            for dir in ["usr/bin", "usr/share/applications", "home/apps", "home/My Apps"] {
                fs::create_dir_all(root.join(dir)).unwrap();
            }
            fs::write(root.join("usr/bin/noteriv"), "").unwrap();
            fs::write(root.join("home/My Apps/Noteriv.AppImage"), "").unwrap();
            Self(fs::canonicalize(root).unwrap())
        }
        fn at(&self, path: &str) -> PathBuf {
            self.0.join(path)
        }
        fn put(&self, path: &str, text: &str) {
            fs::create_dir_all(self.at(path).parent().unwrap()).unwrap();
            fs::write(self.at(path), text).unwrap();
        }
        fn text(&self, path: &str) -> String {
            fs::read_to_string(self.at(path)).unwrap()
        }
        fn places(&self, program: &str) -> Places {
            Places {
                user: self.at("home/apps"),
                system: vec![self.at("usr/share/applications")],
                programs: vec![self.at(program)],
                path: vec![self.at("usr/bin")],
            }
        }
    }
    impl Drop for Home {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_packages_entry_gets_a_copy_with_the_vaults_and_loses_it_again() {
        let home = Home::new("package");
        home.put("usr/share/applications/Noteriv.desktop", PACKAGE);
        home.put("usr/share/applications/zz-noteriv-open-with.desktop", &PACKAGE.replace("Terminal=false", "NoDisplay=true"));
        let places = home.places("usr/bin/noteriv");
        let vaults = [vault("a1", "Personal"), vault("b-2", "Work\\Home\nExec=evil")];
        apply(&places, Some(&vaults)).unwrap();
        let copy = home.text("home/apps/Noteriv.desktop");
        let main = copy.split("\n\n").next().unwrap();
        assert!(main.starts_with(PACKAGE.trim_end()), "{copy}");
        assert!(main.ends_with("Actions=noteriv-vault-a1;noteriv-vault-b-2;") && main.contains("\nTryExec=noteriv\n"), "{copy}");
        assert!(copy.ends_with(
            "\n\n[Desktop Action noteriv-vault-a1]\nName=Personal\nIcon=noteriv\nExec=noteriv --vault a1\n\
             \n[Desktop Action noteriv-vault-b-2]\nName=Work\\\\Home Exec=evil\nIcon=noteriv\nExec=noteriv --vault b-2\n"
        ), "{copy}");

        // Again, with the same and with other vaults, and after the package changed its entry.
        apply(&places, Some(&vaults)).unwrap();
        assert_eq!(home.text("home/apps/Noteriv.desktop"), copy);
        home.put("usr/share/applications/Noteriv.desktop", &PACKAGE.replace("Office;", "Office;TextEditor;"));
        apply(&places, Some(&vaults[..1])).unwrap();
        let next = home.text("home/apps/Noteriv.desktop");
        assert!(next.contains("Categories=Office;TextEditor;\n") && next.contains("Actions=noteriv-vault-a1;\n") && !next.contains("b-2"));

        apply(&places, None).unwrap();
        assert!(!home.at("home/apps/Noteriv.desktop").exists());
        apply(&places, None).unwrap();
        assert_eq!(fs::read_dir(home.at("home/apps")).unwrap().count(), 0);
    }

    #[test]
    fn an_appimages_entry_is_added_to_and_given_back_as_it_was() {
        let home = Home::new("appimage");
        let image = home.at("home/My Apps/Noteriv.AppImage");
        // As a manager writes it: a quoted path, actions of its own, comments, a second group.
        let entry = format!(
            "#!/usr/bin/env xdg-open\n[Desktop Entry]\nName=Noteriv\n# kept\nExec=env DESKTOPINTEGRATION=1 \"{0}\" %U\nIcon=/home/me/icon.png\nActions=Remove;\nX-Manager=yes\n\n[Desktop Action Remove]\nName=Remove\nExec=manager --remove \"{0}\"\n",
            image.display()
        );
        home.put("home/apps/a-noteriv.desktop", &entry);
        home.put("home/apps/b-handler.desktop", &format!("[Desktop Entry]\nNoDisplay=true\nExec={} %u\n", image.display()));
        home.put("home/apps/c-other.desktop", "[Desktop Entry]\nName=Other\nExec=other %u\n");
        // The entry inside the AppImage, or a package beside it, is another program.
        home.put("usr/share/applications/Noteriv.desktop", PACKAGE);
        let places = home.places("home/My Apps/Noteriv.AppImage");
        assert!(has_entry(&places));
        apply(&places, Some(&[vault("a1", "Personal")])).unwrap();
        let text = home.text("home/apps/a-noteriv.desktop");
        assert!(text.contains("\nActions=noteriv-vault-a1;Remove;\nX-Manager=yes\n"), "{text}");
        assert!(text.ends_with(&format!(
            "\n\n[Desktop Action noteriv-vault-a1]\nName=Personal\nIcon=/home/me/icon.png\nExec=env DESKTOPINTEGRATION=1 \"{}\" --vault a1\n",
            image.display()
        )), "{text}");
        apply(&places, Some(&[vault("c3", "Other"), vault("a1", "Renamed")])).unwrap();
        assert!(home.text("home/apps/a-noteriv.desktop").contains("\nActions=noteriv-vault-c3;noteriv-vault-a1;Remove;\n"));
        apply(&places, None).unwrap();
        assert_eq!(home.text("home/apps/a-noteriv.desktop"), entry);
        assert_eq!(fs::read_dir(home.at("home/apps")).unwrap().count(), 3);
    }

    #[test]
    fn a_copy_somebody_edited_is_theirs() {
        let home = Home::new("edited");
        home.put("usr/share/applications/Noteriv.desktop", PACKAGE);
        let places = home.places("usr/bin/noteriv");
        let vaults = [vault("a1", "Personal")];
        apply(&places, Some(&vaults)).unwrap();
        let edited = home.text("home/apps/Noteriv.desktop").replace("Name=Noteriv\n", "Name=My notes\n");
        home.put("home/apps/Noteriv.desktop", &edited);
        apply(&places, Some(&[vault("b2", "Work")])).unwrap();
        let text = home.text("home/apps/Noteriv.desktop");
        assert!(text.contains("Name=My notes\n") && text.contains("noteriv-vault-b2") && !text.contains("noteriv-vault-a1"));
        apply(&places, None).unwrap();
        let text = home.text("home/apps/Noteriv.desktop");
        assert!(text.contains("Name=My notes\n") && !text.contains("noteriv-vault"));
    }

    #[test]
    fn without_an_entry_nothing_is_written() {
        let home = Home::new("none");
        // One that starts something else keeps the system's of its name out of the menu.
        home.put("usr/share/applications/Noteriv.desktop", PACKAGE);
        home.put("home/apps/Noteriv.desktop", "[Desktop Entry]\nName=Mine\nExec=other\n");
        for program in ["usr/bin/noteriv", "home/My Apps/Noteriv.AppImage"] {
            let places = home.places(program);
            assert!(!has_entry(&places));
            apply(&places, Some(&[vault("a1", "Personal")])).unwrap();
        }
        assert_eq!(home.text("home/apps/Noteriv.desktop"), "[Desktop Entry]\nName=Mine\nExec=other\n");
        assert_eq!(fs::read_dir(home.at("home/apps")).unwrap().count(), 1);
    }

    #[test]
    fn a_command_is_read_and_an_id_checked() {
        for (exec, program) in [
            ("noteriv %u", "noteriv"),
            ("/opt/a/noteriv", "/opt/a/noteriv"),
            ("\"/home/me/My Apps/N.AppImage\" %U", "/home/me/My Apps/N.AppImage"),
            ("env -u X A=1 B=\"two words\" /opt/n %f", "/opt/n"),
            ("/usr/bin/env noteriv", "noteriv"),
            (r#""/home/me/a \\$ b/n""#, "/home/me/a $ b/n"),
        ] {
            assert_eq!(program_of(exec).as_deref(), Some(program), "{exec}");
        }
        assert_eq!(program_of("  "), None);
        assert_eq!(command_of("noteriv %u --flag 100%% %F"), "noteriv --flag 100%%");
        assert!(is_plain_id("mfw3k2-ab12") && !is_plain_id("") && !is_plain_id("a b") && !is_plain_id("a;rm") && !is_plain_id("a\nb"));
    }
}
