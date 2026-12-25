//! Read-only account discovery from the active save. Mutations always go through
//! Azurepro's CTL; this module never writes a byte.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::Path;

const MAGIC: &[u8; 8] = b"AZUPSAVE";
const REVISION: u32 = 3_075_915;
const MAX_SIZE: u64 = 67_108_928;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Account {
    pub id: u32,
    pub account: String,
}

fn u16_at(d: &[u8], o: usize) -> u16 {
    u16::from_le_bytes([d[o], d[o + 1]])
}
fn u32_at(d: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(d[o..o + 4].try_into().unwrap())
}
fn u64_at(d: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(d[o..o + 8].try_into().unwrap())
}

pub fn read(path: &Path) -> Result<Vec<Account>, String> {
    let mut f = std::fs::File::open(path).map_err(|e| format!("Could not open the active save: {e}"))?;
    let len = f.metadata().map_err(|e| e.to_string())?.len();
    if !(64..=MAX_SIZE).contains(&len) {
        return Err("Invalid active save size.".into());
    }
    let mut bytes = Vec::with_capacity(len as usize);
    f.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    decode(&bytes)
}

pub fn decode(d: &[u8]) -> Result<Vec<Account>, String> {
    if d.len() < 64 || &d[..8] != MAGIC || u32_at(d, 8) != 1 || u32_at(d, 12) != REVISION {
        return Err("This app requires an official-JP Azurepro active.bin save.".into());
    }
    if u16_at(d, 22) != 0 || u64_at(d, 24) != (d.len() - 64) as u64 {
        return Err("Invalid save header.".into());
    }
    let mut h = Sha256::new();
    h.update(&d[..32]);
    h.update(&d[64..]);
    if h.finalize().as_slice() != &d[32..64] {
        return Err("Save checksum does not match. Wait for the current write to finish, then refresh.".into());
    }
    let count = u32_at(d, 16);
    let preferred_size = u16_at(d, 20) as usize;
    if count > 4096 || preferred_size > 127 || 64 + preferred_size > d.len() {
        return Err("Invalid save account index.".into());
    }
    let preferred = String::from_utf8_lossy(&d[64..64 + preferred_size]).to_string();
    let mut o = 64 + preferred_size;
    let mut out = Vec::new();
    for _ in 0..count {
        if o + 10 > d.len() {
            return Err("Truncated save index.".into());
        }
        let name_size = u16_at(d, o) as usize;
        let size = u64_at(d, o + 2);
        o += 10;
        if name_size == 0 || name_size > 1024 || name_size > d.len() - o || size > (d.len() - o - name_size) as u64 {
            return Err("Invalid save record.".into());
        }
        let name = String::from_utf8_lossy(&d[o..o + name_size]).to_string();
        o += name_size;
        let size = size as usize;
        if let Some(account) = name.strip_prefix("account/by-open-id/") {
            let record = String::from_utf8_lossy(&d[o..o + size]);
            let id = record.lines().find_map(|l| {
                let (k, v) = l.split_once('=')?;
                if k.trim() != "player_id" {
                    return None;
                }
                let v = v.trim();
                if v.is_empty() || !v.bytes().all(|b| b.is_ascii_digit()) {
                    return None;
                }
                v.parse::<u32>().ok()
            });
            if let Some(id) = id.filter(|&i| i != 0) {
                out.push(Account { id, account: account.to_string() });
            }
        }
        o += size;
    }
    if o != d.len() {
        return Err("Unexpected trailing save data.".into());
    }
    out.sort_by(|a, b| (b.account == preferred).cmp(&(a.account == preferred)).then(a.account.cmp(&b.account)));
    // Several logins can share one player; the lists are keyed by player, so keep the first.
    let mut seen = std::collections::HashSet::new();
    out.retain(|a| seen.insert(a.id));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build(preferred: &str, records: &[(&str, &str)]) -> Vec<u8> {
        let mut body = preferred.as_bytes().to_vec();
        for (name, rec) in records {
            body.extend((name.len() as u16).to_le_bytes());
            body.extend((rec.len() as u64).to_le_bytes());
            body.extend(name.as_bytes());
            body.extend(rec.as_bytes());
        }
        let mut d = Vec::new();
        d.extend(MAGIC);
        d.extend(1u32.to_le_bytes());
        d.extend(REVISION.to_le_bytes());
        d.extend((records.len() as u32).to_le_bytes());
        d.extend((preferred.len() as u16).to_le_bytes());
        d.extend(0u16.to_le_bytes());
        d.extend((body.len() as u64).to_le_bytes());
        d.extend([0u8; 32]);
        d.extend(&body);
        let mut h = Sha256::new();
        h.update(&d[..32]);
        h.update(&d[64..]);
        let sum = h.finalize();
        d[32..64].copy_from_slice(&sum);
        d
    }

    #[test]
    fn logins_sharing_a_player_are_listed_once() {
        let d = build(
            "zoe",
            &[
                ("account/by-open-id/alice", "player_id = 2\n"),
                ("account/by-open-id/zoe", "player_id = 2\n"),
                ("account/by-open-id/bob", "player_id = 3\n"),
            ],
        );
        let a = decode(&d).unwrap();
        assert_eq!(a, vec![Account { id: 2, account: "zoe".into() }, Account { id: 3, account: "bob".into() }]);
    }

    #[test]
    fn accounts_are_listed_preferred_first() {
        let d = build(
            "bob",
            &[
                ("account/by-open-id/alice", "x = 1\nplayer_id = 10001\n"),
                ("player/10001", "ignored"),
                ("account/by-open-id/bob", "  player_id = 10002  \n"),
            ],
        );
        let a = decode(&d).unwrap();
        assert_eq!(a, vec![Account { id: 10002, account: "bob".into() }, Account { id: 10001, account: "alice".into() }]);
    }

    #[test]
    fn tampered_or_foreign_saves_are_refused() {
        let mut d = build("", &[("account/by-open-id/a", "player_id = 5")]);
        let last = d.len() - 1;
        d[last] ^= 1;
        assert!(decode(&d).unwrap_err().contains("checksum"));
        let mut d = build("", &[]);
        d[12] ^= 1;
        assert!(decode(&d).is_err());
        assert!(decode(b"short").is_err());
    }
}
