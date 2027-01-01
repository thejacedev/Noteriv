import { setLanguage } from "../i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCodeBlockProcessor } from "../markdown-code-block-registry";
import packageInfo from "../../../package.json";
import { installCommunityPlugin, needsLaterApp, PluginHost, PluginManager, type EditorState, type PluginAPI } from "../plugin-api";

/** The files on disk, by full path. */
let files: Map<string, string>;
/** What the plugins of a test did, in order. */
let log: string[];
/** Reads that wait until the test lets them go on, by the end of their path. */
let held: Map<string, Promise<void>>;

const childrenOf = (dir: string) => {
  const names = new Map<string, boolean>();
  for (const path of files.keys()) {
    if (!path.startsWith(`${dir}/`)) continue;
    const [name, ...rest] = path.slice(dir.length + 1).split("/");
    names.set(name, rest.length > 0);
  }
  return [...names].map(([name, isDirectory]) => ({ name, path: `${dir}/${name}`, isDirectory }));
};

/** Puts a plugin in a vault, enabled. `code` sees `log`, `exports` and nothing else of the test. */
function plugin(vault: string, id: string, code: string, enabled = true) {
  files.set(`${vault}/.noteriv/plugins/${id}/manifest.json`, JSON.stringify({ id, name: id, version: "1", main: "main.js" }));
  files.set(`${vault}/.noteriv/plugins/${id}/main.js`, `const log = globalThis.__log;\n${code}`);
  const config = `${vault}/.noteriv/plugin-config.json`;
  const ids: string[] = JSON.parse(files.get(config) ?? '{"enabled":[]}').enabled;
  if (enabled) files.set(config, JSON.stringify({ enabled: [...ids, id] }));
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const gate = () => {
  let open = () => {};
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { promise, open };
};

beforeEach(() => {
  files = new Map();
  log = [];
  held = new Map();
  (globalThis as unknown as { __log: string[] }).__log = log;
  vi.stubGlobal("window", {
    electronAPI: {
      readFile: async (path: string) => {
        for (const [end, wait] of held) if (path.endsWith(end)) await wait;
        return files.get(path) ?? null;
      },
      writeFile: async (path: string, text: string) => { files.set(path, text); return true; },
      deleteFile: async (path: string) => files.delete(path),
      deleteDir: async (dir: string) => {
        for (const path of [...files.keys()]) if (path.startsWith(`${dir}/`)) files.delete(path);
        return true;
      },
      createDir: async () => true,
      readDir: async (dir: string) => childrenOf(dir),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

let editor: EditorState;
const makeHost = () => {
  const notices: [string, number | undefined][] = [];
  editor = {
    content: "text of the open note",
    currentFile: null,
    insertAtCursor: () => {},
    getSelection: () => "",
    replaceSelection: () => {},
    getCursorPosition: () => ({ line: 1, ch: 0 }),
    setContent: (text) => { editor.content = text; },
  };
  const host = new PluginHost();
  let shown: string[] = [];
  host.connect({
    editorState: () => editor,
    changed: () => { shown = (host.manager?.getStatusBarItems() ?? []).map((item) => item.text); },
    notice: (message, duration) => notices.push([message, duration]),
  });
  return { host, notices, shown: () => shown };
};

/** Writes the name of its vault when it is told to, shows it, and says when it starts and stops. */
const MARKER = `
  let api;
  exports.onLoad = (a) => {
    api = a;
    const name = api.app.vaultPath.slice(1);
    log.push("start " + name);
    api.ui.addStatusBarItem({ id: "vault", text: name });
    api.ui.addCommand({ id: "mark", name: "Mark", callback: () => api.vault.write("mark.txt", name) });
    api.markdown.registerCodeBlockProcessor("where", (source, el) => { el.textContent = name; });
    globalThis.__late = globalThis.__late || {};
    globalThis.__late[name] = api;
  };
  exports.onUnload = () => log.push("stop " + api.app.vaultPath.slice(1));
`;
/** The api a vault's marker was given, as something it left behind would still call it. */
const apiOf = (vault: string) => (globalThis as unknown as { __late: Record<string, PluginAPI> }).__late[vault];
const mark = (host: PluginHost) => host.manager!.getCommands().find((c) => c.id === "marker:mark")!.callback();
const drawn = () => {
  const el = { textContent: "" };
  getCodeBlockProcessor("where")?.processor("", el as unknown as HTMLElement, { source: "", language: "where", sourcePath: null });
  return el.textContent;
};

describe("plugins follow the open vault", () => {
  it("stops those of the vault that is left and starts those of the next", async () => {
    plugin("/A", "marker", MARKER);
    plugin("/B", "marker", MARKER);
    const { host, shown } = makeHost();
    await host.openVault("/A");
    await mark(host);
    expect([files.get("/A/mark.txt"), shown(), drawn()]).toEqual(["A", ["A"], "A"]);
    files.delete("/A/mark.txt");

    await host.openVault("/B");
    await mark(host);
    expect(log).toEqual(["start A", "stop A", "start B"]);
    expect([files.has("/A/mark.txt"), files.get("/B/mark.txt"), shown(), drawn()]).toEqual([false, "B", ["B"], "B"]);

    await host.openVault(null);
    expect([host.manager, shown(), getCodeBlockProcessor("where")]).toEqual([null, [], undefined]);
  });

  it("has only the plugins that vault has", async () => {
    plugin("/A", "marker", MARKER);
    plugin("/B", "other", "exports.onLoad = () => log.push('other');");
    const { host, shown } = makeHost();
    await host.openVault("/A");
    await host.openVault("/B");
    expect(host.manager!.getPlugins().map((p) => p.manifest.id)).toEqual(["other"]);
    expect([log, shown()]).toEqual([["start A", "stop A", "other"], []]);
  });

  it("gives what a stopped plugin left behind neither the files nor the note", async () => {
    plugin("/A", "marker", MARKER);
    plugin("/B", "marker", MARKER);
    files.set("/A/kept.md", "kept");
    const { host, notices, shown } = makeHost();
    await host.openVault("/A");
    const late = apiOf("A");
    await host.openVault("/B");

    expect(await late.vault.write("kept.md", late.editor.getContent() ?? "")).toBe(false);
    expect([await late.vault.read("kept.md"), await late.vault.exists("kept.md"), await late.vault.list(), await late.vault.delete("kept.md")]).toEqual([null, false, [], false]);
    expect([files.get("/A/kept.md"), late.editor.getContent(), late.app.currentFile]).toEqual(["kept", null, null]);
    late.editor.setContent("from the other vault");
    late.ui.showNotice("late");
    late.ui.addStatusBarItem({ id: "late", text: "late" });
    late.ui.removeStatusBarItem("vault");
    late.events.on("file-open", () => log.push("late"));
    late.markdown.unregisterCodeBlockProcessor("where");
    host.fileEvent("file-open", "/B/note.md");
    expect([editor.content, notices, shown(), drawn(), log.includes("late")]).toEqual(["text of the open note", [], ["B"], "B", false]);
  });

  it("lets a plugin save as it stops, before the next vault's start", async () => {
    plugin("/A", "saver", `
      let api;
      exports.onLoad = (a) => { api = a; };
      exports.onUnload = async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        log.push("saved " + await api.vault.write("state.json", "{}"));
      };`);
    plugin("/B", "marker", MARKER);
    const { host } = makeHost();
    await host.openVault("/A");
    await host.openVault("/B");
    expect([log, files.get("/A/state.json")]).toEqual([["saved true", "start B"], "{}"]);
  });

  it("starts the next vault's plugins when one of the last never stops", async () => {
    vi.useFakeTimers();
    try {
      plugin("/A", "stuck", "exports.onUnload = () => new Promise(() => {});");
      plugin("/B", "marker", MARKER);
      const { host } = makeHost();
      await host.openVault("/A");
      const opened = host.openVault("/B");
      await vi.advanceTimersByTimeAsync(1900);
      expect(log).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      await opened;
      expect(log).toEqual(["start B"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts nothing of a vault that was left while its plugins were being read", async () => {
    for (const vault of ["/A", "/B", "/C"]) plugin(vault, "marker", MARKER);
    const slow = gate();
    held.set("/A/.noteriv/plugins/marker/main.js", slow.promise);
    const { host, shown } = makeHost();
    const first = host.openVault("/A");
    await settle();
    void host.openVault("/B");
    const third = host.openVault("/C");
    slow.open();
    await Promise.all([first, third]);
    await settle();
    expect([log, shown()]).toEqual([["start C"], ["C"]]);
  });

  it("has one copy running after a switch there and back", async () => {
    plugin("/A", "marker", MARKER);
    plugin("/B", "marker", MARKER);
    const { host, shown } = makeHost();
    void host.openVault("/A");
    await settle();
    void host.openVault("/B");
    await host.openVault("/A");
    await settle();
    expect([log, shown()]).toEqual([["start A", "stop A", "start A"], ["A"]]);
    await host.openVault("/A");
    expect(log).toHaveLength(3);
  });
});

describe("a plugin runs once", () => {
  it("stays as it is when the plugins are loaded again", async () => {
    plugin("/A", "marker", MARKER);
    const manager = new PluginManager("/A", () => null);
    await Promise.all([manager.loadAllEnabled(), manager.loadAllEnabled()]);
    await manager.loadAllEnabled();
    expect(log.filter((line) => line === "start A")).toHaveLength(1);
    // It still knows how to stop.
    await manager.setPluginEnabled("marker", false);
    expect(log).toEqual(["start A", "stop A"]);
    expect(manager.getPlugins()).toMatchObject([{ enabled: false, loaded: false }]);
  });

  it("is not started when it is turned off before its files are read", async () => {
    plugin("/A", "marker", MARKER, false);
    const slow = gate();
    held.set("marker/main.js", slow.promise);
    const manager = new PluginManager("/A", () => null);
    const on = manager.setPluginEnabled("marker", true);
    await settle();
    await manager.setPluginEnabled("marker", false);
    slow.open();
    await on;
    expect(log).toEqual([]);
  });

  it("is replaced by the version installed over it, and the others are left alone", async () => {
    plugin("/A", "marker", MARKER);
    plugin("/A", "other", "exports.onLoad = () => log.push('other');");
    const manager = new PluginManager("/A", () => null);
    await manager.loadAllEnabled();
    files.set("/new/manifest.json", JSON.stringify({ id: "marker", name: "marker", version: "2", main: "main.js" }));
    files.set("/new/main.js", "globalThis.__log.push('version 2');");
    await manager.installPlugin("/new");
    await manager.loadAllEnabled();
    expect(log).toEqual(["start A", "other", "stop A", "version 2"]);
    expect(manager.getPlugin("marker")!.manifest.version).toBe("2");
  });

  it("is listed when it is installed, and gone when it is removed", async () => {
    let told = 0;
    const manager = new PluginManager("/A", () => null);
    manager.setUIChangeHandler(() => { told += 1; });
    await manager.loadAllEnabled();
    files.set("/new/manifest.json", JSON.stringify({ id: "marker", name: "marker", version: "1", main: "main.js" }));
    files.set("/new/main.js", MARKER.replaceAll("log.", "globalThis.__log."));
    await manager.installPlugin("/new");
    await manager.loadAllEnabled();
    expect(manager.getPlugins()).toMatchObject([{ manifest: { id: "marker" }, enabled: false, loaded: false }]);
    await manager.setPluginEnabled("marker", true);
    told = 0;
    await manager.uninstallPlugin("marker");
    expect([log, manager.getPlugins(), told > 0]).toEqual([["start A", "stop A"], [], true]);
  });

  it("shows why it could not start, and starts once that is mended", async () => {
    plugin("/A", "broken", "exports.onLoad = (api) => { api.ui.addCommand({ id: 'x', name: 'X', callback() {} }); throw new Error('no luck'); };");
    const manager = new PluginManager("/A", () => null);
    await manager.loadAllEnabled();
    expect(manager.getPlugin("broken")).toMatchObject({ loaded: false, enabled: true, error: "no luck" });
    files.set("/A/.noteriv/plugins/broken/main.js", "exports.onLoad = () => globalThis.__log.push('works');");
    await manager.loadAllEnabled();
    expect([log, manager.getCommands(), manager.getPlugin("broken")!.error]).toEqual([["works"], [], undefined]);
  });
});

describe("what plugins are told", () => {
  it("names a note as api.vault does", async () => {
    plugin("/A", "ears", `
      exports.onLoad = (api) => {
        api.events.on("file-open", (path) => log.push("open " + path + " " + api.app.currentFile));
        api.events.on("file-save", (path) => log.push("save " + path));
        api.events.on("editor-change", () => log.push("change " + api.editor.getContent()));
      };`);
    const { host } = makeHost();
    await host.openVault("/A");
    for (const path of ["/A/Folder/note.md", "/elsewhere/loose.md", null]) {
      editor.currentFile = path;
      host.fileEvent("file-open", path);
    }
    host.fileEvent("file-save", "/A/Folder/note.md");
    host.manager!.emit("editor-change");
    expect(log).toEqual([
      "open Folder/note.md Folder/note.md",
      "open /elsewhere/loose.md /elsewhere/loose.md",
      "open null null",
      "save Folder/note.md",
      "change text of the open note",
    ]);
    expect(new PluginManager("C:\\Notes", () => null).pluginPath("C:\\Notes\\Folder\\note.md")).toBe("Folder/note.md");
  });

  it("shows its notices", async () => {
    plugin("/A", "herald", "exports.onLoad = (api) => { api.ui.showNotice('hello'); api.ui.showNotice('bye', 5000); };");
    const { host, notices } = makeHost();
    await host.openVault("/A");
    expect(notices).toEqual([["hello", undefined], ["bye", 5000]]);
  });
});

describe("the version of the app", () => {
  const needs = (vault: string, id: string, minAppVersion: unknown) =>
    files.set(`${vault}/.noteriv/plugins/${id}/manifest.json`, JSON.stringify({ id, name: `The ${id}`, version: "1", main: "main.js", minAppVersion }));

  it("is told to plugins as it is", async () => {
    plugin("/A", "asks", "exports.onLoad = (api) => log.push(api.app.version);");
    const { host } = makeHost();
    await host.openVault("/A");
    expect(log).toEqual([packageInfo.version]);
  });

  it("keeps a plugin that needs a later one from starting, and says why", async () => {
    plugin("/A", "later", "exports.onLoad = () => log.push('later');");
    plugin("/A", "fine", "exports.onLoad = () => log.push('fine');");
    needs("/A", "later", "99.1");
    needs("/A", "fine", "1.0.0");
    const { host } = makeHost();
    await host.openVault("/A");
    expect(log).toEqual(["fine"]);
    const refused = host.manager!.getPlugins().find((p) => p.manifest.id === "later")!;
    expect(refused).toMatchObject({ loaded: false, manifest: { name: "The later" } });
    expect(refused.error).toBe(`Needs Noteriv 99.1 or later. This is ${packageInfo.version}.`);
  });

  it("is compared number by number", () => {
    expect(needsLaterApp("4.10", "4.9.3")).toBe(true);
    expect(needsLaterApp("4.8.0", "4.8.0")).toBe(false);
    expect(needsLaterApp("4.8", "4.8.0")).toBe(false);
    expect(needsLaterApp("v5", "4.8.0")).toBe(true);
    expect(needsLaterApp("4.7.9", "4.8.0")).toBe(false);
    for (const odd of [undefined, null, 5, "", "soon"]) expect(needsLaterApp(odd, "4.8.0")).toBe(false);
  });
});

describe("api.editor", () => {
  it("puts text in the note by either name", async () => {
    plugin("/A", "types", "exports.onLoad = (api) => { api.editor.insertAtCursor('a'); api.editor.insertText('b'); };");
    const { host } = makeHost();
    const typed: string[] = [];
    editor.insertAtCursor = (text) => { typed.push(text); };
    await host.openVault("/A");
    expect(typed).toEqual(["a", "b"]);
  });
});

describe("plugin translations", () => {
  afterEach(() => setLanguage("en"));

  const manager = () => new PluginManager("/v", () => null);
  const entry = `
    const log = globalThis.__log;
    exports.onLoad = (api) => {
      const refresh = () => {
        const name = api.i18n.t("Greet {who}", { who: "Ada" });
        api.ui.addCommand({ id: "greet", name, callback() {} });
        log.push(api.i18n.language + "/" + name + "/" + api.i18n.t("Settings"));
      };
      refresh();
      api.events.on("language-change", refresh);
    };
  `;

  it("copies requested locale files, isolates plugins and updates running commands", async () => {
    const m = manager();
    for (const id of ["first", "second"]) {
      files.set("/src/" + id + "/manifest.json", JSON.stringify({
        id, name: id, main: "main.js", locales: ["fr", "fr", "de", "zz"],
      }));
      files.set("/src/" + id + "/main.js", entry);
      files.set("/src/" + id + "/locales/fr.json", JSON.stringify({
        "Greet {who}": id === "first" ? "Bonjour {who}" : "Salut {who}",
      }));
      files.set("/src/" + id + "/locales/de.json", "{invalid");
      files.set("/src/" + id + "/locales/zz.json", "{}");
      await m.installPlugin("/src/" + id);
      expect(files.has("/v/.noteriv/plugins/" + id + "/locales/zz.json")).toBe(false);
      await m.loadPlugin(id);
    }
    expect(log).toEqual(["en/Greet Ada/Settings", "en/Greet Ada/Settings"]);
    setLanguage("fr");
    expect(log.slice(-2)).toEqual(["fr/Bonjour Ada/Paramètres", "fr/Salut Ada/Paramètres"]);
    expect(m.getCommands().map((c) => c.name)).toEqual(["Bonjour Ada", "Salut Ada"]);
    await m.unloadPlugin("first");
    setLanguage("de");
    expect(log.slice(4)).toEqual(["de/Greet Ada/Einstellungen"]);
    await m.close();
    setLanguage("fr");
    expect(log).toHaveLength(5);
  });

  it("gets the translations of a plugin from the Community list", async () => {
    const online: Record<string, string> = {
      "plugins/greet/manifest.json": JSON.stringify({ id: "greet", name: "Greet", main: "main.js", locales: ["fr", "de", "../x"] }),
      "plugins/greet/main.js": entry,
      "plugins/greet/locales/fr.json": '{"Greet {who}": "Bonjour {who}"}',
    };
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      const path = url.split("/NoterivPlugins/master/")[1];
      asked.push(path);
      return { ok: path in online, text: async () => online[path] };
    });
    const entryInList = { id: "greet", name: "Greet", description: "", author: "", version: "1.0.0", dir: "plugins/greet" };
    const root = "/v/.noteriv/plugins/greet";
    // German from an older version of the plugin, which the new one no longer has.
    files.set(root + "/locales/de.json", '{"Greet {who}": "Hallo {who}"}');
    expect(await installCommunityPlugin("/v", entryInList)).toBe(true);
    expect(asked.sort()).toEqual(["locales/de.json", "locales/fr.json", "main.js", "manifest.json"].map((f) => "plugins/greet/" + f));
    const m = manager();
    setLanguage("fr");
    await m.loadPlugin("greet");
    expect(log).toEqual(["fr/Bonjour Ada/Paramètres"]);
    setLanguage("de");
    expect(log.at(-1)).toBe("de/Greet Ada/Einstellungen");
    await m.close();
  });

  it("loads old plugins without a catalog and falls back on missing or malformed files", async () => {
    const m = manager();
    const root = "/v/.noteriv/plugins/legacy";
    plugin("/v", "legacy", "");
    files.set(root + "/main.js", entry);
    setLanguage("fr");
    await m.loadPlugin("legacy");
    expect(log).toEqual(["fr/Greet Ada/Paramètres"]);
    files.set(root + "/manifest.json", JSON.stringify({ id: "legacy", name: "Old", main: "main.js", locales: ["fr"] }));
    for (const bad of [undefined, "null", "[1]", "false", "oops", '{"Greet {who}": 99}']) {
      if (bad === undefined) files.delete(root + "/locales/fr.json");
      else files.set(root + "/locales/fr.json", bad);
      await m.loadPlugin("legacy");
      expect(log.at(-1)).toBe("fr/Greet Ada/Paramètres");
    }
    expect(log).toHaveLength(7);
    await m.close();
  });

  it("does not activate a plugin stopped while its catalog was being read", async () => {
    const m = manager();
    const root = "/v/.noteriv/plugins/slow";
    files.set(root + "/manifest.json", JSON.stringify({ id: "slow", name: "Slow", main: "main.js", locales: ["fr"] }));
    files.set(root + "/main.js", entry);
    const pending = gate();
    held.set("/locales/fr.json", pending.promise);
    const reads = vi.spyOn(window.electronAPI, "readFile");
    const loading = m.loadPlugin("slow");
    await vi.waitFor(() => expect(reads).toHaveBeenCalledWith(root + "/locales/fr.json"));
    await m.unloadPlugin("slow");
    pending.open();
    await loading;
    expect(log).toEqual([]);
    await m.close();
  });
});
