"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { confirmDialog } from "@/components/ConfirmDialog";
import {
  aiAccount,
  aiProvider,
  aiReceiver,
  ANSWER_TAGS,
  answerHtml,
  conversationTitle,
  forgetConversations,
  keepConversation,
  loadConversations,
  isSentInPart,
  newConversation,
  requestMessages,
  withoutThinking,
  type AiConversation,
  type AiMessage,
  type AiNote,
} from "@/lib/ai-chat";
import { answerAsNote, answerTitle } from "@/lib/ai-note";
import { sanitizeAnswer } from "@/lib/sanitize-html";
import type { AppSettings } from "@/lib/settings";
import "../styles/ai-chat.css";

interface AiChatPanelProps {
  settings: Pick<AppSettings, "aiProvider" | "aiModels" | "aiCloudflareAccount" | "aiCustomAddress">;
  /** The open note, or null when nothing with text is open. */
  note: AiNote | null;
  onOpenSettings: () => void;
  /** Writes an answer as a new note. Left out while no vault is open to write it in. */
  onSaveNote?: (markdown: string, title: string) => Promise<boolean>;
  onClose: () => void;
}

const ICON = { width: 14, height: 14, viewBox: "0 0 14 14", fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function Answer({ text }: { text: string }) {
  const html = useMemo(() => sanitizeAnswer(answerHtml(text), ANSWER_TAGS), [text]);
  return (
    <div
      className="ai-answer"
      dir="auto"
      // A link opens in the browser, never in the app's own window.
      onClick={(e) => {
        const link = (e.target as HTMLElement).closest("a");
        if (!link) return;
        e.preventDefault();
        const href = link.getAttribute("href");
        if (href) void window.electronAPI?.openExternal(href);
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="ai-small-btn"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/** Saves an answer as a new note (issue 139). */
function SaveButton({ onSave }: { onSave: () => Promise<boolean> }) {
  const [state, setState] = useState<"ready" | "saving" | "saved">("ready");
  return (
    <button
      type="button"
      className="ai-small-btn"
      title="Save this answer as a new note"
      // A double click makes one note, not two.
      disabled={state !== "ready"}
      onClick={() => {
        setState("saving");
        void onSave().catch(() => false).then((saved) => {
          setState(saved ? "saved" : "ready");
          if (saved) setTimeout(() => setState("ready"), 1500);
        });
      }}
    >
      {state === "saved" ? "Saved" : "Save as note"}
    </button>
  );
}

/**
 * A chat with an AI model of the user's own choice and key (issue 132). It
 * talks about notes and does nothing with them by itself: an answer becomes
 * a new note only through its own button, no note that is there already is
 * ever written into, and nothing the model says is carried out.
 */
export default function AiChatPanel({ settings, note, onOpenSettings, onSaveNote, onClose }: AiChatPanelProps) {
  const provider = aiProvider(settings.aiProvider);
  const account = provider ? aiAccount(provider.id, settings) : "";
  // A server of the user's own is not set up without its address.
  const model = provider && (provider.id !== "custom" || account) ? settings.aiModels[provider.id]?.trim() ?? "" : "";

  const [conversations, setConversations] = useState<AiConversation[]>(() => loadConversations(localStorage));
  // The last chat is still there when the panel is opened again.
  const [conversation, setConversation] = useState<AiConversation>(() => conversations[0] ?? newConversation());
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState("");
  /** Off until it is asked for: a note leaves the computer only when the user says so. */
  const [withNote, setWithNote] = useState(false);
  /** The answer that is coming, by the id of its question. */
  const [coming, setComing] = useState<{ id: string; text: string } | null>(null);
  /** What went wrong, and the note that went with the question, to ask it again with. */
  const [error, setError] = useState<{ text: string; note: AiNote | null } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const comingId = useRef<string | null>(null);

  // The panel closed while an answer came: it is stopped, and what had come is kept.
  useEffect(() => () => {
    if (comingId.current) void window.electronAPI?.aiStop?.(comingId.current);
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [conversation.id, conversation.messages.length, error]);
  // While an answer comes, the list follows it unless the user has scrolled up to read.
  useEffect(() => {
    const list = listRef.current;
    if (coming && list && list.scrollHeight - list.scrollTop - list.clientHeight < 80) list.scrollTop = list.scrollHeight;
  }, [coming]);

  const ask = useCallback(async (asked: AiConversation, shared: AiNote | null) => {
    const api = window.electronAPI;
    if (!provider || !api?.aiChat || comingId.current) return;
    const id = `${asked.id}-${Date.now()}`;
    comingId.current = id;
    setError(null);
    setComing({ id, text: "" });
    try {
      const answer = await api.aiChat(
        { id, provider: provider.id, account, model, messages: requestMessages(asked.messages, shared) },
        (text) => setComing((now) => (now?.id === id ? { id, text: now.text + text } : now))
      );
      if (answer.text.trim()) {
        const message: AiMessage = { role: "assistant", text: answer.text };
        if (answer.stopped) message.ended = "stopped";
        else if (answer.cutOff) message.ended = "limit";
        const next = { ...asked, updated: Date.now(), messages: [...asked.messages, message] };
        setConversations(keepConversation(localStorage, next));
        setConversation((now) => (now.id === next.id ? next : now));
      }
      if (answer.error) setError({ text: answer.error, note: shared });
    } catch (e) {
      const text = typeof e === "string" ? e : e instanceof Error ? e.message : "The question could not be sent.";
      setError({ text, note: shared });
    } finally {
      comingId.current = null;
      setComing(null);
    }
  }, [provider, model, account]);

  const send = useCallback((question: string, includeNote: boolean) => {
    const text = question.trim();
    if (!text || comingId.current) return;
    if (!provider || !model) {
      onOpenSettings();
      return;
    }
    const shared = includeNote ? note : null;
    const message: AiMessage = shared ? { role: "user", text, note: shared.name } : { role: "user", text };
    const next: AiConversation = {
      ...conversation,
      title: conversation.messages.length === 0 ? conversationTitle(text) : conversation.title,
      updated: Date.now(),
      messages: [...conversation.messages, message],
    };
    setConversation(next);
    setConversations(keepConversation(localStorage, next));
    setDraft("");
    void ask(next, shared);
  }, [provider, model, note, conversation, ask, onOpenSettings]);

  const startNew = () => {
    if (coming) return;
    setConversation(newConversation());
    setShowHistory(false);
    setError(null);
    inputRef.current?.focus();
  };

  const forget = async (id: string | null) => {
    if (id === null && !await confirmDialog({
      title: "Delete all chats?",
      message: "They are kept only on this computer and cannot be brought back.",
      confirmLabel: "Delete all",
      danger: true,
    })) return;
    setConversations(forgetConversations(localStorage, id));
    if (id === null || id === conversation.id) setConversation(newConversation());
  };

  const messages = conversation.messages;
  const canRetry = !coming && messages[messages.length - 1]?.role === "user";

  return (
    <div className="bl-panel ai-panel">
      <div className="bl-header">
        <span className="bl-title">{showHistory ? "Chats" : "AI chat"}</span>
        <div className="bl-header-right ai-header-buttons">
          <button className="bl-close" title="New chat" onClick={startNew} disabled={!!coming}>
            <svg {...ICON}><path d="M7 2.5v9M2.5 7h9" /></svg>
          </button>
          <button className="bl-close" title={showHistory ? "Back to the chat" : "Earlier chats"} aria-pressed={showHistory} onClick={() => setShowHistory((shown) => !shown)}>
            <svg {...ICON}><circle cx="7" cy="7" r="5" /><path d="M7 4.2V7l2 1.4" /></svg>
          </button>
          <button className="bl-close" title="AI settings" onClick={onOpenSettings}>
            <svg {...ICON}><path d="M2 4h5M11 4h1M2 10h1M7 10h5" /><circle cx="9" cy="4" r="1.6" /><circle cx="5" cy="10" r="1.6" /></svg>
          </button>
          <button className="bl-close" title="Close" onClick={onClose}>
            <svg {...ICON}><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" /></svg>
          </button>
        </div>
      </div>

      {showHistory ? (
        <div className="ai-list">
          {conversations.length === 0 && <div className="bl-empty">No chats yet.</div>}
          {conversations.map((c) => (
            <div key={c.id} className={`ai-chat-row${c.id === conversation.id ? " ai-chat-row-active" : ""}`}>
              <button
                type="button"
                className="ai-chat-open"
                dir="auto"
                disabled={!!coming}
                onClick={() => { setConversation(c); setError(null); setShowHistory(false); }}
              >
                <span className="ai-chat-title">{c.title}</span>
                <span className="ai-chat-date">{new Date(c.updated).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
              </button>
              <button type="button" className="bl-close" title="Delete this chat" disabled={!!coming} onClick={() => { void forget(c.id); }}>
                <svg {...ICON}><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" /></svg>
              </button>
            </div>
          ))}
          {conversations.length > 1 && (
            <button type="button" className="ai-small-btn ai-delete-all" disabled={!!coming} onClick={() => { void forget(null); }}>Delete all</button>
          )}
        </div>
      ) : (
        <>
          <div className="ai-list" ref={listRef}>
            {messages.length === 0 && (
              <div className="ai-intro">
                {provider && model ? (
                  <>
                    <p>Ask anything. The open note is sent only when you choose it.</p>
                    {note && (
                      <div className="ai-suggestions">
                        <button type="button" onClick={() => send("Explain this note.", true)}>Explain this note</button>
                        <button type="button" onClick={() => send("Summarize this note.", true)}>Summarize this note</button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <p>Chat with an AI model about your notes, with a key of your own from Google Gemini, Groq, OpenRouter, Cloudflare or another service, or with a model on this computer.</p>
                    <button type="button" className="ai-setup-btn" onClick={onOpenSettings}>{provider && (provider.id !== "custom" || account) ? "Choose a model" : "Set up"}</button>
                  </>
                )}
              </div>
            )}
            {messages.map((message, i) =>
              message.role === "user" ? (
                <div key={i} className="ai-question" dir="auto">
                  {message.text}
                  {message.note && <span className="ai-question-note">With “{message.note}”</span>}
                </div>
              ) : (
                <div key={i} className="ai-reply">
                  <Answer text={withoutThinking(message.text) || message.text} />
                  <div className="ai-reply-foot">
                    <CopyButton text={withoutThinking(message.text) || message.text} />
                    {onSaveNote && (
                      <SaveButton
                        onSave={() => {
                          const answer = withoutThinking(message.text) || message.text;
                          const question = messages.slice(0, i).findLast((m) => m.role === "user");
                          return onSaveNote(answerAsNote(answer), answerTitle(answer, question));
                        }}
                      />
                    )}
                    {message.ended && <span>{message.ended === "stopped" ? "Stopped" : "Ended at the model's limit"}</span>}
                  </div>
                </div>
              )
            )}
            {coming && (
              <div className="ai-reply" aria-live="polite">
                {withoutThinking(coming.text) ? <Answer text={withoutThinking(coming.text)} /> : <div className="ai-waiting">{coming.text ? "Thinking…" : "Waiting for an answer…"}</div>}
              </div>
            )}
            {error && (
              <div className="ai-error" role="alert">
                {error.text}
                {canRetry && <button type="button" className="ai-small-btn" onClick={() => { void ask(conversation, error.note); }}>Try again</button>}
              </div>
            )}
          </div>

          <div className="ai-composer">
            {note && (
              <label className="ai-note-choice" title={isSentInPart(note) ? "This note is long: only its beginning is sent." : undefined}>
                <input type="checkbox" checked={withNote} onChange={(e) => setWithNote(e.target.checked)} />
                <span>Send “{note.name}” with the question</span>
              </label>
            )}
            <div className="ai-input-row">
              <textarea
                ref={inputRef}
                className="ai-input"
                dir="auto"
                rows={3}
                value={draft}
                placeholder="Ask a question"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Enter also ends a word being composed, in Japanese for one: that one is not for us.
                  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  send(draft, withNote);
                }}
              />
              {coming ? (
                <button type="button" className="ai-send" title="Stop" onClick={() => { void window.electronAPI?.aiStop?.(coming.id); }}>
                  <svg width="14" height="14" viewBox="0 0 14 14"><rect x="3" y="3" width="8" height="8" rx="1.5" fill="currentColor" /></svg>
                </button>
              ) : (
                <button type="button" className="ai-send" title="Send" disabled={!draft.trim()} onClick={() => send(draft, withNote)}>
                  <svg {...ICON} strokeWidth={1.5}><path d="M7 11.5v-9M3.2 6.2L7 2.5l3.8 3.7" /></svg>
                </button>
              )}
            </div>
            {provider && <div className="ai-foot" title={model}>Goes to {aiReceiver(provider, account)}{model ? ` · ${model}` : ""}</div>}
          </div>
        </>
      )}
    </div>
  );
}
