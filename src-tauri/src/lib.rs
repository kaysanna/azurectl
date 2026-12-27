//! AzureCTL back end: checkout discovery, account listing, CTL delivery and self-update.

mod ctl;
mod logs;
mod save;
mod selfupdate;

use serde::Serialize;
use std::path::PathBuf;

static UPDATER: std::sync::LazyLock<selfupdate::Updater> = std::sync::LazyLock::new(selfupdate::Updater::new);

pub fn apply_update_from_args(args: &[String]) -> bool {
    selfupdate::apply_from_args(args)
}

/// %LOCALAPPDATA%\AzureCTL\settings.json, shared with the 0.1.x app so the folder carries over.
fn settings_path() -> PathBuf {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| ".".into());
    PathBuf::from(local).join("AzureCTL").join("settings.json")
}

fn saved_root() -> Option<String> {
    let text = std::fs::read_to_string(settings_path()).ok()?;
    let v: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    v["root"].as_str().filter(|s| !s.is_empty()).map(String::from)
}

fn save_root(root: &str) -> Result<(), String> {
    save_setting("root", root)
}

fn save_setting(key: &str, value: &str) -> Result<(), String> {
    let path = settings_path();
    let mut v: serde_json::Value = std::fs::read_to_string(&path)
        .ok()
        .and_then(|t| serde_json::from_str(t.trim_start_matches('\u{feff}')).ok())
        .filter(|v: &serde_json::Value| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}));
    v[key] = serde_json::Value::String(value.to_string());
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&path, v.to_string()).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct LaunchInfo {
    version: &'static str,
    root: Option<String>,
}

#[tauri::command]
fn launch_info() -> LaunchInfo {
    let args: Vec<String> = std::env::args().collect();
    let arg_root = args.windows(2).find(|w| w[0] == "--root").map(|w| w[1].clone());
    LaunchInfo { version: selfupdate::current_version(), root: arg_root.or_else(saved_root) }
}

#[derive(Serialize)]
struct Connection {
    server: String,
    save: String,
    accounts: Vec<save::Account>,
    live: bool,
    settings_saved: bool,
}

#[tauri::command]
async fn connect(root: String) -> Result<Connection, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let co = ctl::Checkout::resolve(&root)?;
        let accounts = save::read(&co.save())?;
        if accounts.is_empty() {
            return Err("No player exists in this save yet. Log into Azurepro once, then refresh.".into());
        }
        let settings_saved = save_root(root.trim()).is_ok();
        Ok(Connection {
            server: co.root.to_string_lossy().to_string(),
            save: co.save().to_string_lossy().to_string(),
            accounts,
            live: co.is_live(),
            settings_saved,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn live_status(root: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || ctl::Checkout::resolve(&root).map(|c| c.is_live()).unwrap_or(false))
        .await
        .unwrap_or(false)
}

#[tauri::command]
async fn run_ctl(root: String, player: u32, args: Vec<String>) -> Result<ctl::CtlResult, String> {
    tauri::async_runtime::spawn_blocking(move || ctl::Checkout::resolve(&root)?.run(player, &args))
        .await
        .map_err(|e| e.to_string())?
}

fn logs_folder() -> Option<String> {
    let text = std::fs::read_to_string(settings_path()).ok()?;
    let v: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    v["logs"].as_str().filter(|s| std::path::Path::new(s).is_dir()).map(String::from)
}

#[tauri::command]
fn set_logs_folder(folder: String) -> Result<(), String> {
    save_setting("logs", &folder)
}

#[tauri::command]
async fn list_logs(root: String) -> Result<Vec<logs::LogFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let launcher = PathBuf::from(std::env::var("APPDATA").unwrap_or_default()).join("com.kaysanlauncher.app").join("config.json");
        logs::list(&root, logs_folder(), &launcher)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn read_log(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || logs::read(&path).map(tauri::ipc::Response::new))
        .await
        .map_err(|e| e.to_string())?
}

/// Personal backgrounds: %LOCALAPPDATA%\AzureCTL\backgrounds.
fn backgrounds_dir() -> PathBuf {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_else(|_| ".".into());
    PathBuf::from(local).join("AzureCTL").join("backgrounds")
}

#[derive(Serialize)]
struct Background {
    path: String,
    name: String,
}

/// Pictures the player added to their backgrounds folder.
#[tauri::command]
fn list_backgrounds() -> Vec<Background> {
    let Ok(entries) = std::fs::read_dir(backgrounds_dir()) else { return vec![] };
    let mut out: Vec<Background> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|x| x.to_str())
                    .map(|x| matches!(x.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "avif"))
                    .unwrap_or(false)
        })
        .take(500)
        .map(|p| Background {
            name: p.file_stem().map(|s| s.to_string_lossy().replace('_', " ")).unwrap_or_default(),
            path: p.to_string_lossy().to_string(),
        })
        .collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

#[tauri::command]
fn open_backgrounds_folder() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let dir = backgrounds_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::process::Command::new("explorer.exe").arg(&dir).creation_flags(0x0800_0000).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn self_update_status() -> selfupdate::UpdateStatus {
    UPDATER.status()
}

#[tauri::command]
fn self_update_check(app: tauri::AppHandle) {
    UPDATER.check(app);
}

#[tauri::command]
fn self_update_restart(app: tauri::AppHandle) -> Result<(), String> {
    UPDATER.restart_now(&app)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    selfupdate::cleanup_stages();
    let args: Vec<String> = std::env::args().collect();
    // The 0.1.x installer restarts the new EXE with --updated; --skip-update follows a failed install.
    let auto_update = !args.iter().any(|a| a == "--skip-update" || a == "--updated");
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            if auto_update {
                UPDATER.check(app.handle().clone());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            launch_info,
            connect,
            live_status,
            run_ctl,
            list_logs,
            read_log,
            set_logs_folder,
            list_backgrounds,
            open_backgrounds_folder,
            self_update_status,
            self_update_check,
            self_update_restart
        ])
        .build(tauri::generate_context!())
        .expect("error while starting AzureCTL")
        .run(|_app, event| {
            // A downloaded update installs after AzureCTL closes.
            if let tauri::RunEvent::Exit = event {
                UPDATER.on_exit();
            }
        });
}
