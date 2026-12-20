//! Export as .zip (issue 112): a folder, the whole vault, or one note with
//! the files it embeds, as an archive where the user says.
//!
//! What goes in is what the app's file list shows. Hidden files and folders
//! (".git", ".trash", ".noteriv" and the like) stay out: they hold the
//! vault's history, deleted notes and settings, not notes. Links to other
//! places are not followed into folders, and whatever could not be packed is
//! named in the result, so nothing is missing without a word.

use std::collections::HashSet;
use std::fs::{self, FileType};
use std::io::{self, BufWriter, Read, Seek, Write};
use std::path::{Path, PathBuf};

use atomicwrites::{AllowOverwrite, AtomicFile};
use chrono::{DateTime, Datelike, Local, Timelike};
use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::links::{embedded_files, is_note, list_vault, Index};

#[derive(Debug, Deserialize)]
pub struct ExportZipInput {
    #[serde(rename = "vaultPath")]
    pub vault_path: String,
    /// The folder or note to export; the vault itself for all of it.
    #[serde(rename = "sourcePath")]
    pub source_path: String,
    /// The archive to write, as picked in the save dialog.
    #[serde(rename = "destPath")]
    pub dest_path: String,
}

#[derive(Debug, Default, Serialize)]
pub struct ExportZipResult {
    pub ok: bool,
    pub error: Option<String>,
    /// How many files the archive holds, folders not counted.
    pub files: usize,
    /// What could not be packed, by its path in the archive.
    #[serde(rename = "leftOut")]
    pub left_out: Vec<String>,
}

impl ExportZipResult {
    pub fn refused(error: impl Into<String>) -> Self {
        ExportZipResult {
            error: Some(error.into()),
            ..Default::default()
        }
    }
}

/// One thing to pack: where it is, and its path in the archive.
struct Entry {
    path: PathBuf,
    name: String,
    folder: bool,
}

#[derive(Default)]
struct Plan {
    entries: Vec<Entry>,
    left_out: Vec<String>,
}

/// Whether a linked file may be read; see `PathScope::may_visit`.
type MayVisit<'a> = &'a dyn Fn(&FileType, &Path) -> bool;

pub fn export_zip(args: &ExportZipInput, may_visit: MayVisit) -> ExportZipResult {
    let source = Path::new(&args.source_path);
    let dest = Path::new(&args.dest_path);
    let plan = if source.is_dir() {
        plan_folder(source, dest, may_visit)
    } else if source.is_file() {
        plan_note(Path::new(&args.vault_path), source)
    } else {
        return ExportZipResult::refused("It is not there any more.");
    };
    let Plan {
        entries,
        mut left_out,
    } = plan;

    // Written beside its place and then moved there: an export that fails
    // leaves no half archive, and an archive already there stays as it was.
    let written = AtomicFile::new(dest, AllowOverwrite)
        .write(|file| write_archive(BufWriter::new(file), &entries, &mut left_out));
    match written {
        Ok(files) => ExportZipResult {
            ok: true,
            error: None,
            files,
            left_out,
        },
        Err(atomicwrites::Error::Internal(error) | atomicwrites::Error::User(error)) => {
            ExportZipResult::refused(format!("The archive could not be written: {error}."))
        }
    }
}

/// A folder and everything in it, under the folder's own name, so unpacking
/// the archive gives the folder back.
fn plan_folder(source: &Path, dest: &Path, may_visit: MayVisit) -> Plan {
    let top = source
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Vault".to_string());
    let mut plan = Plan::default();
    plan.entries.push(Entry {
        path: source.to_path_buf(),
        name: top.clone(),
        folder: true,
    });
    walk(source, &top, dest, may_visit, &mut plan);
    plan
}

fn walk(dir: &Path, prefix: &str, dest: &Path, may_visit: MayVisit, plan: &mut Plan) {
    let Ok(read) = fs::read_dir(dir) else {
        plan.left_out.push(format!("{prefix}/"));
        return;
    };
    let mut found: Vec<fs::DirEntry> = read.flatten().collect();
    found.sort_by_key(|entry| entry.file_name());
    for entry in found {
        let file_name = entry.file_name().to_string_lossy().into_owned();
        if file_name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let name = format!("{prefix}/{file_name}");
        let Ok(file_type) = entry.file_type() else {
            plan.left_out.push(name);
            continue;
        };
        if file_type.is_dir() {
            plan.entries.push(Entry {
                path: path.clone(),
                name: name.clone(),
                folder: true,
            });
            walk(&path, &name, dest, may_visit, plan);
            continue;
        }
        // A link to a file is packed as that file, when the app may read it.
        // A link to a folder is not followed: it can lead anywhere, back to
        // this folder too.
        let is_file = if file_type.is_symlink() {
            path.is_file() && may_visit(&file_type, &path)
        } else {
            file_type.is_file()
        };
        if !is_file {
            plan.left_out.push(name);
        } else if !is_same_place(&path, dest) {
            plan.entries.push(Entry {
                path,
                name,
                folder: false,
            });
        }
    }
}

/// Whether a file found in the folder is the archive being replaced.
fn is_same_place(path: &Path, dest: &Path) -> bool {
    if path == dest {
        return true;
    }
    // Looking a path up costs more than comparing names, which can differ in case.
    let same_name = match (path.file_name(), dest.file_name()) {
        (Some(a), Some(b)) => {
            a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
        }
        _ => false,
    };
    same_name && matches!((path.canonicalize(), dest.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

/// A note with the files it embeds, and those that notes embedded in it
/// embed in turn. The files keep their places in the vault, so the note's
/// links to them still work where the archive is unpacked; a note that embeds
/// nothing is alone at the top.
fn plan_note(vault: &Path, note: &Path) -> Plan {
    let mut plan = Plan::default();
    let mut wanted: Vec<String> = Vec::new();
    if let Some(rel) = path_in_vault(vault, note) {
        let index = Index::new(&list_vault(vault));
        let mut seen: HashSet<String> = HashSet::from([rel.clone()]);
        wanted.push(rel);
        let mut at = 0;
        while at < wanted.len() {
            let this = wanted[at].clone();
            at += 1;
            if !is_note(&this) {
                continue;
            }
            let Ok(text) = fs::read_to_string(vault.join(&this)) else {
                continue;
            };
            for file in embedded_files(&index, &this, &text) {
                if seen.insert(file.clone()) {
                    wanted.push(file);
                }
            }
        }
    }
    if wanted.len() > 1 {
        plan.entries.extend(wanted.into_iter().map(|name| Entry {
            path: vault.join(&name),
            name,
            folder: false,
        }));
    } else {
        plan.entries.push(Entry {
            path: note.to_path_buf(),
            name: note
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| "note.md".to_string()),
            folder: false,
        });
    }
    plan
}

/// A file's path from the top of the vault, with "/" between folders.
fn path_in_vault(vault: &Path, file: &Path) -> Option<String> {
    let rel = file.strip_prefix(vault).ok()?;
    let parts: Vec<String> = rel
        .components()
        .map(|part| part.as_os_str().to_string_lossy().into_owned())
        .collect();
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Write the archive. A file that cannot be read is left out and named;
/// anything that goes wrong with the archive itself ends the export.
fn write_archive<W: Write + Seek>(
    out: W,
    entries: &[Entry],
    left_out: &mut Vec<String>,
) -> io::Result<usize> {
    let mut zip = ZipWriter::new(out);
    let mut files = 0;
    let mut buffer = vec![0u8; 128 * 1024];
    for entry in entries {
        let meta = fs::metadata(&entry.path).ok();
        let mut options = SimpleFileOptions::default();
        if let Some(time) = meta
            .as_ref()
            .and_then(|meta| meta.modified().ok())
            .and_then(|time| zip_time(time.into()))
        {
            options = options.last_modified_time(time);
        }
        if entry.folder {
            zip.add_directory(entry.name.as_str(), options)?;
            continue;
        }
        let Ok(mut file) = fs::File::open(&entry.path) else {
            left_out.push(entry.name.clone());
            continue;
        };
        options = options
            .compression_method(method_for(&entry.name))
            // Past 4 GB a file needs the longer kind of entry. Asked for a
            // little earlier, in case it grows while it is read.
            .large_file(meta.is_some_and(|meta| meta.len() >= 0xF000_0000));
        zip.start_file(entry.name.as_str(), options)?;
        let whole = loop {
            match file.read(&mut buffer) {
                Ok(0) => break true,
                Ok(read) => zip.write_all(&buffer[..read])?,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                Err(_) => break false,
            }
        };
        if whole {
            files += 1;
        } else {
            zip.abort_file()?;
            left_out.push(entry.name.clone());
        }
    }
    zip.finish()?.flush()?;
    Ok(files)
}

/// Pictures, sound, video and archives are packed already: they are stored
/// as they are, which is quicker and no larger.
fn method_for(name: &str) -> CompressionMethod {
    const PACKED: [&str; 26] = [
        "jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "mp3", "m4a", "aac", "ogg", "oga",
        "opus", "flac", "mp4", "m4v", "mov", "webm", "mkv", "ogv", "zip", "7z", "gz", "docx",
        "xlsx", "epub",
    ];
    let packed = name.rsplit_once('.').is_some_and(|(_, ext)| {
        let ext = ext.to_lowercase();
        PACKED.contains(&ext.as_str())
    });
    if packed {
        CompressionMethod::Stored
    } else {
        CompressionMethod::Deflated
    }
}

/// A file's time as archives keep it: the local clock, from 1980 on.
fn zip_time(time: DateTime<Local>) -> Option<zip::DateTime> {
    zip::DateTime::from_date_and_time(
        u16::try_from(time.year()).ok()?,
        u8::try_from(time.month()).ok()?,
        u8::try_from(time.day()).ok()?,
        u8::try_from(time.hour()).ok()?,
        u8::try_from(time.minute()).ok()?,
        u8::try_from(time.second()).ok()?,
    )
    .ok()
}

/// The path to write for a name typed in the save dialog. Not every system's
/// dialog adds the ".zip"; when it is added here, the dialog has not asked
/// about a file of that name, so a taken one becomes "Name 2.zip".
pub fn with_zip_extension(path: &str) -> String {
    let has_it = Path::new(path)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"));
    if has_it {
        return path.to_string();
    }
    let mut candidate = format!("{path}.zip");
    let mut count = 2;
    while fs::symlink_metadata(&candidate).is_ok() {
        candidate = format!("{path} {count}.zip");
        count += 1;
    }
    candidate
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::io::Cursor;
    use std::sync::atomic::{AtomicU32, Ordering};
    use zip::ZipArchive;

    /// An empty folder of its own for one test.
    fn scratch(name: &str) -> PathBuf {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("noteriv-{}-{n}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dunce::canonicalize(dir).unwrap()
    }

    fn write(base: &Path, rel: &str, content: impl AsRef<[u8]>) {
        let path = base.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn run(vault: &Path, source: &Path, dest: &Path) -> ExportZipResult {
        export_zip(
            &ExportZipInput {
                vault_path: vault.to_string_lossy().into_owned(),
                source_path: source.to_string_lossy().into_owned(),
                dest_path: dest.to_string_lossy().into_owned(),
            },
            &|_, path| path.canonicalize().is_ok_and(|p| p.starts_with(vault)),
        )
    }

    /// Every entry of an archive by name, folders with a "/" and no content.
    fn contents(archive: impl Read + Seek) -> BTreeMap<String, Vec<u8>> {
        let mut zip = ZipArchive::new(archive).unwrap();
        (0..zip.len())
            .map(|i| {
                let mut entry = zip.by_index(i).unwrap();
                let mut bytes = Vec::new();
                entry.read_to_end(&mut bytes).unwrap();
                (entry.name().to_string(), bytes)
            })
            .collect()
    }

    fn opened(dest: &Path) -> BTreeMap<String, Vec<u8>> {
        contents(fs::File::open(dest).unwrap())
    }

    fn names(of: &BTreeMap<String, Vec<u8>>) -> Vec<&str> {
        of.keys().map(String::as_str).collect()
    }

    #[test]
    fn a_folder_is_packed_under_its_own_name_without_hidden_files() {
        let vault = scratch("zip-folder");
        let out = scratch("zip-folder-out").join("Projects.zip");
        write(&vault, "Other.md", "not this one");
        write(&vault, "Projects/Plan.md", "# Plan\nFünf Äpfel 🍏\n");
        write(&vault, "Projects/Älter/Übung 🐥.md", "hello");
        write(&vault, "Projects/photo.png", [0u8, 159, 146, 150]);
        write(&vault, "Projects/.secret.md", "hidden");
        write(&vault, "Projects/.git/config", "hidden");
        fs::create_dir_all(vault.join("Projects/Empty")).unwrap();

        let result = run(&vault, &vault.join("Projects"), &out);
        assert!(result.ok, "{:?}", result.error);
        assert_eq!(result.files, 3);
        assert!(result.left_out.is_empty());
        let packed = opened(&out);
        assert_eq!(
            names(&packed),
            [
                "Projects/",
                "Projects/Empty/",
                "Projects/Plan.md",
                "Projects/photo.png",
                "Projects/Älter/",
                "Projects/Älter/Übung 🐥.md",
            ]
        );
        assert_eq!(packed["Projects/Plan.md"], "# Plan\nFünf Äpfel 🍏\n".as_bytes());
        assert_eq!(packed["Projects/photo.png"], [0u8, 159, 146, 150]);
    }

    #[test]
    fn the_whole_vault_leaves_its_hidden_folders_and_the_archive_out() {
        let vault = scratch("zip-vault");
        write(&vault, "Note.md", "note");
        write(&vault, ".git/HEAD", "ref");
        write(&vault, ".trash/Old.md", "old");
        write(&vault, ".noteriv/workspace.json", "{}");
        // The archive of an earlier export, in the vault itself.
        let out = vault.join("Backup.zip");
        fs::write(&out, "an older archive").unwrap();
        write(&vault, "Sub/Backup.zip", "another file of that name");

        let result = run(&vault, &vault, &out);
        assert!(result.ok, "{:?}", result.error);
        let top = vault.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(
            names(&opened(&out)),
            [
                format!("{top}/"),
                format!("{top}/Note.md"),
                format!("{top}/Sub/"),
                format!("{top}/Sub/Backup.zip"),
            ]
        );
        // Nothing is left beside it, and the vault is as it was.
        let mut left: Vec<String> = fs::read_dir(&vault)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, [".git", ".noteriv", ".trash", "Backup.zip", "Note.md", "Sub"]);
    }

    #[test]
    fn a_note_brings_the_files_it_embeds_and_keeps_their_places() {
        let vault = scratch("zip-note");
        let out = scratch("zip-note-out").join("Plan.zip");
        write(
            &vault,
            "Projects/Plan.md",
            "![[photo.png|300]] ![chart](../files/my%20chart.svg) ![[Part#One]]\n\
             [[Linked]] [paper](../files/paper.pdf)\n\
             `![[code.png]]`\n```\n![[fenced.png]]\n```\n![[gone.png]] ![web](https://example.com/a.png)\n",
        );
        write(&vault, "Notes/Part.md", "![[talk.mp3]] ![[Plan]]");
        for file in ["photo.png", "code.png", "fenced.png", "talk.mp3", "my chart.svg", "paper.pdf"] {
            write(&vault, &format!("files/{file}"), file);
        }
        write(&vault, "Linked.md", "linked");

        let result = run(&vault, &vault.join("Projects/Plan.md"), &out);
        assert!(result.ok, "{:?}", result.error);
        assert_eq!(result.files, 5);
        assert_eq!(
            names(&opened(&out)),
            [
                "Notes/Part.md",
                "Projects/Plan.md",
                "files/my chart.svg",
                "files/photo.png",
                "files/talk.mp3",
            ]
        );
    }

    #[test]
    fn a_note_that_embeds_nothing_is_alone_at_the_top() {
        let vault = scratch("zip-lone");
        let out = scratch("zip-lone-out").join("Lone.zip");
        write(&vault, "Deep/Down/Lone.md", "[[Other]] only a link");
        write(&vault, "Other.md", "other");
        let result = run(&vault, &vault.join("Deep/Down/Lone.md"), &out);
        assert!(result.ok);
        assert_eq!(names(&opened(&out)), ["Lone.md"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_packed_only_when_it_is_a_file_the_app_may_read() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let vault = scratch("zip-links");
        let outside = scratch("zip-links-outside");
        let out = outside.join("Links.zip");
        write(&vault, "In/Real.md", "real");
        write(&outside, "secret.txt", "secret");
        symlink(vault.join("In/Real.md"), vault.join("In/Alias.md")).unwrap();
        symlink(outside.join("secret.txt"), vault.join("In/Out.txt")).unwrap();
        symlink(&vault, vault.join("In/Loop")).unwrap();
        symlink(vault.join("gone"), vault.join("In/Broken")).unwrap();

        let result = run(&vault, &vault.join("In"), &out);
        assert!(result.ok, "{:?}", result.error);
        let packed = opened(&out);
        assert_eq!(names(&packed), ["In/", "In/Alias.md", "In/Real.md"]);
        assert_eq!(packed["In/Alias.md"], b"real");
        assert_eq!(result.left_out, ["In/Broken", "In/Loop", "In/Out.txt"]);
        // An ordinary file, not one only its maker can read.
        let plain = outside.join("plain");
        fs::write(&plain, "").unwrap();
        let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&out), mode(&plain));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_cannot_be_read_is_named_and_the_rest_is_whole() {
        let dir = scratch("zip-unreadable");
        write(&dir, "a.md", "first");
        write(&dir, "z.md", "last");
        fs::create_dir_all(dir.join("broken")).unwrap();
        let entry = |path: &str, name: &str| Entry {
            path: dir.join(path),
            name: name.to_string(),
            folder: false,
        };
        // Opening a folder as a file works here, and reading it fails: what a
        // failing disk looks like. It is the last entry once, and not once.
        for order in [["a.md", "broken", "z.md"], ["a.md", "z.md", "broken"]] {
            let entries: Vec<Entry> = order.iter().map(|name| entry(name, name)).collect();
            let mut left_out = Vec::new();
            let mut out = Cursor::new(Vec::new());
            let files = write_archive(&mut out, &entries, &mut left_out).unwrap();
            assert_eq!(files, 2);
            assert_eq!(left_out, ["broken"]);
            let packed = contents(out);
            assert_eq!(names(&packed), ["a.md", "z.md"]);
            assert_eq!(packed["z.md"], b"last");
        }
        let mut left_out = Vec::new();
        let gone = [entry("a.md", "a.md"), entry("gone.md", "gone.md")];
        let mut out = Cursor::new(Vec::new());
        assert_eq!(write_archive(&mut out, &gone, &mut left_out).unwrap(), 1);
        assert_eq!(left_out, ["gone.md"]);
    }

    #[test]
    fn an_export_that_fails_says_so_and_changes_nothing() {
        let vault = scratch("zip-fails");
        write(&vault, "Note.md", "note");
        let gone = run(&vault, &vault.join("Gone.md"), &vault.join("x.zip"));
        assert!(!gone.ok && gone.error.is_some());
        let nowhere = run(&vault, &vault, &vault.join("no such folder/x.zip"));
        assert!(!nowhere.ok && nowhere.error.is_some());
        assert_eq!(fs::read_dir(&vault).unwrap().count(), 1);
    }

    #[test]
    fn pictures_are_stored_and_text_is_packed() {
        assert_eq!(method_for("a/Photo.JPG"), CompressionMethod::Stored);
        assert_eq!(method_for("talk.mp3"), CompressionMethod::Stored);
        assert_eq!(method_for("Note.md"), CompressionMethod::Deflated);
        assert_eq!(method_for("no extension"), CompressionMethod::Deflated);
    }

    #[test]
    fn a_name_without_the_extension_gets_it_and_takes_no_other_file() {
        let dir = scratch("zip-name");
        let at = |name: &str| dir.join(name).to_string_lossy().into_owned();
        assert_eq!(with_zip_extension(&at("A.zip")), at("A.zip"));
        assert_eq!(with_zip_extension(&at("A.ZIP")), at("A.ZIP"));
        assert_eq!(with_zip_extension(&at("A")), at("A.zip"));
        assert_eq!(with_zip_extension(&at("v1.2")), at("v1.2.zip"));
        fs::write(dir.join("A.zip"), "").unwrap();
        fs::write(dir.join("A 2.zip"), "").unwrap();
        assert_eq!(with_zip_extension(&at("A")), at("A 3.zip"));
    }
}
