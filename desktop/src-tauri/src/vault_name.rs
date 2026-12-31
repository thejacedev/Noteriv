//! A vault's name and icon, kept in the vault itself (issues 173 and 184): in
//! `.noteriv/vault.json`, so that a folder opened as a vault again, or on
//! another computer it was moved to, has them and the setup does not ask.
//!
//! The list of vaults in the app's own settings stays what the app goes by.
//! The name here is only read when a folder is about to become a vault, the
//! icon each time the vault is opened. Git sync leaves the file out (see
//! `DEVICE_FILES` in `commands_git.rs`): two computers may call the same vault
//! by different names.

use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

/// A name is one short line. The file may have come with a folder from
/// somewhere else, so what it says is made to fit.
const MAX_CHARS: usize = 100;
/// An icon is one emoji, and the longest of those is a family of ten. The page
/// shows nothing for a text that is not an emoji.
const MAX_ICON_CHARS: usize = 24;
/// Nothing the app writes comes near this.
const MAX_FILE_BYTES: u64 = 64 * 1024;

fn file(vault: &Path) -> PathBuf {
    vault.join(".noteriv").join("vault.json")
}

fn fields(vault: &Path) -> Map<String, Value> {
    let path = file(vault);
    if !fs::metadata(&path).is_ok_and(|meta| meta.is_file() && meta.len() <= MAX_FILE_BYTES) {
        return Map::new();
    }
    fs::read_to_string(&path)
        .ok()
        .and_then(|text| serde_json::from_str::<Map<String, Value>>(&text).ok())
        .unwrap_or_default()
}

fn one_line(name: &str) -> Option<String> {
    let line: String = name.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let line = line.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = line.chars().take(MAX_CHARS).collect();
    Some(short.trim_end().to_string()).filter(|name| !name.is_empty())
}

/// The name a folder says it has.
pub fn saved(vault: &Path) -> Option<String> {
    one_line(fields(vault).get("name")?.as_str()?)
}

/// The icon a folder says it has.
pub fn saved_icon(vault: &Path) -> Option<String> {
    icon_of(fields(vault).get("icon")?.as_str()?)
}

/// A text that can be an icon: one short word.
pub fn icon_of(text: &str) -> Option<String> {
    one_line(text).filter(|icon| icon.chars().count() <= MAX_ICON_CHARS && !icon.contains(' '))
}

/// Writes the name into the vault.
pub fn save(vault: &Path, name: &str) {
    let Some(name) = one_line(name) else { return };
    if saved(vault).as_deref() != Some(&name) {
        write(vault, "name", Some(name));
    }
}

/// Writes the icon into the vault, or takes it out.
pub fn save_icon(vault: &Path, icon: Option<&str>) {
    let icon = icon.and_then(icon_of);
    if icon.is_none() && !fields(vault).contains_key("icon") || icon.is_some() && saved_icon(vault) == icon {
        return;
    }
    write(vault, "icon", icon);
}

/// A folder that is not there (a drive that is not connected) or cannot be
/// written to is left as it is.
fn write(vault: &Path, field: &str, value: Option<String>) {
    if !vault.is_dir() {
        return;
    }
    let mut fields = fields(vault);
    match value {
        Some(value) => fields.insert(field.into(), Value::String(value)),
        None => fields.remove(field),
    };
    let path = file(vault);
    // Only the last folder: never the vault's own.
    if let Some(folder) = path.parent().filter(|folder| !folder.exists()) {
        let _ = fs::create_dir(folder);
    }
    if let Ok(text) = serde_json::to_string_pretty(&Value::Object(fields)) {
        if let Err(e) = fs::write(&path, text + "\n") {
            log::info!("the vault's {field} was not saved in it: {e}");
        }
    }
}

/// The same, for a vault that has no name in it yet: one from before 4.10.0.
pub fn remember(vault: &Path, name: &str) {
    if saved(vault).is_none() {
        save(vault, name);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("noteriv-vault-name-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_name_is_kept_in_the_vault_and_found_again() {
        let vault = folder("kept");
        assert_eq!(saved(&vault), None);
        save(&vault, "Zoë's notes “2027”");
        assert_eq!(saved(&vault).as_deref(), Some("Zoë's notes “2027”"));
        // Another vault list may have it under another name. The first stays.
        remember(&vault, "Other");
        assert_eq!(saved(&vault).as_deref(), Some("Zoë's notes “2027”"));
        save(&vault, "Other");
        assert_eq!(saved(&vault).as_deref(), Some("Other"));
        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn an_icon_is_kept_beside_the_name_and_taken_out_again() {
        let vault = folder("icon");
        // Nothing to take out: no file is made for it.
        save_icon(&vault, None);
        assert!(!file(&vault).exists());
        save(&vault, "Planner");
        save_icon(&vault, Some(" 💼 "));
        assert_eq!(saved_icon(&vault).as_deref(), Some("💼"));
        assert_eq!(saved(&vault).as_deref(), Some("Planner"));
        save(&vault, "Work");
        assert_eq!(saved_icon(&vault).as_deref(), Some("💼"));
        save_icon(&vault, None);
        assert_eq!(saved_icon(&vault), None);
        assert_eq!(fs::read_to_string(file(&vault)).unwrap(), "{\n  \"name\": \"Work\"\n}\n");
        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn an_icon_is_one_short_word() {
        assert_eq!(icon_of("👨‍👩‍👧‍👦").as_deref(), Some("👨‍👩‍👧‍👦"));
        assert_eq!(icon_of("🏴󠁧󠁢󠁳󠁣󠁴󠁿").as_deref(), Some("🏴󠁧󠁢󠁳󠁣󠁴󠁿"));
        assert_eq!(icon_of(""), None);
        assert_eq!(icon_of("two words"), None);
        assert_eq!(icon_of(&"💼".repeat(200)), None);
        let vault = folder("odd-icon");
        fs::create_dir(vault.join(".noteriv")).unwrap();
        for text in [r#"{"icon": 7}"#, r#"{"icon": ""}"#, r#"{"icon": null}"#, r#"{"name": "Work"}"#] {
            fs::write(file(&vault), text).unwrap();
            assert_eq!(saved_icon(&vault), None, "{text}");
        }
        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn what_else_the_file_holds_is_kept() {
        let vault = folder("fields");
        fs::create_dir(vault.join(".noteriv")).unwrap();
        fs::write(file(&vault), r#"{"color": "red", "name": 7}"#).unwrap();
        assert_eq!(saved(&vault), None);
        remember(&vault, "Work");
        assert_eq!(fields(&vault).get("color"), Some(&Value::from("red")));
        assert_eq!(saved(&vault).as_deref(), Some("Work"));
        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn a_name_from_elsewhere_is_made_to_fit() {
        assert_eq!(one_line("  My\n\tnotes\u{7}  ").as_deref(), Some("My notes"));
        assert_eq!(one_line(" \n "), None);
        assert_eq!(one_line(&"é".repeat(500)).unwrap().chars().count(), MAX_CHARS);
        let vault = folder("odd");
        fs::create_dir(vault.join(".noteriv")).unwrap();
        for text in ["", "[]", "{", r#"{"name": ""}"#, "\"Work\""] {
            fs::write(file(&vault), text).unwrap();
            assert_eq!(saved(&vault), None, "{text}");
        }
        fs::write(file(&vault), format!(r#"{{"name": "Work", "x": "{}"}}"#, "a".repeat(70_000))).unwrap();
        assert_eq!(saved(&vault), None);
        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn a_vault_that_is_not_there_is_not_made() {
        let vault = folder("gone");
        fs::remove_dir_all(&vault).unwrap();
        save(&vault, "Work");
        assert!(!vault.exists());
    }
}
