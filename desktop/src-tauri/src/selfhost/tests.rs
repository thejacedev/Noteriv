use super::*;
use api::{generate, Tree};
use std::{
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
};

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(generate("selfhost-test-"));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn origin_and_secret_types_are_checked_before_connecting() {
    let key = generate("nv1_");
    let token = generate("nd1_");
    for url in [
        "http://example.org",
        "https://user:pass@example.org",
        "https://example.org/route",
        "file:///tmp/foo",
    ] {
        assert!(Remote::new(url, &token, &key).is_err());
    }
    assert!(Remote::new("https://example.org", &key, &token).is_err());
    assert_eq!(
        api::origin(" https://EXAMPLE.org:443/ ").unwrap(),
        "https://example.org"
    );
    let mut link = Link {
        vault: digest(key.as_bytes()),
        url: "https://example.org".into(),
        path: "/vault".into(),
        pin: None,
        session_only: false,
    };
    let slot = link.slot("home").unwrap();
    assert_ne!(slot, link.slot("work").unwrap());
    link.url = "https://other.org".into();
    assert_ne!(slot, link.slot("home").unwrap());
    assert!(!serde_json::to_string(&link).unwrap().contains(&key));
}

#[test]
fn reject_unsafe_paths_collisions_and_changed_files() {
    for name in [
        "a/../b.md",
        ".noteriv/secrets.json",
        "C:/notes.md",
        "NUL.md",
        "a/.keys/x.md",
        "app.exe",
        "a\\b.md",
        "foo./x.md",
    ] {
        assert!(
            files::validate_names([name.to_string()].iter()).is_err(),
            "{name}"
        );
    }
    for names in [
        ["A.md", "a.md"],
        ["Á.md", "A\u{301}.md"],
        ["a.md", "a.md/b.md"],
    ] {
        assert!(files::validate_names(names.map(String::from).iter()).is_err());
    }
    let dir = Temp::new();
    files::apply(&dir.0, "one.md", None, Some(b"local".to_vec())).unwrap();
    assert!(files::apply(&dir.0, "one.md", Some(&digest(b"wrong")), None).is_err());
    assert!(files::apply(&dir.0, "one.md", None, Some(vec![])).is_err());
    assert_eq!(fs::read(dir.0.join("one.md")).unwrap(), b"local");
}

#[cfg(unix)]
#[test]
fn refuses_linked_files_and_folders() {
    let dir = Temp::new();
    let elsewhere = Temp::new();
    std::os::unix::fs::symlink(&elsewhere.0, dir.0.join("link")).unwrap();
    assert!(files::list(&dir.0, &mut Default::default()).is_err());
    assert!(files::apply(&dir.0, "link/escape.md", None, Some(vec![])).is_err());
    assert!(!elsewhere.0.join("escape.md").exists());
}

struct Server(Child);
impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

// SELFHOST_REPO points at a local standalone backend checkout. No personal
// settings, keyring, vaults or running service are used.
#[tokio::test]
#[ignore = "requires the standalone SelfHost repo and localhost networking"]
async fn phone_protocol_and_desktop_round_trip() -> Result<()> {
    let repo = std::env::var("SELFHOST_REPO")?;
    let server_data = Temp::new();
    let desktop = Temp::new();
    let phone = Temp::new();
    let recovery = Temp::new();
    let token = generate("nd1_");
    let second_token = generate("nd1_");
    let key = generate("nv1_");
    let mut server = Server(
        Command::new("node")
            .arg("server/start.mjs")
            .current_dir(&repo)
            .env(
                "DEVICE_HASHES",
                format!(
                    "{},{}",
                    digest(token.as_bytes()),
                    digest(second_token.as_bytes())
                ),
            )
            .env("DATA_DIR", &server_data.0)
            .env("HOST", "127.0.0.1")
            .env("PORT", "0")
            .env_remove("RAILWAY_ENVIRONMENT_ID")
            .stdout(Stdio::piped())
            .spawn()?,
    );
    let mut line = String::new();
    BufReader::new(server.0.stdout.take().unwrap()).read_line(&mut line)?;
    let port = line
        .split_whitespace()
        .last()
        .context("Server startup failed")?
        .parse::<u16>()?;
    let origin = format!("http://127.0.0.1:{port}");
    let other = || {
        let output = Command::new("node")
            .current_dir(&repo)
            .args(["client/cli.mjs", "sync"])
            .arg(&phone.0)
            .env("SYNC_URL", &origin)
            .env("DEVICE_TOKEN", &second_token)
            .env("VAULT_KEY", &key)
            .env("XDG_STATE_HOME", server_data.0.join("client-state"))
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    };
    let remote = Remote::new(&origin, &token, &key)?;
    let mut cache = files::HashCache::new();
    assert!(Remote::new(&origin, &generate("nd1_"), &key)?
        .commit(None)
        .await
        .is_err());
    assert!(remote.commit(None).await.is_err());
    let first = remote.publish(None, &Tree::new()).await?.unwrap();
    fs::create_dir(desktop.0.join("Trips"))?;
    let note = "Trips/猫 #1.md";
    fs::write(desktop.0.join(note), "first")?;
    fs::write(desktop.0.join("data.png"), [0u8, 128, 255])?;
    fs::write(desktop.0.join(".env"), "private")?;
    let (p, result) = sync::sync(&remote, &desktop.0, None, &mut cache).await?;
    assert_eq!(result.pushed, 2);
    assert!(remote.publish(Some(&first), &Tree::new()).await?.is_none());
    other();
    assert_eq!(fs::read_to_string(phone.0.join(note))?, "first");
    assert_eq!(fs::read(phone.0.join("data.png"))?, [0, 128, 255]);
    fs::write(phone.0.join(note), "phone")?;
    other();
    fs::write(desktop.0.join(note), "desktop")?;
    let (p, result) = sync::sync(&remote, &desktop.0, Some(&p), &mut cache).await?;
    assert_eq!(result.conflicts, 1);
    let copy = &result.conflict_copies[0].copy;
    assert_eq!(fs::read_to_string(desktop.0.join(copy))?, "desktop");
    assert_eq!(fs::read_to_string(desktop.0.join(note))?, "phone");
    other();
    assert_eq!(fs::read_to_string(phone.0.join(copy))?, "desktop");
    fs::remove_file(phone.0.join("data.png"))?;
    other();
    let (p, result) = sync::sync(&remote, &desktop.0, Some(&p), &mut cache).await?;
    assert_eq!(result.deleted, 1);
    assert!(desktop.0.join(".trash/data.png").exists());
    let (_, unchanged) = sync::sync(&remote, &desktop.0, Some(&p), &mut cache).await?;
    assert_eq!(unchanged.pushed + unchanged.pulled + unchanged.deleted, 0);
    assert_eq!(remote.history(None).await?.len(), 5);
    let recovered = sync::restore(&remote, 2, &recovery.0).await?;
    assert_eq!(
        fs::read_to_string(Path::new(&recovered).join(note))?,
        "first"
    );
    assert!(sync::restore(&remote, 2, &recovery.0).await.is_err());
    // An object can only be decrypted for its original filename.
    let f = remote
        .upload("one.md", &digest(b"note"), b"note".to_vec())
        .await?;
    assert!(remote.download("other.md", &f).await.is_err());
    Ok(())
}

#[test]
fn leaves_out_large_files_and_names_windows_cannot_hold() {
    let dir = Temp::new();
    fs::write(dir.0.join("fine.md"), "one").unwrap();
    // Windows itself refuses this name; elsewhere it must be left out.
    #[cfg(unix)]
    fs::write(dir.0.join("Why?.md"), "question").unwrap();
    fs::write(dir.0.join("tool.exe"), "not a kind that syncs").unwrap();
    let big = fs::File::create(dir.0.join("clip.mp4")).unwrap();
    big.set_len(api::LIMIT as u64 + 1).unwrap();
    let mut cache = files::HashCache::new();
    let listing = files::list(&dir.0, &mut cache).unwrap();
    assert_eq!(listing.files.keys().collect::<Vec<_>>(), ["fine.md"]);
    let skipped: Vec<_> = listing.skipped.keys().map(String::as_str).collect();
    if cfg!(unix) {
        assert_eq!(skipped, ["Why?.md", "clip.mp4"]);
    } else {
        assert_eq!(skipped, ["clip.mp4"]);
    }
    assert!(!files::allowed("Why?.md") && !files::allowed("a|b.md") && files::allowed("a b.md"));
    // A file written just now is read again next time; an old one is remembered.
    assert!(cache.is_empty());
    let old = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
    fs::File::options()
        .write(true)
        .open(dir.0.join("fine.md"))
        .unwrap()
        .set_modified(old)
        .unwrap();
    files::list(&dir.0, &mut cache).unwrap();
    assert_eq!(cache.len(), 1);
    fs::write(dir.0.join("fine.md"), "two").unwrap();
    let changed = files::list(&dir.0, &mut cache).unwrap();
    assert_eq!(changed.files["fine.md"], digest(b"two"));
}

fn start_server(repo: &str, data: &Path, hashes: &str, keep_revisions: &str) -> Result<(Server, String)> {
    let mut server = Server(
        Command::new("node")
            .arg("server/start.mjs")
            .current_dir(repo)
            .env("DEVICE_HASHES", hashes)
            .env("DATA_DIR", data)
            .env("HOST", "127.0.0.1")
            .env("PORT", "0")
            .env("HISTORY_DAYS", "0")
            .env("HISTORY_REVISIONS", keep_revisions)
            .env_remove("RAILWAY_ENVIRONMENT_ID")
            .stdout(Stdio::piped())
            .spawn()?,
    );
    let mut line = String::new();
    BufReader::new(server.0.stdout.take().unwrap()).read_line(&mut line)?;
    let port = line
        .split_whitespace()
        .last()
        .context("Server startup failed")?
        .parse::<u16>()?;
    Ok((server, format!("http://127.0.0.1:{port}")))
}

// The server removes old history on startup. A desktop whose last synced
// revision is gone merges as on a first sync and deletes nothing.
#[tokio::test]
#[ignore = "requires the standalone SelfHost repo and localhost networking"]
async fn a_removed_revision_merges_like_a_first_sync() -> Result<()> {
    let repo = std::env::var("SELFHOST_REPO")?;
    let data = Temp::new();
    let desktop = Temp::new();
    let token = generate("nd1_");
    let key = generate("nv1_");
    let hashes = digest(token.as_bytes());
    let (server, origin) = start_server(&repo, &data.0, &hashes, "1000")?;
    let remote = Remote::new(&origin, &token, &key)?;
    let mut cache = files::HashCache::new();
    remote.publish(None, &Tree::new()).await?.unwrap();
    fs::write(desktop.0.join("kept.md"), "same everywhere")?;
    let (pin, _) = sync::sync(&remote, &desktop.0, None, &mut cache).await?;
    // Another device's changes, made here with a second folder.
    let other = Temp::new();
    let mut other_cache = files::HashCache::new();
    let (mut other_pin, _) = sync::sync(&remote, &other.0, None, &mut other_cache).await?;
    for n in 0..3 {
        fs::write(other.0.join(format!("new {n}.md")), "from elsewhere")?;
        other_pin = sync::sync(&remote, &other.0, Some(&other_pin), &mut other_cache).await?.0;
    }
    drop(server);
    let (_server, origin) = start_server(&repo, &data.0, &hashes, "1")?;
    let remote = Remote::new(&origin, &token, &key)?;
    assert_eq!(remote.history(None).await?.len(), 1);
    fs::write(desktop.0.join("offline.md"), "written while away")?;
    let (_, outcome) = sync::sync(&remote, &desktop.0, Some(&pin), &mut cache).await?;
    assert_eq!(outcome.deleted, 0);
    assert_eq!(outcome.pushed, 1);
    assert_eq!(fs::read_to_string(desktop.0.join("new 2.md"))?, "from elsewhere");
    assert_eq!(fs::read_to_string(desktop.0.join("kept.md"))?, "same everywhere");
    Ok(())
}
