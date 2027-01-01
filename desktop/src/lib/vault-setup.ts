/**
 * The last step of the setup: making the vault, and for Git sync cloning,
 * or starting a repository and pushing it.
 *
 * Up to 3.4.0 the setup built a clone's folder as `~/Noteriv/<name>` (the
 * page cannot see the home folder, so the `~` stayed) and handed that text
 * to git. The vault itself was saved with the home folder filled in, so it
 * pointed at an empty folder, while git, which knows no `~`, cloned into
 * `~/Noteriv/<name>` under the folder the app was started from: on Windows
 * the folder it is installed in. Every step after the vault is made now uses
 * the path the vault was saved with.
 */

import { childPath } from "./file-path";

/** What the setup asked for. */
export interface VaultSetupPlan {
  kind: "new" | "existing" | "clone";
  /** The vault's name, as typed. */
  name: string;
  /** An optional emoji for a new vault, separate from the folder name. */
  icon?: string | null;
  /** The folder the person picked, or "" for the default place. */
  chosenFolder: string;
  /** The user's home folder, or null when the system does not say. */
  homeFolder: string | null;
  /** The repository to clone or push to, when Git sync is on. */
  gitRemote?: string;
  /** The token to save for the vault, when Git sync is on. */
  token?: string;
  enableGit: boolean;
  autoSync: boolean;
}

/** The calls this step makes, so that a test can stand in for the app. */
export type VaultSetupApi = Pick<
  ElectronAPI,
  "createVault" | "updateVault" | "deleteVault" | "keepVaultName" | "authSaveToken" | "authRemoveToken" | "gitClone" | "gitInit" | "gitSetRemote" | "gitSync"
>;

/** The name of a new vault's folder: letters, digits, `-`, `_`, spaces as `-`. */
export function vaultFolderName(name: string): string {
  return name.replace(/[^a-zA-Z0-9-_ ]/g, "").trim().replace(/\s+/g, "-") || "Notes";
}

/**
 * Where a new or cloned vault goes: inside the picked folder, or in
 * `Noteriv` in the home folder. Null when no folder was picked and the home
 * folder is not known.
 */
export function newVaultFolder(chosenFolder: string, homeFolder: string | null, name: string): string | null {
  const base = chosenFolder || (homeFolder ? childPath(homeFolder, "Noteriv") : null);
  return base ? childPath(base, vaultFolderName(name)) : null;
}

/**
 * Leaves the vault's name in its folder, so that opening the folder again
 * does not ask for it. After a clone, not before: git clones only into an
 * empty folder. A folder that cannot be written to is still a vault.
 */
async function keepName(api: VaultSetupApi, vault: Vault): Promise<void> {
  await api.keepVaultName(vault.id).catch(() => {});
}

/** The name a folder is given when it becomes a vault and has none of its own. */
export function nameFromFolder(folder: string): string {
  return folder.split(/[\\/]/).filter(Boolean).pop() || "Vault";
}

/** Makes the vault the plan describes and returns it. */
export async function setUpVault(api: VaultSetupApi, plan: VaultSetupPlan): Promise<Vault> {
  const token = plan.token?.trim() || "";
  let folder = plan.chosenFolder;
  if (plan.kind !== "existing") {
    const inside = newVaultFolder(plan.chosenFolder, plan.homeFolder, plan.name);
    if (!inside) throw new Error("Choose a folder for the vault.");
    folder = inside;
  }

  if (plan.kind === "clone" && plan.gitRemote) {
    const vault = await api.createVault({ name: plan.name, vaultPath: folder, gitRemote: plan.gitRemote, autoSync: plan.autoSync });
    try {
      await api.authSaveToken(vault.id, token);
      await api.gitClone(plan.gitRemote, vault.path, vault.id);
    } catch (err) {
      // A vault whose clone failed is an empty folder that cannot sync.
      // Leave nothing of it behind, so that trying again makes one vault.
      await api.authRemoveToken(vault.id).catch(() => false);
      await api.deleteVault(vault.id).catch(() => false);
      throw err;
    }
    await keepName(api, vault);
    return vault;
  }

  const gitRemote = plan.enableGit ? plan.gitRemote : undefined;
  let vault = await api.createVault({ name: plan.name, vaultPath: folder, gitRemote, autoSync: plan.enableGit ? plan.autoSync : false });
  await keepName(api, vault);
  if (plan.kind === "new" && plan.icon) {
    // The vault already exists. A failed icon write must not restart setup.
    vault = await api.updateVault(vault.id, { icon: plan.icon }).catch(() => null) ?? vault;
  }
  if (plan.enableGit && token) await api.authSaveToken(vault.id, token);
  if (plan.enableGit) {
    await api.gitInit(vault.path);
    if (gitRemote) {
      await api.gitSetRemote(vault.path, gitRemote);
      // The first push may fail (no network, a token without write access);
      // the vault is there and the next sync tries again.
      try { await api.gitSync(vault.path, "Initial commit from Noteriv", vault.id); } catch { /* ok */ }
    }
  }
  return vault;
}
