use super::*;
use std::env;

/// A font with the tables that say what it is, and nothing to draw.
#[derive(Clone)]
struct Made {
    /// (platform, language, id, text)
    names: Vec<(u16, u16, u16, &'static str)>,
    weight: u16,
    width: u16,
    selection: u16,
    mac_style: u16,
    axes: Vec<(&'static [u8; 4], i32, i32)>,
    colr: Option<Vec<u8>>,
}

fn made(family: &'static str, style: &'static str) -> Made {
    Made {
        names: vec![(3, 0x409, 1, family), (3, 0x409, 2, style)],
        weight: 400,
        width: 5,
        selection: 0,
        mac_style: 0,
        axes: Vec::new(),
        colr: None,
    }
}

impl Made {
    fn tables(&self) -> Vec<([u8; 4], Vec<u8>)> {
        let mut records = Vec::new();
        let mut texts = Vec::new();
        for (platform, language, id, text) in &self.names {
            let bytes: Vec<u8> =
                if *platform == 1 { text.bytes().collect() } else { text.encode_utf16().flat_map(u16::to_be_bytes).collect() };
            for value in [*platform, 1, *language, *id, bytes.len() as u16, texts.len() as u16] {
                records.extend(value.to_be_bytes());
            }
            texts.extend(bytes);
        }
        let mut name = vec![0, 0];
        name.extend((self.names.len() as u16).to_be_bytes());
        name.extend((6 + records.len() as u16).to_be_bytes());
        name.extend(records);
        name.extend(texts);

        let mut os2 = vec![0; 96];
        os2[4..6].copy_from_slice(&self.weight.to_be_bytes());
        os2[6..8].copy_from_slice(&self.width.to_be_bytes());
        os2[62..64].copy_from_slice(&self.selection.to_be_bytes());
        let mut head = vec![0; 54];
        head[44..46].copy_from_slice(&self.mac_style.to_be_bytes());

        let mut tables = vec![(*b"OS/2", os2), (*b"head", head), (*b"name", name)];
        if !self.axes.is_empty() {
            let mut fvar = vec![0, 1, 0, 0, 0, 16, 0, 2];
            fvar.extend((self.axes.len() as u16).to_be_bytes());
            fvar.extend([0, 20, 0, 0, 0, 0]);
            for (tag, low, high) in &self.axes {
                fvar.extend(*tag);
                for value in [*low, *low, *high] {
                    fvar.extend((value << 16).to_be_bytes());
                }
                fvar.extend([0; 4]);
            }
            tables.push((*b"fvar", fvar));
        }
        if let Some(colr) = &self.colr {
            tables.push((*b"COLR", colr.clone()));
        }
        tables
    }

    fn sfnt(&self) -> Vec<u8> {
        let tables = self.tables();
        let mut out = vec![0, 1, 0, 0];
        out.extend((tables.len() as u16).to_be_bytes());
        out.extend([0; 6]);
        let mut at = 12 + 16 * tables.len();
        for (tag, bytes) in &tables {
            out.extend(tag);
            out.extend([0; 4]);
            out.extend((at as u32).to_be_bytes());
            out.extend((bytes.len() as u32).to_be_bytes());
            at += bytes.len();
        }
        tables.iter().for_each(|(_, bytes)| out.extend(bytes));
        out
    }

    fn woff(&self) -> Vec<u8> {
        let tables = self.tables();
        let mut out = b"wOFF".to_vec();
        out.resize(44, 0);
        out[12..14].copy_from_slice(&(tables.len() as u16).to_be_bytes());
        let mut body = Vec::new();
        for (tag, bytes) in &tables {
            let mut packer = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
            io::Write::write_all(&mut packer, bytes).unwrap();
            let mut packed = packer.finish().unwrap();
            // As the format has it: a table that gets no smaller is not packed.
            if packed.len() >= bytes.len() {
                packed = bytes.clone();
            }
            out.extend(tag);
            for value in [44 + 20 * tables.len() + body.len(), packed.len(), bytes.len(), 0] {
                out.extend((value as u32).to_be_bytes());
            }
            body.extend(packed);
        }
        out.extend(body);
        let whole = out.len() as u32;
        out[8..12].copy_from_slice(&whole.to_be_bytes());
        out
    }

    fn woff2(&self) -> Vec<u8> {
        // Outlines first, in WOFF2's changed form, so that what follows has to be found behind them.
        let mut tables = vec![(*b"glyf", vec![7; 300]), (*b"loca", Vec::new())];
        tables.extend(self.tables());
        let mut out = b"wOF2".to_vec();
        out.extend([0, 1, 0, 0]);
        out.resize(48, 0);
        out[12..14].copy_from_slice(&(tables.len() as u16).to_be_bytes());
        let number = |out: &mut Vec<u8>, value: usize| {
            if value >= 128 {
                out.push(0x80 | (value >> 7) as u8);
            }
            out.push((value & 0x7F) as u8);
        };
        let mut body = Vec::new();
        for (tag, bytes) in &tables {
            match WOFF2_TAGS.iter().position(|known| *known == tag).filter(|_| tag != b"name") {
                Some(place) => out.push(place as u8),
                // Any tag may be written out as well.
                None => {
                    out.push(63);
                    out.extend(tag);
                }
            }
            number(&mut out, bytes.len());
            if matches!(tag, b"glyf" | b"loca") {
                number(&mut out, bytes.len());
            }
            body.extend(bytes);
        }
        let start = out.len();
        {
            let mut packer = brotli::CompressorWriter::new(&mut out, 4096, 5, 22);
            io::Write::write_all(&mut packer, &body).unwrap();
        }
        let packed = (out.len() - start) as u32;
        out[20..24].copy_from_slice(&packed.to_be_bytes());
        out
    }
}

fn read_as(font: &Made, file: &str) -> Face {
    let face = face_of(&font.sfnt(), file).unwrap();
    assert_eq!(face_of(&font.woff(), file).unwrap(), face, "woff");
    assert_eq!(face_of(&font.woff2(), file).unwrap(), face, "woff2");
    face
}

#[test]
fn a_font_says_what_it_is_in_every_format() {
    let mut font = made("Vazirmatn SemiBold", "Italic");
    font.names.extend([(3, 0x409, 16, "Vazirmatn"), (3, 0x409, 17, "SemiBold Italic")]);
    (font.weight, font.selection) = (600, 1);
    let face = read_as(&font, "x.ttf");
    assert_eq!((face.family.as_str(), face.style.as_str()), ("Vazirmatn", "SemiBold Italic"));
    assert_eq!((face.weight, face.width, face.italic, face.color), ([600, 600], [100.0, 100.0], true, false));

    font.width = 3;
    assert_eq!(read_as(&font, "x.ttf").width, [75.0, 75.0]);
}

#[test]
fn a_variable_font_has_the_weights_of_its_axis() {
    let mut font = made("Vazirmatn", "Regular");
    font.axes = vec![(b"opsz", 8, 144), (b"wght", 100, 900), (b"wdth", 75, 100)];
    let face = read_as(&font, "Vazirmatn[wght].ttf");
    assert_eq!((face.weight, face.width), ([100, 900], [75.0, 100.0]));
}

#[test]
fn a_font_with_poor_data_is_what_it_calls_itself() {
    let weight = |style: &'static str, weight: u16, selection: u16, mac: u16| {
        let mut font = made("Shabnam", style);
        (font.weight, font.selection, font.mac_style) = (weight, selection, mac);
        read_as(&font, "x.ttf").weight[0]
    };
    assert_eq!(weight("Regular", 400, 0, 0), 400);
    // Says "normal", but is not.
    assert_eq!(weight("Bold", 400, 0, 0), 700);
    assert_eq!(weight("Extra Bold", 400, 0, 0), 800);
    assert_eq!(weight("Extra-Light", 400, 0, 0), 200);
    assert_eq!(weight("Fett", 400, 0x20, 0), 700);
    assert_eq!(weight("Fett", 400, 0, 1), 700);
    // The number is believed when there is a real one.
    assert_eq!(weight("Bold", 650, 0x20, 1), 650);
    assert_eq!(weight("Medium", 5, 0, 0), 500);
    assert_eq!(weight("Regular", 0, 0, 0), 400);
    // Says "bold", but calls itself regular and is marked as nothing else.
    assert_eq!(weight("Regular", 700, 0, 0), 400);
    assert_eq!(weight("Regular", 700, 0x20, 0), 700);
    assert!(read_as(&made("X", "Bold Oblique"), "x.ttf").italic);
}

#[test]
fn a_font_without_names_goes_by_its_file() {
    let mut font = made("", "");
    font.names.clear();
    let face = read_as(&font, "Vazir/IranSans-BoldItalic.ttf");
    assert_eq!((face.family.as_str(), face.style.as_str()), ("IranSans", "Bold Italic"));
    assert_eq!((face.weight, face.italic), ([700, 700], true));
}

#[test]
fn the_english_name_is_taken_over_the_others() {
    let mut font = made("x", "Regular");
    font.names = vec![(1, 0, 1, "Mac Name"), (3, 0x429, 1, "وزیرمتن"), (0, 0, 1, "Unicode Name"), (3, 0x809, 1, "British Name"), (3, 0x409, 1, "Vazirmatn")];
    assert_eq!(read_as(&font, "x.ttf").family, "Vazirmatn");
    font.names.pop();
    assert_eq!(read_as(&font, "x.ttf").family, "British Name");
    font.names.truncate(2);
    assert_eq!(read_as(&font, "x.ttf").family, "Mac Name");
    font.names.remove(0);
    assert_eq!(read_as(&font, "x.ttf").family, "وزیرمتن");
}

/// A color table of version 1: one glyph, filled with a gradient between two colors.
fn gradient() -> Vec<u8> {
    let mut colr = vec![0; 34];
    colr[1] = 1;
    colr[17] = 34;
    colr.extend([0, 0, 0, 1, 0, 7, 0, 0, 0, 10]);
    colr.extend([4, 0, 0, 16]);
    colr.extend([0xEE; 12]);
    colr.extend([0, 0, 2, 0, 0, 0, 3, 0x40, 0, 0x40, 0, 0, 3, 0x40, 0]);
    colr
}

#[cfg(target_os = "linux")]
#[test]
fn gradients_go_from_every_format_and_the_rest_stays() {
    let mut font = made("Emoji", "Regular");
    font.colr = Some(gradient());
    for (kind, bytes) in [("ttf", font.sfnt()), ("woff", font.woff()), ("woff2", font.woff2())] {
        let before = face_of(&bytes, "x").unwrap();
        assert!(before.color, "{kind}");
        let flat = without_gradients(bytes.clone()).unwrap();
        assert_ne!(flat, bytes, "{kind}");
        assert_eq!(face_of(&flat, "x").unwrap(), before, "{kind}");
        // Nothing is left to do.
        assert_eq!(without_gradients(flat.clone()).unwrap(), flat, "{kind}");
        if kind != "ttf" {
            assert_eq!(u32_at(&flat, 8), Some(flat.len()), "{kind}");
        }
    }
    let plain = made("Plain", "Regular");
    for bytes in [plain.sfnt(), plain.woff(), plain.woff2()] {
        assert_eq!(without_gradients(bytes.clone()).unwrap(), bytes);
    }
}

#[test]
fn a_damaged_file_is_refused_and_never_a_crash() {
    let mut font = made("Vazirmatn", "Regular");
    font.axes = vec![(b"wght", 100, 900)];
    font.colr = Some(gradient());
    for whole in [font.sfnt(), font.woff(), font.woff2()] {
        for end in 0..whole.len() {
            let _ = face_of(&whole[..end], "x.ttf");
            #[cfg(target_os = "linux")]
            let _ = without_gradients(whole[..end].to_vec());
        }
        for at in 0..whole.len() {
            let mut wrong = whole.clone();
            wrong[at] ^= 0xFF;
            let _ = face_of(&wrong, "x.ttf");
            #[cfg(target_os = "linux")]
            let _ = without_gradients(wrong);
        }
    }
    assert_eq!(face_of(b"", "x.ttf"), Err(DAMAGED.into()));
    assert_eq!(face_of(b"<!DOCTYPE html>", "x.ttf"), Err(DAMAGED.into()));
    assert!(face_of(b"ttcf\0\x01\0\0", "x.ttc").unwrap_err().contains("collections"));
}

#[test]
fn the_fonts_folder_is_listed_with_its_folders_and_without_links() {
    let vault = env::temp_dir().join(format!("noteriv-fonts-{}", std::process::id()));
    let dir = fonts_dir(&vault);
    fs::create_dir_all(dir.join("Vazir/ttf")).unwrap();
    fs::create_dir_all(dir.join(".hidden")).unwrap();
    assert!(list(&vault).is_empty());
    let font = made("Vazir", "Regular");
    fs::write(dir.join("Vazir/ttf/Vazir.TTF"), font.sfnt()).unwrap();
    fs::write(dir.join("Vazir/OFL.txt"), "license").unwrap();
    fs::write(dir.join(".hidden/Vazir.ttf"), font.sfnt()).unwrap();
    fs::write(dir.join("broken.woff2"), "no font").unwrap();
    fs::write(vault.join("outside.ttf"), font.sfnt()).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(vault.join("outside.ttf"), dir.join("link.ttf")).unwrap();

    let found = list(&vault);
    let files: Vec<&str> = found.iter().map(|font| font.file.as_str()).collect();
    assert_eq!(files, ["Vazir/ttf/Vazir.TTF", "broken.woff2"]);
    assert_eq!(found[0].face.as_ref().unwrap().family, "Vazir");
    assert!(found[1].face.is_none() && found[1].problem.is_some());

    assert_eq!(read(&vault, "Vazir/ttf/Vazir.TTF").unwrap(), font.sfnt());
    for outside in ["../../outside.ttf", "link.ttf", "Vazir/OFL.txt", "", "/etc/passwd"] {
        assert!(read(&vault, outside).is_err(), "{outside}");
    }

    // A file that was replaced is read again.
    let mut other = made("Another Name", "Regular");
    other.weight = 300;
    fs::write(dir.join("Vazir/ttf/Vazir.TTF"), other.sfnt()).unwrap();
    assert_eq!(list(&vault)[0].face.as_ref().unwrap().family, "Another Name");
    fs::remove_dir_all(&vault).unwrap();
}

/// The fonts the app ships, when its packages are there.
#[test]
fn the_fonts_the_app_ships_are_read() {
    let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../node_modules/@fontsource-variable");
    for (file, family, italic) in [
        ("inter/files/inter-latin-wght-italic.woff2", "Inter", true),
        ("jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2", "JetBrains Mono", false),
    ] {
        let Ok(bytes) = fs::read(files.join(file)) else { continue };
        let face = face_of(&bytes, file).unwrap();
        assert!(face.family.starts_with(family), "{face:?}");
        assert_eq!(face.italic, italic, "{face:?}");
        assert!(face.weight[0] < 400 && face.weight[1] >= 700, "{face:?}");
    }
}

/// Every font of this computer, to see what comes out. Run by hand: `-- --ignored --nocapture this_computer`.
#[test]
#[ignore = "prints the fonts of this computer"]
fn this_computers_fonts() {
    let mut todo = vec![PathBuf::from("/usr/share/fonts")];
    while let Some(folder) = todo.pop() {
        for entry in fs::read_dir(folder).unwrap().flatten() {
            let (path, name) = (entry.path(), entry.file_name().to_string_lossy().into_owned());
            if path.is_dir() {
                todo.push(path);
            } else if is_font_name(&name) {
                match read_whole(&path).and_then(|bytes| face_of(&bytes, &name)) {
                    Ok(f) => println!("{name}\t{}\t{}\t{:?}\t{:?}\t{}\t{}", f.family, f.style, f.weight, f.width, f.italic, f.color),
                    Err(e) => println!("{name}\t!! {e}"),
                }
            }
        }
    }
}
