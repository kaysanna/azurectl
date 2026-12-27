//! Combat logs written by Azurepro's logger: `<game>\Combat Logs\<day>\<battle>\combat-log.json`.
//! Read only.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const LOG_FILE: &str = "combat-log.json";
const MAX_LOG_BYTES: u64 = 1024 * 1024 * 1024;

#[derive(Serialize, Debug)]
pub struct LogFile {
    pub path: String,
    pub name: String,
    pub group: String,
    pub modified: u64,
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(std::fs::read_to_string(path).ok()?.trim_start_matches('\u{feff}')).ok()
}

/// Game folders remembered by Kaysan Launcher and by the checkout's own play.cmd.
fn game_folders(root: &str, launcher_config: &Path) -> Vec<PathBuf> {
    let mut out = vec![];
    if let Some(v) = read_json(launcher_config) {
        let game = &v["games"]["azurepro"];
        out.extend(game["client_path"].as_str().map(PathBuf::from));
        if let Some(branches) = game["branch_clients"].as_object() {
            out.extend(branches.values().filter_map(|b| b.as_str()).map(PathBuf::from));
        }
    }
    let root = Path::new(root.trim().trim_matches('"'));
    for dir in [Some(root), root.parent()].into_iter().flatten() {
        if let Some(client) = read_json(&dir.join(".local").join("client.json")).and_then(|v| v["client"].as_str().map(PathBuf::from)) {
            out.push(client);
        }
    }
    out
}

fn scan(dir: &Path, base: &Path, depth: u8, label: &str, out: &mut Vec<LogFile>) {
    let file = dir.join(LOG_FILE);
    if let Ok(meta) = file.metadata() {
        let day = dir.parent().and_then(|p| p.strip_prefix(base).ok()).map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
        out.push(LogFile {
            path: file.to_string_lossy().to_string(),
            name: dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
            group: [label, &day].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · "),
            modified: meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0),
        });
        return;
    }
    if depth == 0 {
        return;
    }
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        // .raw, .tools and .diagnostics hold the logger's own files.
        if !entry.file_name().to_string_lossy().starts_with('.') && entry.path().is_dir() {
            scan(&entry.path(), base, depth - 1, label, out);
        }
    }
}

/// Newest battle first. A chosen folder replaces the discovered ones.
pub fn list(root: &str, chosen: Option<String>, launcher_config: &Path) -> Vec<LogFile> {
    let folders: Vec<PathBuf> = match chosen {
        Some(dir) => vec![PathBuf::from(dir)],
        None => game_folders(root, launcher_config),
    };
    let mut seen = HashSet::new();
    let folders: Vec<PathBuf> = folders
        .into_iter()
        .map(|d| if d.join("Combat Logs").is_dir() { d.join("Combat Logs") } else { d })
        .filter(|d| d.is_dir() && d.file_name().is_some())
        .filter(|d| seen.insert(d.to_string_lossy().to_lowercase()))
        .collect();
    let mut out = vec![];
    for dir in &folders {
        let game = dir.parent().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        scan(dir, dir, 3, if folders.len() > 1 { &game } else { "" }, &mut out);
    }
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    out
}

pub fn read(path: &str) -> Result<Vec<u8>, String> {
    let path = Path::new(path);
    if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("json")) {
        return Err("Choose a combat-log.json file.".into());
    }
    let meta = path.metadata().map_err(|e| format!("Could not open the log: {e}"))?;
    if meta.len() > MAX_LOG_BYTES {
        return Err("This file is too large to open.".into());
    }
    std::fs::read(path).map_err(|e| format!("Could not open the log: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_battles_in_every_game_folder_and_skips_the_loggers_own() {
        let base = std::env::temp_dir().join(format!("azurectl-logs-{}", std::process::id()));
        let write = |p: PathBuf| {
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, "{}").unwrap();
        };
        for game in ["one", "two"] {
            write(base.join(game).join("Combat Logs").join("2026-12-26").join("Shalle, Abby - 10").join(LOG_FILE));
            write(base.join(game).join("Combat Logs").join(".diagnostics").join("x").join(LOG_FILE));
        }
        let config = base.join("config.json");
        let doc = serde_json::json!({"games": {"azurepro": {"client_path": base.join("one"), "branch_clients": {"client-1.1": base.join("two")}}}});
        std::fs::write(&config, doc.to_string()).unwrap();

        let found = list("", None, &config);
        assert_eq!(found.len(), 2, "{found:?}");
        assert_eq!(found[0].name, "Shalle, Abby - 10");
        assert!(found.iter().any(|f| f.group == "one · 2026-12-26"), "{found:?}");

        let chosen = list("", Some(base.join("two").to_string_lossy().to_string()), &config);
        assert_eq!(chosen.len(), 1);
        assert_eq!(chosen[0].group, "2026-12-26");
        assert_eq!(read(&chosen[0].path).unwrap(), b"{}");
        assert!(read("C:\\Windows\\win.ini").is_err());
        std::fs::remove_dir_all(&base).unwrap();
    }
}
