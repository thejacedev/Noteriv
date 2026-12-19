import { vaultSyncFrom, type StoredSettings } from "./vault-sync-settings";

export interface SelfHostStatus {
  busy: boolean;
  revision?: number;
  error?: string;
  summary?: string;
  lastSync?: Date;
}

export function selfHostSummary(result: Awaited<ReturnType<ElectronAPI["syncProviderSync"]>>): string {
  const parts = [`Revision ${result.revision}`];
  if (result.pushed) parts.push(`${result.pushed} uploaded`);
  if (result.pulled) parts.push(`${result.pulled} downloaded`);
  if (result.deleted) parts.push(`${result.deleted} deleted`);
  if (result.conflicts) parts.push(result.conflicts === 1 ? "1 conflict copy" : `${result.conflicts} conflict copies`);
  if (parts.length === 1) parts.push("Up to date");
  return parts.join(" · ");
}

// The active vault has its own timer, save hooks and unsaved editor state.
// Background runs never borrow the active vault's provider or credentials.
export function backgroundSelfHostVaults(vaults: Vault[], activeId: string, stored: StoredSettings): Vault[] {
  return vaults.filter(v => v.id !== activeId && !v.gitRemote && vaultSyncFrom(stored, v.id).extraSyncProvider === "selfhost");
}

export function selfHostError(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : "SelfHost sync failed.";
}
