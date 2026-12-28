use serde::Serialize;
use std::process::Command;

/// Hardware hints for the licensing fingerprint. The app hashes these locally;
/// the licence server only ever sees the resulting device id, a friendly name
/// and the platform. Raw MAC addresses never leave the machine.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceIdentity {
    machine_id: Option<String>,
    hostname: Option<String>,
    mac_addresses: Vec<String>,
    os: String,
    arch: String,
}

#[tauri::command]
pub fn device_identity() -> DeviceIdentity {
    DeviceIdentity {
        machine_id: machine_id(),
        hostname: hostname(),
        mac_addresses: mac_addresses(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

fn hostname() -> Option<String> {
    if let Ok(name) = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")) {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    #[cfg(not(windows))]
    {
        if let Ok(name) = std::fs::read_to_string("/etc/hostname") {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

#[cfg(target_os = "linux")]
fn machine_id() -> Option<String> {
    read_trimmed("/etc/machine-id").or_else(|| read_trimmed("/var/lib/dbus/machine-id"))
}

#[cfg(target_os = "macos")]
fn machine_id() -> Option<String> {
    let output = Command::new("ioreg")
        .args(["-rd1", "-c", "IOPlatformExpertDevice"])
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let line = text.lines().find(|line| line.contains("IOPlatformUUID"))?;
    // "IOPlatformUUID" = "00000000-0000-..."
    line.rsplit('"')
        .nth(1)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

#[cfg(windows)]
fn machine_id() -> Option<String> {
    use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
    use winreg::RegKey;

    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags("SOFTWARE\\Microsoft\\Cryptography", KEY_READ | KEY_WOW64_64KEY)
        .ok()?
        .get_value::<String, _>("MachineGuid")
        .ok()
        .filter(|value| !value.trim().is_empty())
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn machine_id() -> Option<String> {
    // iOS and Android do not expose a stable hardware identifier to apps.
    None
}

#[cfg(not(windows))]
fn read_trimmed(path: &str) -> Option<String> {
    std::fs::read_to_string(path)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

#[cfg(target_os = "linux")]
fn mac_addresses() -> Vec<String> {
    let mut found = Vec::new();
    let Ok(entries) = std::fs::read_dir("/sys/class/net") else {
        return found;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == "lo" {
            continue;
        }
        if let Ok(address) = std::fs::read_to_string(entry.path().join("address")) {
            push_mac(&mut found, &address);
        }
        if found.len() >= 8 {
            break;
        }
    }
    found
}

#[cfg(target_os = "macos")]
fn mac_addresses() -> Vec<String> {
    let mut found = Vec::new();
    let Ok(output) = Command::new("ifconfig").output() else {
        return found;
    };
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        if let Some(address) = line.trim().strip_prefix("ether ") {
            push_mac(&mut found, address);
        }
        if found.len() >= 8 {
            break;
        }
    }
    found
}

#[cfg(windows)]
fn mac_addresses() -> Vec<String> {
    let mut found = Vec::new();
    let Ok(output) = Command::new("getmac").args(["/fo", "csv", "/nh"]).output() else {
        return found;
    };
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        if let Some(first) = line.split(',').next() {
            let address = first.trim().trim_matches('"').replace('-', ":");
            push_mac(&mut found, &address);
        }
        if found.len() >= 8 {
            break;
        }
    }
    found
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn mac_addresses() -> Vec<String> {
    Vec::new()
}

fn push_mac(found: &mut Vec<String>, raw: &str) {
    let address = raw.trim().to_ascii_lowercase();
    let octets: Vec<&str> = address.split(':').collect();
    if octets.len() != 6
        || octets
            .iter()
            .any(|octet| octet.len() != 2 || !octet.chars().all(|c| c.is_ascii_hexdigit()))
    {
        return;
    }
    let first = u8::from_str_radix(octets[0], 16).unwrap_or(0);
    // Skip multicast/broadcast and the all-zero placeholder.
    if first & 1 != 0 || address == "00:00:00:00:00:00" {
        return;
    }
    if !found.contains(&address) {
        found.push(address);
    }
}
