---
title: Themes
order: 1
---

# Themes

Noteriv ships with 18 built-in themes on the desktop and 10 on the phone, and supports unlimited custom themes. Themes control every color in the interface: editor background, text, borders, sidebar, status bar, code blocks, callouts, and preview rendering. Combined with 8 accent colors and configurable fonts, you can make Noteriv look exactly how you want.

## Built-In Themes

These themes come with Noteriv, ready to use without any configuration:

### Dark Themes

| Theme | Author | Description |
|---|---|---|
| **Catppuccin Mocha** | Catppuccin | Warm dark theme with pastel colors. This is the default theme. |
| **Nord** | Arctic Ice Studio | Arctic, north-bluish clean theme with muted, frost-inspired colors. |
| **Dracula** | Dracula Theme | Dark theme with vibrant, high-contrast colors. |
| **Solarized Dark** | Ethan Schoonover | Precision dark theme with carefully calibrated reduced contrast. |
| **One Dark** | Atom | Atom-inspired dark theme with balanced, muted tones. |
| **Gruvbox Dark** | morhetz | Retro groove color scheme with warm, earthy tones. |
| **Tokyo Night** | enkia | Clean dark theme inspired by the neon lights of Tokyo. |
| **GitHub Dark** | GitHub | GitHub's default dark theme with cool blue accents. |
| **E-Ink Dark** | Noteriv | White on black, with no gray between them. |

### Light Themes

| Theme | Author | Description |
|---|---|---|
| **Catppuccin Latte** | Catppuccin | Light theme with soft pastel tones. Pairs well with the Mocha dark variant. |
| **Solarized Light** | Ethan Schoonover | Precision light theme with warm undertones and reduced contrast. |
| **Nord Light** | Arctic Ice Studio | Nord's snow tones as the background, with its accent colors darkened so they read well. Nord has no official light theme; this is Noteriv's own mix of its colors. |
| **Dracula Light** | Dracula Theme | Alucard, Dracula's own light palette. |
| **One Light** | Atom | The light side of One Dark. |
| **Gruvbox Light** | morhetz | Warm paper background with Gruvbox's deeper accent colors. |
| **Tokyo Night Light** | enkia | Soft grey light theme with Tokyo Night's blues and purples. |
| **GitHub Light** | GitHub | GitHub's default light theme. |
| **E-Ink Light** | Noteriv | Black on white, with no gray between them. |

The six from Nord Light to GitHub Light were added in 4.5.0 and the two E-Ink themes in 4.11.0. They are in the desktop app only for now. To have one by day and its dark sibling by night, choose the two under [Follow the system](#following-the-system), for example Nord Light and Nord.

### The E-Ink Themes

Since 4.12.0 the two E-Ink themes use black and white only. Before that they were shades of gray. There are no grays, shadows or see-through parts in the app itself, so an e-reader screen has nothing to blend:

- What is open, chosen or switched on is filled in.
- What is under the pointer has an outline, and what cannot be used has a dashed one.
- `==text==` is filled in. Each [colored highlight](../editor/live-mode.md#highlights) has a line of its own kind: red a thick box, orange a dashed one, yellow a thin one, green a dotted one, blue a thick underline, purple a double one, brown a dotted one.
- Lines added to a note are bold in its history, and lines taken out are struck through.
- In focus mode, the line you are on has a box, because the others cannot be dimmed.
- A drawing shows as ink on paper. Its file keeps the colors you drew with.
- Nothing fades or slides.

Pictures, PDFs, web pages and emoji keep their colors, and so do the previews of other themes and the buttons for picking a color. The smooth edges of letters and corners are still gray, because your system draws those.

## Switching Themes

To change the active theme:

1. Open **Settings** (`Ctrl+,` on desktop, or tap the gear icon on mobile).
2. Find the **Theme** dropdown in the Appearance section.
3. Select a theme from the list.

The theme applies immediately. Both the editor and the preview update in real time.

You can also switch themes from the **Command Palette** (`Ctrl+P`) by searching for "Theme" and selecting from the available options.

### A Theme for Each Vault

Since 4.3.0 each vault keeps its own theme on the desktop, as in Obsidian. The theme you choose applies to the vault that is open; switching vaults shows that vault's theme, and a restart keeps them. **Follow the system** and the light and dark themes chosen for it are kept for each vault too. Accent colour, fonts and zoom are still the same for every vault.

A vault you have not chosen a theme in since 4.3.0 shows the theme every vault had before, so nothing changes when you update. A pop-out window shows the theme of its vault.

The themes are kept in the app's settings file, under `vaultTheme`, not inside the vault.

## Following the System

Noteriv can show one theme while your system is set to light and another while it is set to dark, and change with it:

1. Open **Settings > Appearance**.
2. Turn on **Follow the system**.
3. Choose a **Light theme** and a **Dark theme**. Every installed theme can be chosen for either one, community themes and your own included.

The theme changes as soon as the system does, in the main window and in pop-out windows. The row of the theme that is showing says so.

While the system is followed, a theme you click in the list below becomes the theme for the side that is showing: click one while the system is dark and it becomes the dark theme. Turn **Follow the system** off and the theme you had chosen before is shown again.

Where the answer comes from:

| System | What Noteriv goes by |
|---|---|
| Windows, macOS | The system's own light or dark setting |
| Linux | The desktop's appearance setting, the one the settings of GNOME and KDE Plasma change, read through the desktop's settings portal. Where there is no portal, or it has no preference, the GTK theme: a theme whose name ends in `-dark` counts as dark, and so does GTK's "prefer dark" setting |

The AppImage is different in one way: it brings its own GTK theme and fixes it when Noteriv starts. There the portal alone decides, and a portal with no preference counts as light. On a desktop without a portal, the AppImage decides once, when Noteriv starts, and does not change while it runs.

The setting is in the desktop app from 3.1.0 on, and is off until you turn it on.

## Accent Colors

Independent of the theme, you can choose an accent color that tints interactive elements like links, buttons, selected text, active tabs, and toggle switches. Noteriv provides 8 accent colors:

| Color | Hex Value |
|---|---|
| **Blue** | `#89b4fa` |
| **Lavender** | `#b4befe` |
| **Mauve** | `#cba6f7` |
| **Pink** | `#f38ba8` |
| **Peach** | `#fab387` |
| **Yellow** | `#f9e2af` |
| **Green** | `#a6e3a1` |
| **Teal** | `#94e2d5` |

The default accent color is Blue. Change it in Settings under the Appearance section.

## Community Themes

Beyond the built-in themes, the Noteriv community maintains a collection of additional themes in the [NoterivThemes](https://github.com/thejacedev/NoterivThemes) GitHub repository.

To install a community theme:

1. Open **Settings** and navigate to the **Themes** section.
2. Click **Browse Community Themes**.
3. Preview and install themes directly from the community repository.
4. Installed themes appear in the theme picker alongside the built-in options.

Community themes are saved as JSON files in your vault's `.noteriv/themes/` directory. They follow the same format as custom themes (see [Custom Themes](./custom-themes.md)).

To submit your own theme to the community repository, see the repository's contributing guidelines.

## Custom Themes

You can create your own themes by writing a JSON file with 16 color properties and saving it to `.noteriv/themes/` in your vault. Custom themes appear in the theme picker alongside built-in and community themes.

See [Custom Themes](./custom-themes.md) for the full JSON format and a step-by-step guide.

## CSS Snippets

For fine-grained visual adjustments that go beyond what themes control, you can use CSS snippets. Snippets are small CSS files that override specific styles without replacing the entire theme. For example, you could adjust the editor line spacing, change the font for code blocks, or hide the status bar.

See [CSS Snippets](./css-snippets.md) for details.

## Fonts

The interface, note text, code and emoji each have a font you can choose, and the vault can bring its own font files. See [Fonts](./fonts.md).

## Theme Colors Reference

Every theme defines the following 16 color properties (plus 2 scrollbar colors):

| Property | Purpose |
|---|---|
| `bgPrimary` | Main editor and content background |
| `bgSecondary` | Sidebar and panel backgrounds |
| `bgTertiary` | Hover states, active items, input backgrounds |
| `border` | Borders between panels, dividers, input outlines |
| `textPrimary` | Main body text and headings |
| `textSecondary` | Secondary text (sidebar items, metadata) |
| `textMuted` | Muted text (placeholders, timestamps, line numbers) |
| `accent` | Primary accent for links, buttons, active states |
| `green` | Success indicators, inserted diff lines, tags |
| `red` | Error indicators, removed diff lines, danger callouts |
| `yellow` | Warning indicators, warning callouts, highlights |
| `blue` | Info indicators, info callouts, links |
| `mauve` | Purple accents, code keywords, special callouts |
| `peach` | Orange accents, numbers, certain syntax elements |
| `teal` | Teal accents, strings, success callouts |
| `pink` | Pink accents, decorative elements |
| `scrollbar` | Scrollbar track color |
| `scrollbarHover` | Scrollbar thumb color on hover |

These colors are applied as CSS custom properties on the root element, so they cascade throughout the entire application. Plugins and CSS snippets can reference them using `var(--bg-primary)`, `var(--text-muted)`, and so on.

## How Themes Are Applied

When you select a theme, Noteriv sets CSS custom properties on the `:root` element:

```css
:root {
  --bg-primary: #1e1e2e;
  --bg-secondary: #181825;
  --bg-tertiary: #313244;
  --border: #45475a;
  --text-primary: #cdd6f4;
  /* ... and so on for all 18 properties */
}
```

All UI components reference these variables instead of hard-coded colors. This means themes apply instantly without a page reload, and custom CSS snippets can rely on these variables to stay compatible with any theme.
