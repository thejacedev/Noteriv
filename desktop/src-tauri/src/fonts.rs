//! Fonts a vault brings along (issue 191): the files in `.noteriv/fonts`.
//!
//! The app is told what each file is (family, weight, style, whether it has
//! colors) by the file itself, so nothing has to be named or set up by hand.
//! TTF, OTF, WOFF and WOFF2 are read. The files are never changed.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

use crate::AppState;

/// Folders inside the fonts folder are read too: a font is often unpacked with its own.
const MAX_DEPTH: usize = 5;
const MAX_FILES: usize = 2_000;
/// Larger than any single font there is; a wrong file is not read into memory.
const MAX_FONT_BYTES: u64 = 128 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Face {
    family: String,
    /// "Bold Italic" and the like, as the font calls it.
    style: String,
    /// The lightest and the heaviest weight in the file. The same number twice, but for a variable font.
    weight: [u16; 2],
    /// How wide it is, in percent of normal, from the narrowest to the widest.
    width: [f32; 2],
    italic: bool,
    /// Has glyphs with colors of their own, as an emoji font does.
    color: bool,
}

#[derive(Debug, Serialize)]
pub struct VaultFont {
    /// The path inside the fonts folder, with `/` between folders.
    file: String,
    size: u64,
    modified: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    face: Option<Face>,
    /// Why the file cannot be used.
    #[serde(skip_serializing_if = "Option::is_none")]
    problem: Option<String>,
}

fn fonts_dir(vault: &Path) -> PathBuf {
    vault.join(".noteriv").join("fonts")
}

fn is_font_name(name: &str) -> bool {
    let extension = name.rsplit_once('.').map(|(_, extension)| extension.to_ascii_lowercase());
    // Collections are listed so that someone who puts one there is told why it does not show up.
    matches!(extension.as_deref(), Some("ttf" | "otf" | "woff" | "woff2" | "ttc" | "otc"))
}

/// The font files in the vault, with links and hidden files left out.
fn font_files(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut found = Vec::new();
    let mut todo = vec![(String::new(), dir.to_path_buf(), 0)];
    while let Some((prefix, folder, depth)) = todo.pop() {
        let Ok(entries) = fs::read_dir(&folder) else { continue };
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else { continue };
            // `file_type` does not follow a link, so a link is neither a file nor a folder here.
            let Ok(kind) = entry.file_type() else { continue };
            if name.starts_with('.') || name == "__MACOSX" {
                continue;
            }
            if kind.is_dir() && depth < MAX_DEPTH {
                todo.push((format!("{prefix}{name}/"), entry.path(), depth + 1));
            } else if kind.is_file() && is_font_name(&name) {
                found.push((format!("{prefix}{name}"), entry.path()));
            }
        }
    }
    found.sort();
    found.truncate(MAX_FILES);
    found
}

type Known = HashMap<PathBuf, (u64, u64, Result<Face, String>)>;
/// What each file turned out to be. A WOFF2 file has to be unpacked to say.
static KNOWN: Mutex<Option<Known>> = Mutex::new(None);

fn list(vault: &Path) -> Vec<VaultFont> {
    let mut known = KNOWN.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let known = known.get_or_insert_with(HashMap::new);
    let mut out = Vec::new();
    for (file, path) in font_files(&fonts_dir(vault)) {
        let Ok(about) = fs::metadata(&path) else { continue };
        let size = about.len();
        let modified = about
            .modified()
            .ok()
            .and_then(|time: SystemTime| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |time| time.as_millis() as u64);
        let read = match known.get(&path) {
            Some((s, m, read)) if (*s, *m) == (size, modified) => read.clone(),
            _ => {
                let read = read_whole(&path).and_then(|bytes| face_of(&bytes, &file));
                known.insert(path, (size, modified, read.clone()));
                read
            }
        };
        let (face, problem) = match read {
            Ok(face) => (Some(face), None),
            Err(problem) => (None, Some(problem)),
        };
        out.push(VaultFont { file, size, modified, face, problem });
    }
    out
}

fn read_whole(path: &Path) -> Result<Vec<u8>, String> {
    let could_not = |_: io::Error| "The file could not be read.".to_string();
    if fs::metadata(path).map_err(could_not)?.len() > MAX_FONT_BYTES {
        return Err("The file is too large for a font.".into());
    }
    fs::read(path).map_err(could_not)
}

/// The bytes of one font of the vault. `file` comes from the page, so it is
/// only ever compared with the files that are there, never opened as a path.
fn read(vault: &Path, file: &str) -> Result<Vec<u8>, String> {
    let (_, path) = font_files(&fonts_dir(vault))
        .into_iter()
        .find(|(name, _)| name == file)
        .ok_or("The file is not there any more.")?;
    read_whole(&path)
}

#[tauri::command]
pub async fn fonts_list(app: tauri::AppHandle, vault_path: String) -> Vec<VaultFont> {
    if vault_path.is_empty() || !app.state::<AppState>().scope.is_allowed(Path::new(&vault_path)) {
        log::warn!("[fonts] refused to list the fonts of a folder outside the permitted scope: {vault_path}");
        return Vec::new();
    }
    tauri::async_runtime::spawn_blocking(move || list(Path::new(&vault_path))).await.unwrap_or_default()
}

#[tauri::command]
pub async fn fonts_read(app: tauri::AppHandle, vault_path: String, file: String) -> Result<String, String> {
    if vault_path.is_empty() || !app.state::<AppState>().scope.is_allowed(Path::new(&vault_path)) {
        log::warn!("[fonts] refused to read a font outside the permitted scope: {vault_path}");
        return Err("The font is outside the vault.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        #[allow(unused_mut)]
        let mut bytes = read(Path::new(&vault_path), &file)?;
        // The AppImage's own WebKit stops at a color gradient, in a font from here as in one of the system's.
        #[cfg(target_os = "linux")]
        if crate::appimage_emoji::needs_flat_colors() {
            bytes = without_gradients(bytes)?;
        }
        Ok(B64.encode(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Shows `.noteriv/fonts` in the file manager, and makes it first when it is not there.
#[tauri::command]
pub async fn fonts_open_folder(app: tauri::AppHandle, vault_path: String) -> Result<(), String> {
    if vault_path.is_empty() || !app.state::<AppState>().scope.is_allowed(Path::new(&vault_path)) {
        return Err("The folder is outside the vault.".into());
    }
    let dir = fonts_dir(Path::new(&vault_path));
    fs::create_dir_all(&dir).map_err(|e| format!("The folder could not be made: {e}"))?;
    if !fs::symlink_metadata(&dir).is_ok_and(|meta| meta.is_dir()) {
        return Err("The fonts folder is a link. Noteriv only opens a real folder.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        crate::commands_shell::open_own_folder(&app, &dir)
            .map_err(|e| format!("The folder is there, but it could not be shown ({e}): {}", dir.display()))
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------------------
// What is in a font file
// ---------------------------------------------------------------------------

const DAMAGED: &str = "The file is damaged, or not a font.";

/// The tables of a font that say what it is.
#[derive(Default)]
struct Tables {
    name: Vec<u8>,
    os2: Vec<u8>,
    head: Vec<u8>,
    fvar: Vec<u8>,
    color: bool,
}

impl Tables {
    fn wants(tag: &[u8]) -> bool {
        matches!(tag, b"name" | b"OS/2" | b"head" | b"fvar")
    }

    fn put(&mut self, tag: &[u8], bytes: Vec<u8>) {
        match tag {
            b"name" => self.name = bytes,
            b"OS/2" => self.os2 = bytes,
            b"head" => self.head = bytes,
            b"fvar" => self.fvar = bytes,
            _ => {}
        }
    }

    fn see(&mut self, tag: &[u8]) {
        self.color |= matches!(tag, b"COLR" | b"CBDT" | b"sbix" | b"SVG ");
    }
}

fn face_of(font: &[u8], file: &str) -> Result<Face, String> {
    let tables = match font.get(0..4) {
        Some(b"wOFF") => woff_tables(font),
        Some(b"wOF2") => woff2_tables(font),
        Some(b"ttcf") => return Err("Font collections (.ttc, .otc) cannot be used. Take one font out of it.".into()),
        Some([0, 1, 0, 0] | b"OTTO" | b"true") => sfnt_tables(font),
        _ => None,
    }
    .ok_or(DAMAGED)?;
    Ok(describe(&tables, file))
}

fn sfnt_tables(font: &[u8]) -> Option<Tables> {
    let mut tables = Tables::default();
    for i in 0..u16_at(font, 4)? as usize {
        let record = font.get(12 + 16 * i..28 + 16 * i)?;
        tables.see(&record[0..4]);
        if Tables::wants(&record[0..4]) {
            let start = u32_at(record, 8)?;
            tables.put(&record[0..4], font.get(start..start.checked_add(u32_at(record, 12)?)?)?.to_vec());
        }
    }
    Some(tables)
}

/// The most a table that is read here is allowed to unpack to.
const MAX_TABLE_BYTES: usize = 8 * 1024 * 1024;

fn woff_table(font: &[u8], record: &[u8], limit: usize) -> Option<Vec<u8>> {
    let (start, packed, whole) = (u32_at(record, 4)?, u32_at(record, 8)?, u32_at(record, 12)?);
    let bytes = font.get(start..start.checked_add(packed)?)?;
    if packed == whole {
        return Some(bytes.to_vec());
    }
    if whole > limit {
        return None;
    }
    let mut out = Vec::with_capacity(whole);
    flate2::read::ZlibDecoder::new(bytes).take(whole as u64 + 1).read_to_end(&mut out).ok()?;
    (out.len() == whole).then_some(out)
}

fn woff_tables(font: &[u8]) -> Option<Tables> {
    let mut tables = Tables::default();
    for i in 0..u16_at(font, 12)? as usize {
        let record = font.get(44 + 20 * i..64 + 20 * i)?;
        tables.see(&record[0..4]);
        if Tables::wants(&record[0..4]) {
            tables.put(&record[0..4], woff_table(font, record, MAX_TABLE_BYTES)?);
        }
    }
    Some(tables)
}

/// The tags WOFF2 writes as a number.
const WOFF2_TAGS: [&[u8; 4]; 63] = [
    b"cmap", b"head", b"hhea", b"hmtx", b"maxp", b"name", b"OS/2", b"post", b"cvt ", b"fpgm", b"glyf", b"loca", b"prep",
    b"CFF ", b"VORG", b"EBDT", b"EBLC", b"gasp", b"hdmx", b"kern", b"LTSH", b"PCLT", b"VDMX", b"vhea", b"vmtx", b"BASE",
    b"GDEF", b"GPOS", b"GSUB", b"EBSC", b"JSTF", b"MATH", b"CBDT", b"CBLC", b"COLR", b"CPAL", b"SVG ", b"sbix", b"acnt",
    b"avar", b"bdat", b"bloc", b"bsln", b"cvar", b"fdsc", b"feat", b"fmtx", b"fvar", b"gvar", b"hsty", b"just", b"lcar",
    b"mort", b"morx", b"opbd", b"prop", b"trak", b"Zapf", b"Silf", b"Glat", b"Gloc", b"Feat", b"Sill",
];

struct Woff2 {
    /// Each table with its place in the unpacked bytes.
    tables: Vec<([u8; 4], std::ops::Range<usize>)>,
    /// Where the packed bytes are in the file.
    packed: std::ops::Range<usize>,
    /// How long they are unpacked.
    whole: usize,
}

fn woff2_layout(font: &[u8]) -> Option<Woff2> {
    if font.get(4..8)? == b"ttcf" {
        return None;
    }
    let mut at = 48;
    let mut whole = 0usize;
    let mut tables = Vec::new();
    for _ in 0..u16_at(font, 12)? {
        let flags = *font.get(at)?;
        at += 1;
        let tag = match WOFF2_TAGS.get((flags & 63) as usize) {
            Some(tag) => **tag,
            None => {
                at += 4;
                font.get(at - 4..at)?.try_into().ok()?
            }
        };
        let mut length = base128(font, &mut at)?;
        // The outlines are the only tables that are written changed unless said otherwise.
        let version = flags >> 6;
        let changed = if matches!(&tag, b"glyf" | b"loca") { version != 3 } else { version != 0 };
        if changed {
            length = base128(font, &mut at)?;
        }
        let end = whole.checked_add(length)?;
        tables.push((tag, whole..end));
        whole = end;
    }
    let packed = at..at.checked_add(u32_at(font, 20)?)?;
    font.get(packed.clone())?;
    (whole <= MAX_FONT_BYTES as usize).then_some(Woff2 { tables, packed, whole })
}

fn unpack(font: &[u8], layout: &Woff2) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(layout.whole);
    brotli::Decompressor::new(&font[layout.packed.clone()], 4096)
        .take(layout.whole as u64 + 1)
        .read_to_end(&mut out)
        .ok()?;
    (out.len() == layout.whole).then_some(out)
}

fn woff2_tables(font: &[u8]) -> Option<Tables> {
    let layout = woff2_layout(font)?;
    let bytes = unpack(font, &layout)?;
    let mut tables = Tables::default();
    for (tag, place) in layout.tables {
        tables.see(&tag);
        if Tables::wants(&tag) {
            tables.put(&tag, bytes[place].to_vec());
        }
    }
    Some(tables)
}

/// A number in WOFF2's own form: seven bits to a byte, the last one without the top bit.
fn base128(bytes: &[u8], at: &mut usize) -> Option<usize> {
    let mut value: usize = 0;
    for i in 0..5 {
        let byte = *bytes.get(*at)?;
        *at += 1;
        if (i == 0 && byte == 0x80) || value > 0x01FF_FFFF {
            return None;
        }
        value = value << 7 | (byte & 0x7F) as usize;
        if byte & 0x80 == 0 {
            return Some(value);
        }
    }
    None
}

fn describe(tables: &Tables, file: &str) -> Face {
    let from_file = file.rsplit('/').next().unwrap_or(file).rsplit_once('.').map_or(file, |(name, _)| name);
    // 16 and 17 name the whole family and the style in it. 1 and 2 have to
    // make do with four styles to a family, so a Light one is a family there.
    let family = name_of(&tables.name, 16)
        .or_else(|| name_of(&tables.name, 1))
        .unwrap_or_else(|| from_file.split(['-', '[']).next().unwrap_or(from_file).to_string());
    let style = name_of(&tables.name, 17).or_else(|| name_of(&tables.name, 2));

    let selection = u16_at(&tables.os2, 62).unwrap_or(0);
    let mac_style = u16_at(&tables.head, 44).unwrap_or(0);
    let named = style.clone().unwrap_or_else(|| from_file.to_string());
    let words = named.to_lowercase();
    let italic = selection & 0x201 != 0
        || mac_style & 2 != 0
        || ["italic", "oblique", "slanted"].iter().any(|word| words.contains(word));

    let stated = match u16_at(&tables.os2, 4) {
        // Some old fonts count from 1 to 9.
        Some(weight @ 1..=9) => weight * 100,
        Some(weight @ 10..=1000) => weight,
        _ => 400,
    };
    // A font that says "normal" but calls itself something else, or is marked bold, is what it calls itself.
    let marked_bold = selection & 0x20 != 0 || mac_style & 1 != 0;
    let weight = if stated >= 600 && !marked_bold && words.contains("regular") {
        400
    } else if stated != 400 {
        stated
    } else if let Some(weight) = weight_in(&words) {
        weight
    } else if marked_bold {
        700
    } else {
        400
    };
    let weights = axis(&tables.fvar, b"wght").map(|range| range.map(|w| w.clamp(1.0, 1000.0) as u16));
    const WIDTHS: [f32; 9] = [50.0, 62.5, 75.0, 87.5, 100.0, 112.5, 125.0, 150.0, 200.0];
    let width = u16_at(&tables.os2, 6)
        .and_then(|class| WIDTHS.get((class as usize).checked_sub(1)?).copied())
        .unwrap_or(100.0);

    let style = style.unwrap_or_else(|| {
        let name = if weight >= 600 { "Bold" } else { "Regular" };
        match (italic, weight >= 600) {
            (true, false) => "Italic".into(),
            (true, true) => format!("{name} Italic"),
            _ => name.into(),
        }
    });
    Face {
        family,
        style,
        weight: weights.unwrap_or([weight, weight]),
        width: axis(&tables.fvar, b"wdth").unwrap_or([width, width]),
        italic,
        color: tables.color,
    }
}

/// The weight a style's name stands for.
fn weight_in(words: &str) -> Option<u16> {
    let words = words.replace([' ', '-', '_'], "");
    // The longer names first: "extrabold" has "bold" in it.
    const NAMES: [(&str, u16); 16] = [
        ("extralight", 200),
        ("ultralight", 200),
        ("semilight", 350),
        ("demilight", 350),
        ("extrabold", 800),
        ("ultrabold", 800),
        ("semibold", 600),
        ("demibold", 600),
        ("extrablack", 950),
        ("hairline", 100),
        ("medium", 500),
        ("black", 900),
        ("heavy", 900),
        ("light", 300),
        ("thin", 100),
        ("bold", 700),
    ];
    NAMES.iter().find(|(name, _)| words.contains(name)).map(|(_, weight)| *weight)
}

/// From where to where one of a variable font's axes goes.
fn axis(fvar: &[u8], tag: &[u8; 4]) -> Option<[f32; 2]> {
    let (first, count, size) = (u16_at(fvar, 4)? as usize, u16_at(fvar, 8)? as usize, u16_at(fvar, 10)? as usize);
    let found = (0..count).filter_map(|i| fvar.get(first + i * size..first + i * size + 16)).find(|axis| &axis[0..4] == tag)?;
    let number = |at| Some(u32_at(found, at)? as u32 as i32 as f32 / 65536.0);
    let (low, high) = (number(4)?, number(12)?);
    (0.0 < low && low <= high).then_some([low, high])
}

/// One of the font's names, in English when it has it.
fn name_of(table: &[u8], id: u16) -> Option<String> {
    let count = u16_at(table, 2)? as usize;
    let storage = u16_at(table, 4)? as usize;
    let mut best: Option<(u8, String)> = None;
    for i in 0..count {
        let Some(record) = table.get(6 + 12 * i..18 + 12 * i) else { break };
        if u16_at(record, 6) != Some(id) {
            continue;
        }
        let (platform, language) = (u16_at(record, 0)?, u16_at(record, 4)?);
        let rank = match (platform, language) {
            (3, 0x0409) => 0,
            (3, language) if language & 0x3FF == 9 => 1,
            (0, _) => 2,
            (1, 0) => 3,
            (3, _) => 4,
            _ => continue,
        };
        if best.as_ref().is_some_and(|(other, _)| *other <= rank) {
            continue;
        }
        let start = storage + u16_at(record, 10)? as usize;
        let Some(bytes) = table.get(start..start + u16_at(record, 8)? as usize) else { continue };
        let text = if platform == 1 {
            bytes.iter().filter(|byte| byte.is_ascii()).map(|byte| *byte as char).collect()
        } else {
            let units: Vec<u16> = bytes.chunks_exact(2).map(|pair| u16::from_be_bytes([pair[0], pair[1]])).collect();
            String::from_utf16_lossy(&units)
        };
        let text = text.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string();
        if !text.is_empty() {
            best = Some((rank, text));
        }
    }
    best.map(|(_, text)| text)
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(bytes.get(at..at.checked_add(2)?)?.try_into().ok()?))
}

fn u32_at(bytes: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_be_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?) as usize)
}

// ---------------------------------------------------------------------------
// Color gradients, for the AppImage
// ---------------------------------------------------------------------------

/// The font with one flat color for every gradient. The packed kinds keep
/// their form: only the color table in them is packed anew.
#[cfg(target_os = "linux")]
fn without_gradients(mut font: Vec<u8>) -> Result<Vec<u8>, String> {
    use crate::appimage_emoji::{flatten_colr, flatten_gradients};
    match font.get(0..4) {
        Some(b"wOFF") => {
            let count = u16_at(&font, 12).ok_or(DAMAGED)? as usize;
            let Some(at) = (0..count).map(|i| 44 + 20 * i).find(|at| font.get(*at..at + 4) == Some(b"COLR")) else {
                return Ok(font);
            };
            let record = font.get(at..at + 20).ok_or(DAMAGED)?.to_vec();
            let mut colr = woff_table(&font, &record, MAX_FONT_BYTES as usize).ok_or(DAMAGED)?;
            if flatten_colr(&mut colr).unwrap_or(0) == 0 {
                return Ok(font);
            }
            // As it is, at the end of the file: a table may stand anywhere, packed or not.
            font.resize(font.len().next_multiple_of(4), 0);
            let start = font.len() as u32;
            font.extend(&colr);
            font.resize(font.len().next_multiple_of(4), 0);
            let whole = font.len() as u32;
            font[at + 4..at + 8].copy_from_slice(&start.to_be_bytes());
            font[at + 8..at + 12].copy_from_slice(&(colr.len() as u32).to_be_bytes());
            font[8..12].copy_from_slice(&whole.to_be_bytes());
            Ok(font)
        }
        Some(b"wOF2") => {
            let layout = woff2_layout(&font).ok_or(DAMAGED)?;
            let Some((_, place)) = layout.tables.iter().find(|(tag, _)| tag == b"COLR") else { return Ok(font) };
            let mut bytes = unpack(&font, &layout).ok_or(DAMAGED)?;
            if flatten_colr(&mut bytes[place.clone()]).unwrap_or(0) == 0 {
                return Ok(font);
            }
            let mut out = font[..layout.packed.start].to_vec();
            {
                let mut packer = brotli::CompressorWriter::new(&mut out, 65536, 5, 22);
                io::Write::write_all(&mut packer, &bytes).map_err(|_| DAMAGED)?;
            }
            let packed = (out.len() - layout.packed.start) as u32;
            out.resize(out.len().next_multiple_of(4), 0);
            let whole = out.len() as u32;
            out[8..12].copy_from_slice(&whole.to_be_bytes());
            out[20..24].copy_from_slice(&packed.to_be_bytes());
            // Notes about the font that came after it are left out.
            out[28..48].fill(0);
            Ok(out)
        }
        _ => {
            flatten_gradients(&mut font);
            Ok(font)
        }
    }
}

#[cfg(test)]
#[path = "fonts_tests.rs"]
mod tests;
