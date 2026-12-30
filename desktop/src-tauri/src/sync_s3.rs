//! Sync with S3-compatible storage (issue 163): AWS S3, Cloudflare R2,
//! Backblaze B2, MinIO and others.
//!
//! What to do with each file is decided by the same planner, from the same
//! kind of record, as WebDAV and folder sync: see `sync_webdav`. This module
//! is the other side: it lists a bucket, sends, fetches and removes files,
//! and signs its requests.
//!
//! What is different about a bucket, and what is done about it:
//!
//! - A listing comes in pages. Every page has to arrive, whole, or nothing is
//!   synced: a file on a page that is missing would look deleted.
//! - Not every service refuses to replace a file that changed since it was
//!   listed, and some do not say whether they do. So each file is looked at
//!   again right before it is replaced or removed, and the server is asked to
//!   refuse as well.
//! - A bucket has no folders, only names with `/` in them. The place to sync
//!   to is a prefix that ends in `/`, so "Notes" never takes in "Notes-old".

use crate::sync_webdav::{
    action_rel, conflict_rel, content_hash, is_settings_file, list_local_with, load_record,
    local_path, move_to_trash_if_unchanged, plan, safe_rel, save_record, settle_touched_files,
    stat_local, write_local_if_unchanged, Action, ConflictCopy, FileRecord, LocalFile, Outcome,
    RemoteFile, SyncFilter, SyncRecord, KEY_FILE, RECORD_VERSION, SAVE_EVERY,
};
use futures_util::stream::{FuturesUnordered, StreamExt};
use reqwest::{Method, StatusCode};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::OnceLock;
use std::time::Duration;
use tokio::sync::Mutex;
use zeroize::Zeroizing;

/// This many files are sent or fetched at once. A bucket answers each request
/// slowly and many requests well.
const PARALLEL: usize = 6;
/// Larger files go one at a time, so that no more than one is in memory.
const LARGE: u64 = 4 * 1024 * 1024;
/// After this many requests in a row that never reached the server, the rest
/// of the run is given up instead of waiting for each file.
const GIVE_UP_AFTER: usize = 6;

// ============================================================
// Settings
// ============================================================

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct S3Config {
    pub endpoint: String,
    pub bucket: String,
    /// Empty: taken from the endpoint.
    #[serde(default)]
    pub region: String,
    pub access_key_id: String,
    /// Where in the bucket the vault goes. Empty: the whole bucket.
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub filter: SyncFilter,
}

/// Where in which bucket, worked out from the settings.
#[derive(Debug, Clone, PartialEq)]
struct Place {
    /// The bucket's address, without a `/` at the end.
    bucket_url: String,
    /// The start of every name that belongs to the vault: empty, or ending in `/`.
    prefix: String,
    bucket: String,
    region: String,
    /// The same place written one way, for the records.
    root: String,
}

/// Services that have the region in the endpoint, and whose own pages show it
/// with the bucket's name in front. Elsewhere neither can be read from the
/// name: `s3.home.example.com` has no region called "home", and a server
/// called `notes.example.com` may well hold a bucket called `notes`.
const KNOWN_SERVICES: &[&str] = &[
    ".amazonaws.com",
    ".amazonaws.com.cn",
    ".digitaloceanspaces.com",
    ".aliyuncs.com",
    ".myqcloud.com",
    ".backblazeb2.com",
    ".wasabisys.com",
    ".linodeobjects.com",
    ".scw.cloud",
];

/// The region an endpoint names, or the one that servers without regions take.
fn region_of(host: &str) -> String {
    if host.ends_with(".r2.cloudflarestorage.com") {
        return "auto".into();
    }
    if !KNOWN_SERVICES.iter().any(|service| host.ends_with(service)) {
        return "us-east-1".into();
    }
    let labels: Vec<&str> = host.split('.').collect();
    let named = match labels.as_slice() {
        ["s3", region, _, _, ..] => Some(*region),
        [region, "digitaloceanspaces", "com"] | [region, "linodeobjects", "com"] => Some(*region),
        _ => None,
    };
    named.filter(|region| !region.is_empty()).unwrap_or("us-east-1").to_string()
}

fn has_control(name: &str) -> bool {
    name.chars().any(char::is_control)
}

fn place(cfg: &S3Config) -> Result<Place, String> {
    let typed = cfg.endpoint.trim();
    if typed.is_empty() {
        return Err("Enter the endpoint, the address of the storage service.".into());
    }
    let with_scheme = if typed.contains("://") { typed.to_string() } else { format!("https://{typed}") };
    let url = url::Url::parse(&with_scheme).map_err(|_| "The endpoint is not a valid address.".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("The endpoint must start with https:// or http://.".into());
    }
    let host = url.host_str().ok_or("The endpoint is not a valid address.")?.to_string();
    let bucket = cfg.bucket.trim().to_string();
    if bucket.is_empty() {
        return Err("Enter the name of the bucket.".into());
    }
    let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_');
    if !bucket.chars().all(plain) || bucket.chars().all(|c| c == '.') {
        return Err("The name of the bucket has a character that no bucket has. Enter only its name, without an address or a folder.".into());
    }
    if cfg.access_key_id.trim().is_empty() {
        return Err("Enter the access key ID.".into());
    }

    // An address copied from a service's own page can have the bucket in it.
    let mut path: Vec<&str> = url.path().split('/').filter(|part| !part.is_empty()).collect();
    if path.last() == Some(&bucket.as_str()) {
        path.pop();
    }
    let in_host = host
        .strip_prefix(&format!("{}.", bucket.to_lowercase()))
        .filter(|_| KNOWN_SERVICES.iter().any(|service| host.ends_with(service)))
        .filter(|rest| rest.split('.').count() > 2);
    let service_host = in_host.unwrap_or(&host).to_string();

    let port = url.port().map(|port| format!(":{port}")).unwrap_or_default();
    let base = path.iter().map(|part| format!("/{part}")).collect::<String>();
    let named = format!("{}://{service_host}{port}{base}/{bucket}", url.scheme());
    let bucket_url = if in_host.is_some() {
        format!("{}://{host}{port}{base}", url.scheme())
    } else {
        named.clone()
    };

    let folder = cfg.prefix.split('/').filter(|part| !part.trim().is_empty()).collect::<Vec<_>>().join("/");
    if !folder.is_empty() && (!safe_rel(&folder) || has_control(&folder)) {
        return Err("The folder in the bucket cannot be used. Enter a name such as Noteriv, or Notes/Work.".into());
    }
    let region = match cfg.region.trim() {
        "" => region_of(&service_host),
        region => region.to_string(),
    };
    Ok(Place {
        root: if folder.is_empty() { named } else { format!("{named}/{folder}") },
        prefix: if folder.is_empty() { folder } else { format!("{folder}/") },
        bucket_url,
        bucket,
        region,
    })
}

/// Where this configuration syncs to, as the record of a sync names it.
pub(crate) fn destination(cfg: &S3Config) -> Result<crate::sync_guard::Destination, String> {
    place(cfg).map(|place| crate::sync_guard::Destination::s3(&place.root))
}

// ============================================================
// Signing (AWS Signature Version 4)
// ============================================================

fn hmac(key: &[u8], text: &str) -> Vec<u8> {
    let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, key);
    ring::hmac::sign(&key, text.as_bytes()).as_ref().to_vec()
}

struct ToSign<'a> {
    method: &'a str,
    /// As they are sent: percent-encoded, and the query sorted by name.
    path: &'a str,
    query: &'a str,
    /// In lower case and sorted by name.
    headers: &'a [(&'a str, &'a str)],
    payload_hash: &'a str,
    /// `20130524T000000Z`
    time: &'a str,
}

/// The `Authorization` header for a request.
fn authorization(request: &ToSign, access_key_id: &str, secret: &str, region: &str) -> String {
    let headers = request.headers.iter().map(|(name, value)| format!("{name}:{}\n", value.trim())).collect::<String>();
    let names = request.headers.iter().map(|(name, _)| *name).collect::<Vec<_>>().join(";");
    let canonical = format!(
        "{}\n{}\n{}\n{headers}\n{names}\n{}",
        request.method, request.path, request.query, request.payload_hash
    );
    let day = &request.time[..8];
    let scope = format!("{day}/{region}/s3/aws4_request");
    let to_sign = format!("AWS4-HMAC-SHA256\n{}\n{scope}\n{}", request.time, content_hash(canonical.as_bytes()));
    let mut key = Zeroizing::new(hmac(format!("AWS4{secret}").as_bytes(), day));
    for part in [region, "s3", "aws4_request"] {
        key = Zeroizing::new(hmac(&key, part));
    }
    format!(
        "AWS4-HMAC-SHA256 Credential={access_key_id}/{scope},SignedHeaders={names},Signature={}",
        hex::encode(hmac(&key, &to_sign))
    )
}

/// Percent-encoded the way the signature asks for: everything but letters,
/// digits and `-._~`, with `/` left between the parts.
fn encode_key(key: &str) -> String {
    key.split('/').map(|part| urlencoding::encode(part).into_owned()).collect::<Vec<_>>().join("/")
}

// ============================================================
// Answers
// ============================================================

/// The text of the elements in an XML answer, by their path from the root.
/// `each` is given the path of every element that ends, and its text.
///
/// Fails when the document is broken or stops before its end.
fn read_xml(xml: &str, mut each: impl FnMut(&[String], &str) -> Result<(), String>) -> Result<(), String> {
    use quick_xml::events::Event;
    let broken = || "The server's answer could not be read.".to_string();
    let mut reader = quick_xml::Reader::from_str(xml);
    let mut path: Vec<String> = Vec::new();
    let mut text = String::new();
    let mut complete = false;
    let name_of = |name: quick_xml::name::QName| String::from_utf8_lossy(name.local_name().as_ref()).into_owned();
    loop {
        match reader.read_event().map_err(|_| broken())? {
            Event::Start(e) => {
                path.push(name_of(e.name()));
                text.clear();
            }
            Event::Empty(e) => {
                path.push(name_of(e.name()));
                each(&path, "")?;
                path.pop();
                text.clear();
            }
            Event::Text(t) => text.push_str(&t.unescape().map_err(|_| broken())?),
            Event::CData(t) => text.push_str(&String::from_utf8_lossy(&t)),
            Event::End(_) => {
                each(&path, &text)?;
                path.pop();
                text.clear();
                complete |= path.is_empty();
            }
            Event::Eof => break,
            _ => {}
        }
    }
    if complete && path.is_empty() { Ok(()) } else { Err(broken()) }
}

#[derive(Debug, Default, PartialEq)]
struct Listed {
    key: String,
    etag: String,
    modified: String,
    size: Option<u64>,
}

#[derive(Debug, Default, PartialEq)]
struct Page {
    files: Vec<Listed>,
    truncated: bool,
    next: Option<String>,
}

fn read_page(xml: &str) -> Result<Page, String> {
    let mut page = Page::default();
    let mut current = Listed::default();
    let mut is_list = false;
    let mut says_if_truncated = false;
    let unusable = || "The server's list of files could not be read, so nothing was synced.".to_string();
    read_xml(xml, |path, text| {
        let path: Vec<&str> = path.iter().map(String::as_str).collect();
        match path.as_slice() {
            ["ListBucketResult"] => is_list = true,
            ["ListBucketResult", "IsTruncated"] => {
                says_if_truncated = true;
                page.truncated = text.trim() == "true";
            }
            ["ListBucketResult", "NextContinuationToken"] => page.next = Some(text.to_string()),
            ["ListBucketResult", "Contents", "Key"] => current.key = text.to_string(),
            ["ListBucketResult", "Contents", "ETag"] => current.etag = text.trim().to_string(),
            ["ListBucketResult", "Contents", "LastModified"] => current.modified = text.trim().to_string(),
            ["ListBucketResult", "Contents", "Size"] => current.size = text.trim().parse().ok(),
            ["ListBucketResult", "Contents"] => {
                let file = std::mem::take(&mut current);
                if file.key.is_empty() || version_of(&file.etag).is_empty() {
                    return Err(unusable());
                }
                page.files.push(file);
            }
            _ => {}
        }
        Ok(())
    })
    .map_err(|_| unusable())?;
    if !is_list || !says_if_truncated || (page.truncated && page.next.as_deref().unwrap_or("").is_empty()) {
        return Err(unusable());
    }
    Ok(page)
}

/// A version tag without the quotes that some answers have and others leave out.
fn version_of(etag: &str) -> &str {
    etag.trim().trim_matches('"')
}

/// What went wrong, out of an error answer.
#[derive(Debug, Default, PartialEq)]
struct Problem {
    code: String,
    message: String,
    region: String,
}

fn read_problem(xml: &str) -> Problem {
    let mut problem = Problem::default();
    let _ = read_xml(xml, |path, text| {
        let path: Vec<&str> = path.iter().map(String::as_str).collect();
        match path.as_slice() {
            ["Error", "Code"] => problem.code = text.trim().to_string(),
            ["Error", "Message"] => problem.message = text.trim().chars().take(200).collect(),
            ["Error", "Region"] => problem.region = text.trim().to_string(),
            _ => {}
        }
        Ok(())
    });
    problem
}

/// A message for a request the server turned down. `doing` reads like "Uploading".
fn explain(status: u16, problem: &Problem, doing: &str, bucket: &str) -> String {
    match problem.code.as_str() {
        "NoSuchBucket" => return format!("There is no bucket called \"{bucket}\" at this endpoint."),
        "InvalidAccessKeyId" => return "The service does not know this access key ID.".into(),
        "SignatureDoesNotMatch" => {
            return "The secret access key does not fit the access key ID. Enter both again. If they are right, check the region.".into()
        }
        "RequestTimeTooSkewed" => return "This computer's clock is wrong, and the service only takes requests with the right time.".into(),
        "AuthorizationHeaderMalformed" | "PermanentRedirect" | "InvalidRegionName" | "AuthorizationQueryParametersError" => {
            return if problem.region.is_empty() {
                "The region or the endpoint is not this bucket's. Both are on the bucket's page at the service.".into()
            } else {
                format!("The bucket is in the region \"{}\". Enter that as the region.", problem.region)
            };
        }
        _ => {}
    }
    match status {
        300..=399 => "The service sent this request on to another address. Check the endpoint and the region.".into(),
        401 | 403 => format!("{doing} was refused (HTTP {status}). Check the access key ID and the secret access key, and that this key has permission for it."),
        507 => "The storage is full (HTTP 507).".into(),
        _ if !problem.code.is_empty() => {
            let message = if problem.message.is_empty() { &problem.code } else { &problem.message };
            format!("{doing} failed (HTTP {status}): {message}")
        }
        _ => format!("{doing} failed: the server answered HTTP {status}."),
    }
}

// ============================================================
// The bucket
// ============================================================

struct Bucket {
    client: reqwest::Client,
    place: Place,
    access_key_id: String,
    secret: Zeroizing<String>,
    /// Off once the server has said that it does not know conditions.
    conditions: AtomicBool,
    /// Requests in a row that never reached the server.
    unreached: AtomicUsize,
}

/// What the server must still hold for an upload to go ahead.
#[derive(Debug, Clone, PartialEq)]
enum Expect {
    Absent,
    Version(String),
}

/// The bucket's files that belong to the vault.
struct Listing {
    files: BTreeMap<String, RemoteFile>,
    sizes: HashMap<String, u64>,
}

struct Answer {
    status: u16,
    etag: String,
    body: Vec<u8>,
}

impl Bucket {
    fn new(cfg: &S3Config, secret: Zeroizing<String>) -> Result<Bucket, String> {
        let client = reqwest::Client::builder()
            .user_agent("Noteriv")
            .connect_timeout(Duration::from_secs(20))
            // A request is signed for one address. Sent on to another it is refused there.
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Bucket {
            client,
            place: place(cfg)?,
            access_key_id: cfg.access_key_id.trim().to_string(),
            secret,
            conditions: AtomicBool::new(true),
            unreached: AtomicUsize::new(0),
        })
    }

    /// One signed request. `key` is a name in the bucket, or `None` for the
    /// bucket itself. An answer that says "busy" is waited out a few times.
    async fn send(
        &self,
        method: Method,
        key: Option<&str>,
        query: &[(&str, &str)],
        condition: Option<(&str, &str)>,
        body: &[u8],
        expected: u64,
    ) -> Result<Answer, String> {
        let address = match key {
            Some(key) => format!("{}/{}", self.place.bucket_url, encode_key(key)),
            None => self.place.bucket_url.clone(),
        };
        let mut url = url::Url::parse(&address).map_err(|_| "The endpoint is not a valid address.".to_string())?;
        if !query.is_empty() {
            let mut pairs: Vec<String> =
                query.iter().map(|(name, value)| format!("{}={}", urlencoding::encode(name), urlencoding::encode(value))).collect();
            pairs.sort();
            url.set_query(Some(&pairs.join("&")));
        }
        let host = match (url.host_str(), url.port()) {
            (Some(host), Some(port)) => format!("{host}:{port}"),
            (Some(host), None) => host.to_string(),
            _ => return Err("The endpoint is not a valid address.".into()),
        };
        let payload_hash = content_hash(body);
        let mut attempt = 0;
        loop {
            if self.unreached.load(Ordering::Relaxed) >= GIVE_UP_AFTER {
                return Err("The connection to the storage service was lost.".into());
            }
            let time = chrono::Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
            let authorization = authorization(
                &ToSign {
                    method: method.as_str(),
                    path: url.path(),
                    query: url.query().unwrap_or(""),
                    headers: &[("host", &host), ("x-amz-content-sha256", &payload_hash), ("x-amz-date", &time)],
                    payload_hash: &payload_hash,
                    time: &time,
                },
                &self.access_key_id,
                &self.secret,
                &self.place.region,
            );
            let mut authorization = reqwest::header::HeaderValue::from_str(&authorization)
                .map_err(|_| "The access key ID has a character in it that cannot be sent.".to_string())?;
            authorization.set_sensitive(true);
            let mut request = self
                .client
                .request(method.clone(), url.clone())
                .header("x-amz-content-sha256", &payload_hash)
                .header("x-amz-date", &time)
                .header(reqwest::header::AUTHORIZATION, authorization)
                // Five minutes, and longer for a large file on a slow connection.
                .timeout(Duration::from_secs(300 + expected.max(body.len() as u64) / 50_000));
            if let Some((name, value)) = condition {
                request = request.header(name, value);
            }
            if method == Method::PUT {
                request = request.body(body.to_vec());
            }
            let answer = async {
                let response = request.send().await?;
                let status = response.status();
                let etag = response
                    .headers()
                    .get(reqwest::header::ETAG)
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                Ok::<_, reqwest::Error>((status, etag, response.bytes().await?.to_vec()))
            }
            .await;
            attempt += 1;
            match answer {
                Ok((status, etag, body)) => {
                    self.unreached.store(0, Ordering::Relaxed);
                    let busy = status == StatusCode::SERVICE_UNAVAILABLE
                        || status == StatusCode::TOO_MANY_REQUESTS
                        || (status.is_server_error() && status != StatusCode::NOT_IMPLEMENTED && method != Method::PUT);
                    if !busy || attempt >= 4 {
                        return Ok(Answer { status: status.as_u16(), etag, body });
                    }
                }
                Err(e) => {
                    // Whether a file arrived is not known then: the next run
                    // finds out. Anything else can be asked again.
                    if method == Method::PUT || attempt >= 2 {
                        self.unreached.fetch_add(1, Ordering::Relaxed);
                        return Err(format!("The storage service could not be reached: {}", reason(&e)));
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(300 << attempt)).await;
        }
    }

    fn refused(&self, answer: &Answer, doing: &str) -> String {
        let text = String::from_utf8_lossy(&answer.body[..answer.body.len().min(64 * 1024)]);
        explain(answer.status, &read_problem(&text), doing, &self.place.bucket)
    }

    fn key(&self, rel: &str) -> String {
        format!("{}{rel}", self.place.prefix)
    }

    /// One page of names that start with `prefix`.
    async fn page(&self, prefix: &str, after: Option<&str>, most: &str) -> Result<Page, String> {
        let mut query = vec![("list-type", "2"), ("max-keys", most), ("prefix", prefix)];
        if let Some(token) = after {
            query.push(("continuation-token", token));
        }
        let answer = self.send(Method::GET, None, &query, None, &[], 0).await?;
        if answer.status != 200 {
            return Err(self.refused(&answer, "Listing the bucket"));
        }
        read_page(&String::from_utf8(answer.body).map_err(|_| "The server's list of files could not be read, so nothing was synced.")?)
    }

    /// Every synced file under the prefix. Any failure ends it: files that
    /// are merely missing from the list would look deleted.
    async fn list(&self, filter: &SyncFilter) -> Result<Listing, String> {
        let mut listing = Listing { files: BTreeMap::new(), sizes: HashMap::new() };
        let mut token: Option<String> = None;
        loop {
            let page = self.page(&self.place.prefix, token.as_deref(), "1000").await?;
            for file in page.files {
                let Some(rel) = file.key.strip_prefix(&self.place.prefix) else { continue };
                if rel == KEY_FILE {
                    return Err("The files in this bucket were encrypted by another kind of sync, which S3 sync cannot read. Choose another folder in the bucket. Nothing was synced.".into());
                }
                // A name that ends in `/` stands for a folder, as some tools make them.
                if rel.ends_with('/') || !safe_rel(rel) || has_control(rel) || !in_reach(filter, rel) {
                    continue;
                }
                listing.sizes.insert(rel.to_string(), file.size.unwrap_or(0));
                listing.files.insert(rel.to_string(), file.as_remote());
            }
            if !page.truncated {
                return Ok(listing);
            }
            if token == page.next {
                return Err("The server's list of files does not come to an end, so nothing was synced.".into());
            }
            token = page.next;
        }
    }

    /// The version of a file the server has now, for comparing with the one
    /// that was listed. `None`: there is no such file.
    async fn version_now(&self, rel: &str, listed: Option<&RemoteFile>) -> Result<Option<String>, String> {
        let key = self.key(rel);
        let answer = self.send(Method::HEAD, Some(&key), &[], None, &[], 0).await?;
        let now = match answer.status {
            200 => Some(answer.etag),
            404 => None,
            _ => return Err(self.refused(&answer, "Checking a file")),
        };
        if now.as_deref().map(version_of) == listed.map(|file| file.sig.as_str()) {
            return Ok(listed.map(|file| file.sig.clone()));
        }
        // Not what the list said. Ask the list again, in case this server
        // writes the tag of one version in two ways.
        let page = self.page(&key, None, "1").await?;
        Ok(page.files.into_iter().find(|file| file.key == key).map(|file| file.as_remote().sig))
    }

    /// Upload a file. `None` means the server turned it down because the
    /// condition no longer holds: someone else got there first.
    async fn put(&self, rel: &str, bytes: &[u8], expect: &Expect) -> Result<Option<String>, String> {
        let key = self.key(rel);
        let condition = match expect {
            Expect::Absent => Some(("if-none-match", "*")),
            // A weak tag never fits.
            Expect::Version(tag) if tag.starts_with("W/") => None,
            Expect::Version(tag) => Some(("if-match", tag.as_str())),
        };
        let condition = condition.filter(|_| self.conditions.load(Ordering::Relaxed));
        let mut answer = self.send(Method::PUT, Some(&key), &[], condition, bytes, 0).await?;
        let mut code = problem_code(&answer);
        if condition.is_some() && (answer.status == 501 || (answer.status == 400 && matches!(code.as_str(), "NotImplemented" | "InvalidArgument" | "InvalidRequest"))) {
            // This service does not know conditions. The file was looked at a moment ago.
            let plain = self.send(Method::PUT, Some(&key), &[], None, bytes, 0).await?;
            if plain.status == 200 {
                self.conditions.store(false, Ordering::Relaxed);
            }
            code = problem_code(&plain);
            answer = plain;
        }
        match answer.status {
            200 | 201 | 204 => {
                let version = version_of(&answer.etag);
                if version.is_empty() {
                    return Err("The file was uploaded, but the server did not say which version it is.".into());
                }
                Ok(Some(version.to_string()))
            }
            412 if condition.is_some() => Ok(None),
            // Two uploads of one file met, or the file to replace is gone.
            409 if code == "ConditionalRequestConflict" => Ok(None),
            404 if condition.is_some() && code != "NoSuchBucket" => Ok(None),
            _ => Err(self.refused(&answer, "Uploading")),
        }
    }

    async fn get(&self, rel: &str, size: u64) -> Result<Vec<u8>, String> {
        let answer = self.send(Method::GET, Some(&self.key(rel)), &[], None, &[], size).await?;
        if answer.status != 200 {
            return Err(self.refused(&answer, "Downloading"));
        }
        // A file this app encrypted, for a folder whose key file is gone. It
        // must not be written into the vault as if it were a note.
        let sealed = crate::sync_crypto::is_encrypted(&answer.body) && answer.body.get(4) == Some(&1) && answer.body.len() >= 45;
        if sealed {
            return Err("The copy in the bucket is encrypted, so it was left alone.".into());
        }
        Ok(answer.body)
    }

    async fn delete(&self, rel: &str) -> Result<(), String> {
        let answer = self.send(Method::DELETE, Some(&self.key(rel)), &[], None, &[], 0).await?;
        match answer.status {
            200 | 204 => Ok(()),
            404 if problem_code(&answer) != "NoSuchBucket" => Ok(()),
            _ => Err(self.refused(&answer, "Deleting")),
        }
    }
}

impl Listed {
    fn as_remote(&self) -> RemoteFile {
        RemoteFile {
            sig: version_of(&self.etag).to_string(),
            mtime_ms: chrono::DateTime::parse_from_rfc3339(&self.modified)
                .map_or(0, |time| time.timestamp_millis().max(0) as u64),
            etag: Some(self.etag.clone()),
        }
    }
}

fn problem_code(answer: &Answer) -> String {
    if (200..300).contains(&answer.status) {
        return String::new();
    }
    read_problem(&String::from_utf8_lossy(&answer.body[..answer.body.len().min(64 * 1024)])).code
}

/// Why a request failed, without the address it was for.
fn reason(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        return "it did not answer in time.".into();
    }
    let mut cause: &dyn std::error::Error = e;
    while let Some(next) = cause.source() {
        cause = next;
    }
    format!("{cause}.")
}

/// Whether a file is synced and no folder above it is left out. Folder sync
/// and WebDAV never look into such a folder; a bucket lists what is in it.
fn in_reach(filter: &SyncFilter, rel: &str) -> bool {
    let mut end = 0;
    while let Some(at) = rel[end..].find('/') {
        let folder = &rel[..end + at];
        if !filter.enters(folder, &folder[end..]) {
            return false;
        }
        end += at + 1;
    }
    filter.allows(rel)
}

// ============================================================
// A run
// ============================================================

/// Both sides as this run found them.
struct Sides<'a> {
    bucket: &'a Bucket,
    vault: &'a Path,
    local: &'a BTreeMap<String, LocalFile>,
    remote: &'a Listing,
}

/// What came of one file, still to be noted.
enum Moved {
    /// Both sides are the same now.
    InStep(FileRecord),
    Fetched(Vec<u8>),
    Removed,
    /// It changed while this run was working. The next run decides.
    LeftForNextRun,
}

impl Sides<'_> {
    async fn upload(&self, rel: &str) -> Result<Moved, String> {
        let full = local_path(self.vault, rel);
        // Taken before reading: if the file changes meanwhile, the next run sees it as changed.
        let before = stat_local(&full).ok_or("The file is no longer on disk.")?;
        let bytes = fs::read(&full).map_err(|e| e.to_string())?;
        let listed = self.remote.files.get(rel);
        if self.bucket.version_now(rel, listed).await?.as_deref() != listed.map(|file| file.sig.as_str()) {
            return Ok(Moved::LeftForNextRun);
        }
        let expect = match listed.and_then(|file| file.etag.clone()) {
            Some(tag) => Expect::Version(tag),
            None => Expect::Absent,
        };
        Ok(match self.bucket.put(rel, &bytes, &expect).await? {
            Some(version) => Moved::InStep(FileRecord {
                local_mtime_ms: before.mtime_ms,
                local_size: before.size,
                remote_sig: version,
                hash: content_hash(&bytes),
            }),
            None => Moved::LeftForNextRun,
        })
    }

    async fn fetch(&self, rel: &str) -> Result<Vec<u8>, String> {
        self.bucket.get(rel, self.remote.sizes.get(rel).copied().unwrap_or(0)).await
    }

    async fn remove(&self, rel: &str) -> Result<Moved, String> {
        let listed = self.remote.files.get(rel);
        match self.bucket.version_now(rel, listed).await? {
            None => {}
            Some(now) if Some(now.as_str()) == listed.map(|file| file.sig.as_str()) => self.bucket.delete(rel).await?,
            // Another device wrote it since it was listed, and that outranks the deletion.
            Some(_) => return Ok(Moved::LeftForNextRun),
        }
        Ok(Moved::Removed)
    }

    /// The part of an action that waits for the server.
    async fn carry_out(&self, action: &Action) -> Result<Moved, String> {
        match action {
            Action::Upload(rel) => self.upload(rel).await,
            Action::Download(rel) => self.fetch(rel).await.map(Moved::Fetched),
            Action::DeleteRemote(rel) => self.remove(rel).await,
            _ => Ok(Moved::LeftForNextRun),
        }
    }

    fn size(&self, action: &Action) -> u64 {
        match action {
            Action::Upload(rel) => self.local.get(rel).map_or(0, |file| file.size),
            Action::Download(rel) => self.remote.sizes.get(rel).copied().unwrap_or(0),
            _ => 0,
        }
    }
}

async fn carry_out<'a>(sides: &'a Sides<'a>, action: &'a Action) -> (&'a str, Result<Moved, String>) {
    (action_rel(action), sides.carry_out(action).await)
}

/// What this run has done so far.
struct Progress {
    record: SyncRecord,
    record_path: std::path::PathBuf,
    outcome: Outcome,
    since_save: usize,
}

impl Progress {
    fn note(&mut self, sides: &Sides, rel: &str, moved: Moved) -> Result<(), String> {
        match moved {
            Moved::InStep(record) => {
                self.record.files.insert(rel.to_string(), record);
                self.outcome.pushed += 1;
            }
            Moved::Fetched(bytes) => {
                let remote = sides.remote.files.get(rel).ok_or("The file is no longer in the bucket.")?;
                // `None`: the file was edited while this run was working. The next run decides.
                if let Some(now) = write_local_if_unchanged(sides.vault, rel, &bytes, sides.local.get(rel))? {
                    self.record.files.insert(
                        rel.to_string(),
                        FileRecord {
                            local_mtime_ms: now.mtime_ms,
                            local_size: now.size,
                            remote_sig: remote.sig.clone(),
                            hash: content_hash(&bytes),
                        },
                    );
                    self.outcome.pulled += 1;
                }
            }
            Moved::Removed => {
                self.record.files.remove(rel);
                self.outcome.deleted += 1;
            }
            Moved::LeftForNextRun => {}
        }
        Ok(())
    }

    fn finish(&mut self, rel: &str, result: Result<(), String>) {
        match result {
            Ok(()) => {
                self.since_save += 1;
                if self.since_save >= SAVE_EVERY {
                    self.since_save = 0;
                    let _ = save_record(&self.record_path, &self.record);
                }
            }
            Err(e) => self.outcome.errors.push(format!("{rel}: {e}")),
        }
    }

    /// Both sides have the file and it is not known which is right. Identical
    /// contents are noted as in step. If they differ, the newer one stays
    /// under the note's name and the other is kept beside it as a conflict
    /// copy, on this device and in the bucket.
    async fn reconcile(&mut self, sides: &Sides<'_>, rel: &str) -> Result<(), String> {
        let local = sides.local.get(rel).ok_or("The file is no longer on disk.")?;
        let remote = sides.remote.files.get(rel).ok_or("The file is no longer in the bucket.")?;
        let local_bytes = fs::read(local_path(sides.vault, rel)).map_err(|e| e.to_string())?;
        let remote_bytes = sides.fetch(rel).await?;

        if local_bytes == remote_bytes {
            self.record.files.insert(
                rel.to_string(),
                FileRecord {
                    local_mtime_ms: local.mtime_ms,
                    local_size: local.size,
                    remote_sig: remote.sig.clone(),
                    hash: content_hash(&local_bytes),
                },
            );
            return Ok(());
        }
        // The bucket's version has a new tag and the old contents: a storage
        // service may give a file a tag of its own each time it is written.
        // Only this side changed then.
        let only_local = self.record.files.get(rel).is_some_and(|last| last.hash == content_hash(&remote_bytes));
        let bucket_is_newer = remote.mtime_ms > local.mtime_ms;
        if only_local || (is_settings_file(rel) && !bucket_is_newer) {
            let moved = sides.upload(rel).await?;
            return self.note(sides, rel, moved);
        }
        if is_settings_file(rel) {
            // Bookmarks and the like are not notes: the newer file wins and
            // no second copy is kept beside it.
            return self.note(sides, rel, Moved::Fetched(remote_bytes));
        }

        let stamp = chrono::Local::now().format("%Y-%m-%d %H-%M-%S").to_string();
        let copy = conflict_rel(rel, &stamp, &|candidate: &str| {
            local_path(sides.vault, candidate).exists() || sides.remote.files.contains_key(candidate)
        });
        // The version that will not keep the name goes first, so that it exists before anything is replaced.
        let losing = if bucket_is_newer { &local_bytes } else { &remote_bytes };
        if write_local_if_unchanged(sides.vault, &copy, losing, None)?.is_none() {
            return Err("A conflict copy could not be written.".into());
        }
        self.outcome.conflicts += 1;
        self.outcome.conflict_copies.push(ConflictCopy { note: rel.to_string(), copy: copy.clone(), in_vault: true });
        let moved = sides.upload(&copy).await?;
        self.note(sides, &copy, moved)?;
        let moved = if bucket_is_newer { Moved::Fetched(remote_bytes) } else { sides.upload(rel).await? };
        self.note(sides, rel, moved)
    }
}

/// Sync a vault with its place in a bucket. `record_dir` is where this
/// machine keeps its records of earlier syncs.
pub(crate) async fn sync(vault_path: &str, cfg: S3Config, secret: Zeroizing<String>, record_dir: &Path) -> Result<Outcome, String> {
    let vault = Path::new(vault_path);
    if !vault.is_dir() {
        return Err("The vault folder is missing, so nothing was synced.".into());
    }
    let vault_id = fs::canonicalize(vault).map_or_else(|_| vault_path.to_string(), |path| path.to_string_lossy().into_owned());
    let bucket = Bucket::new(&cfg, secret)?;

    // Both sides have to be read completely, or the run stops here.
    let remote = bucket.list(&cfg.filter).await?;
    let mut local = list_local_with(vault, &cfg.filter)?;
    let mut outcome = Outcome::default();
    // A list in XML cannot name these, so they would look deleted after the first upload.
    let unusable: Vec<String> = local.keys().filter(|rel| has_control(rel)).cloned().collect();
    for rel in unusable {
        local.remove(&rel);
        outcome.errors.push(format!("{}: The name has a character in it that a bucket's list cannot show. Rename the file.", rel.escape_debug()));
    }

    let remote_id = format!("s3\n{}", bucket.place.root);
    let digest = Sha256::digest(format!("{vault_id}\n{remote_id}").as_bytes());
    let record_path = record_dir.join(format!("s3-{}.json", hex::encode(&digest[..8])));
    let mut loaded = load_record(&record_path, &vault_id, &remote_id);
    if let Some(record) = loaded.as_mut() {
        settle_touched_files(vault, &local, record);
    }
    let actions = plan(&local, &remote.files, loaded.as_ref());
    let record = loaded.unwrap_or_else(|| SyncRecord {
        version: RECORD_VERSION,
        vault: vault_id,
        remote: remote_id,
        files: BTreeMap::new(),
    });

    let sides = Sides { bucket: &bucket, vault, local: &local, remote: &remote };
    let mut progress = Progress { record, record_path, outcome, since_save: 0 };

    // What needs no server, then what can go side by side, then the rest.
    let (mut moves, mut large, mut both) = (Vec::new(), Vec::new(), Vec::new());
    for action in &actions {
        let rel = action_rel(action);
        match action {
            Action::Forget(_) => {
                progress.record.files.remove(rel);
            }
            Action::TrashLocal(_) => {
                let moved = local
                    .get(rel)
                    .ok_or_else(|| "The file is no longer on disk.".to_string())
                    .and_then(|expected| move_to_trash_if_unchanged(vault, rel, expected));
                let result = moved.map(|moved| {
                    if moved {
                        progress.record.files.remove(rel);
                        progress.outcome.deleted += 1;
                    }
                });
                progress.finish(rel, result);
            }
            Action::Compare(_) | Action::Conflict(_) => both.push(rel),
            _ if sides.size(action) > LARGE => large.push(action),
            _ => moves.push(action),
        }
    }
    let mut waiting = moves.into_iter();
    let mut running: FuturesUnordered<_> = waiting.by_ref().take(PARALLEL).map(|action| carry_out(&sides, action)).collect();
    while let Some((rel, moved)) = running.next().await {
        let result = moved.and_then(|moved| progress.note(&sides, rel, moved));
        progress.finish(rel, result);
        if let Some(action) = waiting.next() {
            running.push(carry_out(&sides, action));
        }
    }
    for action in large {
        let rel = action_rel(action);
        let result = sides.carry_out(action).await.and_then(|moved| progress.note(&sides, rel, moved));
        progress.finish(rel, result);
    }
    for rel in both {
        let result = progress.reconcile(&sides, rel).await;
        progress.finish(rel, result);
    }
    save_record(&progress.record_path, &progress.record).map_err(|e| format!("The record of this sync could not be saved: {e}"))?;
    Ok(progress.outcome)
}

/// Check that the bucket can be listed with these details.
pub(crate) async fn test_connection(cfg: S3Config, secret: Zeroizing<String>) -> Result<(), String> {
    let bucket = Bucket::new(&cfg, secret)?;
    let key_file = bucket.key(KEY_FILE);
    if bucket.page(&key_file, None, "1").await?.files.iter().any(|file| file.key == key_file) {
        return Err("The files in this folder were encrypted by another kind of sync, which S3 sync cannot read. Choose another folder in the bucket.".into());
    }
    bucket.page(&bucket.place.prefix, None, "1").await.map(|_| ())
}

// ============================================================
// The secret access key
// ============================================================

struct Key {
    secret: Zeroizing<String>,
    /// It is in the system's credential store too, and not only in memory.
    saved: bool,
}

/// The keys used since the app was started, by vault.
fn keys() -> &'static Mutex<HashMap<String, Key>> {
    static KEYS: OnceLock<Mutex<HashMap<String, Key>>> = OnceLock::new();
    KEYS.get_or_init(Default::default)
}

fn entry(vault_id: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new("com.noteriv.S3", vault_id)
}

/// Brings a vault's key into memory, if there is one.
async fn load_key(vault_id: &str) -> Result<&'static str, ()> {
    let mut keys = keys().lock().await;
    if let Some(key) = keys.get(vault_id) {
        return Ok(if key.saved { "saved" } else { "session" });
    }
    let name = vault_id.to_string();
    match tokio::task::spawn_blocking(move || entry(&name)?.get_password()).await.map_err(|_| ())? {
        Ok(secret) => {
            keys.insert(vault_id.to_string(), Key { secret: Zeroizing::new(secret), saved: true });
            Ok("saved")
        }
        Err(keyring::Error::NoEntry) => Ok("none"),
        Err(_) => Err(()),
    }
}

pub(crate) async fn secret(vault_id: &str) -> Result<Zeroizing<String>, String> {
    if load_key(vault_id).await.is_err() {
        return Err("The secret access key could not be read. Unlock your system's password store, or enter the key again in Settings > Sync.".into());
    }
    let keys = keys().lock().await;
    keys.get(vault_id).map(|key| key.secret.clone()).ok_or_else(|| "There is no secret access key yet. Enter it in Settings > Sync and click Save.".into())
}

/// Where a vault's key is: "saved", "session" (in memory until the app is
/// closed), "none", or "locked" when the credential store does not answer.
#[tauri::command]
pub async fn s3_key_state(vault_id: String) -> &'static str {
    load_key(&vault_id).await.unwrap_or("locked")
}

/// Keep a vault's key. "session" is returned when the system has no
/// credential store to keep it in: it then works until the app is closed.
#[tauri::command]
pub async fn s3_save_key(vault_id: String, key: String) -> Result<&'static str, String> {
    let secret = Zeroizing::new(key.trim().to_string());
    if vault_id.is_empty() {
        return Err("Open a vault first.".into());
    }
    if secret.is_empty() || secret.len() > 1024 || !secret.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("That does not look like a secret access key. Copy it again from the service's page.".into());
    }
    let mut keys = keys().lock().await;
    let (name, to_store) = (vault_id.clone(), secret.clone());
    let saved = tokio::task::spawn_blocking(move || entry(&name)?.set_password(&to_store)).await.is_ok_and(|stored| stored.is_ok());
    keys.insert(vault_id, Key { secret, saved });
    Ok(if saved { "saved" } else { "session" })
}

#[tauri::command]
pub async fn s3_forget_key(vault_id: String) -> Result<(), String> {
    let mut keys = keys().lock().await;
    let was_saved = keys.remove(&vault_id).map_or(true, |key| key.saved);
    let removed = tokio::task::spawn_blocking(move || entry(&vault_id)?.delete_credential()).await;
    match removed {
        Ok(Ok(()) | Err(keyring::Error::NoEntry)) => Ok(()),
        _ if !was_saved => Ok(()),
        _ => Err("The secret access key could not be removed from your system's password store. Unlock it and try again.".into()),
    }
}

#[cfg(test)]
#[path = "sync_s3_tests.rs"]
mod tests;
