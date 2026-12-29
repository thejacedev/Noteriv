---
title: Installation
order: 2
---

# Installation

Noteriv is available for Linux, Windows, and macOS, plus a mobile app for Android and iOS. Desktop packages are published as GitHub releases, and Linux users can also install from a Flatpak repository that keeps the app up to date.

## Download

Go to the [latest GitHub release](https://github.com/thejacedev/Noteriv/releases/latest) and download the package for your operating system. Each release includes packages for all supported platforms.

| Platform | Formats |
|---|---|
| Linux | Flatpak, `.rpm`, `.deb`, AppImage |
| Windows | `.exe` installer, `.msi`, portable `.zip`; `.msi` for ARM |
| macOS | `.dmg` (universal: Apple silicon and Intel) |
| Android | [Google Play](https://play.google.com/store/apps/details?id=com.ironstacksoftware.noteriv), sideloadable `.apk` |
| iOS | [App Store](https://apps.apple.com/app/id6761115699) |

## Linux

Use Flatpak for automatic updates, or pick the release package that matches your distribution.

### Flatpak (any distribution)

```bash
flatpak remote-add --if-not-exists --no-gpg-verify noteriv https://flatpak.thejacedev.xyz/noteriv/repo
flatpak install noteriv com.noteriv.Noteriv
```

Run it from your application menu or with `flatpak run com.noteriv.Noteriv`. `flatpak update` keeps it current.

### AppImage (all distributions)

The AppImage is a self-contained executable that works on any Linux distribution without installation. This is the simplest option if you are not sure which format to use.

1. Download the `.AppImage` file from the releases page.
2. Make it executable:
   ```bash
   chmod +x Noteriv_*_amd64.AppImage
   ```
3. Run it:
   ```bash
   ./Noteriv_*_amd64.AppImage
   ```

You can move the AppImage to any directory you like, such as `~/Applications/` or `/opt/`. To integrate it with your desktop environment (application menu, file associations), consider using a tool like [AppImageLauncher](https://github.com/TheAssassin/AppImageLauncher).

From 3.0.10 on, the AppImage says where its updates are, so a program that manages AppImages, such as [AppImageUpdate](https://github.com/AppImageCommunity/AppImageUpdate), [AppManager](https://github.com/kem-a/AppManager) or [Gear Lever](https://github.com/mijorus/gearlever), can update it. Each release has a `.zsync` file beside the AppImage, which lets such a program download only the parts that changed. An AppImage of 3.0.9 or older does not have this: update it once from inside Noteriv, or download the new file.

### Debian / Ubuntu (.deb)

For Debian-based distributions (Debian, Ubuntu, Linux Mint, Pop!_OS, elementary OS, etc.):

1. Download the `.deb` file from the releases page.
2. Install it with `apt`, which also installs any missing dependencies:
   ```bash
   sudo apt install ./Noteriv_*_amd64.deb
   ```
3. Launch Noteriv from your application menu or run `noteriv` from the terminal.

To uninstall:
```bash
sudo apt-get remove noteriv
```

### Fedora / openSUSE (.rpm)

For Fedora and openSUSE:

1. Download the `.rpm` file from the releases page.
2. Import the Noteriv signing key. You only need to do this once per machine:
   ```bash
   sudo rpm --import https://raw.githubusercontent.com/thejacedev/Noteriv/main/packaging/RPM-GPG-KEY-noteriv
   ```
   The package is signed with this key, whose fingerprint is `C62C 1F44 8323 F48C 2EDA A27C 1EB3 C30D 4B37 42AF`. Without it, the install below stops with "Signature verification failed". Packages are signed from 3.0.1 on. The 3.0.0 package and earlier ones are not, and do not install with these commands.
3. Install the package:
   ```bash
   # Fedora
   sudo dnf install --setopt=localpkg_gpgcheck=1 ./Noteriv-*.x86_64.rpm

   # openSUSE
   sudo zypper install ./Noteriv-*.x86_64.rpm
   ```
   `--setopt=localpkg_gpgcheck=1` makes dnf check the signature of a downloaded package. Without it, dnf installs the file unchecked and warns "skipped OpenPGP checks".
4. Launch Noteriv from your application menu or run `noteriv` from the terminal.

To uninstall:
```bash
# Fedora
sudo dnf remove noteriv

# openSUSE
sudo zypper remove noteriv
```

## Windows

1. Download the `.exe` installer from the releases page.
2. Run the installer. Windows may show a SmartScreen warning because the app is not signed with a paid code-signing certificate. Click "More info" and then "Run anyway" to proceed.
3. Follow the NSIS installer steps. By default, Noteriv installs to `C:\Users\<your-username>\AppData\Local\Programs\Noteriv\`.
4. Once installed, Noteriv appears in your Start menu. You can also pin it to your taskbar.

To uninstall, use "Add or remove programs" in Windows Settings, or run the uninstaller from the Noteriv installation directory.

### MSI installer

An `.msi` package is also attached to each release, for deployment tools such as Group Policy or Intune that expect Windows Installer packages. It installs the same app as the `.exe`.

### Windows on ARM

For a PC with an ARM processor, such as one with a Snapdragon X, download `Noteriv_<version>_arm64_en-US.msi` (since 4.10.0). The other Windows downloads run on Windows 11 for ARM too, but Windows has to translate them, which makes them slower. The ARM version replaces one you installed from the `x64` `.msi`. If you used the `x64-setup.exe`, uninstall that first, or you will have both. Your notes are in your vault folder and are not touched.

### Portable

The `Noteriv-<version>-windows-x64-portable.zip` build runs without installing. Unzip it anywhere, for example onto a USB drive, and run the EXE. A `portable.txt` file next to the EXE switches on portable mode: all settings, vaults, and cache stay in that folder instead of AppData. Delete `portable.txt` to switch back to standard mode.

Auto-updates are disabled in the portable build. Download a new zip to upgrade.

## macOS

1. Download the `.dmg` file from the releases page. It is a universal build that runs natively on both Apple silicon and Intel Macs.
2. Open the DMG and drag Noteriv to your Applications folder.
3. On first launch, macOS may block the app because it is not signed with an Apple Developer certificate. To open it:
   - Right-click (or Control-click) the Noteriv icon in Applications.
   - Select "Open" from the context menu.
   - Click "Open" in the dialog that appears.
   - macOS remembers this choice, so you only need to do it once.

To uninstall, drag Noteriv from Applications to the Trash.

## Open With

Since 4.7.0, Noteriv is in your file manager's **Open With** menu for Markdown files (`.md` and `.markdown`). The app you open them with now stays the default, and you can choose Noteriv in your system's own settings. If no app is set for Markdown files yet, your system may open them with Noteriv. [Command Line](../reference/command-line.md#a-file) describes how a file inside and outside your vaults opens.

A folder can be opened as a vault from there too:

| System | Files | Folders |
|---|---|---|
| Linux, `.deb` and `.rpm` | **Open With** | **Open With** |
| Linux, AppImage added to the menu by an AppImage manager (since 4.8.0) | **Open With** | **Open With** |
| Windows, `.exe` and `.msi` | **Open with** | Right-click the folder and choose **Open with Noteriv**. On Windows 11 it is under **Show more options** |
| macOS | **Open With** | Drag the folder onto the Noteriv icon |

The AppImage and the portable Windows build are not installed, so no menu lists them by itself. For the AppImage, a program that manages AppImages, such as [AppManager](https://github.com/kem-a/AppManager) or [Gear Lever](https://github.com/mijorus/gearlever), adds Noteriv to your applications, and with that to the **Open With** menu. If it added a version older than 4.8.0, remove Noteriv there and add it again, because it may keep the old entry through an update. Such a program puts the entry in your own list of applications, which your system reads first. If you have never chosen an app for Markdown files, Noteriv may become the one that opens them. On KDE and GNOME, folders still open in the file manager. On a desktop that sets no app for folders, Noteriv may open those too. In both cases you can choose another app in the **Open With** menu or your system's settings. The Flatpak is not in the menu yet. All of them take a file or folder on the [command line](../reference/command-line.md#opening-a-file-or-folder-by-path).

## Auto-updater

Noteriv can look for a new version on GitHub Releases: press **Check for Updates** in **Settings > General > Updates**. What it does when it finds one depends on how your copy was installed.

| Installed from | When a new version is out |
|---|---|
| AppImage | **Download Update** downloads the new AppImage and puts it in place of the file you run. **Restart & Install** then starts the new version. |
| AppImage, through an AppImage manager | From 3.0.10 on, the manager finds and installs the new version itself. Updating from inside Noteriv works as well. |
| Windows installer (`-setup.exe` or `.msi`) | **Download Update** downloads the same kind of installer and runs it. Noteriv closes, the installer updates it and starts it again. |
| macOS `.dmg` | **Download Update** downloads the new app and puts it in place of the one in Applications. **Restart & Install** then starts the new version. |
| `.deb` or `.rpm`, the AUR or COPR package, a build from source | From 3.0.2 on, Noteriv shows the new version number and an **Open Download Page** button. These copies do not replace themselves: install the new package the way you installed this one. |
| Flatpak | `flatpak update` installs it. The update controls are not shown in Settings. |
| Windows portable zip | Not looked for. Download the new zip and unpack it over the old folder. |

- An update is installed only when its signature matches the key the app was built with. A file that was changed on the way is refused, and the version you have keeps working.
- If an update cannot be installed, Settings shows the reason, such as a folder that cannot be written to. Versions before 3.0.2 say only "Download failed".
- **Automatic updates** in Settings is on by default. It makes Noteriv look for a new version each time it starts. That check does not show anything yet: open **Settings > General > Updates** to see whether a new version is out.

Releases up to 3.0.1 were published without those signatures, so **Download Update** ended in "Download failed" for every kind of install. 3.0.2 is the first release that carries them.

Versions 2.0.0 to 2.1.2 were built with an older signing key and refuse every later release, so **Download Update** still fails there. Download the new version by hand once; after that, updates install from inside the app.

A `.deb` or `.rpm` copy of 3.0.1 or earlier still shows **Download Update**. It cannot work there: update the package instead.

## Mobile app

The mobile app for Android and iOS is a work in progress. Features land on desktop first, then come to mobile. See [Mobile App](../mobile/) for what it can do today.

- **iOS**: install from the [App Store](https://apps.apple.com/app/id6761115699).
- **Android**: install from [Google Play](https://play.google.com/store/apps/details?id=com.ironstacksoftware.noteriv), or sideload the APK. A prebuilt [`noteriv.apk`](https://github.com/thejacedev/Noteriv/raw/main/app-apk/noteriv.apk) (version 1.1.0) is kept in the repository. To sideload, open the APK on your phone and allow installs from that source when Android asks.

  Android refuses to install an APK over a copy that was signed with another key. The APK kept in the repository before November 2026 was signed with a different key, and the Google Play copy may be too. If you have one of those, sync your notes first, uninstall it, then install the APK. Uninstalling deletes notes that were not synced.

Mobile notes live in the app's document directory and sync through the GitHub REST API. See [Mobile Sync](../sync/mobile-sync.md) to connect a vault.

## Prerequisites for development

If you want to run Noteriv from source rather than using a pre-built package, you need:

- **Node.js** 20.19 or later
- **npm** (comes with Node.js)
- **Git** (required for GitHub sync features)

Clone the repository and start the development server:

```bash
git clone https://github.com/thejacedev/Noteriv.git
cd Noteriv/desktop
npm install
npm run dev
```

This starts both the Next.js dev server (on port 3456) and the Tauri window simultaneously.

## Building from source

To build distributable packages yourself:

```bash
cd Noteriv/desktop
npm run build
```

Build outputs go to `desktop/dist/`. The build process generates packages for your current platform:

| Platform | Output formats |
|---|---|
| Linux | AppImage, .deb, .rpm |
| Windows | .exe (NSIS installer) |
| macOS | .dmg |

## Running the mobile app from source

The mobile app (Android and iOS) is built with Expo and React Native. To run it in development:

```bash
cd Noteriv/phone
npm install
npx expo start
```

From the Expo dev server, you can open the app on an Android device or emulator (`npx expo start --android`) or an iOS simulator (`npx expo start --ios`).

## Verifying your installation

After installing, launch Noteriv. If this is your first time running the app, you will see the setup wizard, which walks you through creating your first vault. If the app starts and shows the wizard, your installation is working correctly.

If you run into issues, check the [GitHub Issues](https://github.com/thejacedev/Noteriv/issues) page or open a new issue with details about your platform and the error you encountered.

## Next steps

Once Noteriv is installed, head to the [Quickstart](quickstart.md) guide to create your first vault and start writing.
