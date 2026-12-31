import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  faceDescriptors,
  fontsInStyles,
  familyStyles,
  filesToLoad,
  fontFamilies,
  fontsForPage,
  isEmojiFont,
  readVaultFonts,
  vaultFontName,
  vaultFonts,
  wantFonts,
  wantFontsOfStyles,
  onFontsChange,
  type FontFile,
} from "../vault-fonts";

type Extra = Partial<NonNullable<FontFile["face"]>> & { size?: number; modified?: number };

function font(file: string, family: string, weight: number | [number, number] = 400, extra: Extra = {}): FontFile {
  const { size = 1000, modified = 1, ...face } = extra;
  return {
    file,
    size,
    modified,
    face: {
      family,
      style: "",
      weight: typeof weight === "number" ? [weight, weight] : weight,
      width: [100, 100],
      italic: false,
      color: false,
      ...face,
    },
  };
}
const files = (fonts: { file: string }[]) => fonts.map((entry) => entry.file);

describe("vaultFontName", () => {
  it("is the family's own name", () => {
    expect(vaultFontName("Vazirmatn")).toBe("Vazirmatn");
    expect(vaultFontName("Source Sans 3")).toBe("Source Sans 3");
    expect(vaultFontName("وزیرمتن")).toBe("وزیرمتن");
  });

  it("does not take the name of a font the app has, or of a kind of font", () => {
    expect(vaultFontName("Inter")).toBe("Inter (vault)");
    expect(vaultFontName("JetBrains Mono")).toBe("JetBrains Mono (vault)");
    expect(vaultFontName("Serif")).toBe("Serif (vault)");
    expect(vaultFontName("system")).toBe("system (vault)");
  });

  it("cannot break out of a style", () => {
    expect(vaultFontName("X'; } body { color: red")).toBe("X  body  color: red");
    expect(vaultFontName("';")).toBe("Font");
  });
});

describe("fontFamilies", () => {
  it("puts the files of a family together, whatever they are called", () => {
    const families = fontFamilies([
      font("b.ttf", "Vazirmatn", 700),
      font("sub/a.ttf", "vazirmatn", 400),
      font("i.ttf", "Vazirmatn", 400, { italic: true }),
      font("s.woff2", "Shabnam"),
      { file: "broken.ttf", size: 1, modified: 1, problem: "damaged" },
    ]);
    expect(families.map((family) => family.name)).toEqual(["Shabnam", "Vazirmatn"]);
    expect(files(families[1].files)).toEqual(["sub/a.ttf", "i.ttf", "b.ttf"]);
    expect(familyStyles(families[1])).toBe("Regular, Bold, Italic");
  });

  it("takes one form of a font that comes in several", () => {
    const [family] = fontFamilies([
      font("web/Vazirmatn-Bold.woff", "Vazirmatn", 700),
      font("web/Vazirmatn-Bold.woff2", "Vazirmatn", 700),
      font("ttf/Vazirmatn-Bold.ttf", "Vazirmatn", 700),
      font("ttf/Vazirmatn-Regular.ttf", "Vazirmatn", 400),
    ]);
    expect(files(family.files)).toEqual(["ttf/Vazirmatn-Regular.ttf", "ttf/Vazirmatn-Bold.ttf"]);
  });

  it("takes a variable font over a file for each weight it covers", () => {
    const [family] = fontFamilies([
      font("Vazirmatn-Regular.ttf", "Vazirmatn", 400),
      font("Vazirmatn-Bold.ttf", "Vazirmatn", 700),
      font("Vazirmatn-Italic.ttf", "Vazirmatn", 400, { italic: true }),
      font("Vazirmatn[wght].ttf", "Vazirmatn", [100, 900]),
    ]);
    expect(files(family.files)).toEqual(["Vazirmatn[wght].ttf", "Vazirmatn-Italic.ttf"]);
    expect(familyStyles(family)).toBe("Weights 100 to 900, Italic");
  });

  it("keeps a file for each script: they say the same, and hold other letters", () => {
    const [family] = fontFamilies([
      font("noto-arabic-400.woff2", "Noto Sans", 400),
      font("noto-latin-400.woff2", "Noto Sans", 400),
    ]);
    expect(family.files).toHaveLength(2);
  });

  it("knows an emoji font by its colors or its name", () => {
    const [color, plain, text] = fontFamilies([
      font("a.ttf", "A", 400, { color: true }),
      font("n.ttf", "Noto Emoji"),
      font("v.ttf", "Vazirmatn"),
    ]);
    expect([color, plain, text].map(isEmojiFont)).toEqual([true, true, false]);
  });
});

describe("filesToLoad", () => {
  it("is the whole family while it is not large", () => {
    const [family] = fontFamilies([100, 200, 300, 400, 900].map((weight) => font(`${weight}.ttf`, "X", weight)));
    expect(filesToLoad(family)).toHaveLength(5);
  });

  it("is what the app's own weights are drawn with when it is", () => {
    const size = 9 * 1024 * 1024;
    const load = (weights: number[], extra: Extra = {}) => {
      const [family] = fontFamilies(weights.map((weight) => font(`${weight}.ttf`, "X", weight, { size, ...extra })));
      return filesToLoad(family).map((entry) => entry.face.weight[0]);
    };
    expect(load([100, 200, 300, 400, 500, 600, 700, 800, 900])).toEqual([400, 500, 600, 700]);
    // Normal text is drawn lighter before it is drawn bold; bold text heavier first.
    expect(load([100, 300, 800, 900])).toEqual([300, 800]);
    expect(load([100, 200, 900])).toEqual([200, 900]);
    expect(load([100, 200, 300])).toEqual([300]);
  });

  it("leaves out the narrow ones of a large family that has others", () => {
    const size = 30 * 1024 * 1024;
    const [family] = fontFamilies([
      font("narrow.ttf", "X", 400, { size, width: [75, 75] }),
      font("normal.ttf", "X", 400, { size }),
    ]);
    expect(files(filesToLoad(family))).toEqual(["normal.ttf"]);
  });
});

describe("faceDescriptors", () => {
  it("says the weight, width and slant, and a range for a variable font", () => {
    const [one] = fontFamilies([font("a.ttf", "A", 700, { italic: true, width: [75, 75] })]);
    expect(faceDescriptors(one.files[0])).toEqual({ weight: "700", stretch: "75%", style: "italic" });
    const [many] = fontFamilies([font("a.ttf", "A", [100, 900], { width: [75, 100] })]);
    expect(faceDescriptors(many.files[0])).toEqual({ weight: "100 900", stretch: "75% 100%", style: "normal" });
  });
});

describe("fontsInStyles", () => {
  it("finds the fonts a style sheet names", () => {
    expect(fontsInStyles(`.md-h1 { font-family: "Playfair Display", Lora , serif !important; color: red }`)).toEqual(["Playfair Display", "Lora", "serif"]);
    expect(fontsInStyles(":root{--text-font:'Vazirmatn'}")).toEqual(["Vazirmatn"]);
    expect(fontsInStyles(`a{font: italic 12px/1.5 "Some Font", x}`)).toEqual(["Some Font", "x"]);
    expect(fontsInStyles("a{font:14px Vazirmatn}")).toEqual(["Vazirmatn"]);
    expect(fontsInStyles("a{font: bold 1.2em/1.5 Source Sans 3, serif}")).toEqual(["Source Sans 3", "serif"]);
    expect(fontsInStyles("/* font-family: Nope; */ a { font-size: 12px; color: blue }")).toEqual([]);
  });
});

describe("the open vault's fonts", () => {
  const page = globalThis as unknown as Record<string, unknown>;
  const before = { window: page.window, document: page.document, FontFace: page.FontFace };
  let folders: Record<string, FontFile[]>;
  let reads: string[];
  let refused: Set<string>;
  let hold: Promise<void> | null;
  let shown: Set<{ family: string; from: string }>;

  beforeEach(async () => {
    [folders, reads, refused, hold, shown] = [{}, [], new Set(), null, new Set()];
    page.window = {
      electronAPI: {
        listVaultFonts: async (vault: string) => folders[vault] ?? [],
        readVaultFont: async (vault: string, file: string) => {
          reads.push(`${vault}/${file}`);
          await hold;
          return btoa(`${vault}/${file}`);
        },
      },
    };
    page.document = { fonts: shown };
    page.FontFace = class {
      from: string;
      constructor(readonly family: string, bytes: Uint8Array) {
        this.from = new TextDecoder().decode(bytes);
      }
      async load() {
        if (refused.has(this.from)) throw new Error("not a font");
      }
    };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await readVaultFonts(null);
  });
  afterEach(() => {
    Object.assign(page, before);
    vi.restoreAllMocks();
  });
  const onPage = () => [...shown].map((face) => `${face.family}: ${face.from}`).sort();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

  it("loads what is asked for and only lists the rest", async () => {
    folders.a = [font("One.ttf", "One"), font("Two.ttf", "Two")];
    wantFonts(["one", "Nowhere"]);
    await readVaultFonts("a");
    expect(vaultFonts().families.map((family) => family.name)).toEqual(["One", "Two"]);
    expect(onPage()).toEqual(["One: a/One.ttf"]);
    wantFonts(["Two"]);
    await settle();
    expect(onPage()).toEqual(["One: a/One.ttf", "Two: a/Two.ttf"]);
    // Asking again reads nothing again.
    wantFonts(["one", "two"]);
    await readVaultFonts("a");
    expect(reads).toEqual(["a/One.ttf", "a/Two.ttf"]);
  });

  it("loads what the CSS snippets name, whichever of the two is read first", async () => {
    folders.a = [font("Three.ttf", "Three"), font("Four.ttf", "Four")];
    wantFontsOfStyles("a { font-family: Three }");
    await readVaultFonts("a");
    expect(onPage()).toEqual(["Three: a/Three.ttf"]);
    wantFontsOfStyles("a { font-family: Four }");
    await settle();
    expect(onPage()).toEqual(["Four: a/Four.ttf", "Three: a/Three.ttf"]);
    wantFontsOfStyles("");
  });

  it("changes to the fonts of the next vault, and what was asked for stays asked for", async () => {
    folders.a = [font("One.ttf", "One")];
    folders.b = [font("Other.ttf", "One")];
    wantFonts(["One"]);
    await readVaultFonts("a");
    await readVaultFonts("b");
    expect(onPage()).toEqual(["One: b/Other.ttf"]);
    await readVaultFonts(null);
    expect(onPage()).toEqual([]);
    expect(vaultFonts().families).toEqual([]);
  });

  it("drops a font that arrives when its vault was left", async () => {
    let go = () => {};
    folders.a = [font("One.ttf", "One")];
    wantFonts(["One"]);
    hold = new Promise((resolve) => { go = resolve; });
    const first = readVaultFonts("a");
    await settle();
    const second = readVaultFonts("empty");
    await settle();
    go();
    await Promise.all([first, second]);
    expect(onPage()).toEqual([]);
  });

  it("takes up files that were added, replaced or taken away", async () => {
    folders.a = [font("One.ttf", "One"), font("Bold.ttf", "One", 700)];
    wantFonts(["One"]);
    await readVaultFonts("a");
    reads = [];
    folders.a = [font("One.ttf", "One", 400, { modified: 2 }), font("Thin.ttf", "One", 100)];
    await readVaultFonts("a");
    expect(reads.sort()).toEqual(["a/One.ttf", "a/Thin.ttf"]);
    expect(onPage()).toEqual(["One: a/One.ttf", "One: a/Thin.ttf"]);
  });

  it("says nothing when nothing has changed", async () => {
    folders.a = [font("One.ttf", "One")];
    await readVaultFonts("a");
    const heard = vi.fn();
    const stop = onFontsChange(heard);
    await readVaultFonts("a");
    expect(heard).not.toHaveBeenCalled();
    folders.a = [];
    await readVaultFonts("a");
    expect(heard).toHaveBeenCalled();
    stop();
  });

  it("lists a font the web view refuses, and tries it once more when told to", async () => {
    folders.a = [font("One.ttf", "One"), { file: "x.ttc", size: 1, modified: 1, problem: "A collection." }];
    refused.add("a/One.ttf");
    wantFonts(["One"]);
    await readVaultFonts("a");
    expect(vaultFonts().problems.map((entry) => entry.file)).toEqual(["x.ttc", "One.ttf"]);
    await readVaultFonts("a");
    expect(reads).toHaveLength(1);
    refused.clear();
    await readVaultFonts("a", true);
    expect(vaultFonts().problems.map((entry) => entry.file)).toEqual(["x.ttc"]);
    expect(onPage()).toEqual(["One: a/One.ttf"]);
  });

  it("gives another page the fonts it names", async () => {
    folders.a = [font("One.ttf", "One"), font("Two.ttf", "Two")];
    await readVaultFonts("a");
    const fonts = await fontsForPage(["ONE", "Georgia"]);
    expect(fonts.map((entry) => [entry.family, new TextDecoder().decode(entry.bytes)])).toEqual([["One", "a/One.ttf"]]);
    expect(await fontsForPage([])).toEqual([]);
  });
});
