//! Fonts the Android picker grants for this session are copied into app-private storage.
use fontique::{Blob, Collection, CollectionOptions};
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

static DIRECTORY: OnceLock<PathBuf> = OnceLock::new();
static IMPORT: Mutex<()> = Mutex::new(());
const MAX_BYTES: u64 = 32 * 1024 * 1024;

pub fn set_directory(directory: PathBuf) {
    let _ = DIRECTORY.set(directory);
}

pub fn add_local_fonts(mut collection: Collection) -> Collection {
    if let Some(directory) = DIRECTORY.get() {
        collection.load_fonts_from_paths([directory]);
    }
    collection
}

fn copy_font(app: &AppHandle, directory: &Path, uri: &str) -> Result<(), String> {
    let url = url::Url::parse(uri).map_err(|e| e.to_string())?;
    if url.scheme() != "content" {
        return Err("Expected an Android document".into());
    }
    let mut options = OpenOptions::new();
    options.read(true);
    let file = app.fs().open(FilePath::Url(url), options).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES || !(bytes.starts_with(b"OTTO") || bytes.starts_with(&[0, 1, 0, 0])) {
        return Err("Invalid or oversized font".into());
    }

    // Validate with the same parser that supplies the picker. Never use a provider's
    // file name as a path or overwrite a font the renderer may have mapped.
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    let path = directory.join(format!("{:016x}.sfnt", hasher.finish()));
    if path.exists() {
        return if fs::read(&path).is_ok_and(|found| found == bytes) {
            Ok(())
        } else {
            Err("Font already exists with different contents".into())
        };
    }
    let data = Blob::new(Arc::new(bytes));
    let mut check = Collection::new(CollectionOptions { shared: false, system_fonts: false });
    if check.register_fonts(data.clone(), None).is_empty() {
        return Err("No supported font face".into());
    }
    let stage = directory.with_extension("partial");
    fs::write(&stage, data.as_ref()).map_err(|e| e.to_string())?;
    fs::rename(stage, path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn import_tablet_fonts(app: AppHandle, uris: Vec<String>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = IMPORT.lock().map_err(|e| e.to_string())?;
        let directory = DIRECTORY.get().ok_or("Font directory unavailable")?;
        fs::create_dir_all(directory).map_err(|e| e.to_string())?;
        let count = uris.iter().filter(|uri| copy_font(&app, directory, uri).is_ok()).count();
        if count > 0 {
            super::catalog::rescan();
            app.emit(super::watch::FONTS_CHANGED_EVENT, ()).map_err(|e| e.to_string())?;
        }
        Ok(count)
    })
    .await
    .map_err(|e| e.to_string())?
}
