//! The AI chat (issue 132): questions the user asks a provider of their
//! choice, with a key of their own.
//!
//! The page is not trusted with the key. Notes, plugins and snippets run in
//! it, so it can hand a key over and ask whether there is one, and never
//! reads one back. The key is kept in the system's credential store, or only
//! in memory where there is none, and is sent to its own provider and nowhere
//! else: the addresses are written here, redirects are not followed, and no
//! message carries it.
//!
//! The one address that is not written here is that of a server of the user's
//! own ("custom"). It comes from the page, so a key saved for it belongs to
//! that server alone (see `Target::entry`): with another address there is no
//! key, and nothing to give away.
//!
//! Nothing here can touch a note. The model gets text and gives text.
//!
//! All of them speak the same protocol, the one of OpenAI's chat
//! completions, streamed as server-sent events:
//! - Gemini: ai.google.dev/gemini-api/docs/openai
//! - Groq: console.groq.com/docs/openai
//! - OpenRouter: openrouter.ai/docs/api-reference/overview
//! - Cloudflare: developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tauri::Emitter;
use tokio::sync::{Mutex, Notify};
use zeroize::Zeroizing;

/// A piece of an answer, for the window that asked.
const TEXT_EVENT: &str = "ai:text";
/// No answer is this long. A server that never stops is stopped here.
const MAX_ANSWER_BYTES: usize = 2 * 1024 * 1024;
/// What is read of a list of models, or of an answer that says what went wrong.
const MAX_BODY_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Provider {
    Gemini,
    Groq,
    OpenRouter,
    Cloudflare,
    /// Any other server that speaks the protocol, at an address of the user's:
    /// Mistral, OpenAI, or Ollama and LM Studio on this computer.
    Custom,
}

impl Provider {
    fn parse(id: &str) -> Result<Self, String> {
        [Self::Gemini, Self::Groq, Self::OpenRouter, Self::Cloudflare, Self::Custom]
            .into_iter()
            .find(|provider| provider.id() == id)
            .ok_or_else(|| "Choose an AI provider in Settings first.".to_string())
    }

    fn id(self) -> &'static str {
        match self {
            Self::Gemini => "gemini",
            Self::Groq => "groq",
            Self::OpenRouter => "openrouter",
            Self::Cloudflare => "cloudflare",
            Self::Custom => "custom",
        }
    }

    fn chat_address(self, base: &str) -> String {
        match self {
            Self::Cloudflare => format!("{base}/v1/chat/completions"),
            _ => format!("{base}/chat/completions"),
        }
    }

    fn models_address(self, base: &str) -> String {
        match self {
            Self::Cloudflare => format!("{base}/models/search?task=Text%20Generation&per_page=100"),
            _ => format!("{base}/models"),
        }
    }
}

/// A provider, and where it is.
#[derive(Debug, Clone)]
struct Target {
    provider: Provider,
    /// Its name in messages. A server of the user's own is called by its address.
    name: String,
    /// Where its API is, without a `/` at the end.
    base: String,
    /// What its key is kept under. For a server of the user's own that is the
    /// server too (`custom:https://api.mistral.ai`), so that a key is only
    /// ever found for the server it was saved for.
    entry: String,
    /// It runs on this computer. Only then may a request go unencrypted.
    own_computer: bool,
}

impl Target {
    /// `account` is the Cloudflare account, or the address of a server of the
    /// user's own. The others need none.
    fn of(provider: &str, account: &str) -> Result<Self, String> {
        let provider = Provider::parse(provider)?;
        if provider == Provider::Custom {
            return Self::custom(account);
        }
        let name = match provider {
            Provider::Gemini => "Google Gemini",
            Provider::Groq => "Groq",
            Provider::OpenRouter => "OpenRouter",
            _ => "Cloudflare Workers AI",
        };
        Ok(Self {
            provider,
            name: name.into(),
            base: Self::written_base(provider, account)?,
            entry: provider.id().into(),
            own_computer: false,
        })
    }

    /// The same, to look after a key. Cloudflare's may be entered before the account.
    fn for_key(provider: &str, account: &str) -> Result<Self, String> {
        match provider {
            "cloudflare" => Self::of(provider, "00000000000000000000000000000000"),
            _ => Self::of(provider, account),
        }
    }

    fn custom(address: &str) -> Result<Self, String> {
        let address = address.trim();
        if address.is_empty() {
            return Err("Enter your server's address in Settings first.".into());
        }
        const NOT_AN_ADDRESS: &str = "That is not an address. It looks like https://api.example.com/v1.";
        let whole = if address.contains("://") { address.to_string() } else { format!("https://{address}") };
        let mut url = url::Url::parse(&whole).map_err(|_| NOT_AN_ADDRESS)?;
        let own_computer = match url.host() {
            // Only this name. Others that end in it may be looked up outside.
            Some(url::Host::Domain(name)) => name == "localhost",
            Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
            Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
            None => return Err(NOT_AN_ADDRESS.into()),
        };
        if own_computer && !address.contains("://") {
            url = url::Url::parse(&format!("http://{address}")).map_err(|_| NOT_AN_ADDRESS)?;
        }
        match url.scheme() {
            "https" => {}
            "http" if own_computer => {}
            "http" => return Err("An address outside this computer has to begin with https://, so that nobody on the way can read your notes and your key.".into()),
            _ => return Err(NOT_AN_ADDRESS.into()),
        }
        if !url.username().is_empty() || url.password().is_some() {
            return Err("Leave the name and password out of the address. The key goes into its own field.".into());
        }
        if url.query().is_some() || url.fragment().is_some() {
            return Err("Leave out what follows the ? or the # in the address.".into());
        }
        // The address of one request is often what a provider's page shows.
        let path = url.path().trim_end_matches('/');
        let path = path.strip_suffix("/chat/completions").or_else(|| path.strip_suffix("/models")).unwrap_or(path);
        let server = url.origin().ascii_serialization();
        Ok(Self {
            provider: Provider::Custom,
            name: server.split("://").nth(1).unwrap_or(&server).to_string(),
            base: format!("{server}{}", path.trim_end_matches('/')),
            entry: format!("custom:{server}"),
            own_computer,
        })
    }

    fn chat_address(&self) -> String {
        self.provider.chat_address(&self.base)
    }

    fn models_address(&self) -> String {
        self.provider.models_address(&self.base)
    }

    /// Where a provider's API is. Cloudflare's address has the account in
    /// it, so what is not an account ID never gets into an address.
    fn written_base(provider: Provider, account: &str) -> Result<String, String> {
        let account = account.trim();
        if provider == Provider::Cloudflare && !(account.len() == 32 && account.bytes().all(|b| b.is_ascii_hexdigit())) {
            return Err("Enter your Cloudflare account ID in Settings: 32 letters and digits.".into());
        }
        // A stand-in for the four, for trying the chat without a key. No
        // release is built with this feature.
        #[cfg(feature = "ai-test-server")]
        if let Ok(server) = std::env::var("NOTERIV_AI_TEST_SERVER") {
            return Ok(format!("{server}/{}", provider.id()));
        }
        Ok(match provider {
            Provider::Gemini => "https://generativelanguage.googleapis.com/v1beta/openai".into(),
            Provider::Groq => "https://api.groq.com/openai/v1".into(),
            Provider::OpenRouter => "https://openrouter.ai/api/v1".into(),
            _ => format!("https://api.cloudflare.com/client/v4/accounts/{account}/ai"),
        })
    }
}

// ============================================================
// Keys
// ============================================================

struct Key {
    secret: Zeroizing<String>,
    /// It is in the system's credential store too, and not only in memory.
    saved: bool,
}

/// The keys used since the app was started, by `Target::entry`.
fn keys() -> &'static Mutex<HashMap<String, Key>> {
    static KEYS: OnceLock<Mutex<HashMap<String, Key>>> = OnceLock::new();
    KEYS.get_or_init(Default::default)
}

fn entry(name: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new("com.noteriv.AI", name)
}

/// Where a provider's key is: "saved", "session" (in memory until the app is
/// closed), "none", or "locked" when the credential store does not answer.
#[tauri::command]
pub async fn ai_key_state(provider: String, account: String) -> Result<&'static str, String> {
    let target = Target::for_key(&provider, &account)?;
    Ok(load_key(&target).await.unwrap_or("locked"))
}

/// Brings a provider's key into memory, if there is one.
async fn load_key(target: &Target) -> Result<&'static str, ()> {
    let mut keys = keys().lock().await;
    if let Some(key) = keys.get(&target.entry) {
        return Ok(if key.saved { "saved" } else { "session" });
    }
    let name = target.entry.clone();
    let stored = tokio::task::spawn_blocking(move || entry(&name)?.get_password()).await.map_err(|_| ())?;
    match stored {
        Ok(secret) => {
            keys.insert(target.entry.clone(), Key { secret: Zeroizing::new(secret), saved: true });
            Ok("saved")
        }
        Err(keyring::Error::NoEntry) => Ok("none"),
        Err(_) => Err(()),
    }
}

/// The key to send to a provider. It is empty for a server of the user's own
/// without one: those on this computer mostly ask for none.
async fn key(target: &Target) -> Result<Zeroizing<String>, String> {
    let custom = target.provider == Provider::Custom;
    // Without a password store there may still be a server that needs no key.
    if load_key(target).await.is_err() && !(custom && target.own_computer) {
        return Err(format!(
            "The key for {} could not be read. Unlock your system's password store, or enter the key again in Settings.",
            target.name
        ));
    }
    match keys().lock().await.get(&target.entry) {
        Some(key) => Ok(key.secret.clone()),
        None if custom => Ok(Zeroizing::default()),
        None => Err(format!("Add your {} key in Settings first.", target.name)),
    }
}

/// Keep a key. "session" is returned when the system has no credential store
/// to keep it in: it then works until the app is closed.
#[tauri::command]
pub async fn ai_save_key(provider: String, account: String, key: String) -> Result<&'static str, String> {
    let target = Target::for_key(&provider, &account)?;
    let secret = Zeroizing::new(key.trim().to_string());
    // It goes into a header, which holds no spaces, line breaks or letters outside ASCII.
    if secret.is_empty() || secret.len() > 1024 || !secret.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("That does not look like a key. Copy it again from the provider's page.".into());
    }
    let mut keys = keys().lock().await;
    let (name, to_store) = (target.entry.clone(), secret.clone());
    let saved = tokio::task::spawn_blocking(move || entry(&name)?.set_password(&to_store))
        .await
        .is_ok_and(|stored| stored.is_ok());
    keys.insert(target.entry, Key { secret, saved });
    Ok(if saved { "saved" } else { "session" })
}

#[tauri::command]
pub async fn ai_forget_key(provider: String, account: String) -> Result<(), String> {
    let target = Target::for_key(&provider, &account)?;
    let mut keys = keys().lock().await;
    let was_saved = keys.remove(&target.entry).map_or(true, |key| key.saved);
    let removed = tokio::task::spawn_blocking(move || entry(&target.entry)?.delete_credential()).await;
    match removed {
        Ok(Ok(()) | Err(keyring::Error::NoEntry)) => Ok(()),
        _ if !was_saved => Ok(()),
        _ => Err("The key could not be removed from your system's password store. Unlock it and try again.".into()),
    }
}

// ============================================================
// Requests
// ============================================================

fn client(target: &Target) -> Result<reqwest::Client, String> {
    let mut client = reqwest::Client::builder();
    if target.own_computer {
        // What is not encrypted stays on this computer, whatever proxy is set.
        client = client.no_proxy();
    }
    client
        .user_agent(concat!("Noteriv/", env!("CARGO_PKG_VERSION")))
        .https_only(!target.own_computer && !cfg!(feature = "ai-test-server"))
        // The key goes to the address it is for and is not carried on to another.
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        // Between two pieces of an answer. Some models think for a while first.
        .read_timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| "The connection could not be set up.".to_string())
}

/// A request with the key, or without one where there is none.
fn with_key(request: reqwest::RequestBuilder, key: &str) -> Result<reqwest::RequestBuilder, String> {
    if key.is_empty() {
        return Ok(request);
    }
    let mut value = reqwest::header::HeaderValue::from_str(&format!("Bearer {key}"))
        .map_err(|_| "The key has a character in it that cannot be sent.".to_string())?;
    value.set_sensitive(true);
    Ok(request.header(reqwest::header::AUTHORIZATION, value))
}

/// What to say when the provider was not reached. The error's own text names
/// the address, which has the account in it for Cloudflare.
fn unreachable(target: &Target, error: &reqwest::Error) -> String {
    let name = &target.name;
    if error.is_timeout() {
        format!("{name} did not answer in time. Try again.")
    } else if target.own_computer {
        format!("Nothing answers at {name}. Is the server on this computer running?")
    } else {
        format!("{name} could not be reached. Check your connection.")
    }
}

/// The provider's own words for what went wrong, wherever it puts them:
/// `{"error": {"message"}}`, the same inside a list (Gemini), or
/// `{"errors": [{"message"}]}` (Cloudflare).
fn message_in(body: &Value) -> Option<&str> {
    let body = body.as_array().and_then(|list| list.first()).unwrap_or(body);
    let error = body.get("error").or_else(|| body.get("errors").and_then(|errors| errors.get(0)))?;
    error.as_str().or_else(|| error.get("message")?.as_str()).filter(|message| !message.trim().is_empty())
}

/// A provider's message made fit to show: one line, not too long, and never
/// with the key in it.
fn shown(message: &str, key: &str) -> String {
    let line = message.split_whitespace().collect::<Vec<_>>().join(" ");
    let line = if key.is_empty() { line } else { line.replace(key, "(your key)") };
    if line.chars().count() <= 300 {
        return line;
    }
    format!("{}…", line.chars().take(300).collect::<String>())
}

fn refused(target: &Target, status: u16, body: &str, key: &str) -> String {
    let name = &target.name;
    let custom = target.provider == Provider::Custom;
    let lead = match status {
        401 | 403 if key.is_empty() => format!("{name} asks for a key. Add it in Settings."),
        404 if custom => format!("{name} does not know this model or this address. Check both in Settings. Most addresses end in /v1."),
        401 | 403 => format!("{name} did not accept the request. Check your key in Settings."),
        402 => format!("{name} asks for payment before it goes on."),
        404 => format!("{name} does not know this model, or not for your account."),
        413 => format!("This is more text than {name} takes at once."),
        429 => format!("You have reached {name}'s limit for now. Wait a little, or pick another model."),
        300..=399 => format!("{name} answered from another address than expected."),
        500.. => format!("{name} has a problem of its own right now. Try again later."),
        _ => format!("{name} refused the request."),
    };
    match serde_json::from_str::<Value>(body).ok().as_ref().and_then(message_in) {
        Some(message) => format!("{lead} It says: {}", shown(message, key)),
        None => lead,
    }
}

/// A body read to its end, or to the most that is read.
async fn body_of(mut response: reqwest::Response) -> Result<String, reqwest::Error> {
    let mut bytes = Vec::new();
    while let Some(piece) = response.chunk().await? {
        bytes.extend_from_slice(&piece);
        if bytes.len() > MAX_BODY_BYTES {
            break;
        }
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Model {
    id: String,
    /// A name for people, where the provider gives one.
    name: Option<String>,
}

/// Kinds of model that hold no conversation, by a word in their name. The
/// lists have no field for it that all four share.
const NOT_FOR_CHAT: [&str; 17] = [
    "embed", "whisper", "-tts", "tts-1", "imagen", "veo-", "aqa", "rerank", "lyria", "-image", "dall-e", "sora-",
    "moderation", "-transcribe", "-realtime", "babbage", "davinci",
];

/// Whether a model writes text, where the list says what it makes (OpenRouter
/// and those that follow it).
fn writes_text(model: &Value) -> bool {
    match model["architecture"]["output_modalities"].as_array() {
        Some(kinds) => kinds.is_empty() || kinds.iter().any(|kind| kind == "text"),
        None => true,
    }
}

/// The models in a provider's list, in alphabetical order.
fn models_in(body: &Value) -> Vec<Model> {
    // `data[].id` for three of them, `result[].name` for Cloudflare.
    let (list, field) = match body.get("data") {
        Some(list) => (list, "id"),
        None => (&body["result"], "name"),
    };
    let mut models: Vec<Model> = list
        .as_array()
        .into_iter()
        .flatten()
        .filter(|model| writes_text(model))
        .filter_map(|model| {
            // Gemini lists "models/gemini-…" and takes "gemini-…".
            let id = model.get(field)?.as_str()?.trim_start_matches("models/").to_string();
            let name = (field == "id")
                .then(|| model.get("name")?.as_str().map(str::to_string))
                .flatten()
                .filter(|name| *name != id);
            Some(Model { id, name })
        })
        .filter(|model| {
            let id = model.id.to_ascii_lowercase();
            !NOT_FOR_CHAT.iter().any(|word| id.contains(word))
        })
        .collect();
    models.sort_by_key(|model| model.id.to_ascii_lowercase());
    models.dedup_by(|a, b| a.id == b.id);
    models
}

#[tauri::command]
pub async fn ai_models(provider: String, account: String) -> Result<Vec<Model>, String> {
    let target = Target::of(&provider, &account)?;
    let key = key(&target).await?;
    models_of(&target, &key).await
}

async fn models_of(target: &Target, key: &str) -> Result<Vec<Model>, String> {
    let response = with_key(client(target)?.get(target.models_address()), key)?
        .send()
        .await
        .map_err(|e| unreachable(target, &e))?;
    let status = response.status();
    let body = body_of(response).await.map_err(|e| unreachable(target, &e))?;
    if target.provider == Provider::Custom && status == reqwest::StatusCode::NOT_FOUND {
        return Err(format!(
            "{} has no list of models at this address. Most addresses end in /v1. If yours is right, type the model's name.",
            target.name
        ));
    }
    if !status.is_success() {
        return Err(refused(target, status.as_u16(), &body, key));
    }
    let body = serde_json::from_str(&body).map_err(|_| format!("{} sent a list that could not be read.", target.name))?;
    Ok(models_in(&body))
}

/// Server-sent events, cut out of a stream that arrives in any pieces.
#[derive(Default)]
struct Events {
    line: Vec<u8>,
    data: Vec<String>,
}

impl Events {
    /// Takes more of the stream and returns the data of each event that is
    /// now complete.
    fn feed(&mut self, bytes: &[u8]) -> Vec<String> {
        let mut complete = Vec::new();
        for &byte in bytes {
            if byte != b'\n' {
                self.line.push(byte);
                continue;
            }
            // Only a whole line is read as text: a letter may be split between two pieces.
            let line = String::from_utf8_lossy(&self.line).into_owned();
            self.line.clear();
            let line = line.strip_suffix('\r').unwrap_or(&line);
            if line.is_empty() {
                complete.extend(self.finish());
            } else if let Some(data) = line.strip_prefix("data:") {
                self.data.push(data.strip_prefix(' ').unwrap_or(data).to_string());
            }
            // The rest is comments (": OPENROUTER PROCESSING") and fields without use here.
        }
        complete
    }

    /// The event that was being read, when the stream ends or an empty line does.
    fn finish(&mut self) -> Option<String> {
        if self.data.is_empty() {
            return None;
        }
        Some(std::mem::take(&mut self.data).join("\n"))
    }
}

/// What one event of an answer says.
#[derive(Debug, PartialEq, Eq)]
enum Piece {
    Text(String),
    /// The model reached its limit: the answer has no proper end.
    CutOff,
    Failed(String),
}

fn read_piece(data: &str) -> Vec<Piece> {
    let Ok(event) = serde_json::from_str::<Value>(data) else {
        return Vec::new(); // "[DONE]", or something that is not for us.
    };
    // An error in the middle of an answer comes as an event of its own.
    if event.get("error").is_some_and(|error| !error.is_null()) {
        let message = message_in(&event).unwrap_or("The answer broke off.");
        return vec![Piece::Failed(message.to_string())];
    }
    let choice = &event["choices"][0];
    let text = choice["delta"]["content"].as_str().or_else(|| choice["message"]["content"].as_str());
    let mut pieces = Vec::new();
    if let Some(text) = text.filter(|text| !text.is_empty()) {
        pieces.push(Piece::Text(text.to_string()));
    }
    if choice["finish_reason"] == "length" {
        pieces.push(Piece::CutOff);
    }
    pieces
}

#[derive(Debug, Deserialize)]
pub struct Message {
    role: String,
    content: String,
}

#[derive(Debug, Deserialize)]
pub struct Question {
    /// Names this question, for its answer's events and for stopping it.
    id: String,
    provider: String,
    #[serde(default)]
    account: String,
    model: String,
    messages: Vec<Message>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    /// All of it. The events before it are only to show it while it comes.
    text: String,
    /// The user stopped it.
    stopped: bool,
    /// It ended at the model's limit.
    cut_off: bool,
    /// What went wrong after a part of it had come.
    error: Option<String>,
}

/// The questions being answered, to stop them by.
fn running() -> &'static std::sync::Mutex<HashMap<String, Arc<Notify>>> {
    static RUNNING: OnceLock<std::sync::Mutex<HashMap<String, Arc<Notify>>>> = OnceLock::new();
    RUNNING.get_or_init(Default::default)
}

#[tauri::command]
pub fn ai_stop(id: String) {
    if let Some(stop) = running().lock().ok().and_then(|running| running.get(&id).cloned()) {
        stop.notify_one();
    }
}

#[tauri::command]
pub async fn ai_chat(window: tauri::Window, question: Question) -> Result<Answer, String> {
    let target = Target::of(&question.provider, &question.account)?;
    if question.model.trim().is_empty() {
        return Err("Choose a model in Settings first.".into());
    }
    if question.messages.iter().any(|m| !matches!(m.role.as_str(), "system" | "user" | "assistant")) {
        return Err("The question could not be sent.".into());
    }
    let key = key(&target).await?;
    let stop = Arc::new(Notify::new());
    if let Ok(mut running) = running().lock() {
        running.insert(question.id.clone(), stop.clone());
    }
    let show = |text: &str| {
        let _ = window.emit_to(window.label(), TEXT_EVENT, json!({ "id": question.id, "text": text }));
    };
    let answer = ask(&target, &key, &question, &stop, &show).await;
    if let Ok(mut running) = running().lock() {
        running.remove(&question.id);
    }
    answer
}

fn body_for(provider: Provider, question: &Question) -> Value {
    let messages: Vec<Value> =
        question.messages.iter().map(|m| json!({ "role": m.role, "content": m.content })).collect();
    let mut body = json!({ "model": question.model.trim(), "messages": messages, "stream": true });
    // Cloudflare ends an answer after 256 tokens unless it is told otherwise.
    // Its smaller models count this against the few thousand tokens they take
    // in all, so it is not a high number either.
    if provider == Provider::Cloudflare {
        body["max_tokens"] = json!(2048);
    }
    body
}

async fn ask(
    target: &Target,
    key: &str,
    question: &Question,
    stop: &Notify,
    show: &(dyn Fn(&str) + Send + Sync),
) -> Result<Answer, String> {
    let request = with_key(client(target)?.post(target.chat_address()), key)?
        .json(&body_for(target.provider, question))
        .send();
    let mut answer = Answer::default();
    let mut response = tokio::select! {
        response = request => response.map_err(|e| unreachable(target, &e))?,
        _ = stop.notified() => {
            answer.stopped = true;
            return Ok(answer);
        }
    };
    let status = response.status();
    if !status.is_success() {
        let body = body_of(response).await.unwrap_or_default();
        return Err(refused(target, status.as_u16(), &body, key));
    }

    // A model that cannot stream answers in one piece instead.
    let streamed = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|kind| kind.to_str().ok())
        .map_or(true, |kind| !kind.starts_with("application/json"));
    let mut events = Events::default();
    let mut whole = Vec::new();
    let mut ended = false;
    while !ended {
        let piece = tokio::select! {
            piece = response.chunk() => piece,
            _ = stop.notified() => {
                answer.stopped = true;
                return Ok(answer);
            }
        };
        let found = match piece {
            Ok(Some(bytes)) if streamed => events.feed(&bytes),
            Ok(Some(bytes)) => {
                whole.extend_from_slice(&bytes);
                Vec::new()
            }
            Ok(None) => {
                ended = true;
                if streamed {
                    events.finish().into_iter().collect()
                } else {
                    vec![String::from_utf8_lossy(&whole).into_owned()]
                }
            }
            Err(e) => {
                answer.error = Some(unreachable(target, &e));
                break;
            }
        };
        for data in &found {
            ended |= data.trim() == "[DONE]";
            for piece in read_piece(data) {
                match piece {
                    Piece::Text(text) => {
                        show(&text);
                        answer.text.push_str(&text);
                    }
                    Piece::CutOff => answer.cut_off = true,
                    Piece::Failed(message) => {
                        answer.error = Some(format!("{}: {}", target.name, shown(&message, key)));
                        ended = true;
                    }
                }
            }
        }
        if [answer.text.len(), events.line.len(), whole.len()].iter().any(|&size| size > MAX_ANSWER_BYTES) {
            answer.cut_off = true;
            break;
        }
    }
    match answer.error.take() {
        // Nothing came: the reason is the whole answer.
        Some(error) if answer.text.is_empty() => return Err(error),
        error => answer.error = error,
    }
    if answer.text.trim().is_empty() {
        return Err(format!("{} sent an empty answer. Try again, or pick another model.", target.name));
    }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    const KEY: &str = "sk-test-1234567890";

    #[test]
    fn each_provider_has_one_address_and_cloudflares_takes_only_an_account_id() {
        let account = "023e105f4ecef8ad9ca31a8372d0c353";
        for id in ["gemini", "groq", "openrouter", "cloudflare"] {
            let target = Target::of(id, account).unwrap();
            assert_eq!(target.entry, id);
            assert!(!target.own_computer);
            for address in [target.chat_address(), target.models_address()] {
                let url = url::Url::parse(&address).unwrap();
                assert_eq!(url.scheme(), "https");
                let host = url.host_str().unwrap();
                assert!(
                    ["generativelanguage.googleapis.com", "api.groq.com", "openrouter.ai", "api.cloudflare.com"].contains(&host),
                    "{host}"
                );
            }
        }
        for bad in ["", "abc", "../../zones/023e105f4ecef8ad9ca31a8372", "023e105f4ecef8ad9ca31a8372d0c35/", "g23e105f4ecef8ad9ca31a8372d0c353"] {
            assert!(Target::of("cloudflare", bad).is_err(), "{bad}");
            assert!(Target::of("groq", bad).is_ok());
            // Its key can be entered before the account is.
            assert_eq!(Target::for_key("cloudflare", bad).unwrap().entry, "cloudflare");
        }
        assert!(Target::of("https://example.com", "").is_err());
    }

    #[test]
    fn an_address_of_the_users_own_is_read_the_way_it_is_written() {
        for (typed, base, name) in [
            ("https://api.mistral.ai/v1", "https://api.mistral.ai/v1", "api.mistral.ai"),
            (" https://api.mistral.ai/v1/ ", "https://api.mistral.ai/v1", "api.mistral.ai"),
            ("api.openai.com/v1", "https://api.openai.com/v1", "api.openai.com"),
            ("https://ai.example.com:8443/openai/v1/chat/completions", "https://ai.example.com:8443/openai/v1", "ai.example.com:8443"),
            ("https://ai.example.com/v1/models/", "https://ai.example.com/v1", "ai.example.com"),
            ("http://localhost:11434/v1", "http://localhost:11434/v1", "localhost:11434"),
            ("localhost:1234/v1", "http://localhost:1234/v1", "localhost:1234"),
            ("127.0.0.1:8080", "http://127.0.0.1:8080", "127.0.0.1:8080"),
            ("http://[::1]:8080/v1", "http://[::1]:8080/v1", "[::1]:8080"),
        ] {
            let target = Target::of("custom", typed).unwrap_or_else(|e| panic!("{typed}: {e}"));
            assert_eq!((target.base.as_str(), target.name.as_str()), (base, name), "{typed}");
            assert_eq!(target.own_computer, base.starts_with("http://"), "{typed}");
            assert_eq!(target.chat_address(), format!("{base}/chat/completions"));
            assert_eq!(target.models_address(), format!("{base}/models"));
        }
        for bad in [
            "", "  ", "https://", "not an address", "ftp://localhost/v1", "file:///etc/passwd",
            // Unencrypted, and not on this computer.
            "http://api.mistral.ai/v1", "http://192.168.1.20:11434/v1", "http://localhost.example.com/v1", "http://ai.localhost/v1",
            "http://127.0.0.1.example.com/v1", "http://0.0.0.0:11434/v1",
            "https://me:secret@example.com/v1", "http://localhost@example.com/v1", "https://example.com/v1?key=1", "https://example.com/#v1",
        ] {
            let error = Target::of("custom", bad).expect_err(bad);
            assert!(!error.contains("secret"), "{error}");
        }
    }

    #[test]
    fn a_key_belongs_to_the_server_it_was_saved_for() {
        let entry = |address: &str| Target::for_key("custom", address).unwrap().entry;
        assert_eq!(entry("https://api.mistral.ai/v1"), "custom:https://api.mistral.ai");
        // The same server: another path, its usual port written out, capitals.
        for same in ["https://api.mistral.ai", "https://API.mistral.ai:443/v2/", "api.mistral.ai/v1/models"] {
            assert_eq!(entry(same), "custom:https://api.mistral.ai", "{same}");
        }
        for other in ["https://api.mistral.ai.example.com/v1", "https://api.mistral.ai:8443/v1", "https://mistral.ai/v1", "http://localhost/v1"] {
            assert_ne!(entry(other), "custom:https://api.mistral.ai", "{other}");
        }
        assert_ne!(entry("http://localhost:1234"), entry("https://localhost:1234"));
        assert_ne!(entry("https://api.groq.com/openai/v1"), "groq");
    }

    /// The keys stay in the test, and out of the password store of whoever runs it.
    fn no_password_store() {
        keyring::set_default_credential_builder(keyring::mock::default_credential_builder());
    }

    #[tokio::test]
    async fn a_server_of_the_users_own_gets_its_key_and_no_other_servers() {
        no_password_store();
        let ok = |body: &str| format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{body}");
        let answer = r#"{"choices":[{"message":{"content":"Hello"}}]}"#;
        let question = |address: &str| Question {
            id: "1".into(),
            provider: "custom".into(),
            account: address.into(),
            model: "a-model".into(),
            messages: vec![Message { role: "user".into(), content: "Hi".into() }],
        };
        let (first, first_asked) = server(ok(answer), false);
        let (second, second_asked) = server(ok(answer), false);
        assert_eq!(ai_key_state("custom".into(), first.clone()).await.unwrap(), "none");
        ai_save_key("custom".into(), first.clone(), KEY.into()).await.unwrap();
        ai_save_key("groq".into(), String::new(), "gsk-another-key".into()).await.unwrap();
        assert_ne!(ai_key_state("custom".into(), first.clone()).await.unwrap(), "none");
        assert_eq!(ai_key_state("custom".into(), second.clone()).await.unwrap(), "none");

        for address in [&first, &second] {
            let target = Target::of("custom", address).unwrap();
            let key = key(&target).await.unwrap();
            let answer = ask(&target, &key, &question(address), &Notify::new(), &|_| {}).await.unwrap();
            assert_eq!(answer.text, "Hello");
        }
        let first_asked = first_asked.join().unwrap().to_ascii_lowercase();
        assert!(first_asked.contains(&format!("authorization: bearer {KEY}")), "{first_asked}");
        assert!(first_asked.starts_with("post /chat/completions "));
        let second_asked = second_asked.join().unwrap().to_ascii_lowercase();
        assert!(!second_asked.contains("authorization") && !second_asked.contains(KEY), "{second_asked}");

        ai_forget_key("custom".into(), first.clone()).await.unwrap();
        assert!(key(&Target::of("custom", &first).unwrap()).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn a_server_of_the_users_own_lists_its_models_or_says_what_is_wrong() {
        let list = |status: &str, body: &str| {
            let (address, _) = server(format!("HTTP/1.1 {status}\r\nConnection: close\r\n\r\n{body}"), false);
            async move { models_of(&Target::of("custom", &address).unwrap(), "").await }
        };
        let models = list("200 OK", r#"{"object":"list","data":[{"id":"qwen3:8b"},{"id":"nomic-embed-text"}]}"#).await.unwrap();
        assert_eq!(models, [Model { id: "qwen3:8b".into(), name: None }]);
        assert!(list("404 Not Found", "404 page not found").await.unwrap_err().contains("end in /v1"));
        assert!(list("401 Unauthorized", "").await.unwrap_err().ends_with("asks for a key. Add it in Settings."));
        // Nobody listens there.
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let error = models_of(&Target::of("custom", &free.to_string()).unwrap(), "").await.unwrap_err();
        assert!(error.starts_with(&format!("Nothing answers at {free}.")), "{error}");
    }

    #[test]
    fn events_are_put_together_from_any_pieces() {
        let stream = ": OPENROUTER PROCESSING\n\ndata: {\"a\":\"é🚀\"}\r\n\r\nevent: x\ndata:one\ndata: two\n\ndata: [DONE]";
        for size in 1..stream.len() {
            let mut events = Events::default();
            let mut found: Vec<String> = stream.as_bytes().chunks(size).flat_map(|piece| events.feed(piece)).collect();
            // The last line has no end: it is not an event yet.
            assert_eq!(found, ["{\"a\":\"é🚀\"}", "one\ntwo"], "{size}");
            found.extend(events.feed(b"\n"));
            found.extend(events.finish());
            assert_eq!(found.last().unwrap(), "[DONE]");
        }
    }

    #[test]
    fn a_piece_is_text_an_end_or_an_error() {
        let text = |t: &str| Piece::Text(t.to_string());
        assert_eq!(read_piece(r#"{"choices":[{"delta":{"content":"Hi"},"finish_reason":null}],"error":null}"#), [text("Hi")]);
        assert_eq!(read_piece(r#"{"choices":[{"delta":{"content":"."},"finish_reason":"length"}]}"#), [text("."), Piece::CutOff]);
        assert_eq!(read_piece(r#"{"choices":[{"message":{"role":"assistant","content":"Whole"}}]}"#), [text("Whole")]);
        assert_eq!(read_piece(r#"{"choices":[{"delta":{"role":"assistant","content":""}}]}"#), []);
        assert_eq!(read_piece(r#"{"choices":[],"usage":{"total_tokens":3}}"#), []);
        assert_eq!(read_piece("[DONE]"), []);
        assert_eq!(
            read_piece(r#"{"id":"x","error":{"code":502,"message":"Provider disconnected"},"choices":[{"delta":{"content":""},"finish_reason":"error"}]}"#),
            [Piece::Failed("Provider disconnected".into())]
        );
    }

    #[test]
    fn a_refusal_gives_the_providers_reason_and_never_the_key() {
        let account = "023e105f4ecef8ad9ca31a8372d0c353";
        let refused = |provider: Provider, status, body: &str, key: &str| {
            super::refused(&Target::of(provider.id(), account).unwrap(), status, body, key)
        };
        let gemini = r#"[{"error":{"code":400,"message":"API key not valid.\nPlease pass a valid API key.","status":"INVALID_ARGUMENT"}}]"#;
        assert_eq!(
            refused(Provider::Gemini, 400, gemini, KEY),
            "Google Gemini refused the request. It says: API key not valid. Please pass a valid API key."
        );
        let cloudflare = r#"{"success":false,"errors":[{"code":10000,"message":"Authentication error"}]}"#;
        assert!(refused(Provider::Cloudflare, 401, cloudflare, KEY).ends_with("Check your key in Settings. It says: Authentication error"));
        let echo = format!(r#"{{"error":{{"message":"Incorrect API key provided: {KEY}"}}}}"#);
        let said = refused(Provider::Groq, 401, &echo, KEY);
        assert!(said.contains("(your key)") && !said.contains(KEY));
        assert!(refused(Provider::Groq, 503, "<html>down</html>", KEY).ends_with("Try again later."));
        assert!(refused(Provider::Groq, 429, &format!(r#"{{"error":"{}"}}"#, "é".repeat(900)), KEY).chars().count() < 420);
    }

    #[test]
    fn a_list_of_models_leaves_out_what_holds_no_conversation() {
        let ids = |body: Value| models_in(&body).into_iter().map(|m| m.id).collect::<Vec<_>>();
        assert_eq!(
            ids(json!({"data": [{"id": "models/gemini-3.8-flash"}, {"id": "models/gemini-embedding-001"}, {"id": "models/gemini-2.5-flash-image"}]})),
            ["gemini-3.8-flash"]
        );
        assert_eq!(
            ids(json!({"result": [{"id": "uuid", "name": "@cf/meta/llama-3.1-8b-instruct"}, {"name": "@cf/baai/bge-embed"}], "success": true})),
            ["@cf/meta/llama-3.1-8b-instruct"]
        );
        let named = models_in(&json!({"data": [{"id": "z/b:free", "name": "Z: B (free)"}, {"id": "a/a", "name": "a/a"}]}));
        assert_eq!(named[0], Model { id: "a/a".into(), name: None });
        assert_eq!(named[1], Model { id: "z/b:free".into(), name: Some("Z: B (free)".into()) });
        assert!(ids(json!({"oops": 1})).is_empty());
        // Where the list says what a model makes, one that makes no text is left out.
        let makes = |id: &str, kinds: Value| json!({"id": id, "architecture": {"output_modalities": kinds}});
        assert_eq!(
            ids(json!({"data": [makes("a", json!(["text"])), makes("b", json!(["image"])), makes("c", json!(["image", "text"])), makes("d", json!([])), {"id": "e"}]})),
            ["a", "c", "d", "e"]
        );
    }

    #[test]
    fn only_cloudflare_is_told_how_long_an_answer_may_be() {
        let question = |provider: &str| Question {
            id: "1".into(),
            provider: provider.into(),
            account: String::new(),
            model: " m ".into(),
            messages: vec![Message { role: "user".into(), content: "Hi".into() }],
        };
        let plain = json!({"model": "m", "messages": [{"role": "user", "content": "Hi"}], "stream": true});
        assert_eq!(body_for(Provider::Gemini, &question("gemini")), plain);
        assert_eq!(body_for(Provider::Groq, &question("groq")), plain);
        assert_eq!(body_for(Provider::OpenRouter, &question("openrouter")), plain);
        assert_eq!(body_for(Provider::Cloudflare, &question("cloudflare"))["max_tokens"], 2048);
        // Some servers refuse a request with anything in it they do not know.
        let custom = body_for(Provider::Custom, &question("custom"));
        assert_eq!(custom, json!({"model": "m", "messages": [{"role": "user", "content": "Hi"}], "stream": true}));
    }

    /// A server that answers one request with `answer`, sent in small pieces,
    /// and hands back what it was asked.
    fn server(answer: String, hold: bool) -> (String, std::thread::JoinHandle<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let thread = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut asked = Vec::new();
            let mut buffer = [0u8; 4096];
            loop {
                let n = socket.read(&mut buffer).unwrap();
                asked.extend_from_slice(&buffer[..n]);
                let text = String::from_utf8_lossy(&asked).into_owned();
                let Some((head, body)) = text.split_once("\r\n\r\n") else { continue };
                let length: usize = head
                    .lines()
                    .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ").map(|n| n.parse().unwrap()))
                    .unwrap_or(0);
                if body.len() >= length {
                    break;
                }
            }
            for piece in answer.as_bytes().chunks(7) {
                if socket.write_all(piece).is_err() {
                    break;
                }
                let _ = socket.flush();
            }
            if hold {
                // Waits until the other side has gone.
                let _ = socket.read(&mut buffer);
            }
            String::from_utf8_lossy(&asked).into_owned()
        });
        (address, thread)
    }

    /// `ask`, of a provider that is not on this computer, at a test's address.
    async fn ask_plain(address: &str, stop: &Notify, seen: &std::sync::Mutex<String>) -> Result<Answer, String> {
        let question = Question {
            id: "1".into(),
            provider: "groq".into(),
            account: String::new(),
            model: " a-model ".into(),
            messages: vec![Message { role: "user".into(), content: "Hi \"you\"".into() }],
        };
        let target = Target { base: address.into(), ..Target::of("groq", "").unwrap() };
        ask(&target, KEY, &question, stop, &|text| {
            seen.lock().unwrap().push_str(text);
            if text == "STOP" {
                stop.notify_one();
            }
        })
        .await
    }

    #[cfg(feature = "ai-test-server")]
    #[tokio::test]
    async fn an_answer_is_shown_as_it_comes_and_returned_whole() {
        let body = "data: {\"choices\":[{\"delta\":{\"content\":\"Grüße \"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"🚀\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n";
        let (address, thread) = server(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{body}"), false);
        let seen = std::sync::Mutex::new(String::new());
        let answer = ask_plain(&address, &Notify::new(), &seen).await.unwrap();
        assert_eq!(answer.text, "Grüße 🚀");
        assert_eq!(*seen.lock().unwrap(), "Grüße 🚀");
        assert!(!answer.stopped && !answer.cut_off && answer.error.is_none());
        let asked = thread.join().unwrap();
        assert!(asked.to_ascii_lowercase().contains(&format!("authorization: bearer {KEY}")));
        assert!(!asked.lines().next().unwrap().contains(KEY));
        let sent: Value = serde_json::from_str(asked.split_once("\r\n\r\n").unwrap().1).unwrap();
        assert_eq!(sent, json!({"model": "a-model", "messages": [{"role": "user", "content": "Hi \"you\""}], "stream": true}));
    }

    #[cfg(feature = "ai-test-server")]
    #[tokio::test]
    async fn a_question_can_be_stopped_and_keeps_what_had_come() {
        let body = "data: {\"choices\":[{\"delta\":{\"content\":\"Half\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"STOP\"}}]}\n\n";
        let (address, thread) = server(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n{body}"), true);
        let answer = ask_plain(&address, &Notify::new(), &Default::default()).await.unwrap();
        assert!(answer.stopped);
        assert_eq!(answer.text, "HalfSTOP");
        // The server sees the connection close: the provider stops writing too.
        let closed = tokio::task::spawn_blocking(move || thread.join().unwrap());
        tokio::time::timeout(Duration::from_secs(5), closed).await.expect("the connection was left open").unwrap();
    }

    #[cfg(feature = "ai-test-server")]
    #[tokio::test]
    async fn an_answer_in_one_piece_an_empty_one_and_a_redirect() {
        let seen = Default::default();
        let json = r#"{"choices":[{"message":{"content":"Whole"},"finish_reason":"length"}]}"#;
        let (address, _) = server(format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{json}"), false);
        let answer = ask_plain(&address, &Notify::new(), &seen).await.unwrap();
        assert_eq!((answer.text.as_str(), answer.cut_off), ("Whole", true));

        let (address, _) = server("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: [DONE]\n\n".into(), false);
        assert!(ask_plain(&address, &Notify::new(), &seen).await.unwrap_err().contains("empty answer"));

        // The key is not carried on to where a redirect points.
        let (elsewhere, thread) = server("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n".into(), false);
        let (address, _) = server(format!("HTTP/1.1 307 Temporary Redirect\r\nLocation: {elsewhere}\r\nContent-Length: 0\r\n\r\n"), false);
        assert!(ask_plain(&address, &Notify::new(), &seen).await.unwrap_err().contains("another address"));
        assert!(!thread.is_finished());
    }

    #[cfg(not(feature = "ai-test-server"))]
    #[tokio::test]
    async fn a_question_is_only_sent_over_an_encrypted_connection() {
        let (address, thread) = server(String::new(), false);
        assert!(ask_plain(&address, &Notify::new(), &Default::default()).await.is_err());
        assert!(!thread.is_finished());
    }
}
