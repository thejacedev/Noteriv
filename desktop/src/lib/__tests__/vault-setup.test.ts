import { describe, expect, it } from "vitest";
import { nameFromFolder, newVaultFolder, setUpVault, vaultFolderName, type VaultSetupApi, type VaultSetupPlan } from "../vault-setup";

/** Stands in for the app: records every call, and saves a vault the way the app does. */
function fakeApi(options: { savedAs?: (asked: string) => string; cloneFails?: boolean } = {}) {
  const calls: string[] = [];
  const savedAs = options.savedAs ?? ((asked: string) => asked);
  let vault: Vault;
  const api: VaultSetupApi = {
    createVault: async (data) => {
      calls.push(`createVault ${data.vaultPath}`);
      vault = { id: "v1", name: data.name, path: savedAs(data.vaultPath), gitRemote: data.gitRemote ?? null, gitBranch: "main", autoSync: !!data.autoSync, lastOpened: 0 };
      return vault;
    },
    updateVault: async (id, updates) => {
      calls.push(`updateVault ${id} ${updates.icon}`);
      return { ...vault, ...updates };
    },
    deleteVault: async (id) => { calls.push(`deleteVault ${id}`); return true; },
    keepVaultName: async (id) => { calls.push(`keepVaultName ${id}`); },
    authSaveToken: async (id) => { calls.push(`authSaveToken ${id}`); return true; },
    authRemoveToken: async (id) => { calls.push(`authRemoveToken ${id}`); return true; },
    gitClone: async (url, dir) => {
      calls.push(`gitClone ${url} ${dir}`);
      if (options.cloneFails) throw "fatal: repository not found";
      return true;
    },
    gitInit: async (dir) => { calls.push(`gitInit ${dir}`); return true; },
    gitSetRemote: async (dir, url) => { calls.push(`gitSetRemote ${dir} ${url}`); return true; },
    gitSync: async (dir) => { calls.push(`gitSync ${dir}`); return true; },
  };
  return { api, calls };
}

const plan = (over: Partial<VaultSetupPlan>): VaultSetupPlan => ({
  kind: "new",
  name: "Main",
  chosenFolder: "",
  homeFolder: "/home/me",
  enableGit: false,
  autoSync: true,
  ...over,
});

describe("where a new vault goes", () => {
  it("is Noteriv in the home folder, written the system's way", () => {
    expect(newVaultFolder("", "/home/me", "Main")).toBe("/home/me/Noteriv/Main");
    expect(newVaultFolder("", "C:\\Users\\me", "Main")).toBe("C:\\Users\\me\\Noteriv\\Main");
  });

  it("is inside the folder that was picked", () => {
    expect(newVaultFolder("D:\\Notes", "C:\\Users\\me", "My notes")).toBe("D:\\Notes\\My-notes");
  });

  it("is never a path with a ~ or relative to where the app runs", () => {
    expect(newVaultFolder("", null, "Main")).toBeNull();
  });

  it("has a name even when the vault's name has no plain letters", () => {
    expect(vaultFolderName("日記")).toBe("Notes");
    expect(vaultFolderName("  My  Notes ")).toBe("My-Notes");
  });
});

describe("setting up a vault", () => {
  it("sets a new vault's icon without adding it to the name or folder", async () => {
    const { api, calls } = fakeApi();
    const vault = await setUpVault(api, plan({ icon: "🌱", enableGit: true }));
    expect(calls).toEqual([
      "createVault /home/me/Noteriv/Main",
      "keepVaultName v1",
      "updateVault v1 🌱",
      "gitInit /home/me/Noteriv/Main",
    ]);
    expect(vault).toMatchObject({ name: "Main", path: "/home/me/Noteriv/Main", icon: "🌱" });
  });

  it("keeps the new vault if its icon could not be saved", async () => {
    const { api, calls } = fakeApi();
    api.updateVault = async () => { calls.push("icon failed"); throw new Error("read-only"); };
    const vault = await setUpVault(api, plan({ icon: "🌱" }));
    expect(vault.id).toBe("v1");
    expect(calls).toEqual(["createVault /home/me/Noteriv/Main", "keepVaultName v1", "icon failed"]);
  });

  it("does not apply a new vault's icon when opening an existing folder", async () => {
    const { api, calls } = fakeApi();
    await setUpVault(api, plan({ kind: "existing", chosenFolder: "/home/me/Notes", icon: "🌱" }));
    expect(calls).toEqual(["createVault /home/me/Notes", "keepVaultName v1"]);
  });

  it("clones into the folder the vault was saved with", async () => {
    // The app may write the path otherwise than it was asked (it fills in a
    // ~ when there is one); git has to get what was saved.
    const { api, calls } = fakeApi({ savedAs: (asked) => asked.replace("/home/me", "/home/me/saved") });
    const vault = await setUpVault(api, plan({ kind: "clone", gitRemote: "https://github.com/me/notes.git", token: "tok", enableGit: true }));
    expect(vault.path).toBe("/home/me/saved/Noteriv/Main");
    expect(calls).toEqual([
      "createVault /home/me/Noteriv/Main",
      "authSaveToken v1",
      "gitClone https://github.com/me/notes.git /home/me/saved/Noteriv/Main",
      // Not before: git clones only into an empty folder.
      "keepVaultName v1",
    ]);
  });

  it("starts the repository in the folder the vault was saved with", async () => {
    const { api, calls } = fakeApi({ savedAs: (asked) => `${asked}-saved` });
    await setUpVault(api, plan({ kind: "new", gitRemote: "https://github.com/me/notes.git", token: "tok", enableGit: true }));
    expect(calls).toEqual([
      "createVault /home/me/Noteriv/Main",
      "keepVaultName v1",
      "authSaveToken v1",
      "gitInit /home/me/Noteriv/Main-saved",
      "gitSetRemote /home/me/Noteriv/Main-saved https://github.com/me/notes.git",
      "gitSync /home/me/Noteriv/Main-saved",
    ]);
  });

  it("leaves no vault behind when the clone fails", async () => {
    const { api, calls } = fakeApi({ cloneFails: true });
    await expect(setUpVault(api, plan({ kind: "clone", gitRemote: "https://github.com/me/notes.git", token: "tok", enableGit: true }))).rejects.toBe("fatal: repository not found");
    expect(calls.slice(-2)).toEqual(["authRemoveToken v1", "deleteVault v1"]);
  });

  it("opens an existing folder where it is", async () => {
    const { api, calls } = fakeApi();
    await setUpVault(api, plan({ kind: "existing", chosenFolder: "/home/me/Old notes" }));
    expect(calls).toEqual(["createVault /home/me/Old notes", "keepVaultName v1"]);
  });

  it("is done even when the name cannot be written into the folder", async () => {
    const { api } = fakeApi();
    api.keepVaultName = async () => { throw new Error("read-only"); };
    await expect(setUpVault(api, plan({ kind: "existing", chosenFolder: "/media/disc" }))).resolves.toMatchObject({ id: "v1" });
  });

  it("offers the folder's own name for one that was no vault yet", () => {
    expect(nameFromFolder("/home/me/Old notes/")).toBe("Old notes");
    expect(nameFromFolder("D:\\Notes\\Work")).toBe("Work");
    expect(nameFromFolder("/")).toBe("Vault");
  });

  it("asks for a folder when the home folder is not known", async () => {
    const { api, calls } = fakeApi();
    await expect(setUpVault(api, plan({ homeFolder: null }))).rejects.toThrow("Choose a folder");
    expect(calls).toEqual([]);
  });
});
