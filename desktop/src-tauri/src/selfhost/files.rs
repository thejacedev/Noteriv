use super::api::{digest, LIMIT};
use crate::sync_webdav::{move_to_trash_if_unchanged, safe_rel, stat_local, SyncFilter};
use anyhow::{bail, ensure, Context, Result};
use atomicwrites::{AllowOverwrite, AtomicFile, DisallowOverwrite};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
use unicode_normalization::UnicodeNormalization;

pub(super) type Hashes = BTreeMap<String, String>;

/// What one look at the vault found: the files that sync, and the files of a
/// kind that syncs that were left out, each with the reason.
#[derive(Default)]
pub(super) struct Listing {
    pub files: Hashes,
    pub skipped: BTreeMap<String, String>,
}

/// A file's hash with the size and time it had when it was read, so the next
/// look at the vault reads only the files that changed since.
#[derive(Clone)]
pub(super) struct Seen {
    size: u64,
    mtime_ms: u64,
    hash: String,
}

pub(super) type HashCache = BTreeMap<String, Seen>;

fn filter() -> SyncFilter {
    SyncFilter {
        audio: true,
        video: true,
        ..Default::default()
    }
}

// One rule on every device: a name that Windows cannot hold is never sent, so
// it can never stop a Windows device's sync.
pub(super) fn allowed(path: &str) -> bool {
    safe_rel(path)
        && path.encode_utf16().count() <= 4096
        && filter().allows(path)
        && !path
            .chars()
            .any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') || c < ' ')
        && path.split('/').all(|part| {
            let stem = part
                .split('.')
                .next()
                .unwrap_or_default()
                .to_ascii_lowercase();
            !part.starts_with('.')
                && !part.ends_with([' ', '.'])
                && !matches!(
                    stem.as_str(),
                    "node_modules" | "con" | "prn" | "aux" | "nul"
                )
                && !(stem.len() == 4
                    && (stem.starts_with("com") || stem.starts_with("lpt"))
                    && matches!(stem.as_bytes()[3], b'1'..=b'9'))
        })
}

pub(super) fn validate_names<'a>(names: impl Iterator<Item = &'a String>) -> Result<()> {
    let mut seen = BTreeSet::new();
    for path in names {
        ensure!(allowed(path), "Unsupported or unsafe file path.");
        ensure!(
            seen.insert(path.nfc().collect::<String>().to_lowercase()),
            "Two names would collide on another device."
        );
    }
    for path in &seen {
        for (index, _) in path.match_indices('/') {
            ensure!(
                !seen.contains(&path[..index]),
                "A file and a folder share a name."
            );
        }
    }
    Ok(())
}

fn checked(root: &Path, path: &str) -> Result<PathBuf> {
    ensure!(allowed(path), "Unsupported or unsafe file path.");
    let mut current = root.to_owned();
    let mut parts = path.split('/').peekable();
    while let Some(part) = parts.next() {
        current.push(part);
        match fs::symlink_metadata(&current) {
            Ok(meta) => ensure!(
                if parts.peek().is_some() {
                    meta.is_dir()
                } else {
                    meta.is_file()
                },
                "Symlink or incompatible path in vault: {path}"
            ),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
    }
    Ok(current)
}

pub(super) fn read(root: &Path, path: &str) -> Result<Vec<u8>> {
    let file = fs::File::open(checked(root, path)?)?;
    let mut bytes = Vec::new();
    file.take(LIMIT as u64 + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= LIMIT, "File exceeds 32 MiB: {path}");
    Ok(bytes)
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// List the vault. A file is read only when its size or time differs from
/// `cache`, which is replaced by what this look found.
pub(super) fn list(root: &Path, cache: &mut HashCache) -> Result<Listing> {
    struct Walk<'a> {
        root: &'a Path,
        old: &'a HashCache,
        new: HashCache,
        out: Listing,
    }
    fn walk(w: &mut Walk, dir: &Path, prefix: &str) -> Result<()> {
        for item in fs::read_dir(dir)? {
            let item = item?;
            let name = item
                .file_name()
                .into_string()
                .map_err(|_| anyhow::anyhow!("A filename is not valid UTF-8."))?;
            if name.starts_with('.') || name == "node_modules" {
                continue;
            }
            let path = format!("{prefix}{name}");
            let kind = item.file_type()?;
            ensure!(
                !kind.is_symlink(),
                "SelfHost cannot sync a symbolic link: {path}"
            );
            if kind.is_dir() {
                walk(w, &item.path(), &format!("{path}/"))?;
                continue;
            }
            if !filter().allows(&path) {
                continue;
            }
            if !allowed(&path) {
                w.out.skipped.insert(
                    path,
                    "its name has a character that Windows can't use (< > : \" | ? * or a control character), or ends in a space or dot, or is a reserved name. Rename it to sync it.".into(),
                );
                continue;
            }
            let Some(stat) = stat_local(&item.path()) else {
                bail!("A file disappeared during sync: {path}. Sync again.");
            };
            if stat.size > LIMIT as u64 {
                w.out.skipped.insert(path, "it is larger than 32 MiB.".into());
                continue;
            }
            let cached = w
                .old
                .get(&path)
                .filter(|seen| seen.size == stat.size && seen.mtime_ms == stat.mtime_ms);
            let (hash, keep) = match cached {
                Some(seen) => (seen.hash.clone(), true),
                None => {
                    let read_at = now_ms();
                    // A write in the same clock tick as this read would keep
                    // the time and size: remember only times that were already old.
                    (
                        digest(&read(w.root, &path)?),
                        stat.mtime_ms + 2000 < read_at,
                    )
                }
            };
            if keep {
                let seen = Seen {
                    size: stat.size,
                    mtime_ms: stat.mtime_ms,
                    hash: hash.clone(),
                };
                w.new.insert(path.clone(), seen);
            }
            w.out.files.insert(path, hash);
        }
        Ok(())
    }
    let mut w = Walk {
        root,
        old: cache,
        new: HashCache::new(),
        out: Listing::default(),
    };
    walk(&mut w, root, "")?;
    let Walk { new, out, .. } = w;
    *cache = new;
    Ok(out)
}

pub(super) fn write(path: &Path, data: &[u8], replace: bool) -> Result<()> {
    fs::create_dir_all(path.parent().context("Missing parent directory.")?)?;
    let policy = if replace {
        AllowOverwrite
    } else {
        DisallowOverwrite
    };
    AtomicFile::new(path, policy).write(|f| f.write_all(data))?;
    Ok(())
}

// Compare with the scanned content again after the network round trip. A
// concurrent edit stops this run and leaves the last completed pin intact.
pub(super) fn apply(
    root: &Path,
    path: &str,
    expected: Option<&String>,
    bytes: Option<Vec<u8>>,
) -> Result<()> {
    let target = checked(root, path)?;
    let guard = crate::commands_fs::lock_file_mutations();
    let stat = stat_local(&target);
    let hash = if target.try_exists()? {
        Some(digest(&read(root, path)?))
    } else {
        None
    };
    ensure!(
        hash.as_ref() == expected,
        "Local file changed during sync: {path}. Sync again."
    );
    if let Some(bytes) = bytes {
        write(&target, &bytes, expected.is_some())?;
    } else {
        for dir in [".trash", ".noteriv", ".noteriv/trash-info"] {
            let p = root.join(dir);
            if p.try_exists()? && !fs::symlink_metadata(p)?.is_dir() {
                bail!("Unsafe trash folder.");
            }
        }
        // The shared trash helper takes the mutation lock and checks the stat again.
        drop(guard);
        let moved = move_to_trash_if_unchanged(root, path, &stat.context("File missing.")?)
            .map_err(anyhow::Error::msg)?;
        ensure!(
            moved,
            "File changed before it could move to trash. Sync again."
        );
    }
    Ok(())
}
