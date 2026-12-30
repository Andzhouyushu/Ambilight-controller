use std::fs;
use std::path::PathBuf;

use tauri::Manager;

use crate::types::AppConfig;

pub fn load_or_init(app: &tauri::AppHandle) -> (AppConfig, PathBuf) {
    // 便携模式：exe 同目录存在 portable.txt 或 config.json 时，配置放 exe 旁边
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.to_path_buf()));

    let use_portable = exe_dir
        .as_ref()
        .map(|d| d.join("portable.txt").exists() || d.join("config.json").exists())
        .unwrap_or(false);

    let dir = if use_portable {
        exe_dir.unwrap_or_else(|| PathBuf::from("."))
    } else {
        app.path()
            .app_config_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
    };

    let _ = fs::create_dir_all(&dir);
    let path = dir.join("config.json");

    let config = if path.exists() {
        fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<AppConfig>(&s).ok())
            .unwrap_or_default()
    } else {
        AppConfig::default()
    };

    let _ = save_config(&config, &path);
    (config, path)
}

pub fn save_config(config: &AppConfig, path: &PathBuf) -> Result<(), String> {
    let json = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())?;
    Ok(())
}