#!/usr/bin/env python3
"""Check what an AppImage manager needs to update the Noteriv AppImage.

    packaging/appimage-update-info.py <folder with the Linux release files> <version>

Programs that manage AppImages (AppImageUpdate, AppManager, Gear Lever) do not
read latest.json. They read three things, and this checks all three:

- The update information inside the AppImage: one line of text in the part of
  the file named .upd_info, which says where a newer one is found. Ours names
  the .zsync file of the newest release on GitHub.
- That .zsync file, published beside the AppImage. It holds checksums of every
  block of the AppImage, so that a manager downloads only the blocks that
  changed. It has to describe the AppImage that is published, byte for byte.
- X-AppImage-Version in the desktop entry at the top of the AppImage, which is
  the version a manager shows.

The first and the third are written by the tools Tauri runs to pack the
AppImage, when release.yml sets LDAI_UPDATE_INFORMATION and LDAI_VERSION for
the build. Tauri fetches the newest copy of those tools on every build, so
nothing but this check says that they still listen to the two settings. It
also checks that the AppImage kept its name, and that the one desktop entry at
its top is ours plus the version line, because the tool that adds the line
writes the whole entry anew.

That entry is a file of its own, desktop/src-tauri/linux/noteriv-appimage.desktop,
which tauri.linux.conf.json puts in place of the one Tauri writes. A manager
installs it as the AppImage's only entry, so it also says that Noteriv opens
Markdown files and folders (#130, #131). The .deb and the .rpm say so in a
second entry instead. Everything else in it has to be as in the .deb's.

Last, it checks the icon a manager shows for the AppImage: .DirIcon at its
top, a link that the packing tool points at one of the icons under
usr/share/icons. Which one it picks has changed from one build to the next with
the same source: the 3.2.0 release got the 32 x 32 one and looked blurry
(#64), while the rehearsal of the same commit got 128 x 128. Linux builds are
given only the large icons (src-tauri/tauri.linux.conf.json), and this fails a
build whose icon is smaller than MIN_ICON pixels.

It runs the AppImage with --appimage-extract to read the desktop entry and the
icon, and needs `dpkg-deb` to read the .deb's.
"""

import argparse
import hashlib
import io
import os
import pathlib
import struct
import subprocess
import sys
import tarfile
import tempfile

REPO = os.environ.get("GITHUB_REPOSITORY") or "thejacedev/Noteriv"
OWNER, NAME = REPO.split("/", 1)

# "gh-releases-zsync" is one of the forms the AppImage specification gives:
# owner, repository, which release, and the name of the .zsync file in it,
# where * stands for the version.
UPDATE_INFORMATION = f"gh-releases-zsync|{OWNER}|{NAME}|latest|Noteriv_*_amd64.AppImage.zsync"
DESKTOP_ENTRY = "usr/share/applications/Noteriv.desktop"
APPIMAGE_ENTRY = pathlib.Path(__file__).resolve().parent.parent / "desktop/src-tauri/linux/noteriv-appimage.desktop"
# What the AppImage's entry says differently from the .deb's.
OWN_KEYS = ("MimeType=", "InitialPreference=")
# The icon of 3.1.0 and older, which a manager scales down well.
MIN_ICON = 128


def fail(message):
    print(f"::error::{message}")
    sys.exit(1)


def only(folder, pattern, what):
    found = sorted(folder.glob(pattern))
    if len(found) != 1:
        fail(f"Expected one file for {what} ({pattern}), found {len(found)}: {[f.name for f in found]}")
    return found[0]


def section(file, wanted):
    """The bytes of one named part of a 64-bit ELF file, or None when it has no such part."""
    with open(file, "rb") as handle:
        head = handle.read(64)
        if head[:4] != b"\x7fELF" or head[4] != 2 or head[5] != 1:
            fail(f"{file.name} does not start with a 64-bit little-endian ELF program")
        table = struct.unpack_from("<Q", head, 40)[0]
        size, count, names_at = struct.unpack_from("<HHH", head, 58)

        def header(index):
            handle.seek(table + index * size)
            row = handle.read(size)
            return struct.unpack_from("<I", row, 0)[0], struct.unpack_from("<QQ", row, 24)

        _, (names_offset, names_size) = header(names_at)
        handle.seek(names_offset)
        names = handle.read(names_size)
        for index in range(count):
            name_at, (offset, length) = header(index)
            if names[name_at:names.index(b"\0", name_at)].decode() == wanted:
                handle.seek(offset)
                return handle.read(length)
    return None


def zsync_header(file):
    """The lines of text a .zsync file starts with, as a dict. The checksums follow an empty line."""
    head = file.read_bytes().split(b"\n\n", 1)[0].decode("latin-1")
    fields = {}
    for line in head.splitlines():
        key, _, value = line.partition(": ")
        fields[key] = value
    return fields


def entry_lines(text):
    return [line.strip() for line in text.splitlines() if line.strip()]


def appimage_entry(appimage):
    """The desktop entry at the top of the AppImage, and whether it is a link to the one under usr/."""
    with tempfile.TemporaryDirectory() as work:
        for pattern in ("*.desktop", "usr/share/applications/*"):
            subprocess.run(
                [str(appimage.resolve()), "--appimage-extract", pattern],
                cwd=work, check=True, stdout=subprocess.DEVNULL,
                env={**os.environ, "APPIMAGE_EXTRACT_AND_RUN": "1"},
            )
        root = pathlib.Path(work) / "squashfs-root"
        top = root / "Noteriv.desktop"
        if not top.exists():
            fail(f"{appimage.name} has no Noteriv.desktop at its top")
        # A manager takes the first one it finds.
        others = sorted(f.name for f in root.glob("*.desktop") if f.name != top.name)
        if others:
            fail(f"{appimage.name} has more than one desktop entry at its top: {others}")
        return top.read_text(), top.is_symlink()


def appimage_icon(appimage):
    """Where .DirIcon at the top of the AppImage leads, and the size of that picture."""
    with tempfile.TemporaryDirectory() as work:
        for pattern in (".DirIcon", "*.png", "usr/share/icons/*"):
            subprocess.run(
                [str(appimage.resolve()), "--appimage-extract", pattern],
                cwd=work, check=True, stdout=subprocess.DEVNULL,
                env={**os.environ, "APPIMAGE_EXTRACT_AND_RUN": "1"},
            )
        root = pathlib.Path(work, "squashfs-root").resolve()
        icon = root / ".DirIcon"
        if not icon.is_symlink() and not icon.is_file():
            fail(f"{appimage.name} has no .DirIcon at its top")
        # Follow the links one by one, so that one leading out of the AppImage is caught.
        for _ in range(10):
            if not icon.is_symlink():
                break
            icon = (icon.parent / os.readlink(icon)).resolve(strict=False)
            if not icon.is_relative_to(root):
                fail(f".DirIcon in {appimage.name} leads out of the AppImage")
        if not icon.is_file():
            fail(f".DirIcon in {appimage.name} leads to {icon.relative_to(root)}, which is not in the AppImage")
        head = icon.read_bytes()[:24]
        if head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
            fail(f".DirIcon in {appimage.name} leads to {icon.relative_to(root)}, which is not a PNG picture")
        width, height = struct.unpack(">II", head[16:24])
        return icon.relative_to(root), width, height


def deb_entry(deb):
    data = subprocess.run(["dpkg-deb", "--fsys-tarfile", str(deb)], check=True, stdout=subprocess.PIPE).stdout
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        for member in archive.getmembers():
            if member.name.lstrip("./") == DESKTOP_ENTRY:
                return archive.extractfile(member).read().decode()
    fail(f"{deb.name} has no {DESKTOP_ENTRY}")


def main():
    parser = argparse.ArgumentParser(description="Check the Noteriv AppImage's update information and its .zsync file.")
    parser.add_argument("folder", type=pathlib.Path, help="the folder that holds the AppImage, its .zsync and the .deb")
    parser.add_argument("version", help="the version that was built, such as 3.0.10")
    args = parser.parse_args()

    appimage = only(args.folder, "*.AppImage", "the AppImage")
    expected_name = f"Noteriv_{args.version}_amd64.AppImage"
    if appimage.name != expected_name:
        fail(f"The AppImage is named {appimage.name}, not {expected_name}. The update information and latest.json count on that name.")

    # 1. The update information inside the file.
    held = section(appimage, ".upd_info")
    if held is None:
        fail(f"{appimage.name} has no .upd_info part")
    text = held.rstrip(b"\0").decode("latin-1")
    if text != UPDATE_INFORMATION:
        fail(
            f"{appimage.name} holds the update information {text!r}, not {UPDATE_INFORMATION!r}. "
            "Is LDAI_UPDATE_INFORMATION set for the build, and does the AppImage tool still read it?"
        )
    print(f"{appimage.name}: update information is {text}")

    # 2. The .zsync file describes this very file.
    zsync = only(args.folder, "*.zsync", "the .zsync file")
    if zsync.name != appimage.name + ".zsync":
        fail(f"The .zsync file is named {zsync.name}, not {appimage.name}.zsync")
    fields = zsync_header(zsync)
    data = appimage.read_bytes()
    wanted = {
        # A manager saves the download under Filename and fetches URL, which
        # is read from where the .zsync file itself was fetched.
        "Filename": appimage.name,
        "URL": appimage.name,
        "Length": str(len(data)),
        "SHA-1": hashlib.sha1(data).hexdigest(),
    }
    for key, value in wanted.items():
        if fields.get(key) != value:
            fail(f"{zsync.name} says {key}: {fields.get(key)!r}, and the AppImage beside it has {value!r}")
    print(f"{zsync.name}: describes {appimage.name} ({len(data)} bytes, SHA-1 {wanted['SHA-1']})")

    # 3. The desktop entry: our own for the AppImage, plus the version.
    entry, linked = appimage_entry(appimage)
    version_line = f"X-AppImage-Version={args.version}"
    lines = entry_lines(entry)
    if lines.count(version_line) != 1:
        fail(f"The desktop entry in {appimage.name} does not hold {version_line} once. Is LDAI_VERSION set for the build?")
    rest = [line for line in lines if line != version_line]
    wanted_entry = entry_lines(APPIMAGE_ENTRY.read_text())
    if rest != wanted_entry:
        fail(
            f"Apart from {version_line}, the desktop entry in {appimage.name} is not {APPIMAGE_ENTRY.name}. "
            "Does tauri.linux.conf.json still put it there?\n"
            f"AppImage: {rest}\nOurs:     {wanted_entry}"
        )
    shared = [line for line in rest if not line.startswith(OWN_KEYS)]
    package = [line for line in entry_lines(deb_entry(only(args.folder, "*.deb", "the .deb"))) if not line.startswith(OWN_KEYS)]
    if shared != package:
        fail(
            f"Apart from {', '.join(OWN_KEYS)} {APPIMAGE_ENTRY.name} no longer says what the .deb's desktop entry says.\n"
            f"AppImage: {shared}\n.deb:     {package}"
        )
    print(f"{appimage.name}: desktop entry is {APPIMAGE_ENTRY.name} plus {version_line}" + (" (a link to the one under usr/)" if linked else ""))

    # 4. The icon a manager shows.
    path, width, height = appimage_icon(appimage)
    if min(width, height) < MIN_ICON:
        fail(
            f"The icon of {appimage.name} is {path}, {width} x {height} pixels, and looks blurry when a manager "
            f"shows it larger. It should be at least {MIN_ICON} x {MIN_ICON}. Did a small icon get back into "
            "the Linux icon list (src-tauri/tauri.linux.conf.json)?"
        )
    print(f"{appimage.name}: icon is {path}, {width} x {height} pixels")


if __name__ == "__main__":
    main()
