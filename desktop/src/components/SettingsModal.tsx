"use client";

import { useTranslation } from "@/lib/use-translation";

import { useState, useEffect, useRef, useCallback } from "react";
import { languageOf, LANGUAGES } from "@/lib/i18n";
import { confirmDialog } from "@/components/ConfirmDialog";
import {
  HotkeyBinding,
  HotkeyAction,
  DEFAULT_HOTKEYS,
  eventToKeyString,
  formatHotkey,
} from "@/lib/hotkeys";
import {
  AppSettings,
  DEFAULT_SETTINGS,
  ACCENT_COLORS,
  AUTO_SAVE_OPTIONS,
  SYNC_OPTIONS,
} from "@/lib/settings";
import { textDirectionOf } from "@/lib/text-direction";
import {
  SYNC_PROVIDERS,
  FOLDER_DIRECTIONS,
  type SyncProviderType,
  providerConfig,
} from "@/lib/sync-providers";
import ThemePicker from "@/components/ThemePicker";
import AiSettings from "@/components/AiSettings";
import FontSettings from "@/components/FontSettings";
import S3SyncSettings from "@/components/S3SyncSettings";
import SelfHostSettings, { type SelfHostControls } from "@/components/SelfHostSettings";
import { BUILT_IN_THEMES, type ThemeDefinition } from "@/lib/theme-utils";
import { onSystemSchemeChange, systemScheme, themeSettingFor, themeToShow, type ColorScheme } from "@/lib/system-theme";
import PluginMount from "@/components/PluginMount";
import { UNIQUE_NOTE_FORMAT, uniqueNoteName } from "@/lib/file-list";
import type { SettingsTab } from "@/lib/plugin-api";
import { DEFAULT_ZOOM, ZOOM_STEPS, usableZoom } from "@/lib/interface-zoom";
import { FONT_SIZE_DEFAULT, FONT_SIZE_MAX, FONT_SIZE_MIN } from "@/lib/font-size";
import { canShowCalendar, secondCalendarOf, SECOND_CALENDARS } from "@/lib/second-calendar";
import { weekStartChoices, weekStartOf } from "@/lib/week-start";
import { toolbarPlaceOf } from "@/lib/toolbar-place";
import { MODIFIED_PROPERTIES } from "@/lib/date-properties";

export type Section = "general" | "appearance" | "editor" | "shortcuts" | "sync" | "ai" | "ecosystem";

/** Where a copy that cannot replace itself sends you for the new version. */
const DOWNLOAD_PAGE = "https://github.com/thejacedev/Noteriv/releases/latest";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "editor", label: "Editor" },
  { id: "shortcuts", label: "Shortcuts" },
  { id: "sync", label: "Sync" },
  { id: "ai", label: "AI" },
  { id: "ecosystem", label: "Ecosystem" },
];

/** Extract the hostname from an https or SSH git remote URL. */
function gitRemoteHost(url: string): string {
  const u = (url || "").trim();
  if (!u) return "";
  // SSH forms: git@host:path  or  ssh://git@host/path
  const ssh = u.match(/^(?:ssh:\/\/)?[^@/]+@([^:/]+)/);
  if (ssh) return ssh[1].toLowerCase();
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return "";
  }
}

interface GitHostInfo {
  /** github.com — the only host we can validate a token against via its API. */
  isGitHub: boolean;
  /** PAT-creation page for known hosts (self-hosted included), else null. */
  tokenPageUrl: string | null;
}

function gitHostInfo(url: string): GitHostInfo {
  const host = gitRemoteHost(url);
  const isGitHub = host === "github.com" || host.endsWith(".github.com");
  let tokenPageUrl: string | null = null;
  if (isGitHub) {
    tokenPageUrl = "https://github.com/settings/tokens/new?scopes=repo&description=Noteriv";
  } else if (host.includes("gitlab")) {
    tokenPageUrl = `https://${host}/-/user_settings/personal_access_tokens`;
  } else if (host.includes("gitea") || host.includes("forgejo") || host === "codeberg.org") {
    tokenPageUrl = `https://${host}/user/settings/applications`;
  } else if (host.includes("bitbucket")) {
    tokenPageUrl = "https://bitbucket.org/account/settings/app-passwords/";
  }
  return { isGitHub, tokenPageUrl };
}

interface SettingsModalProps extends SelfHostControls {
  /** Asked before the restart that installs an update; false keeps Noteriv as it is. */
  beforeRestart?: () => Promise<boolean>;
  settings: AppSettings;
  hotkeys: HotkeyBinding[];
  platform: string;
  vaultPath: string;
  vault: Vault | null;
  onSettingsChange: (settings: AppSettings) => void;
  onHotkeysChange: (hotkeys: HotkeyBinding[]) => void;
  onVaultUpdate: (vault: Vault) => void;
  onOpenPlugins: () => void;
  onOpenSnippets: () => void;
  /** Settings tabs registered by plugins, listed under their own heading. */
  pluginTabs?: SettingsTab[];
  /** The page to begin on. */
  initialSection?: Section;
  onClose: () => void;
}

export default function SettingsModal({
  beforeRestart,
  selfHostStatus,
  onSelfHostChange,
  onSelfHostSync,
  settings,
  hotkeys,
  platform,
  vaultPath,
  vault,
  onSettingsChange,
  onHotkeysChange,
  onVaultUpdate,
  onOpenPlugins,
  onOpenSnippets,
  pluginTabs = [],
  initialSection = "general",
  onClose,
}: SettingsModalProps) {
  const t = useTranslation();
  const [active, setActive] = useState<Section>(initialSection);
  const [activePluginTab, setActivePluginTab] = useState<string | null>(null);
  // Falls back to the built-in section if the plugin's tab goes away
  const pluginTab = pluginTabs.find((t) => t.id === activePluginTab) ?? null;
  const [recording, setRecording] = useState<HotkeyAction | null>(null);
  const [shortcutQuery, setShortcutQuery] = useState("");
  const overlayRef = useRef<HTMLDivElement>(null);

  const update = (patch: Partial<AppSettings>) => {
    onSettingsChange({ ...settings, ...patch });
  };

  // "Follow the system" in Appearance: whether the system is light or dark
  // now, and the vault's own themes beside the built-in ones.
  const [scheme, setScheme] = useState<ColorScheme>(() => systemScheme());
  useEffect(() => onSystemSchemeChange(setScheme), []);
  const [customThemes, setCustomThemes] = useState<ThemeDefinition[]>([]);

  // Backdrop click
  const handleBackdrop = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === overlayRef.current) onClose();
    },
    [onClose]
  );

  // Keyboard handling
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (recording) {
        e.preventDefault();
        e.stopPropagation();
        const combo = eventToKeyString(e);
        if (!combo) return;

        const conflict = hotkeys.find(
          (h) => h.keys === combo && h.action !== recording
        );
        onHotkeysChange(
          hotkeys.map((h) => {
            if (h.action === recording) return { ...h, keys: combo };
            if (conflict && h.action === conflict.action) {
              // The action that had the key goes back to its own default,
              // or to none when that default is this very key.
              const def = DEFAULT_HOTKEYS.find((d) => d.action === h.action);
              const back = def?.keys ?? "";
              return { ...h, keys: back.toLowerCase() === combo.toLowerCase() ? "" : back };
            }
            return h;
          })
        );
        setRecording(null);
      } else if (e.key === "Escape") {
        // A box that is only open for a moment gives up what was typed in it, and the settings stay.
        if (e.target instanceof Element && e.target.closest("[data-own-escape]")) return;
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [recording, hotkeys, onHotkeysChange, onClose]);

  // Hotkey helpers
  const resetAllHotkeys = () =>
    onHotkeysChange(DEFAULT_HOTKEYS.map((d) => ({ ...d })));

  const resetHotkey = (action: HotkeyAction) => {
    const def = DEFAULT_HOTKEYS.find((d) => d.action === action);
    if (!def) return;
    onHotkeysChange(
      hotkeys.map((h) => (h.action === action ? { ...h, keys: def.keys } : h))
    );
  };

  const categories = Array.from(new Set(hotkeys.map((h) => h.category)));
  const normalizedShortcutQuery = shortcutQuery.trim().toLowerCase();
  const filteredHotkeys = normalizedShortcutQuery
    ? hotkeys.filter((h) =>
        [h.label, t(h.label), h.action, h.category, t(h.category), h.keys, formatHotkey(h.keys, platform)]
          .some((value) => value.toLowerCase().includes(normalizedShortcutQuery))
      )
    : hotkeys;

  // Render sections
  const renderGeneral = () => (
    <div className="st-section">
      <Row
        label={t("Language")}
        desc={t("Only part of the app is translated so far. The rest stays in English.")}
      >
        <select
          className="st-select"
          aria-label={t("Language")}
          value={settings.language}
          onChange={(e) => update({ language: languageOf(e.target.value) })}
        >
          <option value="system">{t("System")}</option>
          {LANGUAGES.map(({ code, name }) => <option key={code} value={code} lang={code}>{name}</option>)}
        </select>
      </Row>
      <Row label={t("Auto-save")} desc={t("Automatically save files at a regular interval.")}>
        <select
          className="st-select"
          value={settings.autoSaveInterval}
          onChange={(e) => update({ autoSaveInterval: Number(e.target.value) })}
        >
          {AUTO_SAVE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{t(o.label)}</option>
          ))}
        </select>
      </Row>
      <Row label={t("Spell check")} desc={t("Underline misspelled words in the editor.")}>
        <Toggle checked={settings.spellCheck} onChange={(v) => update({ spellCheck: v })} />
      </Row>
      <Row label={t("Update links on rename")} desc={t("When a note, attachment or folder is renamed or moved, rewrite the links that point to it in every note.")}>
        <Toggle checked={settings.updateLinksOnRename} onChange={(v) => update({ updateLinksOnRename: v })} />
      </Row>
      <Row label={t("New link format")} desc={t("How the path is written in a link the app adds for you. Links you already have are not changed.")}>
        <select
          className="st-select"
          value={settings.linkFormat}
          onChange={(e) => update({ linkFormat: e.target.value as AppSettings["linkFormat"] })}
        >
          <option value="shortest">{t("Shortest path when possible")}</option>
          <option value="relative">{t("Relative path to file")}</option>
          <option value="absolute">{t("Absolute path in vault")}</option>
        </select>
      </Row>
      <Row label={t("Use [[Wikilinks]]")} desc={t("Turn off to write new links as [text](path.md), which other markdown apps read too.")}>
        <Toggle checked={settings.useWikilinks} onChange={(v) => update({ useWikilinks: v })} />
      </Row>
      <Row
        label={t("Open notes in")}
        desc={t("Where a note opens when you click it, follow a link or make a new one. A pinned tab is never replaced. A middle click always opens a new tab.")}
      >
        <select
          className="st-select"
          value={settings.openNotesIn}
          onChange={(e) => update({ openNotesIn: e.target.value as AppSettings["openNotesIn"] })}
        >
          <option value="newTab">{t("A new tab")}</option>
          <option value="currentTab">{t("The current tab")}</option>
        </select>
      </Row>
      <Row label="New notes go" desc="Where a new note is created.">
        <select
          className="st-select"
          value={settings.newNoteLocation}
          onChange={(e) => update({ newNoteLocation: e.target.value as AppSettings["newNoteLocation"] })}
        >
          <option value="root">At the top of the vault</option>
          <option value="current">Beside the open note</option>
          <option value="folder">In a folder I choose</option>
        </select>
      </Row>
      {settings.newNoteLocation === "folder" && (
        <Row label="Folder for new notes" desc="A folder inside the vault, such as Inbox. It is created if it does not exist.">
          <input
            className="st-text-input"
            type="text"
            value={settings.newNoteFolder}
            placeholder="Inbox"
            onChange={(e) => update({ newNoteFolder: e.target.value })}
          />
        </Row>
      )}
      <Row
        label="Unique note name"
        desc={`How a unique note is named from the time. YYYY, MM, DD, HH, mm and ss stand for its parts, and text in [brackets] is kept as it is. Right now: ${uniqueNoteName(new Date(), settings.uniqueNoteFormat)}`}
      >
        <input
          className="st-text-input"
          type="text"
          value={settings.uniqueNoteFormat}
          placeholder={UNIQUE_NOTE_FORMAT}
          onChange={(e) => update({ uniqueNoteFormat: e.target.value })}
        />
      </Row>
      <Row label="Folder for unique notes" desc="A folder inside the vault, such as Zettel. Leave it empty and a unique note goes where every new note goes. Each vault has its own.">
        <input
          className="st-text-input"
          type="text"
          value={settings.uniqueNoteFolder}
          placeholder="Where new notes go"
          onChange={(e) => update({ uniqueNoteFolder: e.target.value })}
        />
      </Row>
      <Row label="Template for unique notes" desc="A note inside the vault whose text a unique note starts with, such as Templates/Zettel. Leave it empty for an empty note. Each vault has its own.">
        <input
          className="st-text-input"
          type="text"
          value={settings.uniqueNoteTemplate}
          placeholder="None"
          onChange={(e) => update({ uniqueNoteTemplate: e.target.value })}
        />
      </Row>
      <Row label="Folder for daily notes" desc="A folder inside the vault, such as Journal. Leave it empty to keep daily notes at the top of the vault. Daily notes already made stay where they are; the calendar finds them anywhere by their date.">
        <input
          className="st-text-input"
          type="text"
          value={settings.dailyNoteFolder}
          placeholder="Top of the vault"
          onChange={(e) => update({ dailyNoteFolder: e.target.value })}
        />
      </Row>
      <Row label="Template for daily notes" desc="A note inside the vault whose text a new daily note starts with, such as Templates/Daily. {{date}}, {{weekday}}, {{month}} and {{year}} are the note's own day, in the note and in this name: Templates/{{weekday}} or Templates/{{dddd}} picks Templates/Monday on a Monday. Leave it empty for a heading with the date.">
        <input
          className="st-text-input"
          type="text"
          value={settings.dailyNoteTemplate}
          placeholder="None"
          onChange={(e) => update({ dailyNoteTemplate: e.target.value })}
        />
      </Row>
      <Row label="Second calendar" desc="Shown beside the usual dates in the calendar panel: each day's date in it, small under the day, and its months above the grid.">
        <select
          className="st-select"
          value={secondCalendarOf(settings.secondCalendar)}
          onChange={(e) => update({ secondCalendar: e.target.value })}
        >
          {SECOND_CALENDARS.filter((c) => !c.id || canShowCalendar(c.id)).map((c) => (
            <option key={c.id || "none"} value={c.id}>{c.label}</option>
          ))}
        </select>
      </Row>
      <Row label="Week start" desc="The day the weeks start on in the calendar panel. Automatic goes by your system's language.">
        <select
          className="st-select"
          value={settings.weekStart}
          onChange={(e) => update({ weekStart: weekStartOf(e.target.value) })}
        >
          {weekStartChoices().map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </Row>
      <Row label="Attachment folder" desc="The folder inside the vault that dropped images, recordings and files added in the attachment manager are saved to.">
        <input
          className="st-text-input"
          type="text"
          value={settings.attachmentFolder}
          placeholder="attachments"
          onChange={(e) => update({ attachmentFolder: e.target.value })}
        />
      </Row>
      <Row label="Deleted files" desc="The app's trash is the vault's .trash folder, the one Obsidian uses, and the Trash panel restores a note from it. The system trash is your computer's own.">
        <select
          className="st-select"
          value={settings.deletedFiles}
          onChange={(e) => update({ deletedFiles: e.target.value as AppSettings["deletedFiles"] })}
        >
          <option value="noteriv">Move to Noteriv's trash</option>
          <option value="system">Move to the system trash</option>
        </select>
      </Row>
      <Row label="Tray icon" desc="An icon in the system tray, with a menu to hide the window and open it again, make a note, or quit. GNOME shows tray icons only with an extension.">
        <Toggle checked={settings.trayIcon} onChange={(v) => update({ trayIcon: v })} />
      </Row>
      <Row label="Excluded files" desc="Left out of search, the graph, Quick Open and link suggestions. One per line: a folder or file path such as Archive, or *.tmp for an ending.">
        <textarea
          className="st-text-input st-textarea"
          rows={3}
          value={settings.excludedFiles}
          placeholder={"Archive\nTemplates"}
          onChange={(e) => update({ excludedFiles: e.target.value })}
        />
      </Row>
      <Row label="Reveal the open note" desc="Open the file list at the note you open.">
        <Toggle checked={settings.autoRevealFile} onChange={(v) => update({ autoRevealFile: v })} />
      </Row>
      <Row
        label="Preview on hover"
        desc="Rest the pointer on a note or picture in the file list, or on a tab, to see what is in it."
      >
        <Toggle checked={settings.hoverPreviews} onChange={(v) => update({ hoverPreviews: v })} />
      </Row>
      <Row
        label="Pinned notes on the home screen"
        desc="Notes you pin are shown as sticky notes while no file is open. Right-click a note in the file list or its tab to pin it."
      >
        <Toggle checked={settings.homeNotes} onChange={(v) => update({ homeNotes: v })} />
      </Row>
      <Row
        label="Show titles in the file list"
        desc="A note with a title property is listed under its title instead of its file name, and so is a folder whose note has one while folder notes are on. The file or folder itself keeps its name."
      >
        <Toggle checked={settings.titleFromProperty} onChange={(v) => update({ titleFromProperty: v })} />
      </Row>
      <Row
        label="Show HTML titles in the file list"
        desc="An HTML file is listed under the title of its page instead of its file name. The file itself keeps its name."
      >
        <Toggle checked={settings.titleFromHtml} onChange={(v) => update({ titleFromHtml: v })} />
      </Row>
      <Row
        label="Show note icons"
        desc="A note with an emoji in its icon property, such as icon: 🐥, shows it beside its name in the file list, on its tab and above the note."
      >
        <Toggle checked={settings.noteIcons} onChange={(v) => update({ noteIcons: v })} />
      </Row>
      <Row
        label="Show note colors"
        desc="A note with a color in its color property, such as color: #459d39, has its name in that color in the file list, on its tab and above the note."
      >
        <Toggle checked={settings.noteColors} onChange={(v) => update({ noteColors: v })} />
      </Row>
      <Row
        label="Folder notes"
        desc="A folder's note is the note inside it with the folder's name, such as Projects/Projects.md. A click on the folder's name opens it, the folder's arrow still opens and closes the folder, and the note is not listed under the folder. Right-click a folder to make its note."
      >
        <Toggle checked={settings.folderNotes} onChange={(v) => update({ folderNotes: v })} />
      </Row>
      {settings.folderNotes && (
        <>
          <Row label="Make a note with each new folder" desc="A folder made in the file list gets its note as soon as you have named it.">
            <Toggle checked={settings.folderNoteAutoCreate} onChange={(v) => update({ folderNoteAutoCreate: v })} />
          </Row>
          <Row label="Template for folder notes" desc="A note inside the vault whose text a new folder note starts with, such as Templates/Folder. Leave it empty for an empty note.">
            <input
              className="st-text-input"
              type="text"
              value={settings.folderNoteTemplate}
              placeholder="None"
              onChange={(e) => update({ folderNoteTemplate: e.target.value })}
            />
          </Row>
        </>
      )}
      <Row
        label="Fill in created and updated"
        desc="A note made in Noteriv gets a created property with the date and time, and saving a note with changes sets the date it was last changed. Notes are not changed until you save them."
      >
        <Toggle checked={settings.dateProperties} onChange={(v) => update({ dateProperties: v })} />
      </Row>
      {settings.dateProperties && (
        <Row
          label="Property for the last change"
          desc="The name of the property that holds the date a note was last changed. With updated, a note that already has modified keeps that name, and its date is still filled in."
        >
          <select
            className="st-select"
            value={settings.modifiedProperty}
            onChange={(e) => update({ modifiedProperty: e.target.value as AppSettings["modifiedProperty"] })}
          >
            {MODIFIED_PROPERTIES.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </Row>
      )}
      <Row
        label="Keep note bookmarks in the notes"
        desc="A bookmarked note gets favorite: true in its properties, and the Bookmarks pane lists every note that has it, so a bookmark goes wherever its note goes. Taking the bookmark away sets it to false. Folders, searches and headings stay in the vault's bookmark list."
      >
        <Toggle checked={settings.bookmarksInNotes} onChange={(v) => update({ bookmarksInNotes: v })} />
      </Row>
      <Row
        label="Open web links in the reader"
        desc="A web link in a note opens in Noteriv's reader, which shows the page's text without its scripts, instead of in your browser. The reader can save a page as a note."
      >
        <Toggle checked={settings.openLinksInReader} onChange={(v) => update({ openLinksInReader: v })} />
      </Row>
      <VaultActionsRow checked={settings.vaultActions} onChange={(v) => update({ vaultActions: v })} />
      <Row label="Responsive sidebar" desc="Collapse the file navigator when the window becomes narrow.">
        <Toggle checked={settings.autoCollapseSidebar} onChange={(v) => update({ autoCollapseSidebar: v })} />
      </Row>
      {settings.autoCollapseSidebar && (
        <Row label="Collapse below" desc="Window width at which the file navigator closes automatically.">
          <select
            className="st-select"
            value={settings.sidebarCollapseWidth}
            onChange={(e) => update({ sidebarCollapseWidth: Number(e.target.value) })}
          >
            <option value={700}>700 px</option>
            <option value={800}>800 px</option>
            <option value={900}>900 px</option>
            <option value={1000}>1000 px</option>
          </select>
        </Row>
      )}

      <div className="st-divider" />
      <div className="st-group-label">Updates</div>

      {appVersion && (
        <Row label="Version" desc="Currently installed version of Noteriv.">
          <span className="st-version-badge">v{appVersion}</span>
        </Row>
      )}

      {updateManaged ? (
        <Row label="Automatic updates" desc="Updates are managed by your package manager (Flatpak/Flathub).">
          <span className="st-test-result">Managed externally</span>
        </Row>
      ) : (
        <Row label="Automatic updates" desc="Check for updates on startup and notify when a new version is available.">
          <Toggle checked={settings.autoUpdate} onChange={(v) => update({ autoUpdate: v })} />
        </Row>
      )}

      <div className="st-update-row" hidden={updateManaged}>
        {updateStatus === "idle" && (
          <button className="st-test-btn" onClick={handleCheckForUpdates}>
            Check for Updates
          </button>
        )}
        {updateStatus === "checking" && (
          <button className="st-test-btn" disabled>Checking...</button>
        )}
        {updateStatus === "up-to-date" && (
          <div className="st-update-status">
            <span className="st-test-result st-test-ok">Up to date</span>
            <button className="st-test-btn" onClick={handleCheckForUpdates}>Check Again</button>
          </div>
        )}
        {updateStatus === "available" && updateInfo.canInstall && (
          <div className="st-update-status">
            <span className="st-update-version">v{updateInfo.version} available</span>
            <button className="st-test-btn st-update-download-btn" onClick={handleDownloadUpdate}>
              Download Update
            </button>
          </div>
        )}
        {updateStatus === "available" && !updateInfo.canInstall && (
          <>
            <div className="st-update-status">
              <span className="st-update-version">v{updateInfo.version} available</span>
              <button
                className="st-test-btn st-update-download-btn"
                onClick={() => window.electronAPI?.openExternal(DOWNLOAD_PAGE)}
              >
                Open Download Page
              </button>
            </div>
            <div className="st-update-note">
              This copy of Noteriv was installed as a package or built from source, so it cannot replace itself.
              Install the new version the way you installed this one.
            </div>
          </>
        )}
        {updateStatus === "downloading" && (
          <div className="st-update-status">
            <div className="st-update-progress-bar">
              <div className="st-update-progress-fill" style={{ width: `${updateInfo.percent ?? 0}%` }} />
            </div>
            <span className="st-update-percent">{Math.round(updateInfo.percent ?? 0)}%</span>
          </div>
        )}
        {updateStatus === "downloaded" && (
          <div className="st-update-status">
            <span className="st-test-result st-test-ok">v{updateInfo.version} ready</span>
            <button className="st-test-btn st-update-install-btn" onClick={handleInstallUpdate}>
              Restart &amp; Install
            </button>
          </div>
        )}
        {updateStatus === "error" && (
          <div className="st-update-status">
            <span className="st-test-result st-test-fail">{updateInfo.error || "Update failed"}</span>
            <button className="st-test-btn" onClick={handleCheckForUpdates}>Retry</button>
          </div>
        )}
      </div>
    </div>
  );

  /** The installed themes to choose from, for the light or the dark side. */
  const themeSelect = (side: "lightTheme" | "darkTheme") => (
    <select className="st-select" value={settings[side]} onChange={(e) => update({ [side]: e.target.value })}>
      {[...BUILT_IN_THEMES, ...customThemes].map((theme) => (
        <option key={theme.id} value={theme.id}>{theme.name}</option>
      ))}
    </select>
  );

  const renderAppearance = () => (
    <div className="st-section">
      <Row label="Interface zoom" desc="The size of the whole app: sidebar, tabs, notes and dialogs. Ctrl+= and Ctrl+- zoom in and out, Ctrl+0 goes back to 100%.">
        <select
          className="st-select"
          value={usableZoom(settings.interfaceZoom)}
          onChange={(e) => update({ interfaceZoom: Number(e.target.value) })}
        >
          {(ZOOM_STEPS.includes(usableZoom(settings.interfaceZoom) as (typeof ZOOM_STEPS)[number]) ? ZOOM_STEPS : [...ZOOM_STEPS, usableZoom(settings.interfaceZoom)].sort((a, b) => a - b)).map((step) => (
            <option key={step} value={step}>{step}%{step === DEFAULT_ZOOM ? " (default)" : ""}</option>
          ))}
        </select>
      </Row>
      <Row
        label="Hide the tab bar with one tab"
        desc="The tab bar shows again when a second tab opens. While it is hidden, Ctrl+W closes the note and Ctrl+N starts a new one."
      >
        <Toggle checked={settings.hideSingleTabBar} onChange={(v) => update({ hideSingleTabBar: v })} />
      </Row>
      <Row
        label="Show inline title"
        desc="The note's name above its text. A click on it renames the note. While it is hidden, rename a note with a right-click in the file list."
      >
        <Toggle checked={settings.inlineTitle} onChange={(v) => update({ inlineTitle: v })} />
      </Row>
      <Row
        label="Hide properties in notes"
        desc="The properties above a note's text. Automatic hides them while the Note properties panel shows them. Hidden properties stay in the file: the panel and Source mode still show them."
      >
        <select
          className="st-select"
          value={settings.hideProperties}
          onChange={(e) => update({ hideProperties: e.target.value as AppSettings["hideProperties"] })}
        >
          <option value="auto">Automatic</option>
          <option value="always">Always hide</option>
          <option value="never">Never hide</option>
        </select>
      </Row>
      <Row
        label="Panel buttons in the title bar"
        desc="The buttons for Version history, Outline, Note properties, Tags, Bookmarks and Calendar move from the ribbon to the right of the title bar, and Live, Preview and Source to its middle."
      >
        <Toggle checked={settings.panelButtonsInTitleBar} onChange={(v) => update({ panelButtonsInTitleBar: v })} />
      </Row>
      <Row label="Accent color" desc="Primary color used for highlights, links, and active states.">
        <div className="st-colors">
          {ACCENT_COLORS.map((c) => (
            <button
              key={c.value}
              className={`st-swatch${settings.accentColor === c.value ? " st-swatch-active" : ""}`}
              style={{ background: c.value }}
              onClick={() => update({ accentColor: c.value })}
              title={c.name}
            />
          ))}
        </div>
      </Row>
      <Row label="Follow the system" desc="Show one theme while the system is set to light, and another while it is set to dark.">
        <Toggle checked={settings.followSystemTheme} onChange={(v) => update({ followSystemTheme: v })} />
      </Row>
      {settings.followSystemTheme && (
        <>
          <Row label="Light theme" desc={scheme === "light" ? "Showing now: the system is set to light." : "Shown while the system is set to light."}>
            {themeSelect("lightTheme")}
          </Row>
          <Row label="Dark theme" desc={scheme === "dark" ? "Showing now: the system is set to dark." : "Shown while the system is set to dark."}>
            {themeSelect("darkTheme")}
          </Row>
        </>
      )}
      <Row
        label="Match HTML files to the theme"
        desc="Web pages from the vault (.html) are shown in the theme's colors instead of their own. The files stay as they are."
      >
        <Toggle checked={settings.htmlMatchTheme} onChange={(v) => update({ htmlMatchTheme: v })} />
      </Row>
      <div className="st-divider" />
      <ThemePicker
        currentThemeId={themeToShow(settings, scheme)}
        vaultPath={vaultPath}
        // While the system is followed, a picked theme is the one for the side that is showing.
        onThemeSelect={(themeId) => update({ [themeSettingFor(settings, scheme)]: themeId })}
        onInstalledChange={setCustomThemes}
        onThemeDeleted={(themeId) => {
          const patch: Partial<AppSettings> = {};
          if (settings.theme === themeId) patch.theme = DEFAULT_SETTINGS.theme;
          if (settings.lightTheme === themeId) patch.lightTheme = DEFAULT_SETTINGS.lightTheme;
          if (settings.darkTheme === themeId) patch.darkTheme = DEFAULT_SETTINGS.darkTheme;
          if (Object.keys(patch).length > 0) update(patch);
        }}
      />
    </div>
  );

  const renderEditor = () => (
    <div className="st-section">
      <Row label="Font size" desc={`Base font size for the editor (px). Ctrl+Shift+. and Ctrl+Shift+, make it larger or smaller, Ctrl+Shift+0 goes back to ${FONT_SIZE_DEFAULT}px.`}>
        <Stepper
          value={settings.fontSize}
          min={FONT_SIZE_MIN}
          max={FONT_SIZE_MAX}
          onChange={(v) => update({ fontSize: v })}
        />
      </Row>
      <Row label="Line height" desc="Vertical spacing between lines.">
        <Stepper
          value={settings.lineHeight}
          min={1.2}
          max={2.5}
          step={0.05}
          format={(v) => v.toFixed(2)}
          onChange={(v) => update({ lineHeight: v })}
        />
      </Row>
      <FontSettings settings={settings} vaultPath={vaultPath} update={update} />
      <Row label="Tab size" desc="Number of spaces per tab indentation.">
        <select
          className="st-select"
          value={settings.tabSize}
          onChange={(e) => update({ tabSize: Number(e.target.value) })}
        >
          {[2, 4, 8].map((n) => (
            <option key={n} value={n}>{n} spaces</option>
          ))}
        </select>
      </Row>
      <Row
        label="Text direction"
        desc="For notes that do not have their own. A note with direction: rtl or direction: ltr in its properties keeps that one. Code runs left to right in both."
      >
        <select
          className="st-select"
          value={settings.textDirection}
          onChange={(e) => update({ textDirection: textDirectionOf(e.target.value) })}
        >
          <option value="ltr">Left to right (default)</option>
          <option value="rtl">Right to left</option>
        </select>
      </Row>
      <Row
        label="Formatting toolbar"
        desc="The buttons for bold, italic and the like, in Live and Source. Beside selected text they show once you have selected some."
      >
        <select
          className="st-select"
          value={settings.formattingToolbar}
          onChange={(e) => update({ formattingToolbar: toolbarPlaceOf(e.target.value) })}
        >
          <option value="top">Above the note (default)</option>
          <option value="selection">Beside selected text</option>
          <option value="both">Both</option>
          <option value="off">Off</option>
        </select>
      </Row>
      <Row
        label="Drag handles beside blocks"
        desc="In Live, a handle beside the paragraph, list item or other block under the pointer. Drag it to move the block, or everything selected. The + beside it adds a line below."
      >
        <Toggle checked={settings.blockHandles} onChange={(v) => update({ blockHandles: v })} />
      </Row>
      <Row
        label="Spoilers"
        desc="Text between two bars on each side, ||like this||, is covered until you click it. Other Markdown apps may show it as it is written."
      >
        <Toggle checked={settings.spoilers} onChange={(v) => update({ spoilers: v })} />
      </Row>
      <Row
        label="Underline"
        desc="Text between two plus signs on each side, ++like this++, is underlined. Other Markdown apps may show it as it is written."
      >
        <Toggle checked={settings.underlineMarks} onChange={(v) => update({ underlineMarks: v })} />
      </Row>
      <Row
        label="Vim mode"
        desc="Vim's keys in Live and Source: Normal, Insert and Visual modes, motions, operators and commands such as :w. The mode is shown in the status bar."
      >
        <Toggle checked={settings.vimMode} onChange={(v) => update({ vimMode: v })} />
      </Row>
      <Row
        label="Tick a task when its subtasks are done"
        desc="When you tick the last open task nested under another, the task above is ticked too, and unticking one of them unticks it again."
      >
        <Toggle checked={settings.checkParentTasks} onChange={(v) => update({ checkParentTasks: v })} />
      </Row>
      <Row
        label="Tick subtasks with their task"
        desc="Ticking or unticking a task does the same to every task nested under it."
      >
        <Toggle checked={settings.checkChildTasks} onChange={(v) => update({ checkChildTasks: v })} />
      </Row>
    </div>
  );

  const renderShortcuts = () => (
    <div className="st-section">
      <div className="st-shortcuts-header">
        <span className="st-hint">Click a shortcut to rebind it</span>
        <button onClick={resetAllHotkeys} className="st-reset-all">Reset All</button>
      </div>
      <div className="st-shortcut-search">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.2" />
          <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
        <input
          type="search"
          value={shortcutQuery}
          onChange={(e) => setShortcutQuery(e.target.value)}
          placeholder={t("Search commands or keys")}
          aria-label={t("Search shortcuts")}
        />
        {shortcutQuery && (
          <button
            type="button"
            className="st-shortcut-search-clear"
            onClick={() => setShortcutQuery("")}
            aria-label={t("Clear shortcut search")}
          >
            {t("Clear")}
          </button>
        )}
      </div>
      {normalizedShortcutQuery && (
        <div className="st-shortcut-results">
          {t(filteredHotkeys.length === 1 ? "{count} shortcut" : "{count} shortcuts", { count: filteredHotkeys.length })}
        </div>
      )}
      {categories.map((cat) => (
        filteredHotkeys.some((h) => h.category === cat) && (
          <div key={cat} className="st-shortcut-group">
            <div className="st-shortcut-cat">{t(cat)}</div>
            {filteredHotkeys
              .filter((h) => h.category === cat)
            .map((h) => {
              const isRec = recording === h.action;
              const isDefault =
                DEFAULT_HOTKEYS.find((d) => d.action === h.action)?.keys === h.keys;

              return (
                <div key={h.action} className="st-shortcut-row">
                  <span className="st-shortcut-label">{t(h.label)}</span>
                  <div className="st-shortcut-keys">
                    <button
                      onClick={() => setRecording(isRec ? null : h.action)}
                      className={`settings-key-btn${isRec ? " recording" : ""}`}
                    >
                      {isRec ? "Press keys..." : formatHotkey(h.keys, platform)}
                    </button>
                    {!isDefault && (
                      <button
                        onClick={() => resetHotkey(h.action)}
                        className="settings-key-reset"
                        title="Reset to default"
                      >
                        <svg width="12" height="12" viewBox="0 0 12 12">
                          <path
                            d="M2 4h3L2 1M2 4a5 5 0 105 5"
                            stroke="currentColor"
                            strokeWidth="1.2"
                            fill="none"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              );
              })}
          </div>
        )
      ))}
      {normalizedShortcutQuery && filteredHotkeys.length === 0 && (
        <div className="st-shortcut-empty">No shortcuts match &quot;{shortcutQuery}&quot;.</div>
      )}
    </div>
  );

  // Updater state
  const [appVersion, setAppVersion] = useState("");
  const [updateStatus, setUpdateStatus] = useState<
    "idle" | "checking" | "available" | "downloading" | "downloaded" | "error" | "up-to-date"
  >("idle");
  const [updateInfo, setUpdateInfo] = useState<{
    version?: string;
    percent?: number;
    error?: string;
    /** False for a copy that cannot replace itself (a .deb, an .rpm, a build from source). */
    canInstall?: boolean;
  }>({});
  // True when the platform manages updates itself (Flatpak/Flathub) or self-update
  // is unavailable (portable). The whole update UI is hidden in that case.
  const [updateManaged, setUpdateManaged] = useState(false);

  useEffect(() => {
    if (!window.electronAPI?.updaterGetVersion) return;
    window.electronAPI.updaterGetVersion().then(setAppVersion);
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.updaterIsManaged) return;
    window.electronAPI.updaterIsManaged().then(setUpdateManaged);
  }, []);

  const handleCheckForUpdates = async () => {
    if (!window.electronAPI?.updaterCheck) return;
    setUpdateStatus("checking");
    setUpdateInfo({});
    const result = await window.electronAPI.updaterCheck();
    if (result.error) {
      setUpdateStatus("error");
      setUpdateInfo({ error: result.error });
    } else if (result.available) {
      setUpdateStatus("available");
      setUpdateInfo({ version: result.version, canInstall: result.canInstall });
    } else {
      setUpdateStatus("up-to-date");
    }
  };

  const handleDownloadUpdate = async () => {
    if (!window.electronAPI?.updaterDownload) return;
    setUpdateStatus("downloading");
    setUpdateInfo((prev) => ({ ...prev, percent: 0 }));

    const cleanupProgress = window.electronAPI.onUpdaterDownloadProgress?.((data) => {
      setUpdateInfo((prev) => ({ ...prev, percent: data.percent }));
    });
    const cleanupDownloaded = window.electronAPI.onUpdaterUpdateDownloaded?.((data) => {
      setUpdateStatus("downloaded");
      setUpdateInfo({ version: data.version });
    });
    const cleanupError = window.electronAPI.onUpdaterError?.((data) => {
      setUpdateStatus("error");
      setUpdateInfo({ error: data.message });
    });

    const result = await window.electronAPI.updaterDownload();
    if (!result.ok) {
      setUpdateStatus("error");
      setUpdateInfo({ error: result.error || "Download failed" });
    }

    // Cleanup listeners after a delay to catch events
    setTimeout(() => {
      cleanupProgress?.();
      cleanupDownloaded?.();
      cleanupError?.();
    }, 60000);
  };

  // The restart closes Noteriv without its windows being closed, so the notes
  // with unsaved changes are asked about first, as when the window is closed.
  const handleInstallUpdate = async () => {
    if (beforeRestart && !(await beforeRestart())) return;
    window.electronAPI?.updaterInstall?.();
  };

  const [testResult, setTestResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [testing, setTesting] = useState(false);

  // ── Git remote + GitHub auth (per-vault) ──
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [usernameInput, setUsernameInput] = useState("");
  const [tokenError, setTokenError] = useState("");
  const [savingToken, setSavingToken] = useState(false);
  const [editingToken, setEditingToken] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState(vault?.gitRemote || "");
  const [remoteError, setRemoteError] = useState("");
  const [savingRemote, setSavingRemote] = useState(false);
  const [remoteSaved, setRemoteSaved] = useState(false);

  // Reset remote URL when vault changes
  useEffect(() => {
    setRemoteUrl(vault?.gitRemote || "");
    setRemoteError("");
    setRemoteSaved(false);
    setTokenInput("");
    setUsernameInput("");
    setTokenError("");
    setEditingToken(false);
  }, [vault?.id, vault?.gitRemote]);

  // Load GitHub user when sync section is active
  useEffect(() => {
    if (active !== "sync" || !vault?.id || !window.electronAPI) return;
    let cancelled = false;
    (async () => {
      try {
        const [u, has] = await Promise.all([
          window.electronAPI!.authGetUser(vault.id),
          window.electronAPI!.authHasToken(vault.id),
        ]);
        if (!cancelled) { setGhUser(u); setHasToken(has); }
      } catch {
        if (!cancelled) { setGhUser(null); setHasToken(false); }
      }
    })();
    return () => { cancelled = true; };
  }, [active, vault?.id]);

  const handleSaveRemote = async () => {
    if (!window.electronAPI || !vault) return;
    setSavingRemote(true);
    setRemoteError("");
    setRemoteSaved(false);
    try {
      const trimmed = remoteUrl.trim().replace(/\/+$/, "");
      const status = await window.electronAPI.gitStatus(vault.path);
      if (trimmed) {
        if (!status.isRepo) {
          await window.electronAPI.gitInit(vault.path);
        }
        await window.electronAPI.gitSetRemote(vault.path, trimmed);
      } else if (status.isRepo) {
        // An empty URL removes the remote from the repository as well, so
        // nothing keeps syncing against it.
        await window.electronAPI.gitSetRemote(vault.path, "");
      }
      const updated = await window.electronAPI.updateVault(vault.id, {
        gitRemote: trimmed || null,
      });
      if (updated) onVaultUpdate(updated);
      setRemoteUrl(trimmed);
      setRemoteSaved(true);
    } catch (err: unknown) {
      setRemoteError(
        typeof err === "string" ? err : err instanceof Error ? err.message : "Failed to save remote"
      );
    } finally {
      setSavingRemote(false);
    }
  };

  const submitToken = async () => {
    if (!window.electronAPI || !vault) return;
    const trimmed = tokenInput.trim();
    if (!trimmed) { setTokenError("Token is required"); return; }
    const username = usernameInput.trim();
    const { isGitHub } = gitHostInfo(vault.gitRemote || remoteUrl);
    setSavingToken(true);
    setTokenError("");
    try {
      // Only GitHub exposes an API we can validate the token against (and fetch
      // the user's avatar/name). For any other host — GitLab, Gitea/Forgejo,
      // Bitbucket, self-hosted — save the credentials as entered.
      if (isGitHub) {
        const result = await window.electronAPI.authValidateToken(trimmed);
        if (!result.valid) {
          setTokenError(result.error || "Invalid token");
          return;
        }
        await window.electronAPI.authSaveToken(vault.id, trimmed, username || undefined);
        setGhUser(result);
      } else {
        await window.electronAPI.authSaveToken(vault.id, trimmed, username || undefined);
        setGhUser(null);
      }
      setHasToken(true);
      setTokenInput("");
      setUsernameInput("");
      setEditingToken(false);
    } catch (err: unknown) {
      setTokenError(err instanceof Error ? err.message : "Failed to save token");
    } finally {
      setSavingToken(false);
    }
  };

  const handleDisconnectToken = async () => {
    if (!window.electronAPI || !vault) return;
    const confirmed = await confirmDialog({
      title: "Disconnect your git account?",
      message: "The stored token for this vault will be removed. Sync stops until you add a token again.",
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (!confirmed) return;
    await window.electronAPI.authRemoveToken(vault.id);
    setGhUser(null);
    setHasToken(false);
  };

  const handleTestConnection = async () => {
    if (!window.electronAPI) return;
    setTesting(true);
    setTestResult(null);
    try {
      const provider = settings.extraSyncProvider as SyncProviderType;
      const config = providerConfig(settings, vault?.id);
      if (!config) return;
      // The vault lets the folder test refuse a target that sync would refuse.
      const result = await window.electronAPI.syncProviderTest(provider, config, vault?.path);
      setTestResult(result);
    } catch (e: unknown) {
      setTestResult({ ok: false, error: e instanceof Error ? e.message : "Unknown error" });
    } finally {
      setTesting(false);
    }
  };

  const renderSync = () => {
    const selfHost = settings.extraSyncProvider === "selfhost";
    const isConnected = hasToken || !!ghUser?.valid;
    const showTokenInput = !isConnected || editingToken;
    const remoteDirty = (vault?.gitRemote || "") !== remoteUrl.trim();
    const hostInfo = gitHostInfo(vault?.gitRemote || remoteUrl);

    return (
    <div className="st-section">
      {vault && (
        <>
          <SelfHostSettings
            key={vault.id}
            vault={vault}
            enabled={selfHost}
            blocked={!!vault.gitRemote || (!selfHost && settings.extraSyncProvider !== "none")}
            selfHostStatus={selfHostStatus}
            onSelfHostChange={onSelfHostChange}
            onSelfHostSync={onSelfHostSync}
          />
          <div className="st-divider" />
        </>
      )}
      {!selfHost && <>
      <div className="st-group-label">Git Repository</div>
      {!vault ? (
        <div className="st-row-desc" style={{ padding: "8px 0" }}>
          Open a vault to configure Git sync.
        </div>
      ) : (
        <>
          <Row label="Remote URL" desc="Git remote for this vault — GitHub, GitLab, Gitea/Forgejo, Bitbucket, or self-hosted. HTTPS or SSH.">
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input
                type="text"
                className="st-text-input"
                value={remoteUrl}
                onChange={(e) => { setRemoteUrl(e.target.value); setRemoteSaved(false); }}
                placeholder="https://gitlab.com/user/repo.git"
                style={{ minWidth: 240 }}
              />
              <button
                type="button"
                className="st-test-btn"
                onClick={handleSaveRemote}
                disabled={savingRemote || !remoteDirty}
              >
                {savingRemote ? "Saving..." : "Save"}
              </button>
            </div>
          </Row>
          {remoteError && (
            <div className="st-test-result st-test-fail" style={{ padding: "0 0 8px" }}>
              {remoteError}
            </div>
          )}
          {remoteSaved && !remoteError && (
            <div className="st-test-result st-test-ok" style={{ padding: "0 0 8px" }}>
              Saved
            </div>
          )}

          <Row label="Git credentials" desc="Access token for HTTPS sync, stored encrypted locally. Not needed for SSH remotes.">
            {hostInfo.tokenPageUrl && (
              <button
                type="button"
                className="st-test-btn"
                onClick={() => window.electronAPI?.openExternal(hostInfo.tokenPageUrl!)}
              >
                Generate token →
              </button>
            )}
          </Row>

          {isConnected && !editingToken && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0" }}>
              {ghUser?.avatar && (
                <img src={ghUser.avatar} alt="" style={{ width: 28, height: 28, borderRadius: "50%" }} />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="st-row-label" style={{ fontSize: 12 }}>
                  {ghUser?.valid ? (ghUser.name || ghUser.username) : "Access token saved"}
                </div>
                <div className="st-row-desc" style={{ color: "var(--green)" }}>
                  {ghUser?.valid ? `@${ghUser.username}` : "Encrypted on this device"}
                </div>
              </div>
              <button
                type="button"
                className="st-test-btn"
                onClick={() => { setEditingToken(true); setTokenInput(""); setUsernameInput(""); setTokenError(""); }}
              >
                Change
              </button>
              <button
                type="button"
                className="st-test-btn"
                onClick={handleDisconnectToken}
              >
                Disconnect
              </button>
            </div>
          )}

          {showTokenInput && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "8px 0" }}>
              {!hostInfo.isGitHub && (
                <input
                  type="text"
                  className="st-text-input"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="Username (optional — blank works for GitLab; use your login for Gitea/Forgejo)"
                  onKeyDown={(e) => { if (e.key === "Enter" && tokenInput.trim() && !savingToken) submitToken(); }}
                  style={{ width: "100%" }}
                />
              )}
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="password"
                  className="st-text-input"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder={hostInfo.isGitHub ? "ghp_xxxx..." : "Access token / app password"}
                  onKeyDown={(e) => { if (e.key === "Enter" && tokenInput.trim() && !savingToken) submitToken(); }}
                  style={{ flex: 1, fontFamily: "var(--font-mono, monospace)" }}
                />
                <button
                  type="button"
                  className="st-test-btn"
                  onClick={submitToken}
                  disabled={!tokenInput.trim() || savingToken}
                >
                  {savingToken ? "..." : "Save"}
                </button>
                {editingToken && (
                  <button
                    type="button"
                    className="st-test-btn"
                    onClick={() => { setEditingToken(false); setTokenError(""); setTokenInput(""); setUsernameInput(""); }}
                  >
                    Cancel
                  </button>
                )}
              </div>
              {!hostInfo.isGitHub && (
                <div className="st-row-desc">
                  Token is stored encrypted and used as the HTTPS password. For Bitbucket, set username to <code>x-token-auth</code>.
                </div>
              )}
              {tokenError && (
                <div className="st-test-result st-test-fail">{tokenError}</div>
              )}
            </div>
          )}
        </>
      )}

      <div className="st-divider" />
      </>}
      <div className="st-group-label">{selfHost ? "Sync schedule" : "Git Sync"}</div>
      <Row label="Auto sync interval" desc="Periodically sync in the background.">
        <select
          className="st-select"
          value={settings.gitSyncInterval}
          onChange={(e) => update({ gitSyncInterval: Number(e.target.value) })}
        >
          {SYNC_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </Row>
      <Row label="Sync on save" desc="Sync every time you manually save a file.">
        <Toggle checked={settings.syncOnSave} onChange={(v) => update({ syncOnSave: v })} />
      </Row>
      <Row label={selfHost ? "Sync on open" : "Pull on open"} desc={selfHost ? "Sync linked SelfHost vaults when Noteriv opens." : "Fetch the latest changes from remote when opening a vault."}>
        <Toggle checked={settings.pullOnOpen} onChange={(v) => update({ pullOnOpen: v })} />
      </Row>
      {!selfHost && <>
      <Row label="Commit message" desc="Template for sync commits. Use {date}, {time}, {count}.">
        <input
          type="text"
          className="st-text-input"
          value={settings.commitMessageFormat}
          onChange={(e) => update({ commitMessageFormat: e.target.value })}
          placeholder="Sync {date} {time}"
        />
      </Row>

      <div className="st-divider" />
      <div className="st-group-label">Additional Sync Provider</div>
      {!vault ? (
        <div className="st-row-desc" style={{ padding: "8px 0" }}>
          Open a vault to set up folder, WebDAV or S3 sync.
        </div>
      ) : (
        <Row
          label="Provider"
          desc={`Sync this vault to a second destination alongside Git. Each vault has its own: these settings are for "${vault.name}", and its folder must not be another vault's.`}
        >
          <select
            className="st-select"
            value={settings.extraSyncProvider}
            onChange={(e) => {
              update({ extraSyncProvider: e.target.value as SyncProviderType });
              setTestResult(null);
            }}
          >
            {SYNC_PROVIDERS.map((p) => (
              <option key={p.type} value={p.type}>{p.name}</option>
            ))}
          </select>
        </Row>
      )}
      {settings.extraSyncProvider !== "none" && (
        <div className="st-provider-desc">
          {SYNC_PROVIDERS.find((p) => p.type === settings.extraSyncProvider)?.description}
        </div>
      )}

      {/* Folder config */}
      {settings.extraSyncProvider === "folder" && (
        <>
          <Row label="Target folder" desc="A folder for this vault only, inside your cloud drive's folder. Two-way sync brings every note and attachment in it into the vault.">
            <input
              type="text"
              className="st-text-input"
              value={settings.folderSync.targetPath}
              onChange={(e) => update({ folderSync: { ...settings.folderSync, targetPath: e.target.value } })}
              placeholder="/home/user/Google Drive/Notes"
            />
          </Row>
          <Row label="Direction" desc="Two-way also carries deletions across; a deleted file is kept in a trash on the side it is removed from.">
            <select
              className="st-select"
              value={settings.folderSync.direction}
              onChange={(e) => update({ folderSync: { ...settings.folderSync, direction: e.target.value as "push" | "pull" | "both" } })}
            >
              {FOLDER_DIRECTIONS.map((d) => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
          </Row>
        </>
      )}

      {/* WebDAV config */}
      {settings.extraSyncProvider === "webdav" && (
        <>
          <Row label="Server URL" desc="WebDAV server address (e.g. https://cloud.example.com/remote.php/dav/files/user).">
            <input
              type="text"
              className="st-text-input"
              value={settings.webdavSync.url}
              onChange={(e) => update({ webdavSync: { ...settings.webdavSync, url: e.target.value } })}
              placeholder="https://cloud.example.com/remote.php/dav"
            />
          </Row>
          <Row label="Username" desc="WebDAV account username.">
            <input
              type="text"
              className="st-text-input"
              value={settings.webdavSync.username}
              onChange={(e) => update({ webdavSync: { ...settings.webdavSync, username: e.target.value } })}
            />
          </Row>
          <Row label="Password" desc="WebDAV account password or app token.">
            <input
              type="password"
              className="st-text-input"
              value={settings.webdavSync.password}
              onChange={(e) => update({ webdavSync: { ...settings.webdavSync, password: e.target.value } })}
            />
          </Row>
          <Row label="Remote path" desc="Folder path on the server to sync to.">
            <input
              type="text"
              className="st-text-input"
              value={settings.webdavSync.remotePath}
              onChange={(e) => update({ webdavSync: { ...settings.webdavSync, remotePath: e.target.value } })}
              placeholder="/Noteriv"
            />
          </Row>
          <Row
            label="Encryption password"
            desc="Leave empty for no encryption. With a password, the contents of every file are encrypted on this device before they are uploaded; file and folder names stay readable on the server. It has to be started on an empty remote folder, and every device needs the same password. Without the password the copies on the server cannot be read by anyone, you included. The notes on this device are never encrypted."
          >
            <input
              type="password"
              className="st-text-input"
              value={settings.webdavSync.encryptionPassword ?? ""}
              onChange={(e) => update({ webdavSync: { ...settings.webdavSync, encryptionPassword: e.target.value } })}
              placeholder="No encryption"
              autoComplete="new-password"
            />
          </Row>
        </>
      )}

      {settings.extraSyncProvider === "s3" && vault && (
        <S3SyncSettings
          key={vault.id}
          vaultId={vault.id}
          config={settings.s3Sync}
          onChange={(config) => {
            if (config) update({ s3Sync: config });
            setTestResult(null);
          }}
        />
      )}

      {/* What to sync: the same for the cloud folder, WebDAV and S3 */}
      {settings.extraSyncProvider !== "none" && (
        <>
          <Row label="Images" desc="Sync pictures (png, jpg, gif, svg, webp and the like).">
            <Toggle checked={settings.syncFilter.images} onChange={(v) => update({ syncFilter: { ...settings.syncFilter, images: v } })} />
          </Row>
          <Row label="PDFs" desc="Sync PDF files.">
            <Toggle checked={settings.syncFilter.pdfs} onChange={(v) => update({ syncFilter: { ...settings.syncFilter, pdfs: v } })} />
          </Row>
          <Row label="Audio" desc="Sync sound files (mp3, wav, m4a, ogg, flac) and recordings made in the app. Off unless you turn it on: they are large.">
            <Toggle checked={settings.syncFilter.audio} onChange={(v) => update({ syncFilter: { ...settings.syncFilter, audio: v } })} />
          </Row>
          <Row label="Video" desc="Sync video files (mp4, webm, mov, mkv). Off unless you turn it on.">
            <Toggle checked={settings.syncFilter.video} onChange={(v) => update({ syncFilter: { ...settings.syncFilter, video: v } })} />
          </Row>
          <Row label="Vault settings" desc="Sync this vault's bookmarks, property types and saved layouts, so they are the same on every device. When two devices changed one of them, the newer wins.">
            <Toggle checked={settings.syncFilter.settings} onChange={(v) => update({ syncFilter: { ...settings.syncFilter, settings: v } })} />
          </Row>
          <Row
            label="Folders to leave out"
            desc="One folder to a line, as a path inside the vault (Archive, Work/Private). A folder left out is not synced from this device and is left alone on the other side: nothing in it is copied or deleted."
          >
            <textarea
              className="st-textarea"
              rows={3}
              value={settings.syncFilter.excludeFolders}
              onChange={(e) => update({ syncFilter: { ...settings.syncFilter, excludeFolders: e.target.value } })}
              placeholder={"Archive\nWork/Private"}
              spellCheck={false}
            />
          </Row>
        </>
      )}

      {/* Test connection button */}
      {settings.extraSyncProvider !== "none" && (
        <div className="st-test-row">
          <button
            className="st-test-btn"
            onClick={handleTestConnection}
            disabled={testing}
          >
            {testing ? "Testing..." : "Test Connection"}
          </button>
          {testResult && (
            <span className={`st-test-result ${testResult.ok ? "st-test-ok" : "st-test-fail"}`}>
              {testResult.ok ? "Connected" : testResult.error || "Failed"}
            </span>
          )}
        </div>
      )}
      </>}
    </div>
    );
  };

  const renderEcosystem = () => (
    <div className="st-section">
      <div className="st-ecosystem-card" onClick={() => { onClose(); onOpenPlugins(); }}>
        <div className="st-ecosystem-icon">
          <svg width="20" height="20" viewBox="0 0 16 16" fill="none">
            <path d="M8 1.5L2 4.5v4l6 3 6-3v-4L8 1.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M2 4.5L8 7.5l6-3" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M8 7.5v4.5" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </div>
        <div className="st-ecosystem-info">
          <span className="st-ecosystem-title">Community Plugins</span>
          <span className="st-ecosystem-desc">Extend Noteriv with plugins. Install, enable, and manage third-party plugins.</span>
        </div>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="st-ecosystem-arrow">
          <path d="M5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>

      <div className="st-ecosystem-card" onClick={() => { onClose(); onOpenSnippets(); }}>
        <div className="st-ecosystem-icon">
          <svg width="20" height="20" viewBox="0 0 16 16" fill="none">
            <path d="M4 4h8v8H4z" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            <path d="M6 7h4M6 9h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </div>
        <div className="st-ecosystem-info">
          <span className="st-ecosystem-title">CSS Snippets</span>
          <span className="st-ecosystem-desc">Customize the appearance with custom CSS snippets that override default styles.</span>
        </div>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="st-ecosystem-arrow">
          <path d="M5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>

      <div className="st-ecosystem-card" onClick={() => setActive("appearance")}>
        <div className="st-ecosystem-icon">
          <svg width="20" height="20" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.2" />
            <path d="M2 8h12M8 2a10 10 0 013 6 10 10 0 01-3 6 10 10 0 01-3-6 10 10 0 013-6z" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </div>
        <div className="st-ecosystem-info">
          <span className="st-ecosystem-title">Community Themes</span>
          <span className="st-ecosystem-desc">Browse and install community themes. Available in Appearance &gt; Theme.</span>
        </div>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="st-ecosystem-arrow">
          <path d="M5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );

  const sectionContent: Record<Section, () => React.JSX.Element> = {
    general: renderGeneral,
    appearance: renderAppearance,
    editor: renderEditor,
    shortcuts: renderShortcuts,
    sync: renderSync,
    ai: () => <AiSettings settings={settings} update={update} />,
    ecosystem: renderEcosystem,
  };

  return (
    <div ref={overlayRef} className="settings-overlay" onClick={handleBackdrop}>
      <div className="settings-modal">
        {/* Sidebar navigation */}
        <div className="st-nav">
          <div className="st-nav-title">{t("Settings")}</div>
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              className={`st-nav-item${!pluginTab && active === s.id ? " st-nav-active" : ""}`}
              onClick={() => { setActive(s.id); setActivePluginTab(null); }}
            >
              <SectionIcon section={s.id} />
              <span>{t(s.label)}</span>
            </button>
          ))}
          {pluginTabs.length > 0 && (
            <>
              <div className="st-nav-title st-nav-subtitle">{t("Plugins")}</div>
              {pluginTabs.map((tab) => (
                <button
                  key={tab.id}
                  className={`st-nav-item${pluginTab?.id === tab.id ? " st-nav-active" : ""}`}
                  onClick={() => setActivePluginTab(tab.id)}
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                    <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.2" />
                    <path d="M10 2v12" stroke="currentColor" strokeWidth="1.2" />
                  </svg>
                  <span>{tab.name}</span>
                </button>
              ))}
            </>
          )}
        </div>

        {/* Main content */}
        <div className="st-main">
          <div className="st-header">
            <h2 className="st-title">
              {pluginTab ? pluginTab.name : t(SECTIONS.find((s) => s.id === active)?.label ?? "")}
            </h2>
            <button onClick={onClose} className="settings-close-btn" aria-label={t("Close settings")}>
              <svg width="14" height="14" viewBox="0 0 14 14">
                <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className="st-content">
            {pluginTab ? (
              <PluginMount key={pluginTab.id} render={pluginTab.render} className="plugin-settings-body" />
            ) : (
              sectionContent[active]()
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Reusable controls ──

/** The vaults in the menu of the app's icon (issue 174). Shown only where an app has such a menu. */
function VaultActionsRow({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  const [entry, setEntry] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    window.electronAPI?.vaultMenuEntry().then((found) => { if (current) setEntry(found); }, () => {});
    return () => { current = false; };
  }, []);
  if (entry === null) return null;
  return (
    <Row
      label="Vaults in the app icon's menu"
      desc={entry
        ? "Right-click Noteriv's icon in the app launcher or the dock to open one of your vaults. This adds them to the app's menu entry."
        : "Lists your vaults when you right-click Noteriv's icon in the app launcher. This copy of Noteriv has no icon there yet. An AppImage gets one from an app such as AppManager or Gear Lever."}
    >
      <Toggle checked={checked} onChange={onChange} />
    </Row>
  );
}

function Row({
  label,
  desc,
  children,
}: {
  label: string;
  desc: string;
  children: React.ReactNode;
}) {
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

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      className={`st-toggle${checked ? " st-toggle-on" : ""}`}
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
    >
      <span className="st-toggle-thumb" />
    </button>
  );
}

function Stepper({
  value,
  min,
  max,
  step = 1,
  format,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const dec = () => onChange(Math.max(min, +(value - step).toFixed(4)));
  const inc = () => onChange(Math.min(max, +(value + step).toFixed(4)));
  return (
    <div className="st-stepper">
      <button onClick={dec} disabled={value <= min}>-</button>
      <span>{format ? format(value) : value}</span>
      <button onClick={inc} disabled={value >= max}>+</button>
    </div>
  );
}

function SectionIcon({ section }: { section: Section }) {
  const icons: Record<Section, React.JSX.Element> = {
    general: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    ),
    appearance: (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
        <circle cx="6" cy="6" r="3.5" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="10" cy="10" r="3.5" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="10" cy="6" r="3.5" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    ),
    editor: (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
        <path d="M3 4h10M3 8h7M3 12h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    ),
    shortcuts: (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
        <rect x="1" y="3" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="1.2" />
        <path d="M4 6h1M7 6h2M11 6h1M5 9h6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    ),
    sync: (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
        <path d="M2 8a6 6 0 0110.5-4M14 8a6 6 0 01-10.5 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M12 2v3h-3M4 14v-3h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    ai: (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
        <path d="M3.5 2.5h9A1.5 1.5 0 0114 4v6a1.5 1.5 0 01-1.5 1.5H8L4.8 14v-2.5H3.5A1.5 1.5 0 012 10V4a1.5 1.5 0 011.5-1.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M8 4.4l.7 1.9 1.9.7-1.9.7L8 9.6l-.7-1.9L5.4 7l1.9-.7L8 4.4z" fill="currentColor" />
      </svg>
    ),
    ecosystem: (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
        <path d="M8 1.5L2 4.5v4l6 3 6-3v-4L8 1.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M2 4.5L8 7.5l6-3" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M8 7.5v4.5" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    ),
  };
  return icons[section];
}
