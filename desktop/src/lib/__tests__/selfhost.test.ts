import { describe, expect, it } from "vitest";
import { backgroundSelfHostVaults, selfHostError, selfHostSummary } from "../selfhost";
import { DEFAULT_SETTINGS } from "../settings";
import { autoSyncApplies, providerConfig } from "../sync-providers";
import { settingsToStore, vaultSyncFrom } from "../vault-sync-settings";

const vault = (id: string, gitRemote: string | null = null): Vault => ({
  id, name: id, path: `/notes/${id}`, gitRemote,
  gitBranch: "main", autoSync: true, lastOpened: 0,
});
const linked = { ...DEFAULT_SETTINGS, extraSyncProvider: "selfhost" as const };

describe("SelfHost in desktop sync settings", () => {
  it("stores a provider per vault without persisting secrets or sending them on sync", () => {
    const form = { ...linked, token: "nd1_sensitive", key: "nv1_sensitive" };
    const settings = settingsToStore({}, form, "notes");
    expect(JSON.stringify(settings)).not.toContain("sensitive");
    const saved = vaultSyncFrom(settings, "notes");
    expect(saved.extraSyncProvider).toBe("selfhost");
    expect(vaultSyncFrom(settings, "other").extraSyncProvider).toBe("none");
    expect(providerConfig(saved)).toBeNull();
    expect(providerConfig(saved, "notes")).toEqual({ vaultId: "notes" });
    expect(autoSyncApplies(null, saved.extraSyncProvider)).toBe(true);
  });

  it("only schedules inactive linked vaults with no Git remote", () => {
    const vaults = [vault("open"), vault("home"), vault("git", "https://git.example"), vault("work"), vault("offline"), vault("dav")];
    const stored = {
      extraSyncProvider: "selfhost",
      vaultSync: { open: linked, home: linked, git: linked, work: linked, dav: { extraSyncProvider: "webdav" } },
    };
    expect(backgroundSelfHostVaults(vaults, "open", stored).map(v => v.id)).toEqual(["home", "work"]);
    const disconnected = settingsToStore(stored, DEFAULT_SETTINGS, "home");
    expect(backgroundSelfHostVaults(vaults, "work", disconnected).map(v => v.id)).toEqual(["open"]);
  });

  it("shows changes, conflicts and bridge errors with the right revision", () => {
    const result = { revision: 9, pushed: 0, pulled: 0, deleted: 0, conflicts: 0, conflictCopies: [], error: null };
    expect(selfHostSummary(result)).toEqual("Revision 9 · Up to date");
    expect(selfHostSummary({ ...result, pushed: 1, pulled: 2, deleted: 3, conflicts: 1 }))
      .toEqual("Revision 9 · 1 uploaded · 2 downloaded · 3 deleted · 1 conflict copy");
    expect(selfHostError("Offline")).toBe("Offline");
    expect(selfHostError(new Error("Locked"))).toBe("Locked");
  });
});
