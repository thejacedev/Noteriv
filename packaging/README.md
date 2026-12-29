# Packaging

Where each install channel lives and how it follows a new release.

| Channel | Lives in | On a new release |
|---|---|---|
| Scoop (Windows) | [thejacedev/scoop-bucket](https://github.com/thejacedev/scoop-bucket) | Updates itself: pinged by `release.yml`, with a daily check as fallback. Installs the new version before committing it. |
| Homebrew (macOS) | [thejacedev/homebrew-tap](https://github.com/thejacedev/homebrew-tap) | Same as Scoop. |
| Flatpak | thejacedev/flatpak (self-hosted repo) | Rebuilt when `release.yml` pings it. |
| COPR (Fedora) | `copr/noteriv.spec` | Manual: bump `Version`, rebuild the SRPM (`rpmbuild -bs --undefine dist`), upload it to the `jacedev/noteriv` project. |
| AUR (Arch) | `aur/` | Run `./bump.sh`. The AUR packages `noteriv` and `noteriv-bin` belong to another maintainer (KRISH_SK), so these files are offered to them, not pushed. |
| winget (Windows) | `winget/` | Run `./bump.sh`, then open a PR to microsoft/winget-pkgs with the new version folder. |

`./bump.sh [version]` rewrites the AUR and winget files from a published release's assets and checksums. Run it after the release workflow finishes.

## RPM signing key

`release.yml` signs the release `.rpm` with `rpmsign` and checks it against `RPM-GPG-KEY-noteriv` in this folder, the public key users import with `rpm --import`. The private key and its passphrase are the repository secrets `RPM_SIGNING_KEY` (ASCII-armored) and `RPM_SIGNING_KEY_PASSPHRASE`. A tag build fails if the key is missing or does not match this file.

Fingerprint: `C62C 1F44 8323 F48C 2EDA A27C 1EB3 C30D 4B37 42AF` (RSA 4096, no expiry).

## In-app updates

An installed copy reads `latest.json` from the newest release, downloads the file named there for its kind of install, and installs it only if the signature in `latest.json` matches the public key the app was built with (`plugins.updater.pubkey` in `desktop/src-tauri/tauri.conf.json`).

- `release.yml` builds with `desktop/src-tauri/tauri.release.conf.json`, which makes the signatures. The private key and its password are the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- The build only warns when that key is not the one the public key belongs to. The `updater` job is what stops such a release: it runs `updater-manifest.py`, which checks every signature against the public key and writes `latest.json`. It also runs on a manual run of the workflow, which publishes nothing.
- The public key must never change. Every installed copy carries it and would refuse all later updates.
- `latest.json` names the AppImage, the macOS `.app.tar.gz`, the two Windows installers and the `.msi` for Windows on ARM. The `.deb` and `.rpm` are left out on purpose: the AUR and COPR packages are made from the `.deb`, so a copy that was built as a `.deb` may be on a system without `dpkg`, and installing a package needs the administrator password. Those copies show the new version and open the download page.

## AppImage managers

Programs that manage AppImages (AppImageUpdate, AppManager, Gear Lever) do not read `latest.json`. They read the update information inside the AppImage, a line that says where a newer one is found, then fetch the `.zsync` file it names and download only the blocks that changed.

- `release.yml` sets `LDAI_UPDATE_INFORMATION` and `LDAI_VERSION` for the Linux build. The tool Tauri runs to pack the AppImage then writes the line (`gh-releases-zsync|thejacedev|Noteriv|latest|Noteriv_*_amd64.AppImage.zsync`) into the file and `X-AppImage-Version` into its desktop entry. This happens before Tauri signs the AppImage, so the signature in `latest.json` covers it.
- The `.zsync` file is made after the build with `zsyncmake` and published beside the AppImage. It only reads the AppImage.
- Tauri fetches the newest copy of the AppImage tools on every build. `appimage-update-info.py` is what says they still listen to the two settings: it fails the Linux job when the line is missing or different, when the `.zsync` file does not describe the AppImage beside it, when the AppImage has another name, or when the desktop entry at its top is not ours plus the version line.
- That entry is `desktop/src-tauri/linux/noteriv-appimage.desktop`, which `tauri.linux.conf.json` puts in place of the one Tauri writes. A manager installs it as the AppImage's only entry, so it is the one that puts Noteriv in a file manager's **Open with** menu for Markdown files and folders (#130, #131). The `.deb` and `.rpm` do that with a second entry, `zz-noteriv-open-with.desktop`, whose name keeps Noteriv from becoming the default. In the AppImage a second one is no use: the packing tool may take either as the entry at the top.
- The icon a manager shows is `.DirIcon` at the top of the AppImage, a link that the packing tool points at one of the icons under `usr/share/icons`. Which one it takes has changed between two builds of the same commit: the 3.2.0 release got the 32 × 32 icon and looked blurry (#64), its rehearsal the 128 × 128 one. `desktop/src-tauri/tauri.linux.conf.json` gives Linux builds only the 128 × 128 and 256 × 256 icons, so the `.deb` and `.rpm` have no 32 × 32 icon either, and `appimage-update-info.py` fails the job when `.DirIcon` leads to a picture smaller than 128 × 128.
- The line says `latest`, the release GitHub marks as latest. A release that is published without a `.zsync` file leaves managers with nothing to update from until the next one.
- Of the `X-AppImage-*` keys only `X-AppImage-Version` is written.
