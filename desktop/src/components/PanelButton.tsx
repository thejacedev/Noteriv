"use client";

import type { ReactNode } from "react";

/** The side panels that have a button: in the ribbon, or in the title bar (issue 115). */
export type PanelWithButton = "version history" | "outline" | "calendar" | "tags" | "bookmarks" | "note properties" | "trash" | "ai chat";

export interface PanelToggle {
  shown: boolean;
  onToggle: () => void;
}

/** The order of the buttons in the title bar: that of the panels themselves, from left to right (issue 143). */
export const PANELS_WITH_BUTTON: readonly PanelWithButton[] = ["version history", "outline", "note properties", "tags", "bookmarks", "calendar", "trash", "ai chat"];

/** The ones about the file that is open: with none open they and their buttons are left out (issue 182). */
export type PanelAboutFile = "version history" | "outline" | "note properties";

const TITLES: Record<PanelWithButton, string> = {
  "version history": "Version history",
  outline: "Outline",
  calendar: "Calendar",
  tags: "Tags",
  bookmarks: "Bookmarks",
  "note properties": "Note properties",
  trash: "Trash",
  "ai chat": "AI chat",
};

const ICONS: Record<PanelWithButton, ReactNode> = {
  // A clock turned back (issue 154).
  "version history": (
    <>
      <path d="M2.6 5.6A6 6 0 112 8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M2.2 2.6v3.2h3.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 4.8V8l2.2 1.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // Lines of a note, each level further in.
  outline: (
    <path d="M2.5 3.5h7M5.5 7h7M5.5 10h5.5M2.5 13h7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  ),
  calendar: (
    <>
      <rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2 7h12" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 1.5v3M11 1.5v3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="5.5" cy="10" r="1" fill="currentColor" />
      <circle cx="8" cy="10" r="1" fill="currentColor" />
      <circle cx="10.5" cy="10" r="1" fill="currentColor" />
    </>
  ),
  tags: (
    <path d="M6.2 2.5L4.8 13.5M11.2 2.5L9.8 13.5M2.8 6h11M2.2 10h11" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  ),
  bookmarks: (
    <path d="M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2 4.4 13.1l.7-4L2.2 6.3l4-.6L8 2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
  ),
  // A list of names and values (issue 66).
  "note properties": (
    <>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.5 6h2M4.5 8.5h2M4.5 11h2M8.5 6h3M8.5 8.5h3M8.5 11h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  // A bin (issue 186).
  trash: (
    <path d="M2.5 4h11M5.5 4V2.8a.8.8 0 01.8-.8h3.4a.8.8 0 01.8.8V4M3.8 4l.6 9a1 1 0 001 1h5.2a1 1 0 001-1l.6-9M6.6 6.8v4.4M9.4 6.8v4.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
  ),
  // A speech bubble with a spark in it (issue 132).
  "ai chat": (
    <>
      <path d="M3.5 2.5h9A1.5 1.5 0 0114 4v6a1.5 1.5 0 01-1.5 1.5H8L4.8 14v-2.5H3.5A1.5 1.5 0 012 10V4a1.5 1.5 0 011.5-1.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M8 4.4l.7 1.9 1.9.7-1.9.7L8 9.6l-.7-1.9L5.4 7l1.9-.7L8 4.4z" fill="currentColor" />
    </>
  ),
};

interface PanelButtonProps extends PanelToggle {
  panel: PanelWithButton;
  place: "ribbon" | "titlebar";
}

/** Opens and closes one side panel, and is lit while it is open. */
export default function PanelButton({ panel, place, shown, onToggle }: PanelButtonProps) {
  const size = place === "ribbon" ? 16 : 14;
  return (
    <button
      className={`${place}-btn${shown ? ` ${place}-btn-active` : ""}`}
      title={TITLES[panel]}
      aria-pressed={shown}
      onClick={onToggle}
    >
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none">{ICONS[panel]}</svg>
    </button>
  );
}
