"use client";

import { useState, useEffect, useRef } from "react";
import { useTranslation } from "@/lib/use-translation";
import { noteIcon } from "@/lib/note-icon";
import { confirmDialog } from "./ConfirmDialog";

interface VaultSwitcherProps {
  vaults: Vault[];
  activeVault: Vault | null;
  onSwitch: (id: string) => void;
  onCreateNew: () => void;
  onDelete: (id: string) => void;
  onManageGit: (vault: Vault) => void;
  /** Asks for the vault's icon, at a point on screen (issue 184). */
  onChangeIcon?: (vault: Vault, at: { x: number; y: number }) => void;
}

export default function VaultSwitcher({
  vaults,
  activeVault,
  onSwitch,
  onCreateNew,
  onDelete,
  onManageGit,
  onChangeIcon,
}: VaultSwitcherProps) {
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const displayName = activeVault?.name || t("No Vault");
  const activeIcon = noteIcon(activeVault?.icon);
  // With an icon on one vault, the names of the others are in line with its name.
  const anyIcon = vaults.some((vault) => noteIcon(vault.icon));

  return (
    <div style={{ position: "relative" }} ref={dropdownRef}>
      <button onClick={() => setOpen(!open)} className="vault-trigger">
        {activeIcon && <span className="vault-icon" aria-hidden="true">{activeIcon}</span>}
        <span className="vault-name">{displayName}</span>
        <svg
          width="10" height="10" viewBox="0 0 10 10"
          className={`vault-chevron${open ? " vault-chevron-open" : ""}`}
        >
          <path d="M2.5 4l2.5 2.5L7.5 4" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div className="vault-dropdown">
          <div className="vault-dropdown-header">{t("Vaults")}</div>

          <div className="vault-list">
            {vaults.map((vault) => {
              const isActive = vault.id === activeVault?.id;
              return (
                <div
                  key={vault.id}
                  className={`vault-item${isActive ? " vault-item-active" : ""}`}
                  onClick={() => { onSwitch(vault.id); setOpen(false); }}
                >
                  {anyIcon && <span className="vault-icon" aria-hidden="true">{noteIcon(vault.icon)}</span>}
                  <div className="vault-item-info">
                    <span className="vault-item-name">{vault.name}</span>
                    <span className="vault-item-path">{vault.path}</span>
                  </div>

                  <div className="vault-item-actions">
                    {onChangeIcon && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const box = e.currentTarget.getBoundingClientRect();
                          setOpen(false);
                          onChangeIcon(vault, { x: box.left, y: box.bottom + 4 });
                        }}
                        className="vault-action-btn"
                        title={t("Change icon")}
                        aria-label={t("Change the icon of {name}", { name: vault.name })}
                      >
                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                          <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.3" />
                          <path d="M5.4 9.6a3.2 3.2 0 005.2 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                          <circle cx="5.9" cy="6.4" r="0.9" fill="currentColor" />
                          <circle cx="10.1" cy="6.4" r="0.9" fill="currentColor" />
                        </svg>
                      </button>
                    )}
                    {vault.gitRemote && (
                      <button
                        onClick={(e) => { e.stopPropagation(); onManageGit(vault); }}
                        className="vault-action-btn"
                        title={t("Git settings")}
                      >
                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                          <circle cx="5" cy="5" r="2" stroke="currentColor" strokeWidth="1.3" />
                          <circle cx="11" cy="11" r="2" stroke="currentColor" strokeWidth="1.3" />
                          <path d="M5 7v2a2 2 0 002 2h2" stroke="currentColor" strokeWidth="1.3" />
                        </svg>
                      </button>
                    )}
                    {vaults.length > 1 && (
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          const confirmed = await confirmDialog({
                            title: t('Remove vault "{name}"?', { name: vault.name }),
                            message: t("It will be removed from Noteriv. The files on disk are not deleted."),
                            confirmLabel: t("Remove"),
                            danger: true,
                          });
                          if (confirmed) onDelete(vault.id);
                        }}
                        className="vault-action-btn vault-delete"
                        title={t("Remove vault")}
                      >
                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="vault-dropdown-footer">
            <button onClick={() => { onCreateNew(); setOpen(false); }} className="vault-create-btn">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
              {t("New vault")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
