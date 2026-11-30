use sha2::{Digest, Sha256};
use std::io::Write;

#[derive(Clone, serde::Serialize)]
struct ForkProgress {
    received: u64,
    total: u64,
}

#[derive(serde::Serialize)]
struct ForkAssetStart {
    status: u16,
    bytes: usize,
    url: String,
}

fn fork_url_parts(url: &str) -> Option<reqwest::Url> {
    let parsed = reqwest::Url::parse(url).ok()?;
    if parsed.scheme() != "https" {
        return None;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }
    if let Some(port) = parsed.port() {
        if port != 443 {
            return None;
        }
    }
    Some(parsed)
}

fn fork_host_ok(url: &reqwest::Url) -> bool {
    match url.host_str() {
        Some("objects.githubusercontent.com") | Some("release-assets.githubusercontent.com") => true,
        Some("github.com") => url.path().starts_with("/stevel4857/phoenix/"),
        _ => false,
    }
}

fn fork_repo_asset(url: &str) -> bool {
    match fork_url_parts(url) {
        Some(parsed) => {
            parsed.host_str() == Some("github.com") && parsed.path().starts_with("/stevel4857/phoenix/")
        }
        None => false,
    }
}

fn fork_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 || !fork_host_ok(attempt.url()) {
                return attempt.error(std::io::Error::new(
                    std::io::ErrorKind::PermissionDenied,
                    "host",
                ));
            }
            attempt.follow()
        }))
        .timeout(std::time::Duration::from_secs(600))
        .user_agent("PhoenixCode Fork Update")
        .build()
        .map_err(|err| err.to_string())
}

fn fork_setup_path_ok(dest: &str) -> bool {
    let path = std::path::Path::new(dest);
    let name = match path.file_name().and_then(|value| value.to_str()) {
        Some(value) => value,
        None => return false,
    };
    const PREFIX: &str = "PhoenixForkSetup-";
    if !name.starts_with(PREFIX) || !name.ends_with(".exe") {
        return false;
    }
    let build = &name[PREFIX.len()..name.len() - 4];
    if build.is_empty() || !build.chars().all(|ch| ch.is_ascii_digit()) {
        return false;
    }
    if dest.contains("..") {
        return false;
    }
    let parent = match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent,
        _ => return false,
    };
    let parent_canon = match parent.canonicalize() {
        Ok(value) => value,
        Err(_) => return false,
    };
    let temp_canon = match std::env::temp_dir().canonicalize() {
        Ok(value) => value,
        Err(_) => return false,
    };
    parent_canon == temp_canon
}

#[tauri::command]
async fn download_fork_text(url: String) -> Result<String, String> {
    if !fork_repo_asset(&url) {
        return Err("host".to_string());
    }
    let client = fork_client()?;
    let mut response = client
        .get(&url)
        .send()
        .await
        .map_err(|err| err.to_string())?;
    let final_url = response.url().clone();
    if !fork_host_ok(&final_url) || !response.status().is_success() {
        return Err(if response.status().is_success() {
            "host"
        } else {
            "download"
        }
        .to_string());
    }
    let mut body = Vec::new();
    while body.len() < 262144 {
        match response.chunk().await.map_err(|err| err.to_string())? {
            Some(chunk) => {
                let room = 262144 - body.len();
                let size = chunk.len().min(room);
                body.extend_from_slice(&chunk[..size]);
                if chunk.len() > size {
                    break;
                }
            }
            None => break,
        }
    }
    String::from_utf8(body).map_err(|_| "checksum".to_string())
}

#[tauri::command]
async fn download_fork_setup(window: tauri::Window, url: String, dest: String) -> Result<String, String> {
    if !fork_repo_asset(&url) {
        return Err("host".to_string());
    }
    if !fork_setup_path_ok(&dest) {
        return Err("path".to_string());
    }
    let client = fork_client()?;
    let mut response = client
        .get(&url)
        .send()
        .await
        .map_err(|err| err.to_string())?;
    let final_url = response.url().clone();
    if !fork_host_ok(&final_url) || !response.status().is_success() {
        return Err(if response.status().is_success() {
            "host"
        } else {
            "download"
        }
        .to_string());
    }
    let total = response.content_length().unwrap_or(0);
    let mut file = match std::fs::File::create(&dest) {
        Ok(file) => file,
        Err(err) => return Err(err.to_string()),
    };
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut last_emit: u64 = 0;
    let outcome: Result<String, String> = loop {
        let chunk = match response.chunk().await {
            Ok(chunk) => chunk,
            Err(err) => break Err(err.to_string()),
        };
        let chunk = match chunk {
            Some(chunk) => chunk,
            None => {
                if let Err(err) = file.flush() {
                    break Err(err.to_string());
                }
                break Ok(hex::encode(hasher.finalize()));
            }
        };
        if let Err(err) = file.write_all(&chunk) {
            break Err(err.to_string());
        }
        hasher.update(&chunk);
        received += chunk.len() as u64;
        if total == 0 || received == total || received - last_emit >= 262144 {
            last_emit = received;
            let _ = window.emit(
                "fork-update-progress",
                ForkProgress { received, total },
            );
        }
    };
    if outcome.is_err() {
        let _ = std::fs::remove_file(&dest);
    }
    outcome
}

#[tauri::command]
fn fork_temp_dir() -> Result<String, String> {
    std::env::temp_dir()
        .to_str()
        .map(|value| value.to_string())
        .ok_or_else(|| "download".to_string())
}

#[tauri::command]
fn launch_fork_setup(path: String) -> Result<(), String> {
    if !fork_setup_path_ok(&path) || !std::path::Path::new(&path).is_file() {
        return Err("launch".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x00000008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x00000200;
        Command::new(&path)
            .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
            .spawn()
            .map_err(|err| format!("launch {}", err))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
        Err("launch".to_string())
    }
}

#[tauri::command]
async fn check_fork_asset(url: String) -> Result<ForkAssetStart, String> {
    if !fork_repo_asset(&url) {
        return Err("host".to_string());
    }
    let client = fork_client()?;
    let mut response = client
        .get(&url)
        .header("Range", "bytes=0-1023")
        .send()
        .await
        .map_err(|err| err.to_string())?;
    let final_url = response.url().to_string();
    if !fork_host_ok(response.url()) {
        return Err("host".to_string());
    }
    let status = response.status().as_u16();
    if status != 200 && status != 206 {
        return Err("download".to_string());
    }
    let mut taken = 0usize;
    while taken < 1024 {
        match response.chunk().await.map_err(|err| err.to_string())? {
            Some(chunk) => {
                let need = 1024 - taken;
                taken += chunk.len().min(need);
                if chunk.len() >= need {
                    break;
                }
            }
            None => break,
        }
    }
    if taken == 0 {
        return Err("download".to_string());
    }
    Ok(ForkAssetStart {
        status,
        bytes: taken,
        url: final_url,
    })
}
