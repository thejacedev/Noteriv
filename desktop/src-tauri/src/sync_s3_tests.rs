use super::*;
use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex};

const SECRET: &str = "not-a-real-secret";

// ============================================================
// A stand-in for a storage service
// ============================================================

#[derive(Clone)]
struct Stored {
    bytes: Vec<u8>,
    etag: String,
    modified: u64,
}

#[derive(Clone, Copy, PartialEq)]
enum Conditions {
    Kept,
    /// Taken no notice of, without a word.
    Ignored,
    /// Answered with "not implemented".
    Refused,
}

#[derive(Clone, Copy, PartialEq)]
enum Broken {
    Error,
    CutOff,
    WebPage,
}

type Hook = Box<dyn FnMut(&str, &str, &mut BTreeMap<String, Stored>) + Send>;

struct State {
    files: BTreeMap<String, Stored>,
    page: usize,
    conditions: Conditions,
    broken_page: Option<(usize, Broken)>,
    /// How many requests are still answered with "slow down".
    busy: usize,
    /// Each write gets a tag of its own, whatever is in it.
    tag_per_write: bool,
    writes: u64,
    /// The connection breaks after this many more uploads: the last one is
    /// stored, and its answer and everything after it are lost.
    uploads_left: Option<usize>,
    /// Called before a request is answered: another device at work.
    before: Option<Hook>,
    log: Vec<String>,
}

struct Fake {
    url: String,
    state: Arc<StdMutex<State>>,
}

/// A request as it came in.
struct Request {
    method: String,
    address: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

/// Reads one request, answers it and closes the connection.
fn serve(stream: std::net::TcpStream, state: &StdMutex<State>) -> std::io::Result<()> {
    use std::io::{BufRead, BufReader, Read, Write};
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut words = line.split(' ').map(String::from);
    let (Some(method), Some(address)) = (words.next(), words.next()) else { return Ok(()) };
    let mut headers = HashMap::new();
    loop {
        let mut line = String::new();
        reader.read_line(&mut line)?;
        let Some((name, value)) = line.trim_end().split_once(':') else { break };
        headers.insert(name.to_lowercase(), value.trim().to_string());
    }
    let length = headers.get("content-length").and_then(|n| n.parse().ok()).unwrap_or(0);
    let mut body = vec![0; length];
    reader.read_exact(&mut body)?;
    let head = method == "HEAD";
    let upload = method == "PUT";
    let (status, etag, body) = {
        let mut state = state.lock().unwrap();
        if state.uploads_left == Some(0) {
            return Ok(());
        }
        let answer = answer(&mut state, Request { method, address, headers, body });
        if let (true, Some(left)) = (upload, state.uploads_left.as_mut()) {
            *left -= 1;
            if *left == 0 {
                return Ok(());
            }
        }
        answer
    };
    let etag = etag.map(|etag| format!("ETag: {etag}\r\n")).unwrap_or_default();
    let mut stream = stream;
    write!(stream, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\n{etag}Connection: close\r\n\r\n", body.len())?;
    if !head {
        stream.write_all(&body)?;
    }
    stream.flush()
}

fn now() -> u64 {
    crate::sync_webdav::now_ms()
}

impl State {
    fn put(&mut self, key: &str, bytes: &[u8]) -> String {
        self.writes += 1;
        let of = if self.tag_per_write { format!("{}{}", self.writes, content_hash(bytes)) } else { content_hash(bytes) };
        let etag = format!("\"{}\"", &content_hash(of.as_bytes())[..32]);
        self.files.insert(key.into(), Stored { bytes: bytes.to_vec(), etag: etag.clone(), modified: now() });
        etag
    }
}

fn xml(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}

fn error(code: &str) -> Vec<u8> {
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Error><Code>{code}</Code><Message>Something about {code}</Message></Error>").into_bytes()
}

fn answer(state: &mut State, request: Request) -> (u16, Option<String>, Vec<u8>) {
    let Request { method, address, headers, body } = request;
    let (path, query) = address.split_once('?').unwrap_or((&address, ""));
    let header = |name: &str| headers.get(name).cloned().unwrap_or_default();
    let (host, hash, time) = (header("host"), header("x-amz-content-sha256"), header("x-amz-date"));
    let (given, none_match, if_match) = (header("authorization"), header("if-none-match"), header("if-match"));
    assert_eq!(hash, content_hash(&body), "the hash of what was sent");

    // Signed over exactly the address that arrived.
    let expected = authorization(
        &ToSign {
            method: &method,
            path,
            query,
            headers: &[("host", &host), ("x-amz-content-sha256", &hash), ("x-amz-date", &time)],
            payload_hash: &hash,
            time: &time,
        },
        "KEYID",
        SECRET,
        "us-east-1",
    );
    if given != expected {
        return (403, None, error("SignatureDoesNotMatch"));
    }
    let decoded = urlencoding::decode(path).unwrap().into_owned();
    let Some(rest) = decoded.strip_prefix("/notes") else {
        return (404, None, error("NoSuchBucket"));
    };
    let key = rest.trim_start_matches('/').to_string();
    state.log.push(format!("{method} {key}"));
    if state.busy > 0 {
        state.busy -= 1;
        return (503, None, error("SlowDown"));
    }
    if let Some(mut before) = state.before.take() {
        before(&method, &key, &mut state.files);
        state.before = Some(before);
    }

    if key.is_empty() {
        let query: HashMap<String, String> = url::form_urlencoded::parse(query.as_bytes()).into_owned().collect();
        let most = query["max-keys"].parse::<usize>().unwrap().min(state.page);
        let after = query.get("continuation-token").cloned().unwrap_or_default();
        let number = after.split('|').next().unwrap().parse::<usize>().unwrap_or(0) + 1;
        let after = after.split_once('|').map(|(_, key)| key.to_string());
        let matching: Vec<(&String, &Stored)> = state
            .files
            .iter()
            .filter(|(key, _)| key.starts_with(&query["prefix"]) && after.as_ref().is_none_or(|after| *key > after))
            .collect();
        let more = matching.len() > most;
        let shown = &matching[..matching.len().min(most)];
        let mut text = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<ListBucketResult xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\"><Name>notes</Name>");
        text += &format!("<Prefix>{}</Prefix><IsTruncated>{more}</IsTruncated>", xml(&query["prefix"]));
        for (key, file) in shown {
            let time = chrono::DateTime::from_timestamp_millis(file.modified as i64).unwrap().format("%Y-%m-%dT%H:%M:%S%.3fZ");
            text += &format!(
                "<Contents><Key>{}</Key><LastModified>{time}</LastModified><ETag>{}</ETag><Size>{}</Size><Owner><ID>me</ID></Owner></Contents>",
                xml(key), xml(&file.etag), file.bytes.len()
            );
        }
        if more {
            text += &format!("<NextContinuationToken>{number}|{}</NextContinuationToken>", xml(shown.last().unwrap().0));
        }
        text += "</ListBucketResult>";
        return match state.broken_page {
            Some((page, how)) if page == number => match how {
                Broken::Error => (500, None, error("InternalError")),
                Broken::CutOff => (200, None, text[..text.len() - 40].as_bytes().to_vec()),
                Broken::WebPage => (200, None, b"<html><body>Please sign in to the Wi-Fi</body></html>".to_vec()),
            },
            _ => (200, None, text.into_bytes()),
        };
    }

    let stored = state.files.get(&key).cloned();
    match method.as_str() {
        "HEAD" | "GET" => match stored {
            Some(file) => (200, Some(file.etag), if method == "GET" { file.bytes } else { Vec::new() }),
            None => (404, None, if method == "GET" { error("NoSuchKey") } else { Vec::new() }),
        },
        "PUT" => {
            let conditional = !none_match.is_empty() || !if_match.is_empty();
            if conditional && state.conditions == Conditions::Refused {
                return (501, None, error("NotImplemented"));
            }
            if conditional && state.conditions == Conditions::Kept {
                match (&stored, none_match == "*") {
                    (Some(_), true) => return (412, None, error("PreconditionFailed")),
                    (None, false) => return (404, None, error("NoSuchKey")),
                    (Some(file), false) if file.etag != if_match => return (412, None, error("PreconditionFailed")),
                    _ => {}
                }
            }
            let etag = state.put(&key, &body);
            (200, Some(etag), Vec::new())
        }
        "DELETE" => {
            state.files.remove(&key);
            (204, None, Vec::new())
        }
        _ => (405, None, error("MethodNotAllowed")),
    }
}

impl Fake {
    fn new() -> Fake {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let state = Arc::new(StdMutex::new(State {
            files: BTreeMap::new(),
            page: 1000,
            conditions: Conditions::Kept,
            broken_page: None,
            busy: 0,
            uploads_left: None,
            tag_per_write: false,
            writes: 0,
            before: None,
            log: Vec::new(),
        }));
        let url = format!("http://{}", server.local_addr().unwrap());
        let shared = state.clone();
        // One thread for each connection, until the tests are over.
        std::thread::spawn(move || {
            for stream in server.incoming().flatten() {
                let state = shared.clone();
                std::thread::spawn(move || serve(stream, &state));
            }
        });
        Fake { url, state }
    }

    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap()
    }

    /// Another device writes a file.
    fn put(&self, key: &str, text: &str) {
        self.state().put(key, text.as_bytes());
    }

    fn text(&self, key: &str) -> Option<String> {
        self.state().files.get(key).map(|file| String::from_utf8_lossy(&file.bytes).into_owned())
    }

    fn keys(&self) -> Vec<String> {
        self.state().files.keys().cloned().collect()
    }

    fn before(&self, hook: impl FnMut(&str, &str, &mut BTreeMap<String, Stored>) + Send + 'static) {
        self.state().before = Some(Box::new(hook));
    }
}

/// One computer: a vault, and the records it keeps.
struct Device {
    vault: PathBuf,
    records: PathBuf,
    cfg: S3Config,
}

fn config(url: &str) -> S3Config {
    serde_json::from_value(serde_json::json!({
        "endpoint": url, "bucket": "notes", "region": "", "accessKeyId": "KEYID", "prefix": "/Noteriv/", "vaultId": "v",
    }))
    .unwrap()
}

impl Drop for Device {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(self.vault.parent().unwrap());
    }
}

impl Device {
    fn new(fake: &Fake, name: &str) -> Device {
        static COUNT: AtomicUsize = AtomicUsize::new(0);
        let base = std::env::temp_dir().join(format!("noteriv-s3-{}-{}-{name}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed)));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("vault")).unwrap();
        Device { vault: base.join("vault"), records: base.join("records"), cfg: config(&fake.url) }
    }

    fn write(&self, rel: &str, text: &str) {
        let path = local_path(&self.vault, rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn read(&self, rel: &str) -> Option<String> {
        fs::read_to_string(local_path(&self.vault, rel)).ok()
    }

    fn remove(&self, rel: &str) {
        fs::remove_file(local_path(&self.vault, rel)).unwrap();
    }

    async fn try_sync(&self) -> Result<Outcome, String> {
        sync(self.vault.to_str().unwrap(), self.cfg.clone(), Zeroizing::new(SECRET.into()), &self.records).await
    }

    /// A run that is to go without a hitch: pushed, pulled, deleted, conflicts.
    async fn sync(&self) -> (usize, usize, usize, usize) {
        let outcome = self.try_sync().await.unwrap();
        assert_eq!(outcome.errors, Vec::<String>::new());
        (outcome.pushed, outcome.pulled, outcome.deleted, outcome.conflicts)
    }

    fn notes(&self) -> Vec<String> {
        list_local_with(&self.vault, &SyncFilter::default()).unwrap().into_keys().collect()
    }
}

/// Files made and changed within one tick of the clock look alike.
async fn tick() {
    tokio::time::sleep(Duration::from_millis(15)).await;
}

// ============================================================
// Signing: the worked examples in the Amazon S3 documentation,
// "Signature Calculations for the Authorization Header"
// ============================================================

#[test]
fn signatures_are_those_of_the_published_examples() {
    let secret = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
    let host = ("host", "examplebucket.s3.amazonaws.com");
    let empty = content_hash(b"");
    let time = "20130524T000000Z";
    let sign = |method: &str, path: &str, query: &str, headers: &[(&str, &str)], payload_hash: &str| {
        let all = authorization(&ToSign { method, path, query, headers, payload_hash, time }, "AKIAIOSFODNN7EXAMPLE", secret, "us-east-1");
        assert!(all.starts_with("AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;") || all.contains("SignedHeaders=date;"));
        all.rsplit_once("Signature=").unwrap().1.to_string()
    };
    let (sum, date) = (("x-amz-content-sha256", empty.as_str()), ("x-amz-date", time));

    assert_eq!(
        sign("GET", "/test.txt", "", &[host, ("range", "bytes=0-9"), sum, date], &empty),
        "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    );
    let welcome = content_hash(b"Welcome to Amazon S3.");
    assert_eq!(
        sign(
            "PUT",
            &format!("/{}", encode_key("test$file.text")),
            "",
            &[("date", "Fri, 24 May 2013 00:00:00 GMT"), host, ("x-amz-content-sha256", &welcome), date, ("x-amz-storage-class", "REDUCED_REDUNDANCY")],
            &welcome
        ),
        "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd"
    );
    assert_eq!(sign("GET", "/", "lifecycle=", &[host, sum, date], &empty), "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543");
    assert_eq!(sign("GET", "/", "max-keys=2&prefix=J", &[host, sum, date], &empty), "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
}

// ============================================================
// Settings
// ============================================================

#[test]
fn an_endpoint_is_taken_the_way_each_service_shows_it() {
    let at = |endpoint: &str, bucket: &str, prefix: &str| {
        place(&S3Config { bucket: bucket.into(), prefix: prefix.into(), ..config(endpoint) }).unwrap()
    };
    let r2 = at("https://abc123.r2.cloudflarestorage.com/notes", "notes", "");
    assert_eq!((r2.bucket_url.as_str(), r2.region.as_str(), r2.prefix.as_str()), ("https://abc123.r2.cloudflarestorage.com/notes", "auto", ""));
    assert_eq!(at("https://abc123.r2.cloudflarestorage.com", "notes", ""), r2);

    let b2 = at("s3.eu-central-003.backblazeb2.com", "notes", " /Work/Private/ ");
    assert_eq!(b2.bucket_url, "https://s3.eu-central-003.backblazeb2.com/notes");
    assert_eq!((b2.region.as_str(), b2.prefix.as_str()), ("eu-central-003", "Work/Private/"));
    assert_eq!(b2.root, "https://s3.eu-central-003.backblazeb2.com/notes/Work/Private");

    // The bucket in front of the service's name: the same place either way.
    let aws = at("https://my-notes.s3.eu-west-1.amazonaws.com/", "my-notes", "Noteriv");
    assert_eq!((aws.bucket_url.as_str(), aws.region.as_str()), ("https://my-notes.s3.eu-west-1.amazonaws.com", "eu-west-1"));
    assert_eq!(aws.root, at("s3.eu-west-1.amazonaws.com", "my-notes", "Noteriv").root);
    assert_eq!(at("https://notes.nyc3.digitaloceanspaces.com", "notes", "").region, "nyc3");
    assert_eq!(at("https://s3.amazonaws.com", "notes", "").region, "us-east-1");

    // A name of one's own says nothing about the region.
    for own in ["https://s3.home.example.com", "https://s3.example.co.uk", "http://s3.lan:3900", "http://192.168.1.20:9000", "http://[::1]:9000"] {
        assert_eq!(at(own, "notes", "").region, "us-east-1", "{own}");
    }

    // A server of one's own that happens to be called what the bucket is called.
    let own = at("http://notes.example.com:9000/", "notes", "");
    assert_eq!((own.bucket_url.as_str(), own.region.as_str()), ("http://notes.example.com:9000/notes", "us-east-1"));
    assert_eq!(at("https://x.supabase.co/storage/v1/s3", "notes", "").bucket_url, "https://x.supabase.co/storage/v1/s3/notes");
    assert_eq!(place(&S3Config { region: " eu-1 ".into(), ..config("http://localhost:9000") }).unwrap().region, "eu-1");
}

#[test]
fn what_is_missing_or_wrong_in_the_settings_is_said() {
    let fails = |change: &dyn Fn(&mut S3Config)| {
        let mut cfg = config("https://s3.example.com");
        change(&mut cfg);
        place(&cfg).unwrap_err()
    };
    assert!(fails(&|c| c.endpoint = "  ".into()).contains("endpoint"));
    assert!(fails(&|c| c.endpoint = "ftp://x".into()).contains("https://"));
    assert!(fails(&|c| c.bucket = "".into()).contains("name of the bucket"));
    assert!(fails(&|c| c.bucket = "notes/work".into()).contains("only its name"));
    assert!(fails(&|c| c.bucket = "..".into()).contains("only its name"));
    assert!(fails(&|c| c.access_key_id = "".into()).contains("access key ID"));
    assert!(fails(&|c| c.prefix = "a/../b".into()).contains("folder in the bucket"));
}

// ============================================================
// Listings
// ============================================================

#[test]
fn a_listing_that_is_not_whole_is_no_listing() {
    let file = "<Contents><Key>a &amp; b&#39;s.md</Key><LastModified>2026-12-29T10:00:00.000Z</LastModified><ETag>&quot;abc&quot;</ETag><Size>5</Size></Contents>";
    let page = |inner: &str| read_page(&format!("<?xml version=\"1.0\"?><ListBucketResult xmlns=\"x\">{inner}</ListBucketResult>"));

    let good = page(&format!("<IsTruncated>false</IsTruncated>{file}")).unwrap();
    assert_eq!((good.files[0].key.as_str(), good.files[0].etag.as_str(), good.files[0].size), ("a & b's.md", "\"abc\"", Some(5)));
    assert_eq!(good.files[0].as_remote().sig, "abc");
    assert_eq!(good.files[0].as_remote().mtime_ms, 1_798_538_400_000);
    assert!(page("<IsTruncated>false</IsTruncated>").unwrap().files.is_empty());

    assert!(page(file).is_err(), "it does not say whether there is more");
    assert!(page(&format!("<IsTruncated>true</IsTruncated>{file}")).is_err(), "there is more, and no way to get it");
    assert!(page("<IsTruncated>false</IsTruncated><Contents><Key>a.md</Key></Contents>").is_err(), "no version");
    assert!(read_page(&format!("<ListBucketResult><IsTruncated>false</IsTruncated>{file}")).is_err(), "cut off");
    assert!(read_page("<html><body><p>Sign in</p></body></html>").is_err());
    assert!(read_page("").is_err());
    assert!(read_page("<ListAllMyBucketsResult><Buckets/></ListAllMyBucketsResult>").is_err());
}

#[test]
fn a_file_in_a_folder_that_is_left_out_is_out_of_reach() {
    let filter = SyncFilter { exclude_folders: vec!["Archive".into()], ..SyncFilter::default() };
    for yes in ["a.md", "Work/b.md", "Archive2/c.md"] {
        assert!(in_reach(&filter, yes), "{yes}");
    }
    for no in ["Archive/a.md", "Archive/2020/a.md", ".git/a.md", "x/node_modules/y/a.md", ".trash/a.md", ".noteriv/trash/a.md", "a.exe"] {
        assert!(!in_reach(&filter, no), "{no}");
    }
}

// ============================================================
// Syncing
// ============================================================

const ODD: &[&str] = &[
    "100% + more & 'less' #1 (a=b;c,d) ~ü 😀.md",
    "Ordner mit Leerzeichen/日本語/ノート.md",
    "$HOME @me! [x] {y}^.md",
    "  spaces  .md",
    "a+b%20c.md",
];

#[tokio::test]
async fn two_devices_stay_in_step() {
    let fake = Fake::new();
    let (one, two) = (Device::new(&fake, "one"), Device::new(&fake, "two"));
    for name in ODD {
        one.write(name, name);
    }
    one.write("Note.md", "first");
    one.write("big.pdf", &"x".repeat(LARGE as usize + 10));
    one.write("empty.md", "");
    let all = ODD.len() + 3;
    assert_eq!(one.sync().await, (all, 0, 0, 0));
    assert_eq!(two.sync().await, (0, all, 0, 0));
    for name in ODD {
        assert_eq!(two.read(name).as_deref(), Some(*name));
        assert_eq!(fake.text(&format!("Noteriv/{name}")).as_deref(), Some(*name));
    }
    assert_eq!(one.notes(), two.notes());
    // Nothing to do, and nothing is sent.
    fake.state().log.clear();
    assert_eq!((one.sync().await, two.sync().await), ((0, 0, 0, 0), (0, 0, 0, 0)));
    assert_eq!(fake.state().log, ["GET ", "GET "]);

    tick().await;
    two.write("Note.md", "second");
    two.remove(ODD[1]);
    two.write("New/Deep/File.md", "new");
    assert_eq!(two.sync().await, (2, 0, 1, 0));
    assert_eq!(one.sync().await, (0, 2, 1, 0));
    assert_eq!(one.read("Note.md").as_deref(), Some("second"));
    assert_eq!(one.read("New/Deep/File.md").as_deref(), Some("new"));
    assert_eq!(one.read(ODD[1]), None);
    assert_eq!(one.notes(), two.notes());
    // The deleted note is in the vault's trash, not gone.
    let trash = one.vault.join(".trash");
    assert!(fs::read_dir(trash).unwrap().count() > 0);
}

#[tokio::test]
async fn only_what_is_in_the_folder_is_touched() {
    let fake = Fake::new();
    for key in ["Noteriv-old/a.md", "Noteriv", "b.md", "Noteriv/", "Noteriv/Sub/", "Noteriv//c.md", "Noteriv/../d.md", "Noteriv/program.exe", "Noteriv/.git/e.md"] {
        fake.put(key, "not ours");
    }
    fake.put("Noteriv/ours.md", "ours");
    let before = fake.keys();
    let device = Device::new(&fake, "one");
    assert_eq!(device.sync().await, (0, 1, 0, 0));
    assert_eq!(device.notes(), ["ours.md"]);
    device.remove("ours.md");
    device.write("mine.md", "mine");
    assert_eq!(device.sync().await, (1, 0, 1, 0));
    let mut expected: Vec<String> = before.into_iter().filter(|key| key != "Noteriv/ours.md").chain(["Noteriv/mine.md".to_string()]).collect();
    expected.sort();
    assert_eq!(fake.keys(), expected);

    // With no folder given the whole bucket is the vault's.
    let mut whole = Device::new(&fake, "whole");
    whole.cfg.prefix = "".into();
    assert_eq!(whole.sync().await, (0, 3, 0, 0));
    assert_eq!(whole.notes(), ["Noteriv-old/a.md", "Noteriv/mine.md", "b.md"]);
}

#[tokio::test]
async fn every_page_is_read_and_a_missing_one_stops_the_run() {
    let fake = Fake::new();
    let (one, two) = (Device::new(&fake, "one"), Device::new(&fake, "two"));
    for i in 0..45 {
        one.write(&format!("n{i:02}.md"), &format!("note {i}"));
    }
    fake.state().page = 10;
    assert_eq!(one.sync().await, (45, 0, 0, 0));
    assert_eq!(two.sync().await, (0, 45, 0, 0));
    assert_eq!(one.sync().await, (0, 0, 0, 0));

    for how in [Broken::Error, Broken::CutOff, Broken::WebPage] {
        for page in [1, 3, 5] {
            fake.state().broken_page = Some((page, how));
            two.try_sync().await.unwrap_err();
            assert_eq!((two.notes().len(), fake.keys().len()), (45, 45));
        }
    }
    fake.state().broken_page = None;
    assert_eq!(two.sync().await, (0, 0, 0, 0));
}

#[tokio::test]
async fn a_note_changed_on_both_sides_is_kept_twice() {
    let fake = Fake::new();
    let (one, two) = (Device::new(&fake, "one"), Device::new(&fake, "two"));
    one.write("Note.md", "start");
    one.sync().await;
    two.sync().await;
    tick().await;
    two.write("Note.md", "from two");
    two.sync().await;
    tick().await;
    one.write("Note.md", "from one, later");
    let outcome = one.try_sync().await.unwrap();
    assert_eq!((outcome.errors.len(), outcome.conflicts), (0, 1));
    let copy = outcome.conflict_copies[0].copy.clone();
    assert_eq!(one.read("Note.md").as_deref(), Some("from one, later"));
    assert_eq!(one.read(&copy).as_deref(), Some("from two"));
    two.sync().await;
    assert_eq!(two.read("Note.md").as_deref(), Some("from one, later"));
    assert_eq!(two.read(&copy).as_deref(), Some("from two"));
    assert_eq!((one.sync().await, two.sync().await), ((0, 0, 0, 0), (0, 0, 0, 0)));

    // The other way round: the bucket's is newer and keeps the name.
    tick().await;
    one.write("Note.md", "one again");
    tick().await;
    two.write("Note.md", "two, last of all");
    two.sync().await;
    let outcome = one.try_sync().await.unwrap();
    assert_eq!(one.read("Note.md").as_deref(), Some("two, last of all"));
    assert_eq!(one.read(&outcome.conflict_copies[0].copy).as_deref(), Some("one again"));
    assert_eq!(one.notes().len(), 3);
}

#[tokio::test]
async fn the_same_note_on_both_sides_is_no_conflict() {
    let fake = Fake::new();
    fake.put("Noteriv/Note.md", "same");
    let device = Device::new(&fake, "one");
    device.write("Note.md", "same");
    assert_eq!(device.sync().await, (0, 0, 0, 0));
    assert_eq!(device.sync().await, (0, 0, 0, 0));
    assert_eq!(device.notes(), ["Note.md"]);
}

/// Another device writes a note at the worst moment: after this one listed
/// the bucket, and right before it uploads or deletes.
#[tokio::test]
async fn a_change_made_during_a_run_is_never_written_over() {
    for conditions in [Conditions::Kept, Conditions::Ignored, Conditions::Refused] {
        for new_note in [false, true] {
            // On a server that ignores conditions only the look before each upload can notice.
            let moments: &[&str] = if conditions == Conditions::Kept { &["HEAD", "PUT"] } else { &["HEAD"] };
            for moment in moments {
                let fake = Fake::new();
                fake.state().conditions = conditions;
                let device = Device::new(&fake, "one");
                device.write("Note.md", "start");
                device.write("Other.md", "other");
                if !new_note {
                    device.sync().await;
                    tick().await;
                    device.write("Note.md", "mine, changed");
                }
                let (moment, mut done) = (moment.to_string(), false);
                fake.before(move |method, key, files| {
                    if method == moment && key == "Noteriv/Note.md" && !done {
                        done = true;
                        files.insert(key.into(), Stored { bytes: b"theirs".to_vec(), etag: "\"theirs\"".into(), modified: now() + 5000 });
                    }
                });
                assert_eq!(device.sync().await.3, 0);
                assert_eq!(fake.text("Noteriv/Note.md").as_deref(), Some("theirs"));
                assert_eq!(device.read("Note.md").as_deref(), Some(if new_note { "start" } else { "mine, changed" }));
                // The next run finds both and keeps both.
                assert_eq!(device.sync().await.3, 1);
                assert_eq!(device.read("Note.md").as_deref(), Some("theirs"));
                assert_eq!(device.notes().len(), 3);
            }
        }
    }
}

#[tokio::test]
async fn a_note_edited_elsewhere_during_a_run_is_not_deleted() {
    let fake = Fake::new();
    let device = Device::new(&fake, "one");
    device.write("Note.md", "start");
    device.write("Other.md", "other");
    device.sync().await;
    device.remove("Note.md");
    fake.before(|method, key, files| {
        if method == "HEAD" && key == "Noteriv/Note.md" {
            files.insert(key.into(), Stored { bytes: b"edited".to_vec(), etag: "\"edited\"".into(), modified: now() });
        }
    });
    assert_eq!(device.sync().await, (0, 0, 0, 0));
    assert_eq!(device.sync().await, (0, 1, 0, 0));
    assert_eq!(device.read("Note.md").as_deref(), Some("edited"));
}

#[tokio::test]
async fn a_service_without_conditions_is_synced_with_all_the_same() {
    for conditions in [Conditions::Ignored, Conditions::Refused] {
        let fake = Fake::new();
        fake.state().conditions = conditions;
        let (one, two) = (Device::new(&fake, "one"), Device::new(&fake, "two"));
        for i in 0..20 {
            one.write(&format!("{i}.md"), "text");
        }
        assert_eq!(one.sync().await, (20, 0, 0, 0));
        assert_eq!(two.sync().await, (0, 20, 0, 0));
        tick().await;
        two.write("3.md", "changed");
        assert_eq!(two.sync().await, (1, 0, 0, 0));
        assert_eq!(one.sync().await, (0, 1, 0, 0));
    }
}

/// Some services give each write a tag of its own, also for the same contents.
#[tokio::test]
async fn a_new_tag_on_old_contents_is_no_conflict() {
    let fake = Fake::new();
    fake.state().tag_per_write = true;
    let device = Device::new(&fake, "one");
    device.write("Note.md", "start");
    device.write("Other.md", "other");
    device.sync().await;
    fake.put("Noteriv/Note.md", "start");
    fake.put("Noteriv/Other.md", "other");
    tick().await;
    device.write("Note.md", "changed here");
    assert_eq!(device.sync().await, (1, 1, 0, 0));
    assert_eq!(fake.text("Noteriv/Note.md").as_deref(), Some("changed here"));
    assert_eq!(device.sync().await, (0, 0, 0, 0));
    assert_eq!(device.notes().len(), 2);
}

#[tokio::test]
async fn an_emptied_side_is_filled_again_and_never_emptied_too() {
    let fake = Fake::new();
    let device = Device::new(&fake, "one");
    device.write("a.md", "a");
    device.write("b.md", "b");
    device.sync().await;
    fake.state().files.clear();
    assert_eq!(device.sync().await, (2, 0, 0, 0));
    device.remove("a.md");
    device.remove("b.md");
    assert_eq!(device.sync().await, (0, 2, 0, 0));
    assert_eq!((device.notes().len(), fake.keys().len()), (2, 2));
}

#[tokio::test]
async fn wrong_details_are_explained_and_change_nothing() {
    let fake = Fake::new();
    let device = Device::new(&fake, "one");
    device.write("a.md", "a");
    let vault = device.vault.to_str().unwrap().to_string();
    let wrong = || Zeroizing::new("wrong".to_string());
    let refused = sync(&vault, device.cfg.clone(), wrong(), &device.records).await.unwrap_err();
    assert!(refused.contains("does not fit the access key ID"), "{refused}");
    assert!(!refused.contains("wrong") && !refused.contains("KEYID"));
    assert_eq!(test_connection(device.cfg.clone(), wrong()).await.unwrap_err(), refused);

    let right = || Zeroizing::new(SECRET.to_string());
    let nowhere = S3Config { bucket: "other".into(), ..device.cfg.clone() };
    assert_eq!(test_connection(nowhere, right()).await.unwrap_err(), "There is no bucket called \"other\" at this endpoint.");
    assert_eq!(test_connection(device.cfg.clone(), right()).await, Ok(()));
    assert!(fake.keys().is_empty(), "a test writes nothing");

    let gone = config("http://127.0.0.1:1");
    let unreached = test_connection(gone, right()).await.unwrap_err();
    assert!(unreached.starts_with("The storage service could not be reached: "), "{unreached}");
    assert_eq!(device.notes(), ["a.md"]);
}

#[tokio::test]
async fn a_busy_service_is_waited_for() {
    let fake = Fake::new();
    let device = Device::new(&fake, "one");
    device.write("a.md", "a");
    fake.state().busy = 2;
    assert_eq!(device.sync().await, (1, 0, 0, 0));
}

#[tokio::test]
async fn an_encrypted_folder_is_left_alone() {
    let fake = Fake::new();
    let device = Device::new(&fake, "one");
    device.write("a.md", "a");
    fake.put(&format!("Noteriv/{KEY_FILE}"), "{}");
    fake.put("Noteriv/b.md", "secret");
    assert!(device.try_sync().await.unwrap_err().contains("encrypted"));
    assert!(test_connection(device.cfg.clone(), Zeroizing::new(SECRET.into())).await.unwrap_err().contains("encrypted"));
    assert_eq!((device.notes().len(), fake.keys().len()), (1, 2));

    // Without its key file: the file itself says so.
    fake.state().files.remove(&format!("Noteriv/{KEY_FILE}"));
    let key = crate::sync_crypto::KeyFile::create("password").unwrap().1;
    let sealed = crate::sync_crypto::encrypt(&key, b"text").unwrap();
    fake.state().put("Noteriv/b.md", &sealed);
    let outcome = device.try_sync().await.unwrap();
    assert_eq!(outcome.errors, ["b.md: The copy in the bucket is encrypted, so it was left alone."]);
    assert_eq!(device.notes(), ["a.md"]);
}

#[tokio::test]
async fn what_is_left_out_is_left_alone_on_both_sides() {
    let fake = Fake::new();
    let mut device = Device::new(&fake, "one");
    for name in ["a.md", "Archive/b.md", "pic.png"] {
        device.write(name, name);
    }
    device.sync().await;
    device.cfg.filter = SyncFilter { images: false, exclude_folders: vec!["Archive".into()], ..SyncFilter::default() };
    device.remove("Archive/b.md");
    device.remove("pic.png");
    device.sync().await;
    assert_eq!(fake.keys(), ["Noteriv/Archive/b.md", "Noteriv/a.md", "Noteriv/pic.png"]);
}

#[cfg(unix)]
#[tokio::test]
async fn a_name_a_list_cannot_show_is_reported_and_stays_put() {
    let fake = Fake::new();
    let device = Device::new(&fake, "one");
    device.write("bad\u{1}name.md", "x");
    device.write("a.md", "a");
    for _ in 0..2 {
        let outcome = device.try_sync().await.unwrap();
        assert_eq!(outcome.errors.len(), 1);
        assert!(outcome.errors[0].starts_with("bad\\u{1}name.md: "), "{:?}", outcome.errors);
    }
    assert_eq!(fake.keys(), ["Noteriv/a.md"]);
    assert_eq!(device.notes().len(), 2);
}

/// The connection goes away in the middle: what is left is not waited for
/// file by file, and the next run carries on. An upload whose answer was
/// lost is neither sent again nor taken for another device's change.
#[tokio::test]
async fn a_lost_connection_ends_the_run_and_the_next_one_goes_on() {
    let fake = Fake::new();
    let (one, two) = (Device::new(&fake, "one"), Device::new(&fake, "two"));
    for round in ["first", "second"] {
        for i in 0..60 {
            one.write(&format!("{i:02}.md"), &format!("{round} {i}"));
        }
        fake.state().uploads_left = Some(20);
        let started = std::time::Instant::now();
        let outcome = one.try_sync().await.unwrap();
        assert!(started.elapsed() < Duration::from_secs(5), "{:?}", started.elapsed());
        assert_eq!(outcome.pushed + outcome.errors.len(), 60);
        assert!((14..20).contains(&outcome.pushed), "{}", outcome.pushed);
        assert!(outcome.errors.iter().any(|e| e.contains("could not be reached")), "{:?}", outcome.errors[0]);
        let given_up = outcome.errors.iter().filter(|e| e.contains("was lost")).count();
        assert!(given_up >= 25, "{given_up} of {}", outcome.errors.len());

        fake.state().uploads_left = None;
        let (pushed, pulled, deleted, conflicts) = one.sync().await;
        assert_eq!((pushed, pulled, deleted, conflicts), (60 - 20, 0, 0, 0));
        assert_eq!(two.sync().await, (0, 60, 0, 0));
        assert_eq!(two.read("59.md").unwrap(), format!("{round} 59"));
        assert_eq!(one.sync().await, (0, 0, 0, 0));
        tick().await;
    }
}

// ============================================================
// Against a real server, and only when asked for:
// NOTERIV_S3_ENDPOINT, _BUCKET, _REGION, _KEY and _SECRET say which. The
// bucket must be one for tests: a folder of its own is made for each.
// ============================================================

mod live {
    use super::*;

    fn var(name: &str) -> String {
        std::env::var(format!("NOTERIV_S3_{name}")).unwrap_or_else(|_| panic!("NOTERIV_S3_{name} is not set"))
    }

    fn secret() -> Zeroizing<String> {
        Zeroizing::new(var("SECRET"))
    }

    fn live_config(folder: &str) -> S3Config {
        serde_json::from_value(serde_json::json!({
            "endpoint": var("ENDPOINT"), "bucket": var("BUCKET"), "region": var("REGION"), "accessKeyId": var("KEY"),
            "prefix": format!("test-{}-{}/{folder}", std::process::id(), now()),
        }))
        .unwrap()
    }

    struct Live(Device);

    impl Live {
        fn new(cfg: &S3Config, name: &str) -> Live {
            let fake = Fake::new();
            let mut device = Device::new(&fake, name);
            device.cfg = cfg.clone();
            Live(device)
        }

        async fn sync(&self) -> (usize, usize, usize, usize) {
            let outcome = sync(self.0.vault.to_str().unwrap(), self.0.cfg.clone(), secret(), &self.0.records).await.unwrap();
            assert_eq!(outcome.errors, Vec::<String>::new());
            (outcome.pushed, outcome.pulled, outcome.deleted, outcome.conflicts)
        }
    }

    #[tokio::test]
    #[ignore = "needs a server"]
    async fn two_devices_with_odd_names_and_a_large_file() {
        let cfg = live_config("Mein Ordner & #1 + 100%");
        assert_eq!(test_connection(cfg.clone(), secret()).await, Ok(()));
        let (one, two) = (Live::new(&cfg, "one"), Live::new(&cfg, "two"));
        for name in ODD {
            one.0.write(name, name);
        }
        let large: String = (0..3_000_000).map(|n| format!("{n:09}\n")).collect();
        one.0.write("large.txt", &large);
        one.0.write("empty.md", "");
        one.0.write("Note.md", "first");
        let all = ODD.len() + 3;
        assert_eq!(one.sync().await, (all, 0, 0, 0));
        assert_eq!(two.sync().await, (0, all, 0, 0));
        for name in ODD {
            assert_eq!(two.0.read(name).as_deref(), Some(*name));
        }
        assert!(two.0.read("large.txt").as_deref() == Some(large.as_str()));
        assert_eq!((one.sync().await, two.sync().await), ((0, 0, 0, 0), (0, 0, 0, 0)));

        // A server may keep times to the second.
        tokio::time::sleep(Duration::from_millis(1100)).await;
        two.0.write("Note.md", "from two");
        two.0.remove(ODD[1]);
        assert_eq!(two.sync().await, (1, 0, 1, 0));
        tokio::time::sleep(Duration::from_millis(1100)).await;
        one.0.write("Note.md", "from one, later");
        assert_eq!(one.sync().await.3, 1);
        assert_eq!(one.0.read(ODD[1]), None);
        two.sync().await;
        assert_eq!(two.0.read("Note.md").as_deref(), Some("from one, later"));
        assert_eq!(one.0.notes(), two.0.notes());
        assert_eq!(one.0.notes().len(), all);
        assert_eq!((one.sync().await, two.sync().await), ((0, 0, 0, 0), (0, 0, 0, 0)));

        for name in one.0.notes() {
            if name != "empty.md" {
                one.0.remove(&name);
            }
        }
        assert_eq!(one.sync().await, (0, 0, all - 1, 0));
        assert_eq!(two.sync().await, (0, 0, all - 1, 0));
        assert_eq!(two.0.notes(), ["empty.md"]);
    }

    #[tokio::test]
    #[ignore = "needs a server"]
    async fn more_files_than_one_page_holds() {
        let cfg = live_config("many");
        let (one, two) = (Live::new(&cfg, "one"), Live::new(&cfg, "two"));
        for i in 0..2300 {
            one.0.write(&format!("folder {}/n{i:04}.md", i % 7), &format!("note {i}"));
        }
        assert_eq!(one.sync().await, (2300, 0, 0, 0));
        assert_eq!(two.sync().await, (0, 2300, 0, 0));
        assert_eq!(one.0.notes(), two.0.notes());
        assert_eq!((one.sync().await, two.sync().await), ((0, 0, 0, 0), (0, 0, 0, 0)));
    }

    #[tokio::test]
    #[ignore = "needs a server"]
    async fn another_device_in_the_middle_of_a_run() {
        let cfg = live_config("race");
        let one = Live::new(&cfg, "one");
        one.0.write("Note.md", "start");
        one.0.write("Gone.md", "start");
        one.0.write("New.md", "mine");
        let bucket = Bucket::new(&cfg, secret()).unwrap();
        bucket.put("Note.md", b"start", &Expect::Absent).await.unwrap().unwrap();
        bucket.put("Gone.md", b"start", &Expect::Absent).await.unwrap().unwrap();
        let remote = bucket.list(&cfg.filter).await.unwrap();
        let local = list_local_with(&one.0.vault, &cfg.filter).unwrap();
        let sides = Sides { bucket: &bucket, vault: &one.0.vault, local: &local, remote: &remote };

        // What the list says is what a look at the file and an upload say.
        for rel in ["Note.md", "Gone.md"] {
            assert_eq!(bucket.version_now(rel, remote.files.get(rel)).await.unwrap().as_deref(), Some(remote.files[rel].sig.as_str()));
        }
        // Another device writes all three after the listing.
        let other = Bucket::new(&cfg, secret()).unwrap();
        let tag = |rel: &str| Expect::Version(remote.files[rel].etag.clone().unwrap());
        other.put("Note.md", b"theirs", &tag("Note.md")).await.unwrap().unwrap();
        other.put("Gone.md", b"theirs", &tag("Gone.md")).await.unwrap().unwrap();
        other.put("New.md", b"theirs", &Expect::Absent).await.unwrap().unwrap();
        for rel in ["Note.md", "New.md"] {
            assert!(matches!(sides.upload(rel).await, Ok(Moved::LeftForNextRun)), "{rel}");
        }
        assert!(matches!(sides.remove("Gone.md").await, Ok(Moved::LeftForNextRun)));
        for rel in ["Note.md", "Gone.md", "New.md"] {
            assert_eq!(bucket.get(rel, 6).await.unwrap(), b"theirs");
        }
        // And whether the server itself refuses, for the moment between the look and the upload.
        let stale = bucket.put("Note.md", b"mine", &tag("Note.md")).await.unwrap();
        let exists = bucket.put("New.md", b"mine", &Expect::Absent).await.unwrap();
        println!(
            "SERVER: refuses a stale version: {}; refuses when the file exists: {}; knows conditions: {}",
            stale.is_none(), exists.is_none(), bucket.conditions.load(Ordering::Relaxed)
        );
    }

    #[tokio::test]
    #[ignore = "needs a server"]
    async fn wrong_details() {
        let cfg = live_config("wrong");
        for (what, cfg, secret) in [
            ("secret", cfg.clone(), Zeroizing::new("0".repeat(var("SECRET").len()))),
            ("key id", S3Config { access_key_id: "GK000000000000000000000000".into(), ..cfg.clone() }, secret()),
            ("bucket", S3Config { bucket: "no-such-bucket-here".into(), ..cfg.clone() }, secret()),
            ("region", S3Config { region: "xx-wrong-9".into(), ..cfg.clone() }, secret()),
        ] {
            let said = test_connection(cfg, secret).await;
            println!("SERVER: wrong {what}: {said:?}");
            assert!(said.is_err() || what == "region", "{what}");
        }
    }
}
