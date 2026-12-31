"use client";

import { useEffect, useState } from "react";
import { EDITOR_FONTS, INTERFACE_FONTS, TEXT_FONTS, type AppSettings } from "@/lib/settings";
import { MAX_FALLBACKS, plainFontName } from "@/lib/font-stacks";
import { useVaultFonts } from "@/lib/use-fonts";
import { familyStyles, isEmojiFont, readVaultFonts, type FontFamily } from "@/lib/vault-fonts";

type Choice = { name: string; value: string };

/** Stands for "Another font" in a list. No font can be called this: the name is cut out of what is typed. */
const OTHER = "<other>";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The name of a font by hand, for one that is installed on the computer: the app cannot list those. */
function FontName({ onDone }: { onDone: (name: string | null) => void }) {
  const [name, setName] = useState("");
  const done = () => onDone(plainFontName(name) || null);
  return (
    <input
      className="st-text-input"
      autoFocus
      data-own-escape
      value={name}
      placeholder="Name of an installed font"
      aria-label="Name of an installed font"
      onChange={(e) => setName(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === "Enter") done();
        if (e.key === "Escape") onDone(null);
      }}
    />
  );
}

function FontSelect({
  value,
  own,
  families,
  hint,
  label,
  onPick,
}: {
  /** The chosen font, or null for a list that adds one. */
  value: string | null;
  own: Choice[];
  families: FontFamily[];
  /** What a list that adds one says before anything is picked. */
  hint?: string;
  label: string;
  onPick: (font: string) => void;
}) {
  const [naming, setNaming] = useState(false);
  if (naming) {
    return (
      <FontName
        onDone={(name) => {
          setNaming(false);
          if (name) onPick(name);
        }}
      />
    );
  }
  const known = [...own.map((font) => font.value), ...families.map((family) => family.name)];
  const chosen = value === null ? "" : known.find((name) => same(name, value)) ?? value;
  return (
    <select
      className="st-select st-font-select"
      value={chosen}
      aria-label={label}
      onChange={(e) => (e.target.value === OTHER ? setNaming(true) : onPick(e.target.value))}
    >
      {value === null && <option value="" disabled hidden>{hint}</option>}
      {/* One that was named by hand, or that another vault has. */}
      {value !== null && !known.includes(chosen) && <option value={chosen}>{chosen} (if installed)</option>}
      {families.length > 0 && (
        <optgroup label="In this vault">
          {families.map((family) => <option key={family.name} value={family.name}>{family.name}</option>)}
        </optgroup>
      )}
      <optgroup label="Others">
        {own.map((font) => <option key={font.value} value={font.value}>{font.name}</option>)}
        <option value={OTHER}>Another font…</option>
      </optgroup>
    </select>
  );
}

/** A font and what stands in for it, in the order it is tried. */
function FontRow({
  label,
  desc,
  font,
  fallbacks,
  own,
  families,
  onChange,
}: {
  label: string;
  desc: string;
  font: string;
  fallbacks: string[];
  own: Choice[];
  families: FontFamily[];
  onChange: (font: string, fallbacks: string[]) => void;
}) {
  const nameOf = (value: string) => own.find((entry) => entry.value === value)?.name ?? value;
  const used = [font, ...fallbacks];
  const move = (from: number, to: number) => {
    const next = [...fallbacks];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(font, next);
  };
  return (
    <div className="st-row st-font-row">
      <div className="st-row-info">
        <span className="st-row-label">{label}</span>
        <span className="st-row-desc">{desc}</span>
      </div>
      <div className="st-row-control st-font-control">
        <FontSelect
          label={label}
          value={font}
          own={own}
          families={families}
          onPick={(next) => onChange(next, fallbacks.filter((name) => !same(name, next)))}
        />
        {fallbacks.length > 0 && (
          <ol className="st-font-fallbacks" aria-label={`Fallbacks for ${label.toLowerCase()}`}>
            {fallbacks.map((name, i) => (
              <li key={name} className="st-font-fallback">
                <span className="st-font-fallback-name" title={nameOf(name)}>{nameOf(name)}</span>
                {/* Nothing to put in order while there is only one. */}
                {fallbacks.length > 1 && (
                  <>
                    <button type="button" disabled={i === 0} onClick={() => move(i, i - 1)} title="Try earlier" aria-label={`Try ${nameOf(name)} earlier`}>
                      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 10l4-4 4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                    <button type="button" disabled={i === fallbacks.length - 1} onClick={() => move(i, i + 1)} title="Try later" aria-label={`Try ${nameOf(name)} later`}>
                      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                  </>
                )}
                <button type="button" onClick={() => onChange(font, fallbacks.filter((other) => other !== name))} title="Remove" aria-label={`Remove ${nameOf(name)}`}>
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                </button>
              </li>
            ))}
          </ol>
        )}
        {fallbacks.length < MAX_FALLBACKS && (
          <FontSelect
            label={`Add a fallback for ${label.toLowerCase()}`}
            hint="Add a fallback…"
            value={null}
            own={own.filter((entry) => !used.some((name) => same(name, entry.value)))}
            families={families.filter((family) => !used.some((name) => same(name, family.name)))}
            onPick={(name) => {
              if (!used.some((other) => same(other, name))) onChange(font, [...fallbacks, name]);
            }}
          />
        )}
      </div>
    </div>
  );
}

export default function FontSettings({
  settings,
  vaultPath,
  update,
}: {
  settings: AppSettings;
  vaultPath: string;
  update: (patch: Partial<AppSettings>) => void;
}) {
  const { families, problems } = useVaultFonts();
  const [note, setNote] = useState<string | null>(null);
  const emoji = families.filter(isEmojiFont);
  const letters = families.filter((family) => !isEmojiFont(family));

  // Someone who comes here has perhaps just put a font there.
  useEffect(() => {
    if (vaultPath) void readVaultFonts(vaultPath);
  }, [vaultPath]);

  const openFolder = async () => {
    setNote(null);
    try {
      await window.electronAPI?.openVaultFonts?.(vaultPath);
    } catch (error) {
      setNote(typeof error === "string" ? error : "The folder could not be shown.");
    }
  };

  return (
    <>
      <FontRow
        label="Interface font"
        desc="For everything around the notes: the file list, tabs, menus and dialogs."
        font={settings.interfaceFont}
        fallbacks={settings.interfaceFontFallbacks}
        own={INTERFACE_FONTS}
        families={letters}
        onChange={(interfaceFont, interfaceFontFallbacks) => update({ interfaceFont, interfaceFontFallbacks })}
      />
      <FontRow
        label="Text font"
        desc="For note text in Live and Preview. A note with a font in its properties keeps that one."
        font={settings.textFont}
        fallbacks={settings.textFontFallbacks}
        own={TEXT_FONTS}
        families={letters}
        onChange={(textFont, textFontFallbacks) => update({ textFont, textFontFallbacks })}
      />
      <FontRow
        label="Code font"
        desc="Monospace font for Source mode and for code in notes."
        font={settings.editorFont}
        fallbacks={settings.codeFontFallbacks}
        own={EDITOR_FONTS}
        families={letters}
        onChange={(editorFont, codeFontFallbacks) => update({ editorFont, codeFontFallbacks })}
      />
      <div className="st-row">
        <div className="st-row-info">
          <span className="st-row-label">Emoji font</span>
          <span className="st-row-desc">For the emoji in notes and in the app. A color emoji font in the vault&apos;s fonts folder can be chosen here.</span>
        </div>
        <div className="st-row-control">
          <select
            className="st-select st-font-select"
            aria-label="Emoji font"
            value={emoji.find((family) => same(family.name, settings.emojiFont))?.name ?? settings.emojiFont}
            onChange={(e) => update({ emojiFont: e.target.value })}
          >
            <option value="">The computer&apos;s own</option>
            {settings.emojiFont && !emoji.some((family) => same(family.name, settings.emojiFont)) && (
              <option value={settings.emojiFont}>{settings.emojiFont} (if installed)</option>
            )}
            {emoji.map((family) => <option key={family.name} value={family.name}>{family.name}</option>)}
          </select>
        </div>
      </div>
      <div className="st-row st-font-row">
        <div className="st-row-info">
          <span className="st-row-label">Fonts in this vault</span>
          <span className="st-row-desc">
            Copy font files (TTF, OTF, WOFF or WOFF2) into the vault&apos;s <code>.noteriv/fonts</code> folder to use them without installing them.
          </span>
          {families.length > 0 && (
            <ul className="st-font-list">
              {families.map((family) => (
                <li key={family.name}>
                  <span className="st-font-list-name">{family.name}:</span> {isEmojiFont(family) ? "Emoji" : familyStyles(family)}
                </li>
              ))}
            </ul>
          )}
          {problems.map(({ file, problem }) => (
            <span key={file} className="st-font-problem">{file}: {problem}</span>
          ))}
          {note && <span className="st-font-problem">{note}</span>}
        </div>
        <div className="st-row-control st-font-buttons">
          <button type="button" className="st-test-btn" onClick={() => void openFolder()}>Open Folder</button>
          <button type="button" className="st-test-btn" onClick={() => void readVaultFonts(vaultPath, true)}>Reload</button>
        </div>
      </div>
    </>
  );
}
