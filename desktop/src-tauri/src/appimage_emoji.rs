//! Color emoji in the AppImage.
//!
//! The AppImage brings its own WebKit, built on ubuntu-22.04 against FreeType
//! 2.11, and loads the system's FreeType. FreeType 2.13 changed the structures
//! it fills in for a color gradient (`FT_ColorStopIterator` and what holds
//! one), so this WebKit reads and writes the wrong memory when it draws a
//! glyph with a gradient in it, and its web process stops: the window stays as
//! it was and takes no more input. Fedora's emoji font is of that kind (a
//! `COLR` table of version 1), and a 😀 or a 🚀 in a note was enough.
//!
//! So before the web view starts, such fonts are swapped for a copy in which
//! every gradient is one flat color. WebKit then never asks for a gradient.
//! The system's font files are only read.
//!
//! Not needed once the AppImage is built where FreeType is 2.13 or later. Keep
//! in step with the runner image in release.yml.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashSet;
use std::ffi::OsStr;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::{env, fs, io};

const SYSTEM_CONFIG: &str = "/etc/fonts/fonts.conf";
const CONFIG_NAME: &str = "fonts.conf";
const COPY_PREFIX: &str = "emoji-";
/// Raise it when the copies come out different, so that old ones are not used.
const COPY_VERSION: u32 = 1;

/// Call it before any other thread is started: it sets `FONTCONFIG_FILE`, which
/// the web process inherits.
pub fn use_flat_color_fonts() {
    if !runs_with_bundled_webkit() || !Path::new(SYSTEM_CONFIG).is_file() {
        return;
    }
    let Some(folder) = folder() else { return };
    // Someone who set up their own configuration keeps it.
    let own = folder.join(CONFIG_NAME);
    if env::var_os("FONTCONFIG_PATH").is_some()
        || env::var_os("FONTCONFIG_FILE").is_some_and(|file| file != own.as_os_str())
    {
        return;
    }
    match prepare(&folder, &color_fonts()) {
        // SAFETY: the caller has started no other thread.
        Ok(true) => unsafe { env::set_var("FONTCONFIG_FILE", &own) },
        Ok(false) => unsafe { env::remove_var("FONTCONFIG_FILE") },
        Err(e) => eprintln!("[startup] could not prepare the emoji font: {e}"),
    }
}

/// Whether `value` of `FONTCONFIG_FILE` was set here. Programs the app starts
/// have the system's libraries and should get the system's fonts.
pub fn is_own_config(value: &OsStr) -> bool {
    folder().is_some_and(|folder| folder.join(CONFIG_NAME) == Path::new(value))
}

/// Whether a font from elsewhere (a vault's, see `fonts.rs`) has to be made
/// flat before the web view gets it. The configuration above is not asked for those.
pub fn needs_flat_colors() -> bool {
    runs_with_bundled_webkit()
}

fn runs_with_bundled_webkit() -> bool {
    let Some(appdir) = env::var_os("APPDIR").map(PathBuf::from) else { return false };
    appdir.is_absolute()
        && appdir.join("usr/lib/libwebkit2gtk-4.1.so.0").is_file()
        && env::current_exe().is_ok_and(|exe| {
            exe.starts_with(&appdir)
                || fs::canonicalize(&appdir).is_ok_and(|appdir| exe.starts_with(appdir))
        })
}

fn folder() -> Option<PathBuf> {
    let absolute = |name| env::var_os(name).map(PathBuf::from).filter(|path| path.is_absolute());
    let cache = absolute("XDG_CACHE_HOME").or_else(|| Some(absolute("HOME")?.join(".cache")))?;
    Some(cache.join("noteriv").join("fonts"))
}

/// The color fonts fontconfig knows, asked from the system's own `fc-list`.
fn color_fonts() -> Vec<PathBuf> {
    use std::os::unix::ffi::OsStrExt;
    let output = Command::new("fc-list")
        .args(["-f", "%{file}\n", ":color=true"])
        .env_remove("LD_LIBRARY_PATH")
        .env_remove("LD_PRELOAD")
        .env_remove("FONTCONFIG_FILE")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output();
    let Ok(output) = output else { return Vec::new() };
    let mut files: Vec<PathBuf> = output
        .stdout
        .split(|byte| *byte == b'\n')
        .filter(|line| line.starts_with(b"/"))
        .map(|line| PathBuf::from(OsStr::from_bytes(line)))
        .collect();
    files.sort();
    files.dedup();
    files
}

/// Puts a flat copy of each of `fonts` that has gradients into `folder`, with a
/// configuration that uses the copies in their place. False when none has any.
fn prepare(folder: &Path, fonts: &[PathBuf]) -> io::Result<bool> {
    let mut swaps: Vec<(&Path, String)> = Vec::new();
    for font in fonts {
        let Some(original) = font.to_str() else { continue };
        let name = copy_name(font)?;
        let copy = folder.join(&name).join("emoji.ttf");
        if !copy.is_file() {
            let mut bytes = fs::read(font)?;
            if flatten_gradients(&mut bytes).unwrap_or(0) == 0 {
                continue;
            }
            fs::create_dir_all(folder.join(&name))?;
            write_whole(&copy, &bytes)?;
        }
        swaps.push((Path::new(original), name));
    }
    if swaps.is_empty() {
        return Ok(false);
    }
    write_whole(&folder.join(CONFIG_NAME), config(folder, &swaps).as_bytes())?;
    // Copies of fonts that were updated or removed since.
    for entry in fs::read_dir(folder)?.flatten() {
        let name = entry.file_name();
        let old = name.to_str().is_some_and(|name| {
            name.starts_with(COPY_PREFIX) && !swaps.iter().any(|(_, used)| used == name)
        });
        if old {
            let _ = fs::remove_file(entry.path().join("emoji.ttf"));
            let _ = fs::remove_dir(entry.path());
        }
    }
    Ok(true)
}

/// A name that changes when the font does.
fn copy_name(font: &Path) -> io::Result<String> {
    let about = fs::metadata(font)?;
    let mut hasher = DefaultHasher::new();
    (COPY_VERSION, font, about.len(), about.modified().ok()).hash(&mut hasher);
    Ok(format!("{COPY_PREFIX}{:016x}", hasher.finish()))
}

/// Never leaves half a file under its real name.
fn write_whole(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let part = path.with_extension(format!("{}.part", std::process::id()));
    let written = fs::write(&part, bytes).and_then(|()| fs::rename(&part, path));
    if written.is_err() {
        let _ = fs::remove_file(&part);
    }
    written
}

fn config(folder: &Path, swaps: &[(&Path, String)]) -> String {
    let text = |path: &Path| {
        path.to_string_lossy().replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    };
    let mut out = format!(
        "<?xml version=\"1.0\"?>\n<!DOCTYPE fontconfig SYSTEM \"urn:fontconfig:fonts.dtd\">\n\
         <!-- Written by Noteriv when its AppImage starts. -->\n<fontconfig>\n  \
         <include>{SYSTEM_CONFIG}</include>\n"
    );
    for (original, copy) in swaps {
        out.push_str(&format!(
            "  <selectfont><rejectfont><glob>{}</glob></rejectfont></selectfont>\n  <dir>{}</dir>\n",
            text(original),
            text(&folder.join(copy)),
        ));
    }
    out.push_str("</fontconfig>\n");
    out
}

/// Replaces every gradient in the font's `COLR` table with one flat color and
/// says how many there were. `None` when there is no such table of version 1,
/// or it is not what its header says.
///
/// A glyph is a tree of "paint" records. A gradient's record is longer than
/// that of a flat color, so it is rewritten where it stands and nothing moves.
pub fn flatten_gradients(font: &mut [u8]) -> Option<usize> {
    let tables = u16_at(font, 4)? as usize;
    let record = (0..tables).map(|i| 12 + 16 * i).find(|at| font.get(*at..at + 4) == Some(b"COLR"))?;
    let start = u32_at(font, record + 8)?;
    flatten_colr(font.get_mut(start..start.checked_add(u32_at(font, record + 12)?)?)?)
}

/// The same for the `COLR` table alone.
pub fn flatten_colr(colr: &mut [u8]) -> Option<usize> {
    if u16_at(colr, 0)? != 1 {
        return None;
    }

    let mut todo = Vec::new();
    // The glyphs, and the layers they are put together from.
    for (header, step, skip) in [(14, 6, 2), (18, 4, 0)] {
        let list = u32_at(colr, header)?;
        if list == 0 {
            continue;
        }
        for i in 0..u32_at(colr, list)? {
            todo.push(list + u32_at(colr, list + 4 + i * step + skip)?);
        }
    }
    let mut seen = HashSet::new();
    let mut changed = 0;
    while let Some(at) = todo.pop() {
        if !seen.insert(at) {
            continue;
        }
        match *colr.get(at)? {
            // Linear, radial and sweep gradients; the odd ones for variable fonts.
            format @ 4..=9 => {
                let line = at + u24_at(colr, at + 1)?;
                let (color, alpha) = flat_color(colr, line, format % 2 == 1)?;
                let solid = colr.get_mut(at..at + 5)?;
                solid[0] = 2;
                solid[1..3].copy_from_slice(&color.to_be_bytes());
                solid[3..5].copy_from_slice(&alpha.to_be_bytes());
                changed += 1;
            }
            // A shape or a movement around one other paint.
            10 | 12..=31 => todo.push(at + u24_at(colr, at + 1)?),
            // Two paints on top of each other.
            32 => {
                todo.push(at + u24_at(colr, at + 1)?);
                todo.push(at + u24_at(colr, at + 5)?);
            }
            _ => {}
        }
    }
    Some(changed)
}

/// The color that takes up most of the gradient, with the gradient's average
/// opacity.
fn flat_color(colr: &[u8], line: usize, variable: bool) -> Option<(u16, i16)> {
    const ONE: f32 = 16384.0;
    let count = u16_at(colr, line + 1)? as usize;
    let mut stops = Vec::with_capacity(count);
    for i in 0..count {
        let at = line + 3 + i * if variable { 10 } else { 6 };
        let place = u16_at(colr, at)? as i16 as f32 / ONE;
        stops.push((place.clamp(0.0, 1.0), u16_at(colr, at + 2)?, u16_at(colr, at + 4)? as i16 as f32));
    }
    stops.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut best = (0, -1.0);
    let mut opacity = 0.0;
    for (i, (place, color, alpha)) in stops.iter().enumerate() {
        // Each stop has the part of the line that is nearer to it than to the next.
        let from = if i == 0 { 0.0 } else { (stops[i - 1].0 + place) / 2.0 };
        let to = stops.get(i + 1).map_or(1.0, |next| (place + next.0) / 2.0);
        let share = to - from;
        opacity += share * alpha;
        if share * alpha > best.1 {
            best = (*color, share * alpha);
        }
    }
    Some((best.0, opacity.clamp(0.0, ONE) as i16))
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(bytes.get(at..at.checked_add(2)?)?.try_into().ok()?))
}

fn u24_at(bytes: &[u8], at: usize) -> Option<usize> {
    let part = bytes.get(at..at.checked_add(3)?)?;
    Some(part.iter().fold(0, |sum, byte| sum << 8 | *byte as usize))
}

fn u32_at(bytes: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_be_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?) as usize)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: usize = 34;

    fn offset24(value: usize) -> [u8; 3] {
        let bytes = (value as u32).to_be_bytes();
        [bytes[1], bytes[2], bytes[3]]
    }

    /// A color line from (place, color, opacity) stops, the numbers in 1/16384.
    fn line(stops: &[(i16, u16, i16)]) -> Vec<u8> {
        let mut out = vec![0];
        out.extend((stops.len() as u16).to_be_bytes());
        for (place, color, alpha) in stops {
            out.extend(place.to_be_bytes());
            out.extend(color.to_be_bytes());
            out.extend(alpha.to_be_bytes());
        }
        out
    }

    /// A font with nothing but a `COLR` table: one glyph, a shape filled with a
    /// linear gradient, and one layer, a radial gradient on a flat color.
    /// Returns it with the places of the two gradients and the flat color.
    fn font(version: u16) -> (Vec<u8>, [usize; 3]) {
        let mut colr = vec![0; HEADER];
        colr[0..2].copy_from_slice(&version.to_be_bytes());
        let glyphs = colr.len();
        colr[14..18].copy_from_slice(&(glyphs as u32).to_be_bytes());
        colr.extend(1u32.to_be_bytes());
        colr.extend(7u16.to_be_bytes());
        colr.extend(10u32.to_be_bytes());
        // The shape, its fill right after it.
        colr.push(10);
        colr.extend(offset24(6));
        colr.extend(9u16.to_be_bytes());
        let linear = colr.len();
        colr.push(4);
        colr.extend(offset24(16));
        colr.extend([0xEE; 12]);
        colr.extend(line(&[(0, 3, 16384), (4096, 5, 16384), (16384, 8, 16384)]));

        let layers = colr.len();
        colr[18..22].copy_from_slice(&(layers as u32).to_be_bytes());
        colr.extend(1u32.to_be_bytes());
        colr.extend(8u32.to_be_bytes());
        colr.push(32);
        colr.extend(offset24(8));
        colr.push(3);
        colr.extend(offset24(13));
        let solid = colr.len();
        colr.extend([2, 0, 1, 0x40, 0]);
        let radial = colr.len();
        colr.push(6);
        colr.extend(offset24(16));
        colr.extend([0xEE; 12]);
        colr.extend(line(&[(0, 4, 16384), (16384, 4, 0)]));

        let start = 12 + 16;
        let mut font = vec![0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
        font.extend(b"COLR\0\0\0\0");
        font.extend((start as u32).to_be_bytes());
        font.extend((colr.len() as u32).to_be_bytes());
        font.extend(colr);
        (font, [start + linear, start + radial, start + solid])
    }

    #[test]
    fn every_gradient_becomes_one_flat_color() {
        let (mut flat, [linear, radial, solid]) = font(1);
        let before = flat.clone();
        assert_eq!(flatten_gradients(&mut flat), Some(2));
        // Color 5 has the widest part of the line, all of it opaque.
        assert_eq!(flat[linear..linear + 5], [2, 0, 5, 0x40, 0]);
        // A fade from opaque to nothing is half as strong.
        assert_eq!(flat[radial..radial + 5], [2, 0, 4, 0x20, 0]);
        assert_eq!(flat[solid..solid + 5], before[solid..solid + 5]);
        // Nothing else has changed, and nothing is left to do.
        let changed = |at: &usize| !(linear..linear + 5).contains(at) && !(radial..radial + 5).contains(at);
        assert!((0..flat.len()).filter(changed).all(|at| flat[at] == before[at]));
        assert_eq!(flatten_gradients(&mut flat), Some(0));
    }

    #[test]
    fn other_and_broken_fonts_are_left_alone() {
        assert_eq!(flatten_gradients(&mut font(0).0), None);
        assert_eq!(flatten_gradients(&mut []), None);
        assert_eq!(flatten_gradients(&mut b"not a font at all, only text".to_vec()), None);
        let (whole, _) = font(1);
        for end in 0..whole.len() {
            assert_eq!(flatten_gradients(&mut whole[..end].to_vec()), None, "cut at {end}");
        }
    }

    #[test]
    fn the_copy_takes_the_fonts_place_and_follows_its_updates() {
        let root = env::temp_dir().join(format!("noteriv-emoji-{}", std::process::id()));
        let folder = root.join("cache & more");
        let (original, plain) = (root.join("Color.ttf"), root.join("Plain.ttf"));
        fs::create_dir_all(&root).unwrap();
        fs::write(&original, font(1).0).unwrap();
        fs::write(&plain, font(0).0).unwrap();
        let copies = || -> Vec<PathBuf> {
            fs::read_dir(&folder).unwrap().flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect()
        };

        assert!(!prepare(&folder, &[plain.clone()]).unwrap());
        assert!(!folder.exists());

        assert!(prepare(&folder, &[original.clone(), plain.clone()]).unwrap());
        let config = fs::read_to_string(folder.join(CONFIG_NAME)).unwrap();
        assert!(config.contains(&format!("<glob>{}</glob>", original.display())), "{config}");
        assert!(config.contains("/cache &amp; more/emoji-"), "{config}");
        assert!(!config.contains("Plain.ttf"), "{config}");
        let first = copies();
        assert_eq!(first.len(), 1);
        assert_eq!(flatten_gradients(&mut fs::read(first[0].join("emoji.ttf")).unwrap()), Some(0));
        // The system's file is as it was.
        assert_eq!(fs::read(&original).unwrap(), font(1).0);

        let mut updated = font(1).0;
        updated.push(0);
        fs::write(&original, updated).unwrap();
        assert!(prepare(&folder, &[original.clone()]).unwrap());
        assert_eq!(copies().len(), 1);
        assert_ne!(copies(), first);
        fs::remove_dir_all(&root).unwrap();
    }
}
