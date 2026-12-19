use super::{
    api::{digest, Commit, Missing, Remote, Tree},
    files::{self, HashCache, Hashes},
};
use crate::sync_webdav::{ConflictCopy, Outcome};
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, path::Path};

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Pin {
    pub commit: Commit,
    fingerprint: String,
}

fn fingerprint(hashes: &Hashes) -> Result<String> {
    Ok(digest(&serde_json::to_vec(hashes)?))
}

fn conflict_path(path: &str, hash: &str, local: &Hashes, next: &Tree, base: &Tree) -> String {
    let (stem, extension) = path.rsplit_once('.').expect("validated file has extension");
    for n in 1.. {
        let suffix = if n == 1 {
            String::new()
        } else {
            format!("-{n}")
        };
        let copy = format!("{stem} (conflict {}{suffix}).{extension}", &hash[..10]);
        // A lost response after a successful publish should not duplicate the copy.
        let existing = next.get(&copy);
        if (existing.is_none() && !local.contains_key(&copy))
            || (existing.is_some_and(|f| f.hash == hash)
                && local
                    .get(&copy)
                    .map_or(!base.contains_key(&copy), |value| value == hash))
        {
            return copy;
        }
    }
    unreachable!()
}

pub(super) async fn sync(
    remote: &Remote,
    root: &Path,
    pin: Option<&Pin>,
    cache: &mut HashCache,
) -> Result<(Pin, Outcome)> {
    for _ in 0..3 {
        let current = remote.commit(None).await?;
        let mut outcome = Outcome::default();
        if let Some(pin) = pin {
            let old = &pin.commit;
            remote.validate(old)?;
            ensure!(
                current.revision >= old.revision
                    && (current.revision != old.revision
                        || (current.head == old.head && current.parent == old.parent))
                    && (current.revision != old.revision + 1
                        || current.parent.as_ref() == Some(&old.head)),
                "Server history changed or went backwards. Sync stopped."
            );
        }
        let listing = files::list(root, cache)?;
        let local = &listing.files;
        // Files this device leaves out, and names on the server it cannot
        // hold, are left as they are on both sides and are not in the pin.
        outcome.errors = listing
            .skipped
            .iter()
            .map(|(path, why)| format!("{path} was not synced: {why}"))
            .collect();
        if let Some(pin) = pin {
            if pin.commit.head == current.head
                && pin.commit.revision == current.revision
                && pin.fingerprint == fingerprint(local)?
            {
                return Ok((pin.clone(), outcome));
            }
        }
        let server = remote.tree(&current).await?;
        let prior;
        let base = match pin {
            Some(p) if p.commit.head == current.head => &server,
            Some(p) => {
                // The server keeps only recent history. Without the last
                // synced revision nothing counts as deleted: files are
                // merged as on a first sync, with conflict copies.
                prior = match remote.tree(&p.commit).await {
                    Err(e) if e.downcast_ref::<Missing>().is_some() => Tree::new(),
                    other => other?,
                };
                &prior
            }
            None => {
                prior = Tree::new();
                &prior
            }
        };
        let held: BTreeSet<&String> = listing
            .skipped
            .keys()
            .chain(server.keys().filter(|path| !files::allowed(path)))
            .collect();
        let names: BTreeSet<_> = local
            .keys()
            .chain(server.keys())
            .filter(|path| !held.contains(path))
            .cloned()
            .collect();
        files::validate_names(names.iter())?;
        let mut next = server.clone();
        for path in &names {
            let here = local.get(path);
            let there = server.get(path).map(|file| &file.hash);
            let old = base.get(path).map(|file| &file.hash);
            if here == there || here == old {
                continue;
            }
            let Some(hash) = here else {
                // Never infer a mass deletion from an empty local listing.
                if there == old && !local.is_empty() {
                    next.remove(path);
                    outcome.deleted += 1;
                }
                continue;
            };
            let dest = if there.is_some() && there != old {
                let copy = conflict_path(path, hash, local, &next, base);
                outcome.conflict_copies.push(ConflictCopy {
                    note: path.clone(),
                    copy: copy.clone(),
                    in_vault: true,
                });
                outcome.conflicts += 1;
                if next.contains_key(&copy) {
                    continue;
                }
                copy
            } else {
                path.clone()
            };
            let entry = remote.upload(&dest, hash, files::read(root, path)?).await?;
            next.insert(dest, entry);
            outcome.pushed += 1;
        }

        // Compare-and-swap failed? Nothing on disk changed. Fetch the new
        // head and merge both devices' edits against our same previous pin.
        let commit = if outcome.pushed + outcome.deleted > 0 {
            let Some(committed) = remote.publish(Some(&current), &next).await? else {
                continue;
            };
            committed
        } else {
            current
        };

        // Write conflict copies before replacing their original files.
        let mut applied = BTreeSet::new();
        for path in outcome
            .conflict_copies
            .iter()
            .map(|c| &c.copy)
            .chain(next.keys())
            .chain(local.keys())
        {
            if held.contains(path) || !applied.insert(path) {
                continue;
            }
            let here = local.get(path);
            let file = next.get(path);
            if here == file.map(|f| &f.hash) {
                continue;
            }
            let bytes = if let Some(file) = file {
                outcome.pulled += 1;
                Some(remote.download(path, file).await?)
            } else {
                outcome.deleted += 1;
                None
            };
            files::apply(root, path, here, bytes)?;
        }
        let hashes = next
            .iter()
            .filter(|(name, _)| !held.contains(name))
            .map(|(name, file)| (name.clone(), file.hash.clone()))
            .collect();
        return Ok((
            Pin {
                commit,
                fingerprint: fingerprint(&hashes)?,
            },
            outcome,
        ));
    }
    bail!("Another device keeps pushing changes. Sync again in a moment.")
}

pub(super) async fn restore(remote: &Remote, revision: u64, parent: &Path) -> Result<String> {
    let commit = remote.commit(Some(revision)).await?;
    let tree = remote.tree(&commit).await?;
    let dest = parent.join(format!("Notervv revision {revision}"));
    std::fs::create_dir(&dest)
        .context("Could not create a new recovery folder. Choose another location.")?;
    // A name this device cannot hold is not recovered here.
    for (path, file) in tree.into_iter().filter(|(path, _)| files::allowed(path)) {
        let bytes = remote.download(&path, &file).await?;
        files::apply(&dest, &path, None, Some(bytes))?;
    }
    Ok(dest.to_string_lossy().into_owned())
}
