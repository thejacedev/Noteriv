import { HIGHLIGHT_PALETTE, type HighlightColorId } from "./highlight-colors";

export interface ThemeDefinition {
  id: string;
  name: string;
  author: string;
  version: string;
  description?: string;
  colors: ThemeColors;
}

export interface ThemeColors {
  bgPrimary: string;
  bgSecondary: string;
  bgTertiary: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  green: string;
  red: string;
  yellow: string;
  blue: string;
  mauve: string;
  peach: string;
  teal: string;
  pink: string;
  scrollbar: string;
  scrollbarHover: string;
}

export const BUILT_IN_THEMES: ThemeDefinition[] = [
  {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    author: "Catppuccin",
    version: "1.0.0",
    description: "Warm dark theme with pastel colors",
    colors: {
      bgPrimary: "#1e1e2e",
      bgSecondary: "#181825",
      bgTertiary: "#313244",
      border: "#45475a",
      textPrimary: "#cdd6f4",
      textSecondary: "#bac2de",
      textMuted: "#6c7086",
      accent: "#89b4fa",
      green: "#a6e3a1",
      red: "#f38ba8",
      yellow: "#f9e2af",
      blue: "#89b4fa",
      mauve: "#cba6f7",
      peach: "#fab387",
      teal: "#94e2d5",
      pink: "#f5c2e7",
      scrollbar: "#45475a",
      scrollbarHover: "#585b70",
    },
  },
  {
    id: "catppuccin-latte",
    name: "Catppuccin Latte",
    author: "Catppuccin",
    version: "1.0.0",
    description: "Light theme with soft pastel tones",
    colors: {
      bgPrimary: "#eff1f5",
      bgSecondary: "#e6e9ef",
      bgTertiary: "#ccd0da",
      border: "#bcc0cc",
      textPrimary: "#4c4f69",
      textSecondary: "#5c5f77",
      textMuted: "#9ca0b0",
      accent: "#1e66f5",
      green: "#40a02b",
      red: "#d20f39",
      yellow: "#df8e1d",
      blue: "#1e66f5",
      mauve: "#8839ef",
      peach: "#fe640b",
      teal: "#179299",
      pink: "#ea76cb",
      scrollbar: "#bcc0cc",
      scrollbarHover: "#acb0be",
    },
  },
  {
    id: "nord",
    name: "Nord",
    author: "Arctic Ice Studio",
    version: "1.0.0",
    description: "Arctic, north-bluish clean theme",
    colors: {
      bgPrimary: "#2e3440",
      bgSecondary: "#272c36",
      bgTertiary: "#3b4252",
      border: "#434c5e",
      textPrimary: "#eceff4",
      textSecondary: "#d8dee9",
      textMuted: "#7b88a1",
      accent: "#88c0d0",
      green: "#a3be8c",
      red: "#bf616a",
      yellow: "#ebcb8b",
      blue: "#81a1c1",
      mauve: "#b48ead",
      peach: "#d08770",
      teal: "#8fbcbb",
      pink: "#b48ead",
      scrollbar: "#434c5e",
      scrollbarHover: "#4c566a",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    author: "Dracula Theme",
    version: "1.0.0",
    description: "Dark theme with vibrant colors",
    colors: {
      bgPrimary: "#282a36",
      bgSecondary: "#21222c",
      bgTertiary: "#343746",
      border: "#44475a",
      textPrimary: "#f8f8f2",
      textSecondary: "#e2e2dc",
      textMuted: "#6272a4",
      accent: "#bd93f9",
      green: "#50fa7b",
      red: "#ff5555",
      yellow: "#f1fa8c",
      blue: "#8be9fd",
      mauve: "#bd93f9",
      peach: "#ffb86c",
      teal: "#8be9fd",
      pink: "#ff79c6",
      scrollbar: "#44475a",
      scrollbarHover: "#6272a4",
    },
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    author: "Ethan Schoonover",
    version: "1.0.0",
    description: "Precision dark theme with reduced contrast",
    colors: {
      bgPrimary: "#002b36",
      bgSecondary: "#00212b",
      bgTertiary: "#073642",
      border: "#2a4f5a",
      textPrimary: "#839496",
      textSecondary: "#93a1a1",
      textMuted: "#586e75",
      accent: "#268bd2",
      green: "#859900",
      red: "#dc322f",
      yellow: "#b58900",
      blue: "#268bd2",
      mauve: "#6c71c4",
      peach: "#cb4b16",
      teal: "#2aa198",
      pink: "#d33682",
      scrollbar: "#073642",
      scrollbarHover: "#2a4f5a",
    },
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    author: "Ethan Schoonover",
    version: "1.0.0",
    description: "Precision light theme with warm undertones",
    colors: {
      bgPrimary: "#fdf6e3",
      bgSecondary: "#eee8d5",
      bgTertiary: "#e0dbc8",
      border: "#d3cdb8",
      textPrimary: "#657b83",
      textSecondary: "#586e75",
      textMuted: "#93a1a1",
      accent: "#268bd2",
      green: "#859900",
      red: "#dc322f",
      yellow: "#b58900",
      blue: "#268bd2",
      mauve: "#6c71c4",
      peach: "#cb4b16",
      teal: "#2aa198",
      pink: "#d33682",
      scrollbar: "#d3cdb8",
      scrollbarHover: "#c5bfa8",
    },
  },
  {
    id: "one-dark",
    name: "One Dark",
    author: "Atom",
    version: "1.0.0",
    description: "Atom-inspired dark theme",
    colors: {
      bgPrimary: "#282c34",
      bgSecondary: "#21252b",
      bgTertiary: "#2c313c",
      border: "#3e4452",
      textPrimary: "#abb2bf",
      textSecondary: "#9da5b4",
      textMuted: "#636d83",
      accent: "#61afef",
      green: "#98c379",
      red: "#e06c75",
      yellow: "#e5c07b",
      blue: "#61afef",
      mauve: "#c678dd",
      peach: "#d19a66",
      teal: "#56b6c2",
      pink: "#c678dd",
      scrollbar: "#3e4452",
      scrollbarHover: "#4b5263",
    },
  },
  {
    id: "gruvbox-dark",
    name: "Gruvbox Dark",
    author: "morhetz",
    version: "1.0.0",
    description: "Retro groove color scheme",
    colors: {
      bgPrimary: "#282828",
      bgSecondary: "#1d2021",
      bgTertiary: "#3c3836",
      border: "#504945",
      textPrimary: "#ebdbb2",
      textSecondary: "#d5c4a1",
      textMuted: "#928374",
      accent: "#83a598",
      green: "#b8bb26",
      red: "#fb4934",
      yellow: "#fabd2f",
      blue: "#83a598",
      mauve: "#d3869b",
      peach: "#fe8019",
      teal: "#8ec07c",
      pink: "#d3869b",
      scrollbar: "#504945",
      scrollbarHover: "#665c54",
    },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    author: "enkia",
    version: "1.0.0",
    description: "Clean dark theme inspired by Tokyo city lights",
    colors: {
      bgPrimary: "#1a1b26",
      bgSecondary: "#16161e",
      bgTertiary: "#24283b",
      border: "#3b4261",
      textPrimary: "#c0caf5",
      textSecondary: "#a9b1d6",
      textMuted: "#565f89",
      accent: "#7aa2f7",
      green: "#9ece6a",
      red: "#f7768e",
      yellow: "#e0af68",
      blue: "#7aa2f7",
      mauve: "#bb9af7",
      peach: "#ff9e64",
      teal: "#73daca",
      pink: "#bb9af7",
      scrollbar: "#3b4261",
      scrollbarHover: "#545c7e",
    },
  },
  {
    id: "github-dark",
    name: "GitHub Dark",
    author: "GitHub",
    version: "1.0.0",
    description: "GitHub's default dark theme",
    colors: {
      bgPrimary: "#0d1117",
      bgSecondary: "#010409",
      bgTertiary: "#161b22",
      border: "#30363d",
      textPrimary: "#e6edf3",
      textSecondary: "#c9d1d9",
      textMuted: "#7d8590",
      accent: "#58a6ff",
      green: "#3fb950",
      red: "#f85149",
      yellow: "#d29922",
      blue: "#58a6ff",
      mauve: "#bc8cff",
      peach: "#f0883e",
      teal: "#39d353",
      pink: "#db61a2",
      scrollbar: "#30363d",
      scrollbarHover: "#484f58",
    },
  },
  // The light sides of the dark themes above (issue 109). Their ids start with
  // "builtin-" because a built-in theme is found before one of the vault's own:
  // a theme someone imported as "gruvbox-light" has to stay the one they see.
  {
    id: "builtin-nord-light",
    name: "Nord Light",
    author: "Arctic Ice Studio",
    version: "1.0.0",
    description: "Nord's snow tones as the background, its accent colors darkened to read on them",
    colors: {
      bgPrimary: "#eceff4",
      bgSecondary: "#e5e9f0",
      bgTertiary: "#d8dee9",
      border: "#c2cad8",
      textPrimary: "#2e3440",
      textSecondary: "#434c5e",
      textMuted: "#5f6a83",
      accent: "#4a6c99",
      green: "#54743d",
      red: "#a9434d",
      yellow: "#8a6512",
      blue: "#4a6c99",
      mauve: "#8a5a82",
      peach: "#a5542f",
      teal: "#3c7473",
      pink: "#8a5a82",
      scrollbar: "#c2cad8",
      scrollbarHover: "#aab4c6",
    },
  },
  {
    id: "builtin-dracula-light",
    name: "Dracula Light",
    author: "Dracula Theme",
    version: "1.0.0",
    description: "Alucard, Dracula's own light palette",
    colors: {
      bgPrimary: "#fffbeb",
      bgSecondary: "#efeddc",
      bgTertiary: "#dedccf",
      border: "#ceccc0",
      textPrimary: "#1f1f1f",
      textSecondary: "#3d3a2f",
      textMuted: "#6c664b",
      accent: "#644ac9",
      green: "#14710a",
      red: "#cb3a2a",
      yellow: "#846e15",
      blue: "#036a96",
      mauve: "#644ac9",
      peach: "#a34d14",
      teal: "#036a96",
      pink: "#a3144d",
      scrollbar: "#ceccc0",
      scrollbarHover: "#bcbab3",
    },
  },
  {
    id: "builtin-one-light",
    name: "One Light",
    author: "Atom",
    version: "1.0.0",
    description: "Atom-inspired light theme",
    colors: {
      bgPrimary: "#fafafa",
      bgSecondary: "#eaeaeb",
      bgTertiary: "#dfdfe1",
      border: "#d0d0d3",
      textPrimary: "#383a42",
      textSecondary: "#4f525e",
      textMuted: "#696c77",
      accent: "#4078f2",
      green: "#50a14f",
      red: "#e45649",
      yellow: "#c18401",
      blue: "#4078f2",
      mauve: "#a626a4",
      peach: "#986801",
      teal: "#0184bc",
      pink: "#a626a4",
      scrollbar: "#d0d0d3",
      scrollbarHover: "#b8b8bd",
    },
  },
  {
    id: "builtin-gruvbox-light",
    name: "Gruvbox Light",
    author: "morhetz",
    version: "1.0.0",
    description: "Retro groove color scheme on warm paper",
    colors: {
      bgPrimary: "#fbf1c7",
      bgSecondary: "#f2e5bc",
      bgTertiary: "#ebdbb2",
      border: "#d5c4a1",
      textPrimary: "#3c3836",
      textSecondary: "#504945",
      textMuted: "#7c6f64",
      accent: "#076678",
      green: "#79740e",
      red: "#9d0006",
      yellow: "#b57614",
      blue: "#076678",
      mauve: "#8f3f71",
      peach: "#af3a03",
      teal: "#427b58",
      pink: "#8f3f71",
      scrollbar: "#d5c4a1",
      scrollbarHover: "#bdae93",
    },
  },
  {
    id: "builtin-tokyo-night-light",
    name: "Tokyo Night Light",
    author: "enkia",
    version: "1.0.0",
    description: "Clean light theme inspired by Tokyo city lights",
    colors: {
      bgPrimary: "#e6e7ed",
      bgSecondary: "#d6d8df",
      bgTertiary: "#c8cad3",
      border: "#b9bbc6",
      textPrimary: "#343b58",
      textSecondary: "#484c61",
      textMuted: "#707280",
      accent: "#2959aa",
      green: "#385f0d",
      red: "#8c4351",
      yellow: "#8f5e15",
      blue: "#2959aa",
      mauve: "#65359d",
      peach: "#965027",
      teal: "#33635c",
      pink: "#7b43ba",
      scrollbar: "#c1c2c7",
      scrollbarHover: "#a8aab5",
    },
  },
  {
    id: "builtin-github-light",
    name: "GitHub Light",
    author: "GitHub",
    version: "1.0.0",
    description: "GitHub's default light theme",
    colors: {
      bgPrimary: "#ffffff",
      bgSecondary: "#f6f8fa",
      bgTertiary: "#e6eaef",
      border: "#d1d9e0",
      textPrimary: "#1f2328",
      textSecondary: "#454c54",
      textMuted: "#59636e",
      accent: "#0969da",
      green: "#1a7f37",
      red: "#cf222e",
      yellow: "#9a6700",
      blue: "#0969da",
      mauve: "#8250df",
      peach: "#bc4c00",
      teal: "#1b7c83",
      pink: "#bf3989",
      scrollbar: "#d1d9e0",
      scrollbarHover: "#c8d1da",
    },
  },
  // Two colors and nothing between them (issue 175): see isTwoColor.
  {
    id: "builtin-e-ink-light",
    name: "E-Ink Light",
    author: "Noteriv",
    version: "2.0.0",
    description: "Black on white, with no gray between them",
    colors: {
      bgPrimary: "#ffffff",
      bgSecondary: "#ffffff",
      bgTertiary: "#ffffff",
      border: "#000000",
      textPrimary: "#000000",
      textSecondary: "#000000",
      textMuted: "#000000",
      accent: "#000000",
      green: "#000000",
      red: "#000000",
      yellow: "#000000",
      blue: "#000000",
      mauve: "#000000",
      peach: "#000000",
      teal: "#000000",
      pink: "#000000",
      scrollbar: "#000000",
      scrollbarHover: "#000000",
    },
  },
  {
    id: "builtin-e-ink-dark",
    name: "E-Ink Dark",
    author: "Noteriv",
    version: "2.0.0",
    description: "White on black, with no gray between them",
    colors: {
      bgPrimary: "#000000",
      bgSecondary: "#000000",
      bgTertiary: "#000000",
      border: "#ffffff",
      textPrimary: "#ffffff",
      textSecondary: "#ffffff",
      textMuted: "#ffffff",
      accent: "#ffffff",
      green: "#ffffff",
      red: "#ffffff",
      yellow: "#ffffff",
      blue: "#ffffff",
      mauve: "#ffffff",
      peach: "#ffffff",
      teal: "#ffffff",
      pink: "#ffffff",
      scrollbar: "#ffffff",
      scrollbarHover: "#ffffff",
    },
  },
];

/** How light a #rrggbb color is, from 0 (black) to 1 (white), as WCAG counts it. 0 for a color in another form. */
export function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) return 0;
  const [r, g, b] = match.slice(1)
    .map((part) => parseInt(part, 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The colors of highlights on a page with this background and text. */
export function highlightPalette(background: string, text: string): Record<HighlightColorId, string> {
  return HIGHLIGHT_PALETTE[luminance(background) > luminance(text) ? "light" : "dark"];
}

/** The knob of a switch that is on: white, or the page's color where white would not show on the accent. */
export function switchKnobColor({ accent, bgPrimary }: Pick<ThemeColors, "accent" | "bgPrimary">): string {
  return luminance(accent) > 0.6 ? bgPrimary : "#ffffff";
}

/** Mix two hex colors: t=0 → a, t=1 → b. Returns #rrggbb. Falls back to `a`
 *  if either input isn't a parseable hex (custom themes using rgb()/names). */
function mixHex(a: string, b: string, t: number): string {
  const parse = (h: string): [number, number, number] | null => {
    let s = h.trim().replace(/^#/, "");
    if (s.length === 3) s = s.split("").map((c) => c + c).join("");
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
    const n = parseInt(s, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const ca = parse(a);
  const cb = parse(b);
  if (!ca || !cb) return a;
  const ch = (x: number, y: number) =>
    Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${ch(ca[0], cb[0])}${ch(ca[1], cb[1])}${ch(ca[2], cb[2])}`;
}

/**
 * Whether a theme uses two colors only: one behind, one for everything on it.
 * Such a theme must not show a third (issue 175), so the app's tints, shadows
 * and faded parts give way to lines and filled areas while it is on: see
 * app/two-color.css.
 */
export function isTwoColor({ bgPrimary, bgSecondary, bgTertiary, ...ink }: ThemeColors): boolean {
  const one = (colors: string[]) => new Set(colors.map((color) => color.trim().toLowerCase())).size === 1;
  return one([bgPrimary, bgSecondary, bgTertiary]) && one(Object.values(ink)) && !one([bgPrimary, ink.textPrimary]);
}

export function applyTheme(theme: ThemeDefinition): void {
  const root = document.documentElement.style;
  root.setProperty("--bg-primary", theme.colors.bgPrimary);
  root.setProperty("--bg-secondary", theme.colors.bgSecondary);
  root.setProperty("--bg-tertiary", theme.colors.bgTertiary);
  root.setProperty("--border", theme.colors.border);
  root.setProperty("--text-primary", theme.colors.textPrimary);
  root.setProperty("--text-secondary", theme.colors.textSecondary);
  root.setProperty("--text-muted", theme.colors.textMuted);
  root.setProperty("--accent", theme.colors.accent);
  root.setProperty("--green", theme.colors.green);
  root.setProperty("--red", theme.colors.red);
  root.setProperty("--yellow", theme.colors.yellow);
  root.setProperty("--blue", theme.colors.blue);
  root.setProperty("--mauve", theme.colors.mauve);
  root.setProperty("--peach", theme.colors.peach);
  root.setProperty("--teal", theme.colors.teal);
  root.setProperty("--pink", theme.colors.pink);
  root.setProperty("--scrollbar", theme.colors.scrollbar);
  root.setProperty("--scrollbar-hover", theme.colors.scrollbarHover);

  // Derived vars themes don't define explicitly. Previously these were left at
  // the Mocha defaults in :root, so the graph canvas (reads --bg-surface) and
  // hover states (--bg-hover) ignored the selected theme. Concrete hex values
  // so the canvas fillStyle/strokeStyle can use them directly.
  root.setProperty("--bg-surface", theme.colors.bgTertiary);
  const twoColor = isTwoColor(theme.colors);
  root.setProperty("--bg-hover", twoColor ? theme.colors.bgPrimary : mixHex(theme.colors.bgTertiary, theme.colors.textPrimary, 0.12));
  root.setProperty("--accent-hover", mixHex(theme.colors.accent, theme.colors.textPrimary, 0.15));
  root.setProperty("--switch-knob", switchKnobColor(theme.colors));

  // Highlights have the same colors in every theme, for a light page or a dark
  // one. A theme with two colors has none for them.
  for (const [id, color] of Object.entries(highlightPalette(theme.colors.bgPrimary, theme.colors.textPrimary))) {
    root.setProperty(`--hl-${id}`, twoColor ? theme.colors.textPrimary : color);
  }

  // These two stay as they are inside filled areas, where the others change places.
  root.setProperty("--two-ink", theme.colors.textPrimary);
  root.setProperty("--two-paper", theme.colors.bgPrimary);
  if (twoColor) {
    document.documentElement.dataset.twoColor = luminance(theme.colors.bgPrimary) > luminance(theme.colors.textPrimary) ? "light" : "dark";
  } else {
    delete document.documentElement.dataset.twoColor;
  }
}

let lastApplyRequest = 0;

/**
 * Shows the theme with this id: a built-in one, or one of the vault's own.
 * An id that names no theme leaves the look as it is. When two requests
 * overlap (the system turns dark while a vault's theme is still being read),
 * the later one is the one that shows.
 */
export async function applyThemeById(id: string, vaultPath?: string | null): Promise<void> {
  const request = ++lastApplyRequest;
  const builtIn = BUILT_IN_THEMES.find((t) => t.id === id);
  if (builtIn) {
    applyTheme(builtIn);
    return;
  }
  if (!id || !vaultPath) return;
  const custom = (await loadCustomThemes(vaultPath)).find((t) => t.id === id);
  if (custom && request === lastApplyRequest) applyTheme(custom);
}

export async function loadCustomThemes(vaultPath: string): Promise<ThemeDefinition[]> {
  if (!window.electronAPI) return [];
  const themesDir = `${vaultPath}/.noteriv/themes`;
  await window.electronAPI.createDir(themesDir);

  try {
    const entries = await window.electronAPI.readDir(themesDir);
    const themes: ThemeDefinition[] = [];
    for (const entry of entries) {
      if (entry.isDirectory || !entry.name.endsWith(".json")) continue;
      try {
        const raw = await window.electronAPI.readFile(entry.path);
        if (raw) {
          const theme = JSON.parse(raw) as ThemeDefinition;
          if (theme.id && theme.name && theme.colors) {
            themes.push(theme);
          }
        }
      } catch { /* skip invalid */ }
    }
    return themes;
  } catch {
    return [];
  }
}

export async function saveCustomTheme(vaultPath: string, theme: ThemeDefinition): Promise<boolean> {
  if (!window.electronAPI) return false;
  const themesDir = `${vaultPath}/.noteriv/themes`;
  await window.electronAPI.createDir(themesDir);
  return window.electronAPI.writeFile(`${themesDir}/${theme.id}.json`, JSON.stringify(theme, null, 2));
}

export async function deleteCustomTheme(vaultPath: string, themeId: string): Promise<boolean> {
  if (!window.electronAPI) return false;
  return window.electronAPI.deleteFile(`${vaultPath}/.noteriv/themes/${themeId}.json`);
}

export function exportTheme(theme: ThemeDefinition): string {
  return JSON.stringify(theme, null, 2);
}

export function importTheme(json: string): ThemeDefinition | null {
  try {
    const theme = JSON.parse(json) as ThemeDefinition;
    if (!theme.id || !theme.name || !theme.colors || !theme.colors.bgPrimary) return null;
    return theme;
  } catch {
    return null;
  }
}

export function getDefaultTheme(): ThemeDefinition {
  return BUILT_IN_THEMES[0]; // Catppuccin Mocha
}

// ── Community themes ──

const COMMUNITY_REPO_BASE =
  "https://raw.githubusercontent.com/thejacedev/NoterivThemes/main";

export interface CommunityThemeEntry {
  id: string;
  name: string;
  author: string;
  file: string;
  type: "dark" | "light";
}

export interface CommunityManifest {
  name: string;
  description: string;
  version: string;
  themes: CommunityThemeEntry[];
}

export async function fetchCommunityManifest(): Promise<CommunityManifest | null> {
  try {
    const res = await fetch(`${COMMUNITY_REPO_BASE}/manifest.json`);
    if (!res.ok) return null;
    return (await res.json()) as CommunityManifest;
  } catch {
    return null;
  }
}

export async function fetchCommunityTheme(file: string): Promise<ThemeDefinition | null> {
  try {
    const res = await fetch(`${COMMUNITY_REPO_BASE}/${file}`);
    if (!res.ok) return null;
    const theme = (await res.json()) as ThemeDefinition;
    if (!theme.id || !theme.name || !theme.colors) return null;
    return theme;
  } catch {
    return null;
  }
}
