"use client";

import { useEffect, useState } from "react";
import { AI_PROVIDERS, aiProvider, type AiProviderId } from "@/lib/ai-chat";
import type { AppSettings } from "@/lib/settings";
import "../styles/ai-chat.css";

interface AiSettingsProps {
  settings: AppSettings;
  update: (partial: Partial<AppSettings>) => void;
}

const KEY_TEXT: Record<AiKeyState, string> = {
  saved: "Saved in your system's password store.",
  session: "Kept until you close Noteriv: this system has no password store it could use.",
  none: "Paste the key you made on the provider's page.",
  locked: "Your system's password store does not answer. Unlock it if it is locked, or paste the key.",
};

/** More models than this are not listed at once: OpenRouter has hundreds. */
const SHOWN_MODELS = 50;

function Row({ label, desc, children }: { label: string; desc: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="st-row">
      <div className="st-row-info">
        <span className="st-row-label">{label}</span>
        <span className="st-row-desc">{desc}</span>
      </div>
      <div className="st-row-control">{children}</div>
    </div>
  );
}

/** What one provider needs. It is made anew for each, so nothing typed for one is left for the next. */
function ProviderSettings({ id, settings, update }: AiSettingsProps & { id: AiProviderId }) {
  const provider = aiProvider(id)!;
  const [keyState, setKeyState] = useState<AiKeyState | null>(null);
  const [typedKey, setTypedKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [models, setModels] = useState<{ id: string; name: string | null }[] | null>(null);
  const [filter, setFilter] = useState("");
  const model = settings.aiModels[id] ?? "";
  const setModel = (next: string) => update({ aiModels: { ...settings.aiModels, [id]: next } });

  useEffect(() => {
    let current = true;
    window.electronAPI?.aiKeyState?.(id).then((state) => { if (current) setKeyState(state); }, () => {});
    return () => { current = false; };
  }, [id]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(typeof e === "string" ? e : "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  const saveKey = () => run(async () => {
    setKeyState(await window.electronAPI.aiSaveKey!(id, typedKey));
    setTypedKey("");
    setModels(null);
  });
  const forgetKey = () => run(async () => {
    await window.electronAPI.aiForgetKey!(id);
    setKeyState("none");
    setModels(null);
  });
  const listModels = () => run(async () => {
    setModels(await window.electronAPI.aiModels!(id, settings.aiCloudflareAccount));
    setFilter("");
  });

  const wanted = filter.trim().toLowerCase();
  const found = (models ?? []).filter((m) => m.id.toLowerCase().includes(wanted) || m.name?.toLowerCase().includes(wanted));
  const hasKey = keyState === "saved" || keyState === "session";

  return (
    <>
      <Row
        label="Key"
        desc={<>
          {KEY_TEXT[keyState ?? "none"]} It is sent only to {provider.name}.{" "}
          <button type="button" className="ai-link" onClick={() => window.electronAPI?.openExternal(provider.keyPage)}>Make a key</button>
        </>}
      >
        <div className="ai-key">
          <input
            className="st-text-input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label={`${provider.name} key`}
            value={typedKey}
            placeholder={hasKey ? "••••••••••••" : "Paste the key"}
            onChange={(e) => setTypedKey(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && typedKey.trim() && !busy) void saveKey(); }}
          />
          {typedKey.trim() || !hasKey
            ? <button type="button" className="st-test-btn" disabled={busy || !typedKey.trim()} onClick={() => { void saveKey(); }}>Save</button>
            : <button type="button" className="st-test-btn" disabled={busy} onClick={() => { void forgetKey(); }}>Remove</button>}
        </div>
      </Row>
      {id === "cloudflare" && (
        <Row label="Account ID" desc="On the Workers AI page of your Cloudflare dashboard, beside the key.">
          <input
            className="st-text-input"
            type="text"
            spellCheck={false}
            value={settings.aiCloudflareAccount}
            placeholder="32 letters and digits"
            onChange={(e) => update({ aiCloudflareAccount: e.target.value.trim() })}
          />
        </Row>
      )}
      <Row label="Model" desc="Type its name, or pick it from the provider's list.">
        <div className="ai-key">
          <input
            className="st-text-input"
            type="text"
            spellCheck={false}
            aria-label="Model"
            value={model}
            placeholder={provider.example}
            onChange={(e) => setModel(e.target.value)}
          />
          <button type="button" className="st-test-btn" disabled={busy || !hasKey} onClick={() => { if (models) setModels(null); else void listModels(); }}>
            {busy ? "…" : models ? "Close" : "List"}
          </button>
        </div>
      </Row>
      {error && <div className="ai-error" role="alert">{error}</div>}
      {models && (
        <div className="ai-models">
          <input
            className="st-text-input"
            type="text"
            autoFocus
            spellCheck={false}
            value={filter}
            placeholder="Search the list"
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="ai-models-list">
            {found.slice(0, SHOWN_MODELS).map((m) => (
              <button type="button" key={m.id} className={m.id === model ? "ai-model-active" : undefined} onClick={() => { setModel(m.id); setModels(null); }}>
                {m.id}{m.name && <span>{m.name}</span>}
              </button>
            ))}
            {found.length === 0 && <div className="bl-empty">No model by that name.</div>}
            {found.length > SHOWN_MODELS && <div className="bl-empty">And {found.length - SHOWN_MODELS} more. Type to find one.</div>}
          </div>
        </div>
      )}
    </>
  );
}

/** Settings > AI (issue 132). */
export default function AiSettings({ settings, update }: AiSettingsProps) {
  return (
    <div>
      <p className="ai-about">
        A chat beside your notes, with a provider and a key of your own. It is off until you choose a provider. The AI cannot open or
        change notes, and gets a note only when you send it one. What you send is handled under the provider&apos;s terms.
      </p>
      <Row label="Provider" desc="Who answers in the chat. Each keeps its own key and model here.">
        <select
          className="st-select"
          value={settings.aiProvider}
          onChange={(e) => update({ aiProvider: e.target.value as AppSettings["aiProvider"] })}
        >
          <option value="">Off</option>
          {AI_PROVIDERS.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
        </select>
      </Row>
      {settings.aiProvider && <ProviderSettings key={settings.aiProvider} id={settings.aiProvider} settings={settings} update={update} />}
    </div>
  );
}
