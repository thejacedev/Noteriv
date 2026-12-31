"use client";

import type { ReactNode } from "react";
import { formatHotkey, type HotkeyAction } from "@/lib/hotkeys";
import "../styles/home-screen.css";

const ICON = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

interface Entry {
  label: string;
  icon: ReactNode;
  /** The command it runs, whose key is shown beside it. */
  action?: HotkeyAction;
}

const PAGE = <path d="M9 1.8H4.2a1 1 0 0 0-1 1v10.4a1 1 0 0 0 1 1h7.6a1 1 0 0 0 1-1V5.6zM9 1.8v3.8h3.8" />;

const IN_A_VAULT: Entry[] = [
  { label: "New note", action: "newFile", icon: <>{PAGE}<path d="M8 7.6v4M6 9.6h4" /></> },
  { label: "Search", action: "quickOpen", icon: <><circle cx="7" cy="7" r="4.4" /><path d="M10.3 10.3L14 14" /></> },
  { label: "Recent notes", action: "recentNotes", icon: <><circle cx="8" cy="8" r="6" /><path d="M8 4.6V8l2.3 1.5" /></> },
  { label: "Daily note", action: "dailyNote", icon: <><rect x="2.2" y="3" width="11.6" height="11" rx="1.2" /><path d="M2.2 6.4h11.6M5.2 1.6V4M10.8 1.6V4" /></> },
];

// With no vault there is nowhere to make a note and nothing to search.
const WITHOUT_ONE: Entry[] = [
  { label: "Open a file", action: "openFile", icon: PAGE },
  { label: "Open a folder as a vault", icon: <path d="M1.8 12.6V3.8a1 1 0 0 1 1-1h3.4l1.6 1.8h5.4a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z" /> },
];

interface HomeScreenProps {
  hasVault: boolean;
  platform: string;
  /** The key a command has now, or "" when it has none. */
  keysOf: (action: HotkeyAction) => string;
  onAction: (action: HotkeyAction) => void;
  onOpenFolder: () => void;
  /** In one row, below the pinned notes. */
  row?: boolean;
}

/** What is shown while no file is open (issue 138): where to go from here, and the keys that go there too. */
export default function HomeScreen({ hasVault, platform, keysOf, onAction, onOpenFolder, row = false }: HomeScreenProps) {
  return (
    <div className={row ? "home-screen home-screen-row" : "home-screen"}>
      <p className="home-title">No file open</p>
      <div className="home-entries">
        {(hasVault ? IN_A_VAULT : WITHOUT_ONE).map(({ label, icon, action }) => {
          const keys = action ? keysOf(action) : "";
          return (
            <button key={label} type="button" className="home-entry" onClick={() => (action ? onAction(action) : onOpenFolder())}>
              <svg {...ICON}>{icon}</svg>
              <span className="home-label">{label}</span>
              {keys && <kbd className="home-keys">{formatHotkey(keys, platform)}</kbd>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
