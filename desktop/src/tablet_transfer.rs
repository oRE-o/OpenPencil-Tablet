//! One user-initiated transfer, restricted to a literal tailnet peer. No background work,
//! ambient proxy, redirect, stored credentials or automatic retries.
use reqwest::{Client, Response, StatusCode};
use sha2::{Digest, Sha256};
use std::{net::Ipv4Addr, time::Duration};
use tauri::{AppHandle, Manager, Webview};

const MAX_BYTES: usize = 128 * 1024 * 1024;
const UNREACHABLE: &str = "Check Tailscale and the transfer server.";
const MISMATCH: &str = "The copy could not be verified.";

fn peer(webview: &Webview, host: &str) -> Result<(Client, String), String> {
    crate::files::grants::from_editor(webview.label())?;
    let ip = host.parse::<Ipv4Addr>().map_err(|_| "Invalid peer")?;
    let [100, 64..=127, _, _] = ip.octets() else {
        return Err("Use a Tailscale IPv4 address.".into());
    };
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    Ok((client, format!("http://{ip}:8773")))
}

async fn bounded(mut response: Response, limit: usize) -> Result<Vec<u8>, String> {
    if response.status() != StatusCode::OK {
        return Err(format!("Download failed ({}).", response.status()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| UNREACHABLE)? {
        if chunk.len() > limit - bytes.len() {
            return Err("File too large.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn tablet_versions(webview: Webview, host: String) -> Result<String, String> {
    let (client, base) = peer(&webview, &host)?;
    let response = client.get(format!("{base}/versions")).send().await.map_err(|_| UNREACHABLE)?;
    String::from_utf8(bounded(response, 512 * 1024).await?).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn tablet_download(
    webview: Webview,
    host: String,
    digest: String,
) -> Result<tauri::ipc::Response, String> {
    let (client, base) = peer(&webview, &host)?;
    if digest.len() != 64 || !digest.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid revision.".into());
    }
    let response = client.get(format!("{base}/copy/{digest}.fig"))
        .send().await.map_err(|_| UNREACHABLE)?;
    let bytes = bounded(response, MAX_BYTES).await?;
    if hex::encode(Sha256::digest(&bytes)) != digest {
        return Err(MISMATCH.into());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn tablet_upload(
    app: AppHandle,
    webview: Webview,
    host: String,
    token: String,
    name: String,
) -> Result<(), String> {
    let (client, base) = peer(&webview, &host)?;
    if token.len() != 36 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid transfer.".into());
    }
    let directory = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let path = directory.join(format!("tablet-sync-{token}.fig"));
    let (bytes, digest) = tauri::async_runtime::spawn_blocking(move || {
        let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
        if !meta.is_file() || meta.len() > MAX_BYTES as u64 {
            return Err("Choose a design up to 128 MiB.".to_string());
        }
        let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
        let digest = hex::encode(Sha256::digest(&bytes));
        Ok((bytes, digest))
    }).await.map_err(|e| e.to_string())??;
    let response = client.post(format!("{base}/sync"))
        .header("Content-Type", "application/octet-stream")
        .header("X-OpenPencil-Name", name)
        .header("X-OpenPencil-SHA256", &digest)
        .body(bytes).send().await.map_err(|_| UNREACHABLE)?;
    if response.status() != StatusCode::CREATED {
        return Err(format!("Upload failed ({}).", response.status()));
    }
    if response.headers().get("X-OpenPencil-SHA256").and_then(|h| h.to_str().ok()) != Some(digest.as_str()) {
        return Err(MISMATCH.into());
    }
    Ok(())
}
