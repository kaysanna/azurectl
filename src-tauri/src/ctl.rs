//! Talking to Azurepro's CTL.
//!
//! - Server running (it publishes `saves/active.bin.ctl/ready.json`): every command goes
//!   through that live mailbox, exactly as `scripts/ctl.ps1` does it, minus PowerShell's
//!   startup. The running server validates and applies the edit.
//! - Server offline: lists, inspect and catalog run the compiled server's `ctl` reader
//!   directly; edits run `scripts/ctl.ps1`, which also handles builds and layout checks.
//!
//! AzureCTL never writes the save itself, never terminates the game or server, and never
//! retries a command whose outcome is unknown.

use serde::Serialize;
use std::io::Read;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const SERVER_EXE: &str = "zetsa-gamesv-jp.exe";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAILBOX_TIMEOUT: Duration = Duration::from_secs(40);
const READER_TIMEOUT: Duration = Duration::from_secs(40);
const SCRIPT_TIMEOUT: Duration = Duration::from_secs(75);

#[derive(Serialize, Clone, Debug)]
pub struct CtlResult {
    pub ok: bool,
    pub output: String,
    pub error: String,
    /// "live" | "reader" | "script": how the command was delivered.
    pub via: &'static str,
}

#[derive(Clone, Debug)]
pub struct Checkout {
    /// The `server` folder (the one containing scripts\ctl.ps1).
    pub root: PathBuf,
}

impl Checkout {
    /// Accepts the checkout root or its `server` folder.
    pub fn resolve(selected: &str) -> Result<Checkout, String> {
        let selected = selected.trim().trim_matches('"');
        if selected.is_empty() {
            return Err("Choose your Azurepro folder.".into());
        }
        let mut root = std::path::absolute(selected).map_err(|e| e.to_string())?;
        if root.join("server").join("scripts").join("ctl.ps1").is_file() {
            root = root.join("server");
        }
        if !root.join("scripts").join("ctl.ps1").is_file() {
            return Err("Choose your Azurepro folder, containing server\\scripts\\ctl.ps1.".into());
        }
        let is_server = root.file_name().map(|n| n.eq_ignore_ascii_case("server")).unwrap_or(false);
        if is_server && !root.join("saves").join("active.bin").exists() {
            if let Some(parent) = root.parent() {
                if parent.join("saves").join("active.bin").exists() {
                    return Err("This Azurepro checkout needs its one-time folder migration. Close its game/server and run the top-level build.cmd, then Refresh. Your existing save is still in the old saves folder; AzureCTL has not moved or edited it.".into());
                }
            }
        }
        Ok(Checkout { root })
    }

    pub fn save(&self) -> PathBuf {
        self.root.join("saves").join("active.bin")
    }

    fn control(&self) -> PathBuf {
        self.root.join("saves").join("active.bin.ctl")
    }

    /// Servers for the 1.1 client record their one build in .local/build.json; 1.0 servers
    /// configured for a client keep theirs in the Chiyo build folder.
    fn reader_exe(&self) -> PathBuf {
        let local = self.root.join(".local");
        if local.join("client.json").is_file() && !local.join("build.json").is_file() {
            local.join("chiyo").join("server-build").join("bin").join(SERVER_EXE)
        } else {
            self.root.join("zig-out").join("bin").join(SERVER_EXE)
        }
    }

    /// The running server that owns this checkout's save, if any. A ready.json left
    /// behind by a stopped server is ignored; one owned by another program is refused.
    pub fn live(&self) -> Result<Option<Live>, String> {
        let ready = self.control().join("ready.json");
        let Ok(text) = std::fs::read_to_string(&ready) else { return Ok(None) };
        let v: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}'))
            .map_err(|_| "Invalid live CTL endpoint. Restart this checkout's server once.".to_string())?;
        if v["protocol"].as_i64() != Some(1) {
            return Err("Unsupported live CTL protocol. Restart the server after updating it.".into());
        }
        let instance = v["instance"].as_str().unwrap_or("").to_string();
        if instance.len() != 32 || !instance.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
            return Err("Invalid live CTL endpoint. Restart this checkout's server once.".into());
        }
        let Some(pid) = v["pid"].as_u64().and_then(|p| u32::try_from(p).ok()) else { return Ok(None) };
        let Some(process) = OwnedProcess::open(pid) else { return Ok(None) };
        if !process.alive() {
            return Ok(None);
        }
        let Some(exe) = process.image() else { return Ok(None) };
        if !inside(&exe, &self.root) || !exe.file_name().map(|n| n.eq_ignore_ascii_case(SERVER_EXE)).unwrap_or(false) {
            return Err("Live CTL endpoint does not belong to this checkout. Nothing was changed.".into());
        }
        Ok(Some(Live { instance, exe, process }))
    }

    pub fn is_live(&self) -> bool {
        matches!(self.live(), Ok(Some(_)))
    }

    pub fn run(&self, player: u32, args: &[String]) -> Result<CtlResult, String> {
        validate(args)?;
        let catalog = args[0] == "catalog";
        let live = self.live()?;
        if is_read_only(args) {
            if let Some(live) = &live {
                return if catalog {
                    self.run_reader(&live.exe, player, args)
                } else {
                    self.mailbox(live, player, args, true)
                };
            }
            let exe = self.reader_exe();
            if exe.is_file() {
                return self.run_reader(&exe, player, args);
            }
            return self.run_script(player, args);
        }
        match &live {
            Some(live) if !catalog => self.mailbox(live, player, args, false),
            _ => self.run_script(player, args),
        }
    }

    fn mailbox(&self, live: &Live, player: u32, args: &[String], read: bool) -> Result<CtlResult, String> {
        let folder = self.control();
        let id = unique_id();
        let request = folder.join(format!("{id}.request.json"));
        let response = folder.join(format!("{id}.response.json"));
        let temp = folder.join(format!("{id}.tmp"));
        let mut full = vec![player.to_string()];
        full.extend(args.iter().cloned());
        let body = serde_json::json!({ "instance": live.instance, "args": full }).to_string();
        std::fs::write(&temp, body).map_err(|e| format!("Could not reach the live server: {e}"))?;
        if let Err(e) = std::fs::rename(&temp, &request) {
            let _ = std::fs::remove_file(&temp);
            return Err(format!("Could not reach the live server: {e}"));
        }
        let deadline = Instant::now() + MAILBOX_TIMEOUT;
        loop {
            if response.is_file() {
                break;
            }
            if Instant::now() >= deadline || !live.process.alive() {
                // Removing an unclaimed request cancels it. A claimed one may already be
                // committed, so it is never retried or applied offline instead.
                let _ = std::fs::remove_file(&request);
                return Err(if read {
                    "Live CTL read timed out. Refresh to try again.".into()
                } else {
                    "Live CTL response was interrupted. The command may have applied; inspect the result before retrying. No offline edit was attempted.".into()
                });
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        // The server writes the response atomically; still allow a moment for a reader lock.
        let mut text = None;
        for _ in 0..50 {
            match std::fs::read_to_string(&response) {
                Ok(t) => {
                    text = Some(t);
                    break;
                }
                Err(_) => std::thread::sleep(Duration::from_millis(20)),
            }
        }
        let _ = std::fs::remove_file(&response);
        let text = text.ok_or("Could not read the live server's reply. Refresh and inspect the result before retrying.")?;
        if text.len() > 8 * 1024 * 1024 {
            return Err("Live CTL response is too large.".into());
        }
        let v: serde_json::Value =
            serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| "The live server sent an unreadable reply.".to_string())?;
        let ok = v["ok"].as_bool().unwrap_or(false);
        Ok(CtlResult {
            ok,
            output: v["output"].as_str().unwrap_or("").trim().to_string(),
            error: if ok { String::new() } else { v["error"].as_str().unwrap_or("The server rejected the command.").to_string() },
            via: "live",
        })
    }

    fn run_reader(&self, exe: &Path, player: u32, args: &[String]) -> Result<CtlResult, String> {
        let mut cmd = Command::new(exe);
        cmd.current_dir(&self.root).env("AZUREPRO_SAVE_FILE", self.save()).arg("ctl");
        if args[0] != "catalog" {
            cmd.arg(player.to_string());
        }
        cmd.args(args);
        let (code, out, err) =
            run_process(cmd, READER_TIMEOUT).map_err(|e| if e.is_empty() { "CTL read timed out. Refresh to try again.".into() } else { e })?;
        Ok(finish(code, out, err, "reader"))
    }

    fn run_script(&self, player: u32, args: &[String]) -> Result<CtlResult, String> {
        let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        let program_files = std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".into());
        let ps = Path::new(&windows).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        let mut cmd = Command::new(ps);
        cmd.current_dir(&self.root)
            .env(
                "PSModulePath",
                format!(r"{program_files}\WindowsPowerShell\Modules;{windows}\System32\WindowsPowerShell\v1.0\Modules"),
            )
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(self.root.join("scripts").join("ctl.ps1"));
        if args[0] != "catalog" && args[0] != "help" {
            cmd.arg(player.to_string());
        }
        cmd.args(args);
        let (code, out, err) = run_process(cmd, SCRIPT_TIMEOUT).map_err(|e| {
            if e.is_empty() {
                // Only our PowerShell process was stopped; never the game or server.
                "CTL response was interrupted. The edit may have applied. Refresh and inspect its result before retrying.".into()
            } else {
                e
            }
        })?;
        let out: String = out.lines().filter(|l| !l.starts_with("Diagnostics:")).collect::<Vec<_>>().join("\n");
        Ok(finish(code, out, err, "script"))
    }
}

pub struct Live {
    instance: String,
    exe: PathBuf,
    process: OwnedProcess,
}

/// The server's standalone reader prints successful lists to stderr; the live mailbox
/// prints them to stdout. On success both are output.
fn finish(code: i32, out: String, err: String, via: &'static str) -> CtlResult {
    let (out, err) = (out.trim().to_string(), err.trim().to_string());
    if code == 0 {
        let output = [out, err].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n");
        CtlResult { ok: true, output, error: String::new(), via }
    } else {
        let error = if err.is_empty() { out.clone() } else { err };
        CtlResult { ok: false, output: out, error, via }
    }
}

/// Runs a hidden process, killing only it after `timeout` (then returns Err("")).
fn run_process(mut cmd: Command, timeout: Duration) -> Result<(i32, String, String), String> {
    cmd.creation_flags(CREATE_NO_WINDOW).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("Could not start Azurepro CTL: {e}"))?;
    let mut so = child.stdout.take().unwrap();
    let mut se = child.stderr.take().unwrap();
    let t1 = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = so.read_to_end(&mut b);
        b
    });
    let t2 = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = se.read_to_end(&mut b);
        b
    });
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(String::new());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(e) => return Err(e.to_string()),
        }
    };
    let out = String::from_utf8_lossy(&t1.join().unwrap_or_default()).to_string();
    let err = String::from_utf8_lossy(&t2.join().unwrap_or_default()).to_string();
    Ok((status.code().unwrap_or(-1), out, err))
}

/// Commands that only read. They may use the compiled reader or the live mailbox.
pub fn is_read_only(a: &[String]) -> bool {
    let s: Vec<&str> = a.iter().map(String::as_str).collect();
    match s.as_slice() {
        ["loadout", "preview", ..] => true,
        ["hero" | "gear" | "soul" | "pet", "list"] => true,
        ["hero" | "gear" | "pet", "inspect", _] => true,
        ["catalog", "heroes" | "gear" | "souls" | "sets" | "genes"] => true,
        ["catalog", "heroes" | "gear" | "souls" | "sets" | "genes", _] => true,
        ["world", "difficulty", "list"] => true,
        _ => false,
    }
}

/// Only plain CTL words reach the server or PowerShell.
pub fn validate(args: &[String]) -> Result<(), String> {
    if args.is_empty() || args.len() > 12 {
        return Err("Choose a command first.".into());
    }
    if args[0] == "loadout" {
        if args.len() < 3 || !matches!(args[1].as_str(), "preview" | "apply") || args[2..].iter().any(|s|
            s.len() < 2 || s.len() > 801 || !s.starts_with('x') ||
            !s[1..].bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))) {
            return Err("Invalid optimizer loadout payload.".into());
        }
        return Ok(());
    }
    if !matches!(args[0].as_str(), "hero" | "gear" | "soul" | "pet" | "world" | "catalog") {
        return Err("Unsupported CTL command.".into());
    }
    for a in args {
        let ok = !a.is_empty()
            && a.len() <= 400
            && a.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b',' | b'.'))
            && !(a.starts_with('-') && !a.starts_with("--"));
        if !ok {
            return Err("Complete all action fields with a single value.".into());
        }
    }
    Ok(())
}

fn unique_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static N: AtomicU64 = AtomicU64::new(0);
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
    let n = N.fetch_add(1, Ordering::Relaxed);
    format!("{:032x}", t ^ ((std::process::id() as u128) << 96) ^ ((n as u128) << 64))
}

fn inside(path: &Path, root: &Path) -> bool {
    let p = path.to_string_lossy().to_lowercase();
    let r = root.to_string_lossy().trim_end_matches('\\').to_lowercase() + "\\";
    p.starts_with(&r)
}

// ───────────── native process queries (no admin rights needed) ─────────────

pub struct OwnedProcess(windows_sys::Win32::Foundation::HANDLE);
unsafe impl Send for OwnedProcess {}
unsafe impl Sync for OwnedProcess {}

impl OwnedProcess {
    fn open(pid: u32) -> Option<Self> {
        use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE};
        let h = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE, 0, pid) };
        if h.is_null() { None } else { Some(OwnedProcess(h)) }
    }
    fn alive(&self) -> bool {
        use windows_sys::Win32::System::Threading::WaitForSingleObject;
        unsafe { WaitForSingleObject(self.0, 0) == 258 } // WAIT_TIMEOUT: still running
    }
    fn image(&self) -> Option<PathBuf> {
        use windows_sys::Win32::System::Threading::{QueryFullProcessImageNameW, PROCESS_NAME_WIN32};
        let mut buf = vec![0u16; 32_768];
        let mut len = buf.len() as u32;
        let ok = unsafe { QueryFullProcessImageNameW(self.0, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) };
        if ok == 0 {
            return None;
        }
        Some(PathBuf::from(String::from_utf16_lossy(&buf[..len as usize])))
    }
}

impl Drop for OwnedProcess {
    fn drop(&mut self) {
        unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0) };
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn loadout_payloads_use_only_the_bounded_declarative_protocol() {
        let good = vec!["loadout".into(), "preview".into(), "xeyJmb3JtYXQiOiJhenVyLWxvYWRvdXQvMSJ9".into()];
        assert!(super::validate(&good).is_ok());
        assert!(super::is_read_only(&good));
        let mut apply = good.clone();
        apply[1] = "apply".into();
        assert!(!super::is_read_only(&apply));
        for bad in ["xabc;exit", "xabc'", "x", "xabc=", "x$()"] {
            let mut command = good.clone(); command[2] = bad.into();
            assert!(super::validate(&command).is_err());
        }
        let mut oversized = good;
        oversized[2] = "x".repeat(802);
        assert!(super::validate(&oversized).is_err());
    }
    use super::*;
    fn v(s: &str) -> Vec<String> {
        s.split(' ').map(String::from).collect()
    }

    #[test]
    fn only_reads_bypass_the_wrapper() {
        assert!(is_read_only(&v("hero list")));
        assert!(is_read_only(&v("pet inspect 123")));
        assert!(is_read_only(&v("catalog genes")));
        assert!(is_read_only(&v("world difficulty list")));
        assert!(!is_read_only(&v("hero max 101003")));
        assert!(!is_read_only(&v("soul inspect 1")));
        assert!(!is_read_only(&v("pet add-missing max")));
    }

    #[test]
    fn arguments_are_plain_words() {
        assert!(validate(&v("pet set 42 genes 533001,533004")).is_ok());
        assert!(validate(&v("pet add-missing --max")).is_ok());
        assert!(validate(&v("hero set 101003 level 100")).is_ok());
        for bad in ["help", "hero set 1 level 1;calc", "hero set 1 level -1x", "pet set 1 gene a&b"] {
            assert!(validate(&v(bad)).is_err(), "accepted {bad}");
        }
        assert!(validate(&[]).is_err());
        assert!(validate(&["hero".into(), "".into()]).is_err());
    }

    #[test]
    fn offline_reader_follows_the_server_version() {
        let root = std::env::temp_dir().join(format!("azurectl-reader-{}", std::process::id()));
        let local = root.join(".local");
        std::fs::create_dir_all(&local).unwrap();
        let checkout = super::Checkout { root: root.clone() };
        let plain = root.join("zig-out").join("bin").join(super::SERVER_EXE);
        assert_eq!(checkout.reader_exe(), plain);
        std::fs::write(local.join("client.json"), "{}").unwrap();
        assert!(checkout.reader_exe().starts_with(local.join("chiyo")));
        std::fs::write(local.join("build.json"), "{}").unwrap();
        assert_eq!(checkout.reader_exe(), plain);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn paths_must_sit_inside_the_checkout() {
        assert!(inside(Path::new(r"D:\AP\server\zig-out\bin\zetsa-gamesv-jp.exe"), Path::new(r"d:\ap\server")));
        assert!(!inside(Path::new(r"D:\AP\server2\zetsa-gamesv-jp.exe"), Path::new(r"D:\AP\server")));
    }

    #[test]
    fn failures_keep_their_message() {
        let r = finish(0, "a\n".into(), "b".into(), "reader");
        assert!(r.ok && r.output == "a\nb");
        let r = finish(1, "out".into(), "".into(), "script");
        assert!(!r.ok && r.error == "out");
    }
}
