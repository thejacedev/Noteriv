//! Notervv v1. No cookies, redirects, keys or filenames go to the service.
use super::files::{allowed, validate_names};
use anyhow::{bail, ensure, Context, Result};
use rand::{rngs::OsRng, RngCore};
use reqwest::{Client, Method, StatusCode};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, time::Duration};
use zeroize::Zeroizing;

pub(super) use crate::sync_webdav::content_hash as digest;
pub(super) const LIMIT: usize = 32 * 1024 * 1024;

/// The server has no such vault, revision or object: for an old revision,
/// the server removed it with the rest of the history it keeps no longer.
#[derive(Debug)]
pub(super) struct Missing;
impl std::fmt::Display for Missing {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("Vault, revision or file missing. Check your key and server.")
    }
}
impl std::error::Error for Missing {}
const MAGIC: &[u8] = b"NVS1";

pub(super) fn valid_id(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub(super) fn generate(prefix: &str) -> String {
    let mut random = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(random.as_mut());
    format!("{prefix}{}", hex::encode(random.as_ref() as &[u8]))
}

pub(super) fn origin(input: &str) -> Result<String> {
    let url = url::Url::parse(input.trim())
        .context("Enter the HTTPS address of your SelfHost server.")?;
    ensure!(
        (url.scheme() == "https"
            || (url.scheme() == "http"
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))))
            && url.username().is_empty()
            && url.password().is_none()
            && url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none()
            && url.host().is_some(),
        "Use the HTTPS server address without a path or credentials."
    );
    Ok(url.origin().ascii_serialization())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Commit {
    pub vault: String,
    pub revision: u64,
    pub parent: Option<String>,
    pub head: String,
    pub created: u64,
}

#[derive(Clone)]
pub(super) struct File {
    pub hash: String,
    pub object: String,
}

pub(super) type Tree = BTreeMap<String, File>;

pub(super) struct Remote {
    pub vault: String,
    root: String,
    token: Zeroizing<String>,
    cipher: LessSafeKey,
    http: Client,
}

impl Remote {
    pub fn new(url: &str, token: &str, key: &str) -> Result<Self> {
        ensure!(
            token.strip_prefix("nd1_").is_some_and(valid_id),
            "Enter a valid nd1_ device token."
        );
        let raw = key
            .strip_prefix("nv1_")
            .filter(|s| valid_id(s))
            .context("Enter a valid nv1_ vault key.")?;
        let secret = Zeroizing::new(hex::decode(raw)?);
        let cipher = UnboundKey::new(&AES_256_GCM, &secret)
            .map_err(|_| anyhow::anyhow!("Invalid vault key."))?;
        let vault = digest(key.as_bytes());
        Ok(Self {
            root: format!("{}/v1/vaults/{vault}", origin(url)?),
            vault,
            token: Zeroizing::new(token.to_owned()),
            cipher: LessSafeKey::new(cipher),
            http: Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(120))
                .connect_timeout(Duration::from_secs(15))
                .build()?,
        })
    }

    // NVS1 || 12 byte IV || AES-GCM ciphertext || 16 byte tag.
    fn seal(&self, context: &str, mut bytes: Vec<u8>) -> Result<Vec<u8>> {
        ensure!(
            bytes.len() <= LIMIT,
            "File or manifest exceeds the 32 MiB limit."
        );
        let mut iv = [0u8; 12];
        OsRng.fill_bytes(&mut iv);
        let aad = format!("NVS1/{}/{context}", self.vault);
        self.cipher
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(iv),
                Aad::from(aad.as_bytes()),
                &mut bytes,
            )
            .map_err(|_| anyhow::anyhow!("Could not encrypt this object."))?;
        Ok([MAGIC, &iv, &bytes].concat())
    }

    fn open(&self, context: &str, mut bytes: Vec<u8>) -> Result<Vec<u8>> {
        ensure!(
            bytes.starts_with(MAGIC) && (32..=LIMIT + 32).contains(&bytes.len()),
            "Invalid encrypted object."
        );
        let aad = format!("NVS1/{}/{context}", self.vault);
        let nonce = Nonce::try_assume_unique_for_key(&bytes[4..16])
            .map_err(|_| anyhow::anyhow!("Invalid IV."))?;
        self.cipher
            .open_in_place(nonce, Aad::from(aad.as_bytes()), &mut bytes[16..])
            .map(|plain| plain.to_vec())
            .map_err(|_| {
                anyhow::anyhow!("Authentication failed. Check the vault key and server data.")
            })
    }

    // Only a stale commit returns None. A missing vault is never treated as an empty tree.
    async fn request(
        &self,
        method: Method,
        path: &str,
        payload: Option<Vec<u8>>,
    ) -> Result<Option<Vec<u8>>> {
        let posting = method == Method::POST;
        let mut req = self
            .http
            .request(method, format!("{}/{path}", self.root))
            .bearer_auth(self.token.as_str());
        if let Some(bytes) = payload {
            req = req
                .header(
                    "Content-Type",
                    if posting {
                        "application/json"
                    } else {
                        "application/octet-stream"
                    },
                )
                .body(bytes);
        }
        let mut response =
            req.send().await.map_err(|e| e.without_url()).context(
                "Could not reach the SelfHost server. Check the address and connection.",
            )?;
        match response.status() {
            StatusCode::CONFLICT if posting => return Ok(None),
            StatusCode::UNAUTHORIZED => {
                bail!("Device token refused. Check the token and its server hash.")
            }
            StatusCode::NOT_FOUND => return Err(Missing.into()),
            StatusCode::INSUFFICIENT_STORAGE => bail!("The server storage limit was reached."),
            s if !s.is_success() => bail!("SelfHost returned HTTP {s}."),
            _ => {}
        }
        let limit = if path.starts_with("objects/") {
            LIMIT + 32
        } else {
            128 * 1024
        };
        let mut data = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| e.without_url())? {
            ensure!(
                data.len() + chunk.len() <= limit,
                "SelfHost response too large."
            );
            data.extend_from_slice(&chunk);
        }
        Ok(Some(data))
    }

    async fn get(&self, path: &str) -> Result<Vec<u8>> {
        self.request(Method::GET, path, None)
            .await?
            .context("Missing response.")
    }

    async fn put(&self, context: &str, bytes: Vec<u8>) -> Result<String> {
        let envelope = self.seal(context, bytes)?;
        let id = digest(&envelope);
        self.request(Method::PUT, &format!("objects/{id}"), Some(envelope))
            .await?;
        Ok(id)
    }

    async fn object(&self, id: &str, context: &str) -> Result<Vec<u8>> {
        ensure!(valid_id(id), "Invalid object identifier.");
        let bytes = self.get(&format!("objects/{id}")).await?;
        ensure!(
            digest(&bytes) == id,
            "Encrypted object changed during transfer."
        );
        self.open(context, bytes)
    }

    pub fn validate(&self, c: &Commit) -> Result<()> {
        ensure!(
            c.vault == self.vault
                && valid_id(&c.head)
                && c.revision > 0
                && c.revision <= 9_007_199_254_740_991
                && if c.revision == 1 {
                    c.parent.is_none()
                } else {
                    c.parent.as_deref().is_some_and(valid_id)
                },
            "Invalid SelfHost revision."
        );
        Ok(())
    }

    pub async fn commit(&self, revision: Option<u64>) -> Result<Commit> {
        let path = revision.map_or_else(|| "head".into(), |r| format!("commits/{r}"));
        let c: Commit = serde_json::from_slice(&self.get(&path).await?)?;
        self.validate(&c)?;
        if let Some(r) = revision {
            ensure!(c.revision == r, "Unexpected revision.");
        }
        Ok(c)
    }

    pub async fn history(&self, before: Option<u64>) -> Result<Vec<Commit>> {
        let path = before.map_or_else(|| "commits".into(), |r| format!("commits?before={r}"));
        let rows: Vec<Commit> = serde_json::from_slice(&self.get(&path).await?)?;
        for row in &rows {
            self.validate(row)?;
        }
        Ok(rows)
    }

    pub async fn tree(&self, c: &Commit) -> Result<Tree> {
        self.validate(c)?;
        let context = format!("tree/{}/{}", c.revision, c.parent.as_deref().unwrap_or("-"));
        let data = self.object(&c.head, &context).await?;
        let rows: Vec<(String, String, String)> = serde_json::from_slice(&data)?;
        let mut tree = Tree::new();
        for (path, hash, object) in rows {
            ensure!(
                valid_id(&hash)
                    && valid_id(&object)
                    && tree.insert(path, File { hash, object }).is_none(),
                "Invalid vault manifest."
            );
        }
        // A name this device does not sync stays on the server untouched.
        validate_names(tree.keys().filter(|path| allowed(path)))?;
        Ok(tree)
    }

    pub async fn upload(&self, path: &str, hash: &str, bytes: Vec<u8>) -> Result<File> {
        ensure!(
            digest(&bytes) == hash,
            "A file changed during upload. Sync again."
        );
        let object = self.put(&format!("file/{path}"), bytes).await?;
        Ok(File {
            hash: hash.to_owned(),
            object,
        })
    }

    pub async fn download(&self, path: &str, file: &File) -> Result<Vec<u8>> {
        let bytes = self.object(&file.object, &format!("file/{path}")).await?;
        ensure!(digest(&bytes) == file.hash, "File integrity check failed.");
        Ok(bytes)
    }

    pub async fn publish(&self, base: Option<&Commit>, tree: &Tree) -> Result<Option<Commit>> {
        validate_names(tree.keys().filter(|path| allowed(path)))?;
        ensure!(tree.len() <= 100_000, "Too many files in this vault.");
        let parent = base.map(|c| c.head.as_str());
        let revision = base.map_or(1, |c| c.revision + 1);
        let context = format!("tree/{revision}/{}", parent.unwrap_or("-"));
        let rows: Vec<_> = tree.iter().map(|(p, f)| (p, &f.hash, &f.object)).collect();
        let head = self.put(&context, serde_json::to_vec(&rows)?).await?;
        let objects: Vec<_> = tree.values().map(|f| &f.object).collect();
        let body = serde_json::to_vec(
            &serde_json::json!({ "parent": parent, "head": head, "objects": objects }),
        )?;
        let Some(reply) = self.request(Method::POST, "commits", Some(body)).await? else {
            return Ok(None);
        };
        let c: Commit = serde_json::from_slice(&reply)?;
        self.validate(&c)?;
        ensure!(
            c.revision == revision && c.head == head && c.parent.as_deref() == parent,
            "Server did not confirm this revision."
        );
        Ok(Some(c))
    }
}
