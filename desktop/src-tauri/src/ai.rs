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
//! Nothing here can touch a note. The model gets text and gives text.
//!
//! All five providers speak the same protocol, the one of OpenAI's chat
//! completions, streamed as server-sent events:
//! - Gemini: ai.google.dev/gemini-api/docs/openai
//! - Groq: console.groq.com/docs/openai
//! - OpenRouter: openrouter.ai/docs/api-reference/overview
//! - TrustedRouter: trustedrouter.com/docs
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
    TrustedRouter,
    Cloudflare,
}

impl Provider {
    fn parse(id: &str) -> Result<Self, String> {
        [Self::Gemini, Self::Groq, Self::OpenRouter, Self::TrustedRouter, Self::Cloudflare]
            .into_iter()
            .find(|provider| provider.id() == id)
            .ok_or_else(|| "Choose an AI provider in Settings first.".to_string())
    }

    fn id(self) -> &'static str {
        match self {
            Self::Gemini => "gemini",
            Self::Groq => "groq",
            Self::OpenRouter => "openrouter",
            Self::TrustedRouter => "trustedrouter",
            Self::Cloudflare => "cloudflare",
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Gemini => "Google Gemini",
            Self::Groq => "Groq",
            Self::OpenRouter => "OpenRouter",
            Self::TrustedRouter => "TrustedRouter",
            Self::Cloudflare => "Cloudflare Workers AI",
        }
    }

    /// Where the provider's API is. Cloudflare's address has the account in
    /// it, so what is not an account ID never gets into an address.
    fn base(self, account: &str) -> Result<String, String> {
        let account = account.trim();
        if self == Self::Cloudflare && !(account.len() == 32 && account.bytes().all(|b| b.is_ascii_hexdigit())) {
            return Err("Enter your Cloudflare account ID in Settings: 32 letters and digits.".into());
        }
        // A stand-in for the five, for trying the chat without a key. No
        // release is built with this feature.
        #[cfg(feature = "ai-test-server")]
        if let Ok(server) = std::env::var("NOTERIV_AI_TEST_SERVER") {
            return Ok(format!("{server}/{}", self.id()));
        }
        Ok(match self {
            Self::Gemini => "https://generativelanguage.googleapis.com/v1beta/openai".into(),
            Self::Groq => "https://api.groq.com/openai/v1".into(),
            Self::OpenRouter => "https://openrouter.ai/api/v1".into(),
            Self::TrustedRouter => "https://api.trustedrouter.com/v1".into(),
            Self::Cloudflare => format!("https://api.cloudflare.com/client/v4/accounts/{account}/ai"),
        })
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

    /// The headers a request goes out with besides the key. TrustedRouter
    /// is told the app's name, which is all it learns about the app.
    fn headers(self) -> reqwest::header::HeaderMap {
        let mut headers = reqwest::header::HeaderMap::new();
        if self == Self::TrustedRouter {
            headers.insert("x-title", reqwest::header::HeaderValue::from_static("Noteriv"));
        }
        headers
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

/// The keys used since the app was started.
fn keys() -> &'static Mutex<HashMap<Provider, Key>> {
    static KEYS: OnceLock<Mutex<HashMap<Provider, Key>>> = OnceLock::new();
    KEYS.get_or_init(Default::default)
}

fn entry(provider: Provider) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new("com.noteriv.AI", provider.id())
}

/// Where a provider's key is: "saved", "session" (in memory until the app is
/// closed), "none", or "locked" when the credential store does not answer.
#[tauri::command]
pub async fn ai_key_state(provider: String) -> Result<&'static str, String> {
    let provider = Provider::parse(&provider)?;
    Ok(load_key(provider).await.unwrap_or("locked"))
}

/// Brings a provider's key into memory, if there is one.
async fn load_key(provider: Provider) -> Result<&'static str, ()> {
    let mut keys = keys().lock().await;
    if let Some(key) = keys.get(&provider) {
        return Ok(if key.saved { "saved" } else { "session" });
    }
    let stored = tokio::task::spawn_blocking(move || entry(provider)?.get_password()).await.map_err(|_| ())?;
    match stored {
        Ok(secret) => {
            keys.insert(provider, Key { secret: Zeroizing::new(secret), saved: true });
            Ok("saved")
        }
        Err(keyring::Error::NoEntry) => Ok("none"),
        Err(_) => Err(()),
    }
}

async fn key(provider: Provider) -> Result<Zeroizing<String>, String> {
    if load_key(provider).await.is_err() {
        return Err(format!(
            "The key for {} could not be read. Unlock your system's password store, or enter the key again in Settings.",
            provider.name()
        ));
    }
    keys()
        .lock()
        .await
        .get(&provider)
        .map(|key| key.secret.clone())
        .ok_or_else(|| format!("Add your {} key in Settings first.", provider.name()))
}

/// Keep a key. "session" is returned when the system has no credential store
/// to keep it in: it then works until the app is closed.
#[tauri::command]
pub async fn ai_save_key(provider: String, key: String) -> Result<&'static str, String> {
    let provider = Provider::parse(&provider)?;
    let secret = Zeroizing::new(key.trim().to_string());
    // It goes into a header, which holds no spaces, line breaks or letters outside ASCII.
    if secret.is_empty() || secret.len() > 1024 || !secret.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("That does not look like a key. Copy it again from the provider's page.".into());
    }
    let mut keys = keys().lock().await;
    let to_store = secret.clone();
    let saved = tokio::task::spawn_blocking(move || entry(provider)?.set_password(&to_store))
        .await
        .is_ok_and(|stored| stored.is_ok());
    keys.insert(provider, Key { secret, saved });
    Ok(if saved { "saved" } else { "session" })
}

#[tauri::command]
pub async fn ai_forget_key(provider: String) -> Result<(), String> {
    let provider = Provider::parse(&provider)?;
    let mut keys = keys().lock().await;
    let was_saved = keys.remove(&provider).map_or(true, |key| key.saved);
    let removed = tokio::task::spawn_blocking(move || entry(provider)?.delete_credential()).await;
    match removed {
        Ok(Ok(()) | Err(keyring::Error::NoEntry)) => Ok(()),
        _ if !was_saved => Ok(()),
        _ => Err("The key could not be removed from your system's password store. Unlock it and try again.".into()),
    }
}

// ============================================================
// Requests
// ============================================================

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("Noteriv/", env!("CARGO_PKG_VERSION")))
        .https_only(!cfg!(feature = "ai-test-server"))
        // The key goes to the address it is for and is not carried on to another.
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        // Between two pieces of an answer. Some models think for a while first.
        .read_timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| "The connection could not be set up.".to_string())
}

fn authorization(key: &str) -> Result<reqwest::header::HeaderValue, String> {
    let mut value = reqwest::header::HeaderValue::from_str(&format!("Bearer {key}"))
        .map_err(|_| "The key has a character in it that cannot be sent.".to_string())?;
    value.set_sensitive(true);
    Ok(value)
}

/// What to say when the provider was not reached. The error's own text names
/// the address, which has the account in it for Cloudflare.
fn unreachable(provider: Provider, error: &reqwest::Error) -> String {
    if error.is_timeout() {
        format!("{} did not answer in time. Try again.", provider.name())
    } else {
        format!("{} could not be reached. Check your connection.", provider.name())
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

fn refused(provider: Provider, status: u16, body: &str, key: &str) -> String {
    let name = provider.name();
    let lead = match status {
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
/// lists have no field for it that all five share.
const NOT_FOR_CHAT: [&str; 9] =
    ["embed", "whisper", "-tts", "imagen", "veo-", "aqa", "rerank", "lyria", "-image"];

/// Whether a model writes text. OpenRouter and TrustedRouter say what a
/// model gives; where a list does not, it is taken to.
fn writes_text(model: &Value) -> bool {
    model["architecture"]["output_modalities"]
        .as_array()
        .map_or(true, |kinds| kinds.iter().any(|kind| kind == "text"))
}

/// The models in a provider's list, in alphabetical order.
fn models_in(body: &Value) -> Vec<Model> {
    // `data[].id` for four of them, `result[].name` for Cloudflare.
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
    let provider = Provider::parse(&provider)?;
    let base = provider.base(&account)?;
    let key = key(provider).await?;
    let response = client()?
        .get(provider.models_address(&base))
        .headers(provider.headers())
        .header(reqwest::header::AUTHORIZATION, authorization(&key)?)
        .send()
        .await
        .map_err(|e| unreachable(provider, &e))?;
    let status = response.status();
    let body = body_of(response).await.map_err(|e| unreachable(provider, &e))?;
    if !status.is_success() {
        return Err(refused(provider, status.as_u16(), &body, &key));
    }
    let body = serde_json::from_str(&body)
        .map_err(|_| format!("{} sent a list that could not be read.", provider.name()))?;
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
    let provider = Provider::parse(&question.provider)?;
    let base = provider.base(&question.account)?;
    if question.model.trim().is_empty() {
        return Err("Choose a model in Settings first.".into());
    }
    if question.messages.iter().any(|m| !matches!(m.role.as_str(), "system" | "user" | "assistant")) {
        return Err("The question could not be sent.".into());
    }
    let key = key(provider).await?;
    let stop = Arc::new(Notify::new());
    if let Ok(mut running) = running().lock() {
        running.insert(question.id.clone(), stop.clone());
    }
    let show = |text: &str| {
        let _ = window.emit_to(window.label(), TEXT_EVENT, json!({ "id": question.id, "text": text }));
    };
    let answer = ask(provider, &provider.chat_address(&base), &key, &question, &stop, &show).await;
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
    provider: Provider,
    address: &str,
    key: &str,
    question: &Question,
    stop: &Notify,
    show: &(dyn Fn(&str) + Send + Sync),
) -> Result<Answer, String> {
    let request = client()?
        .post(address)
        .headers(provider.headers())
        .header(reqwest::header::AUTHORIZATION, authorization(key)?)
        .json(&body_for(provider, question))
        .send();
    let mut answer = Answer::default();
    let mut response = tokio::select! {
        response = request => response.map_err(|e| unreachable(provider, &e))?,
        _ = stop.notified() => {
            answer.stopped = true;
            return Ok(answer);
        }
    };
    let status = response.status();
    if !status.is_success() {
        let body = body_of(response).await.unwrap_or_default();
        return Err(refused(provider, status.as_u16(), &body, key));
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
                answer.error = Some(unreachable(provider, &e));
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
                        answer.error = Some(format!("{}: {}", provider.name(), shown(&message, key)));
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
        return Err(format!("{} sent an empty answer. Try again, or pick another model.", provider.name()));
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
        for id in ["gemini", "groq", "openrouter", "trustedrouter", "cloudflare"] {
            let provider = Provider::parse(id).unwrap();
            let base = provider.base(account).unwrap();
            for address in [provider.chat_address(&base), provider.models_address(&base)] {
                let url = url::Url::parse(&address).unwrap();
                assert_eq!(url.scheme(), "https");
                let host = url.host_str().unwrap();
                assert!(
                    ["generativelanguage.googleapis.com", "api.groq.com", "openrouter.ai", "api.trustedrouter.com", "api.cloudflare.com"]
                        .contains(&host),
                    "{host}"
                );
            }
        }
        for bad in ["", "abc", "../../zones/023e105f4ecef8ad9ca31a8372", "023e105f4ecef8ad9ca31a8372d0c35/", "g23e105f4ecef8ad9ca31a8372d0c353"] {
            assert!(Provider::Cloudflare.base(bad).is_err(), "{bad}");
            assert!(Provider::Groq.base(bad).is_ok());
        }
        assert!(Provider::parse("https://example.com").is_err());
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
        // A router's list says what each model gives.
        let gives = |id: &str, kinds: Value| json!({"id": id, "architecture": {"output_modalities": kinds}});
        assert_eq!(
            ids(json!({"data": [gives("a/chat", json!(["text"])), gives("a/film", json!(["video"])), gives("a/both", json!(["image", "text"]))]})),
            ["a/both", "a/chat"]
        );
    }

    #[test]
    fn only_trustedrouter_is_told_the_name_of_the_app() {
        for id in ["gemini", "groq", "openrouter", "cloudflare"] {
            assert!(Provider::parse(id).unwrap().headers().is_empty(), "{id}");
        }
        let headers = Provider::parse("trustedrouter").unwrap().headers();
        assert_eq!(headers.len(), 1);
        assert_eq!(headers["x-title"], "Noteriv");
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
        assert_eq!(body_for(Provider::TrustedRouter, &question("trustedrouter")), plain);
        assert_eq!(body_for(Provider::Cloudflare, &question("cloudflare"))["max_tokens"], 2048);
    }

    /// A server that answers one request with `answer`, sent in small pieces,
    /// and hands back what it was asked.
    fn server(answer: String, hold: bool) -> (String, std::thread::JoinHandle<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/chat/completions", listener.local_addr().unwrap());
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

    /// `ask`, without the rule that the address must be https.
    async fn ask_plain(address: &str, stop: &Notify, seen: &std::sync::Mutex<String>) -> Result<Answer, String> {
        let question = Question {
            id: "1".into(),
            provider: "groq".into(),
            account: String::new(),
            model: " a-model ".into(),
            messages: vec![Message { role: "user".into(), content: "Hi \"you\"".into() }],
        };
        ask(Provider::Groq, address, KEY, &question, stop, &|text| {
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
