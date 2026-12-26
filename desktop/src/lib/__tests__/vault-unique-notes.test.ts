import { describe, expect, it } from "vitest";
import { mergeSettings, type AppSettings } from "../settings";
import { settingsToStore } from "../vault-sync-settings";
import { vaultUniqueNotesFrom, type VaultUniqueNotes } from "../vault-unique-notes";

// A settings file from 4.7.0: one folder and one template, for every vault.
const before = { uniqueNoteFolder: "Zettel", uniqueNoteTemplate: "Templates/Zettel", uniqueNoteFormat: "YYYY", fontSize: 15 };
const shared = { uniqueNoteFolder: "Zettel", uniqueNoteTemplate: "Templates/Zettel" };
type File = Record<string, unknown>;

/** What Settings does: change something in a vault and save it. */
const change = (file: File, vault: string | null, to: Partial<AppSettings>, noVaultOpen = false): File => {
  const shown = { ...mergeSettings(file as Partial<AppSettings>), ...vaultUniqueNotesFrom(file, vault), ...to };
  return settingsToStore(file, shown, vault, noVaultOpen);
};

describe("a vault's folder and template for unique notes (issue 160)", () => {
  it("are the ones every vault had, until the vault has its own", () => {
    expect(vaultUniqueNotesFrom(before, "work")).toEqual(shared);
    expect(vaultUniqueNotesFrom(before, null)).toEqual(shared);
    expect(vaultUniqueNotesFrom({}, "work")).toEqual({ uniqueNoteFolder: "", uniqueNoteTemplate: "" });
  });

  it("change in one vault and stay as they are in the others", () => {
    let file: File = before;
    file = change(file, "work", { uniqueNoteFolder: "Ideas" });
    expect(vaultUniqueNotesFrom(file, "work")).toEqual({ uniqueNoteFolder: "Ideas", uniqueNoteTemplate: "Templates/Zettel" });
    expect(vaultUniqueNotesFrom(file, "home")).toEqual(shared);
    file = change(file, "home", { uniqueNoteTemplate: "T/Home", uniqueNoteFolder: "Inbox" });
    expect(vaultUniqueNotesFrom(file, "work")).toEqual({ uniqueNoteFolder: "Ideas", uniqueNoteTemplate: "Templates/Zettel" });
    expect(vaultUniqueNotesFrom(file, "home")).toEqual({ uniqueNoteFolder: "Inbox", uniqueNoteTemplate: "T/Home" });
    // A vault that was never touched has what it had, whatever was saved elsewhere.
    expect(vaultUniqueNotesFrom(file, "third")).toEqual(shared);
    expect(file).toMatchObject(shared);
  });

  it("can be emptied in one vault", () => {
    const file = change(before, "work", { uniqueNoteFolder: "", uniqueNoteTemplate: "" });
    expect(vaultUniqueNotesFrom(file, "work")).toEqual({ uniqueNoteFolder: "", uniqueNoteTemplate: "" });
    expect(vaultUniqueNotesFrom(file, "home")).toEqual(shared);
  });

  it("do not follow along with another setting that is changed", () => {
    let file: File = change(before, "work", { uniqueNoteFolder: "Ideas" });
    file = change(file, "work", { fontSize: 18, uniqueNoteFormat: "YYYYMMDD" });
    expect(file).toMatchObject({ ...shared, fontSize: 18, uniqueNoteFormat: "YYYYMMDD" });
    expect(vaultUniqueNotesFrom(file, "work").uniqueNoteFolder).toBe("Ideas");
  });

  it("are not written while the open vault's have not been read", () => {
    const file = settingsToStore(before, { ...mergeSettings(before), uniqueNoteFolder: "Ideas" }, null);
    expect(file).toMatchObject(shared);
    expect(file.vaultUniqueNotes).toBeUndefined();
  });

  it("are for every vault without its own when no vault is open", () => {
    const file = change(before, null, { uniqueNoteFolder: "Everywhere" }, true);
    expect(vaultUniqueNotesFrom(file, "work").uniqueNoteFolder).toBe("Everywhere");
  });

  it("fall back to the shared ones where an entry is damaged", () => {
    const odd = (entry: unknown): VaultUniqueNotes => vaultUniqueNotesFrom({ ...before, vaultUniqueNotes: entry }, "work");
    expect(odd("x")).toEqual(shared);
    expect(odd({ work: 3 })).toEqual(shared);
    expect(odd({ work: { uniqueNoteFolder: 1, uniqueNoteTemplate: "T" } })).toEqual({ uniqueNoteFolder: "Zettel", uniqueNoteTemplate: "T" });
  });
});
