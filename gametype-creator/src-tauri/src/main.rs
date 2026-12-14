#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenedGametypeFile {
    filename: String,
    content: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MapSpawnPoint {
    x: f32,
    y: f32,
    z: f32,
    team_index: i16,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MapNetgameFlag {
    x: f32,
    y: f32,
    z: f32,
    flag_type: i16,
    team_index: i16,
    label: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MapSceneryTag {
    tag_path: String,
    bounding_radius: f32,
    has_model: bool,
    has_collision: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InspectedMapTags {
    map_name: String,
    version: u32,
    engine_label: String,
    weapons: Vec<String>,
    vehicles: Vec<String>,
    equipment: Vec<String>,
    bipeds: Vec<String>,
    actors: Vec<String>,
    scenery: Vec<MapSceneryTag>,
    spawns: Vec<MapSpawnPoint>,
    flags: Vec<MapNetgameFlag>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpResponsePayload {
    status: u16,
    body: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstalledGametypeEntry {
    filename: String,
    path: String,
    size_bytes: u64,
    modified_ms: u64,
    name: String,
    base: String,
    has_script: bool,
}

#[cfg(target_os = "windows")]
const HALO_BIN: &str = "halo.exe";
#[cfg(not(target_os = "windows"))]
const HALO_BIN: &str = "halo";

#[tauri::command]
fn get_platform_label() -> String {
    if cfg!(target_os = "windows") {
        "Windows Desktop".to_string()
    } else if cfg!(target_os = "macos") {
        "macOS Desktop".to_string()
    } else if cfg!(target_os = "linux") {
        "Linux Desktop".to_string()
    } else {
        "Desktop App".to_string()
    }
}

#[tauri::command]
fn detect_opence_gametypes_dir() -> Option<String> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent().map(Path::to_path_buf);
        for _ in 0..6 {
            if let Some(p) = cur {
                roots.push(p.clone());
                cur = p.parent().map(Path::to_path_buf);
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd.clone());
        if let Some(p) = cwd.parent() {
            roots.push(p.to_path_buf());
        }
        if let Some(gp) = cwd.parent().and_then(|p| p.parent()) {
            roots.push(gp.to_path_buf());
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let h = PathBuf::from(home);
        roots.push(h.join(".local/share/opence"));
        roots.push(h.join(".local/share/halo-linux"));
        roots.push(h.join("Library/Application Support/OpenCE"));
    }

    let candidates = [
        "build/windows/gametypes",
        "build/linux/gametypes",
        "OpenCE/build/windows/gametypes",
        "OpenCE/build/linux/gametypes",
        "deploy/studio_gametypes",
        "OpenCE/deploy/studio_gametypes",
        "deploy/gametypes",
        "OpenCE/deploy/gametypes",
        "OpenCE/gametypes",
        "gametypes",
    ];

    for root in roots {
        for rel in candidates {
            let candidate = root.join(rel);
            if candidate.is_dir() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }
    None
}

#[tauri::command]
fn launch_opence_client(gametypes_dir: Option<String>, dedicated: bool) -> Result<String, String> {
    let resolved_dir = gametypes_dir
        .filter(|d| !d.trim().is_empty())
        .or_else(detect_opence_gametypes_dir)
        .ok_or_else(|| "Could not find OpenCE gametypes/ directory. Pick it in the inspector first.".to_string())?;

    let gt_path = PathBuf::from(&resolved_dir);
    let mut exe_dir = gt_path
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "Invalid gametypes directory path".to_string())?;
    let build_sub = if cfg!(target_os = "windows") {
        "build/windows"
    } else {
        "build/linux"
    };
    if !exe_dir.join(HALO_BIN).is_file() {
        if exe_dir.join(build_sub).join(HALO_BIN).is_file() {
            exe_dir = exe_dir.join(build_sub);
        } else if let Some(p) = exe_dir.parent() {
            if p.join(HALO_BIN).is_file() {
                exe_dir = p.to_path_buf();
            } else if p.join(build_sub).join(HALO_BIN).is_file() {
                exe_dir = p.join(build_sub);
            }
        }
    }
    let exe_path = exe_dir.join(HALO_BIN);
    if !exe_path.is_file() {
        return Err(format!("{} not found next to {}", HALO_BIN, resolved_dir));
    }

    let mut cmd = std::process::Command::new(&exe_path);
    cmd.current_dir(&exe_dir);
    if dedicated {
        cmd.arg("--server");
    }
    let child = cmd.spawn().map_err(|e| format!("Failed to start {}: {}", HALO_BIN, e))?;
    Ok(format!(
        "Launched {}{} (PID {})",
        exe_path.display(),
        if dedicated { " --server" } else { "" },
        child.id()
    ))
}

#[tauri::command]
fn pick_gametypes_folder() -> Option<String> {
    rfd::FileDialog::new()
        .set_title("Select OpenCE gametypes/ Folder")
        .pick_folder()
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn save_gametype_file(
    filename: String,
    content: String,
    target_dir: Option<String>,
) -> Result<String, String> {
    let clean_name = Path::new(&filename)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("custom_gametype.toml")
        .to_string();

    if let Some(dir) = target_dir.filter(|d| !d.trim().is_empty()) {
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create directory {}: {}", dir, e))?;
        let path = Path::new(&dir).join(&clean_name);
        fs::write(&path, content.as_bytes()).map_err(|e| format!("Failed to write {}: {}", path.display(), e))?;
        return Ok(path.to_string_lossy().to_string());
    }

    let picked = rfd::FileDialog::new()
        .set_title("Save OpenCE Gametype (.toml)")
        .set_file_name(&clean_name)
        .add_filter("OpenCE Gametype", &["toml"])
        .save_file()
        .ok_or_else(|| "Save cancelled".to_string())?;

    fs::write(&picked, content.as_bytes()).map_err(|e| format!("Failed to write {}: {}", picked.display(), e))?;
    Ok(picked.to_string_lossy().to_string())
}

#[tauri::command]
fn open_gametype_file() -> Result<Option<OpenedGametypeFile>, String> {
    let picked = rfd::FileDialog::new()
        .set_title("Open OpenCE Gametype (.toml)")
        .add_filter("OpenCE Gametype", &["toml", "txt"])
        .pick_file();

    let Some(path) = picked else {
        return Ok(None);
    };

    let content = fs::read_to_string(&path).map_err(|e| format!("Failed to read {}: {}", path.display(), e))?;
    let filename = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("gametype.toml")
        .to_string();

    Ok(Some(OpenedGametypeFile { filename, content }))
}

fn read_u32_le(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

fn read_ascii_z(buf: &[u8]) -> String {
    let mut out = String::new();
    for &b in buf {
        if b == 0 {
            break;
        }
        if (32..127).contains(&b) {
            out.push(b as char);
        }
    }
    out
}

fn read_tag4_le(buf: &[u8], off: usize) -> [char; 4] {
    [
        buf[off + 3] as char,
        buf[off + 2] as char,
        buf[off + 1] as char,
        buf[off] as char,
    ]
}

fn read_f32_le(buf: &[u8], off: usize) -> f32 {
    f32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

fn read_i16_le(buf: &[u8], off: usize) -> i16 {
    i16::from_le_bytes([buf[off], buf[off + 1]])
}

fn netgame_flag_label(flag_type: i16, team_index: i16) -> String {
    let team = match team_index {
        0 => "Red",
        1 => "Blue",
        _ => "Neutral",
    };
    match flag_type {
        0 => format!("{} CTF Flag", team),
        1 => format!("{} CTF Vehicle", team),
        2 => "Oddball Spawn".to_string(),
        3 => "Race Checkpoint".to_string(),
        4 => "Race Vehicle".to_string(),
        6 => "Teleporter From".to_string(),
        7 => "Teleporter To".to_string(),
        8 => "Hill Marker".to_string(),
        _ => format!("Flag #{}", flag_type),
    }
}

#[tauri::command]
fn inspect_map_file() -> Result<Option<InspectedMapTags>, String> {
    let picked = rfd::FileDialog::new()
        .set_title("Select Halo CE / PC / Xbox .map File")
        .add_filter("Halo Map Cache", &["map"])
        .pick_file();

    let Some(path) = picked else {
        return Ok(None);
    };

    let mut file = File::open(&path).map_err(|e| format!("Failed to open map: {}", e))?;
    let file_len = file.metadata().map_err(|e| e.to_string())?.len();
    if file_len < 2048 {
        return Err("File is smaller than 2048-byte Halo cache header".into());
    }

    let mut header = [0u8; 2048];
    file.read_exact(&mut header).map_err(|e| e.to_string())?;

    let magic: String = read_tag4_le(&header, 0).iter().collect();
    if magic != "head" {
        return Err(format!("Invalid .map header magic \"{}\" (expected \"head\")", magic));
    }

    let version = read_u32_le(&header, 4);
    let tag_index_offset = read_u32_le(&header, 0x10) as u64;
    let tag_index_size = read_u32_le(&header, 0x14) as usize;
    let map_name = read_ascii_z(&header[0x20..0x40]);

    let (engine_label, base_mem): (String, u32) = match version {
        5 => ("Halo Xbox (v5)".to_string(), 0x803a_6000),
        7 => ("Halo PC (v7)".to_string(), 0x4044_0000),
        609 => ("Halo Custom Edition (v609)".to_string(), 0x4044_0000),
        _ => (format!("Version {}", version), 0x4044_0000),
    };

    let mut out = InspectedMapTags {
        map_name: if map_name.is_empty() { "unknown_map".into() } else { map_name },
        version,
        engine_label,
        weapons: Vec::new(),
        vehicles: Vec::new(),
        equipment: Vec::new(),
        bipeds: Vec::new(),
        actors: Vec::new(),
        scenery: Vec::new(),
        spawns: Vec::new(),
        flags: Vec::new(),
    };

    if tag_index_offset == 0 || tag_index_offset + 40 > file_len || tag_index_size == 0 {
        return Ok(Some(out));
    }

    let capped_size = tag_index_size.min(16 * 1024 * 1024);
    let mut index_buf = vec![0u8; capped_size];
    file.seek(SeekFrom::Start(tag_index_offset)).map_err(|e| e.to_string())?;
    let mut bytes_read = 0usize;
    while bytes_read < capped_size {
        match file.read(&mut index_buf[bytes_read..]) {
            Ok(0) => break,
            Ok(n) => bytes_read += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    index_buf.truncate(bytes_read);

    if index_buf.len() < 40 {
        return Ok(Some(out));
    }

    let tag_array_ptr = read_u32_le(&index_buf, 0);
    let scnr_tag_id = read_u32_le(&index_buf, 0x04);
    let tag_count = read_u32_le(&index_buf, 0x0c).min(16384) as usize;
    let first_tag_rel = if tag_array_ptr >= base_mem {
        (tag_array_ptr - base_mem) as usize
    } else {
        40
    };

    let mut scnr_data_ptr: u32 = 0;

    for i in 0..tag_count {
        let off = first_tag_rel + i * 32;
        if off + 32 > index_buf.len() {
            break;
        }
        let group: String = read_tag4_le(&index_buf, off).iter().collect();
        let datum_id = read_u32_le(&index_buf, off + 0x0c);
        if group == "scnr" && (datum_id == scnr_tag_id || scnr_data_ptr == 0) {
            scnr_data_ptr = read_u32_le(&index_buf, off + 0x14);
        }
        if !matches!(group.as_str(), "weap" | "vehi" | "eqip" | "bipd" | "actv" | "scen") {
            continue;
        }
        let name_ptr = read_u32_le(&index_buf, off + 0x10);
        if name_ptr < base_mem {
            continue;
        }
        let name_rel = (name_ptr - base_mem) as usize;
        if name_rel >= index_buf.len() {
            continue;
        }
        let end = (name_rel + 256).min(index_buf.len());
        let tag_path = read_ascii_z(&index_buf[name_rel..end]);
        if tag_path.is_empty() {
            continue;
        }
        match group.as_str() {
            "weap" => out.weapons.push(tag_path),
            "vehi" => out.vehicles.push(tag_path),
            "eqip" => out.equipment.push(tag_path),
            "bipd" => out.bipeds.push(tag_path),
            "actv" => out.actors.push(tag_path),
            "scen" => {
                let data_ptr = read_u32_le(&index_buf, off + 0x14);
                let mut bounding_radius = 0.0f32;
                let mut has_model = false;
                let mut has_collision = false;
                if data_ptr >= base_mem {
                    let data_rel = (data_ptr - base_mem) as usize;
                    if data_rel + 0x80 <= index_buf.len() {
                        let r = read_f32_le(&index_buf, data_rel + 0x04);
                        if r.is_finite() {
                            bounding_radius = r;
                        }
                        has_model = read_u32_le(&index_buf, data_rel + 0x34) != 0xFFFF_FFFF;
                        has_collision = read_u32_le(&index_buf, data_rel + 0x7c) != 0xFFFF_FFFF;
                    }
                }
                out.scenery.push(MapSceneryTag {
                    tag_path,
                    bounding_radius,
                    has_model,
                    has_collision,
                });
            }
            _ => {}
        }
    }

    if scnr_data_ptr >= base_mem {
        let scnr_rel = (scnr_data_ptr - base_mem) as usize;
        if scnr_rel + 0x384 <= index_buf.len() {
            let players_count = read_u32_le(&index_buf, scnr_rel + 0x354).min(512) as usize;
            let players_ptr = read_u32_le(&index_buf, scnr_rel + 0x358);
            if players_ptr >= base_mem {
                let players_rel = (players_ptr - base_mem) as usize;
                for i in 0..players_count {
                    let rec = players_rel + i * 0x34;
                    if rec + 0x14 > index_buf.len() {
                        break;
                    }
                    let x = read_f32_le(&index_buf, rec);
                    let y = read_f32_le(&index_buf, rec + 0x04);
                    let z = read_f32_le(&index_buf, rec + 0x08);
                    let team_index = read_i16_le(&index_buf, rec + 0x10);
                    if x.is_finite() && y.is_finite() && z.is_finite() {
                        out.spawns.push(MapSpawnPoint { x, y, z, team_index });
                    }
                }
            }

            let flags_count = read_u32_le(&index_buf, scnr_rel + 0x378).min(256) as usize;
            let flags_ptr = read_u32_le(&index_buf, scnr_rel + 0x37c);
            if flags_ptr >= base_mem {
                let flags_rel = (flags_ptr - base_mem) as usize;
                for i in 0..flags_count {
                    let rec = flags_rel + i * 0x94;
                    if rec + 0x14 > index_buf.len() {
                        break;
                    }
                    let x = read_f32_le(&index_buf, rec);
                    let y = read_f32_le(&index_buf, rec + 0x04);
                    let z = read_f32_le(&index_buf, rec + 0x08);
                    let flag_type = read_i16_le(&index_buf, rec + 0x10);
                    let team_index = read_i16_le(&index_buf, rec + 0x12);
                    if x.is_finite() && y.is_finite() && z.is_finite() {
                        out.flags.push(MapNetgameFlag {
                            x,
                            y,
                            z,
                            flag_type,
                            team_index,
                            label: netgame_flag_label(flag_type, team_index),
                        });
                    }
                }
            }
        }
    }

    Ok(Some(out))
}

#[tauri::command]
fn rcon_http_request(
    method: String,
    url: String,
    token: Option<String>,
    body: Option<String>,
    content_type: Option<String>,
) -> Result<HttpResponsePayload, String> {
    let sanitize_hdr = |v: &str| -> String {
        v.chars().filter(|&c| c != '\r' && c != '\n').collect()
    };
    let clean_url = sanitize_hdr(&url);
    let clean_method = sanitize_hdr(&method);
    let trimmed = clean_url.trim();
    let rest = trimmed
        .strip_prefix("http://")
        .ok_or_else(|| "Only http:// URLs are supported by native RCON client (use https:// in browser PWA).".to_string())?;

    let (host_port, path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    let addr = if host_port.contains(':') {
        host_port.to_string()
    } else {
        format!("{}:80", host_port)
    };

    let sock_addrs: Vec<_> = addr
        .to_socket_addrs()
        .map_err(|e| format!("Resolve failed ({}): {}", addr, e))?
        .collect();
    if sock_addrs.is_empty() {
        return Err(format!("Could not resolve host ({})", addr));
    }
    let mut stream_opt = None;
    let mut last_err = None;
    for sock in &sock_addrs {
        match TcpStream::connect_timeout(sock, Duration::from_secs(5)) {
            Ok(s) => {
                stream_opt = Some(s);
                break;
            }
            Err(e) => last_err = Some(e),
        }
    }
    let mut stream = stream_opt.ok_or_else(|| {
        format!(
            "Connect failed ({}): {}",
            addr,
            last_err.map(|e| e.to_string()).unwrap_or_else(|| "timeout".into())
        )
    })?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(8)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(8)));

    let payload_bytes = body.as_deref().unwrap_or("").as_bytes();
    let ctype = sanitize_hdr(content_type.as_deref().unwrap_or("application/json"));
    let mut req = format!(
        "{} {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nContent-Length: {}\r\n",
        clean_method.to_uppercase(),
        path,
        host_port,
        payload_bytes.len()
    );
    if body.is_some() {
        req.push_str(&format!("Content-Type: {}\r\n", ctype));
    }
    if let Some(tok) = token.map(|t| sanitize_hdr(&t)).filter(|t| !t.is_empty()) {
        req.push_str(&format!("Authorization: Bearer {}\r\n", tok));
    }
    req.push_str("\r\n");

    stream.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
    if !payload_bytes.is_empty() {
        stream.write_all(payload_bytes).map_err(|e| e.to_string())?;
    }

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(|e| e.to_string())?;

    let (head_bytes, resp_body_bytes) = match raw.windows(4).position(|w| w == b"\r\n\r\n") {
        Some(idx) => (&raw[..idx], &raw[idx + 4..]),
        None => (raw.as_slice(), &[][..]),
    };
    let head = String::from_utf8_lossy(head_bytes);

    let status_line = head.lines().next().unwrap_or("");
    let status: u16 = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);

    let mut headers_lc: HashMap<String, String> = HashMap::new();
    for line in head.lines().skip(1) {
        if let Some((k, v)) = line.split_once(':') {
            headers_lc.insert(k.trim().to_ascii_lowercase(), v.trim().to_ascii_lowercase());
        }
    }

    let final_body = if headers_lc.get("transfer-encoding").map(|v| v.contains("chunked")).unwrap_or(false) {
        let decoded = decode_chunked_bytes(resp_body_bytes);
        String::from_utf8_lossy(&decoded).to_string()
    } else {
        String::from_utf8_lossy(resp_body_bytes).to_string()
    };

    Ok(HttpResponsePayload {
        status,
        body: final_body,
    })
}

fn decode_chunked_bytes(mut rest: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    loop {
        let Some(crlf) = rest.windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let line = String::from_utf8_lossy(&rest[..crlf]);
        let size_hex = line.split(';').next().unwrap_or("").trim();
        let Ok(sz) = usize::from_str_radix(size_hex, 16) else {
            break;
        };
        if sz == 0 {
            break;
        }
        rest = &rest[crlf + 2..];
        if rest.len() < sz {
            out.extend_from_slice(rest);
            break;
        }
        out.extend_from_slice(&rest[..sz]);
        rest = &rest[sz..];
        if rest.starts_with(b"\r\n") {
            rest = &rest[2..];
        }
    }
    out
}

#[tauri::command]
fn window_minimize(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::Window) -> Result<bool, String> {
    let was_max = window.is_maximized().map_err(|e| e.to_string())?;
    if was_max {
        window.unmaximize().map_err(|e| e.to_string())?;
    } else {
        window.maximize().map_err(|e| e.to_string())?;
    }
    window.is_maximized().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_is_maximized(window: tauri::Window) -> Result<bool, String> {
    window.is_maximized().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_close(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_start_dragging(window: tauri::Window) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

fn extract_toml_header_meta(content: &str) -> (String, String, bool) {
    let mut name = String::new();
    let mut base = String::from("slayer");
    let mut has_script = false;
    let mut in_root = true;

    for raw in content.lines() {
        let t = raw.trim();
        if t.is_empty() || t.starts_with('#') {
            continue;
        }
        if t.starts_with('[') {
            in_root = false;
            if t == "[script]" || t.starts_with("[script ") {
                has_script = true;
            }
            continue;
        }
        if !in_root {
            continue;
        }
        if let Some((k, v)) = t.split_once('=') {
            let key = k.trim();
            let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
            if key == "name" && name.is_empty() {
                name = val;
            } else if key == "base" {
                base = val;
            }
        }
    }
    (name, base, has_script)
}

#[tauri::command]
fn list_gametype_files(target_dir: Option<String>) -> Result<Vec<InstalledGametypeEntry>, String> {
    let resolved_dir = target_dir
        .filter(|d| !d.trim().is_empty())
        .or_else(detect_opence_gametypes_dir)
        .ok_or_else(|| "No gametypes/ folder configured or detected.".to_string())?;

    let dir_path = Path::new(&resolved_dir);
    if !dir_path.is_dir() {
        return Ok(Vec::new());
    }

    let mut entries = Vec::new();
    let read_dir = fs::read_dir(dir_path).map_err(|e| format!("Failed to read {}: {}", resolved_dir, e))?;
    for item in read_dir.flatten() {
        let path = item.path();
        if !path.is_file() {
            continue;
        }
        let is_toml = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("toml"))
            .unwrap_or(false);
        if !is_toml {
            continue;
        }
        let filename = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        let meta = fs::metadata(&path).ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified_ms = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let content = fs::read_to_string(&path).unwrap_or_default();
        let (parsed_name, base, has_script) = extract_toml_header_meta(&content);
        let name = if parsed_name.is_empty() {
            filename.strip_suffix(".toml").unwrap_or(&filename).to_string()
        } else {
            parsed_name
        };

        entries.push(InstalledGametypeEntry {
            filename,
            path: path.to_string_lossy().to_string(),
            size_bytes,
            modified_ms,
            name,
            base,
            has_script,
        });
    }

    entries.sort_by(|a, b| a.filename.to_lowercase().cmp(&b.filename.to_lowercase()));
    Ok(entries)
}

#[tauri::command]
fn read_gametype_file_path(path: String) -> Result<OpenedGametypeFile, String> {
    let p = Path::new(&path);
    let is_toml = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("toml"))
        .unwrap_or(false);
    if !is_toml {
        return Err("Only .toml gametype files can be opened from the library.".into());
    }
    let content = fs::read_to_string(p).map_err(|e| format!("Failed to read {}: {}", p.display(), e))?;
    let filename = p
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("gametype.toml")
        .to_string();
    Ok(OpenedGametypeFile { filename, content })
}

#[tauri::command]
fn delete_gametype_file_path(path: String, target_dir: Option<String>) -> Result<(), String> {
    let resolved_dir = target_dir
        .filter(|d| !d.trim().is_empty())
        .or_else(detect_opence_gametypes_dir)
        .ok_or_else(|| "No gametypes/ folder configured or detected.".to_string())?;

    let canon_dir = fs::canonicalize(Path::new(&resolved_dir))
        .map_err(|e| format!("Invalid target directory: {}", e))?;
    let canon_file = fs::canonicalize(Path::new(&path))
        .map_err(|e| format!("File not found: {}", e))?;

    if !canon_file.starts_with(&canon_dir) {
        return Err("Refusing to delete file outside configured gametypes/ directory.".into());
    }
    let is_toml = canon_file
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("toml"))
        .unwrap_or(false);
    if !is_toml {
        return Err("Only .toml files can be deleted.".into());
    }

    fs::remove_file(&canon_file).map_err(|e| format!("Delete failed: {}", e))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_platform_label,
            detect_opence_gametypes_dir,
            pick_gametypes_folder,
            launch_opence_client,
            save_gametype_file,
            open_gametype_file,
            inspect_map_file,
            rcon_http_request,
            window_minimize,
            window_toggle_maximize,
            window_is_maximized,
            window_close,
            window_start_dragging,
            list_gametype_files,
            read_gametype_file_path,
            delete_gametype_file_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running OpenCE Gametype Creator");
}
