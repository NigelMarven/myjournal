#[cfg(not(any(target_os = "android", target_os = "ios")))]
use serde::{Deserialize, Serialize};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::fs;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::path::PathBuf;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, PhysicalPosition, PhysicalSize, WindowEvent,
};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
static MINIMIZE_TO_TRAY: AtomicBool = AtomicBool::new(true);
#[cfg(not(any(target_os = "android", target_os = "ios")))]
static QUITTING: AtomicBool = AtomicBool::new(false);

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[derive(Debug, Clone, Serialize, Deserialize)]
struct SavedWindowState {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn state_file_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_local_data_dir().ok()?;
    let _ = fs::create_dir_all(&dir);
    Some(dir.join("window-state.json"))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn restore_window_state(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    let Some(path) = state_file_path(app) else {
        return;
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return;
    };
    let Ok(st) = serde_json::from_str::<SavedWindowState>(&raw) else {
        return;
    };
    if st.width >= 390 && st.height >= 640 && st.width <= 7680 && st.height <= 4320 {
        let _ = window.set_size(PhysicalSize::new(st.width, st.height));
    }
    let pos_visible = if let Ok(monitors) = window.available_monitors() {
        monitors.iter().any(|m| {
            let mp = m.position();
            let ms = m.size();
            let mx0 = mp.x;
            let my0 = mp.y;
            let mx1 = mp.x + ms.width as i32;
            let my1 = mp.y + ms.height as i32;
            st.x + 80 > mx0 && st.x < mx1 - 80 && st.y >= my0 - 20 && st.y < my1 - 60
        })
    } else {
        st.x > -32000 && st.y > -32000 && st.x < 32000 && st.y < 32000
    };
    if pos_visible {
        let _ = window.set_position(PhysicalPosition::new(st.x, st.y));
    } else {
        let _ = window.center();
    }
    if st.maximized {
        let _ = window.maximize();
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn persist_window_state(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let Some(path) = state_file_path(app) else {
        return;
    };
    let maximized = window.is_maximized().unwrap_or(false);
    let Ok(pos) = window.outer_position() else {
        return;
    };
    let Ok(size) = window.inner_size() else {
        return;
    };
    if size.width < 390 || size.height < 640 {
        return;
    }
    let state = SavedWindowState {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        maximized,
    };
    if let Ok(json) = serde_json::to_string_pretty(&state) {
        let _ = fs::write(path, json);
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn save_backup_file(filename: String, content: String) -> Result<bool, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let clean_name = if filename.trim().is_empty() {
            "myjournal-backup.json".to_string()
        } else {
            filename
        };
        let picked = rfd::FileDialog::new()
            .set_title("Сохранить файл MyJournal")
            .set_file_name(&clean_name)
            .add_filter("Backup / Markdown", &["json", "md", "txt"])
            .save_file();
        if let Some(path) = picked {
            fs::write(path, content).map_err(|e| e.to_string())?;
            return Ok(true);
        }
        return Ok(false);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (filename, content);
        Ok(false)
    }
}

#[tauri::command]
fn toggle_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let is_fs = window.is_fullscreen().map_err(|e| e.to_string())?;
        window.set_fullscreen(!is_fs).map_err(|e| e.to_string())?;
        return Ok(!is_fs);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = window;
        Ok(false)
    }
}

#[tauri::command]
fn set_minimize_to_tray(enabled: bool) {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        MINIMIZE_TO_TRAY.store(enabled, Ordering::Relaxed);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = enabled;
    }
}

#[tauri::command]
fn set_tray_tooltip(app: tauri::AppHandle, text: String) {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if let Some(tray) = app.tray_by_id("main-tray") {
            let label = if text.trim().is_empty() {
                "MyJournal 2.0".to_string()
            } else {
                text
            };
            let _ = tray.set_tooltip(Some(label));
        }
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, text);
    }
}

#[tauri::command]
fn send_native_notification(title: String, body: String) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;

        let ps_script = r#"
$ErrorActionPreference = 'SilentlyContinue'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$escTitle = [System.Security.SecurityElement]::Escape([string]$env:MJ_NOTIF_TITLE)
$escBody = [System.Security.SecurityElement]::Escape([string]$env:MJ_NOTIF_BODY)
$xmlStr = "<toast><visual><binding template='ToastGeneric'><text>$escTitle</text><text>$escBody</text></binding></visual></toast>"
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml($xmlStr)
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('com.myjournal.app')
$notifier.Show($toast)
"#;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let _ = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                ps_script,
            ])
            .env("MJ_NOTIF_TITLE", &title)
            .env("MJ_NOTIF_BODY", &body)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(true);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (title, body);
        Ok(false)
    }
}

#[cfg(target_os = "windows")]
fn is_allowed_github_url(url: &reqwest::Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let h = host.to_ascii_lowercase();
    h == "github.com" || h.ends_with(".githubusercontent.com")
}

#[tauri::command]
async fn install_windows_update(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    url: String,
    expected_sha256: Option<String>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use futures_util::StreamExt;
        use sha2::{Digest, Sha256};
        use std::io::Write;
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        use std::time::{Duration, Instant};

        let parsed_url = reqwest::Url::parse(&url)
            .map_err(|_| "Некорректная ссылка на обновление".to_string())?;
        if !is_allowed_github_url(&parsed_url) {
            return Err("Разрешены только HTTPS-ссылки с github.com".into());
        }

        let clean_sha = expected_sha256
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());
        if let Some(ref s) = clean_sha {
            if s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("Некорректный формат SHA-256 контрольной суммы".into());
            }
        }

        let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
        if let Some(parent) = current_exe.parent() {
            let probe = parent.join(format!(".myjournal-update-test-{}.tmp", std::process::id()));
            match fs::File::create(&probe) {
                Ok(_) => {
                    let _ = fs::remove_file(&probe);
                }
                Err(_) => {
                    return Err(
                        "Нет прав на запись в папку с MyJournal.exe (перенеси файл из Program Files или запусти от имени администратора)".into()
                    );
                }
            }
        }

        let tmp_dir = std::env::temp_dir();
        let staged_exe = tmp_dir.join(format!("MyJournal-update-{}.exe", std::process::id()));

        let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 6 {
                attempt.error("Слишком много перенаправлений")
            } else if !is_allowed_github_url(attempt.url()) {
                attempt.error("Перенаправление на неразрешённый домен")
            } else {
                attempt.follow()
            }
        });

        let client = reqwest::Client::builder()
            .user_agent("MyJournal-Updater/2.0")
            .connect_timeout(Duration::from_secs(20))
            .timeout(Duration::from_secs(300))
            .redirect(redirect_policy)
            .build()
            .map_err(|e| format!("HTTP клиент: {e}"))?;

        let resp = client
            .get(parsed_url)
            .send()
            .await
            .map_err(|e| format!("Ошибка загрузки: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("Сервер вернул статус {}", resp.status()));
        }

        let total = resp.content_length().unwrap_or(0);
        let mut file =
            fs::File::create(&staged_exe).map_err(|e| format!("Не удалось создать файл: {e}"))?;
        let mut stream = resp.bytes_stream();
        let mut downloaded: u64 = 0;
        let mut header = [0u8; 2];
        let mut header_filled = 0usize;
        let mut hasher = Sha256::new();
        let mut last_emit = Instant::now();

        let download_res: Result<(), String> = async {
            while let Some(chunk) = stream.next().await {
                let data = chunk.map_err(|e| format!("Сбой при скачивании: {e}"))?;
                if header_filled < 2 {
                    let take = (2 - header_filled).min(data.len());
                    header[header_filled..header_filled + take].copy_from_slice(&data[..take]);
                    header_filled += take;
                }
                hasher.update(&data);
                file.write_all(&data)
                    .map_err(|e| format!("Ошибка записи: {e}"))?;
                downloaded += data.len() as u64;

                if last_emit.elapsed().as_millis() >= 100 || (total > 0 && downloaded >= total) {
                    last_emit = Instant::now();
                    let pct = if total > 0 {
                        ((downloaded as f64 / total as f64) * 100.0).round() as u32
                    } else {
                        0
                    };
                    let js = format!(
                        "window.__myjournalUpdateProgress && window.__myjournalUpdateProgress({pct}, {downloaded}, {total});"
                    );
                    let _ = window.eval(&js);
                }
            }
            file.flush().map_err(|e| e.to_string())?;
            Ok(())
        }
        .await;
        drop(file);

        if let Err(err) = download_res {
            let _ = fs::remove_file(&staged_exe);
            return Err(err);
        }

        if header != *b"MZ" || downloaded < 500_000 {
            let _ = fs::remove_file(&staged_exe);
            return Err("Скачанный файл повреждён или не является исполняемым файлом Windows".into());
        }

        if let Some(expected) = clean_sha {
            let actual: String = hasher
                .finalize()
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect();
            if actual != expected {
                let _ = fs::remove_file(&staged_exe);
                return Err("Контрольная сумма SHA-256 обновления не совпала — установка отменена".into());
            }
        }

        let _ = window.eval("window.__myjournalUpdateStatus && window.__myjournalUpdateStatus('installing', '');");

        let ps_path = tmp_dir.join(format!("myjournal-apply-update-{}.ps1", std::process::id()));
        let ps_script = r#"param(
  [Parameter(Mandatory=$true)][string]$Source,
  [Parameter(Mandatory=$true)][string]$Target,
  [Parameter(Mandatory=$true)][int]$TargetPid
)
$ErrorActionPreference = 'SilentlyContinue'
for ($i = 0; $i -lt 45; $i++) {
  if (-not (Get-Process -Id $TargetPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 500
}
$backup = "$Target.old"
for ($i = 0; $i -lt 20; $i++) {
  try {
    if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $Target) { Move-Item -LiteralPath $Target -Destination $backup -Force -ErrorAction Stop }
    Copy-Item -LiteralPath $Source -Destination $Target -Force -ErrorAction Stop
    Remove-Item -LiteralPath $Source -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
    break
  } catch {
    if ((-not (Test-Path -LiteralPath $Target)) -and (Test-Path -LiteralPath $backup)) {
      Move-Item -LiteralPath $backup -Destination $Target -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Milliseconds 700
  }
}
if (Test-Path -LiteralPath $Target) {
  Start-Process -FilePath $Target
}
Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
"#;
        fs::write(&ps_path, ps_script).map_err(|e| format!("Скрипт обновления: {e}"))?;

        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                &ps_path.to_string_lossy(),
                "-Source",
                &staged_exe.to_string_lossy(),
                "-Target",
                &current_exe.to_string_lossy(),
                "-TargetPid",
                &std::process::id().to_string(),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| {
                let _ = fs::remove_file(&ps_path);
                let _ = fs::remove_file(&staged_exe);
                format!("Не удалось запустить установщик: {e}")
            })?;

        QUITTING.store(true, Ordering::Relaxed);
        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, window, url, expected_sha256);
        Err("Доступно только на Windows".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        show_main_window(app);
    }));

    builder
        .invoke_handler(tauri::generate_handler![
            save_backup_file,
            toggle_fullscreen,
            set_minimize_to_tray,
            set_tray_tooltip,
            send_native_notification,
            install_windows_update
        ])
        .setup(|app| {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                // Build system tray icon + context menu
                let open_item = MenuItem::with_id(app, "open", "Открыть MyJournal", true, None::<&str>)?;
                let focus_item = MenuItem::with_id(app, "focus", "Перейти в Фокус", true, None::<&str>)?;
                let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&open_item, &focus_item, &quit_item])?;

                let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                    .tooltip("MyJournal 2.0")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app_handle, event| match event.id.as_ref() {
                        "open" => show_main_window(app_handle),
                        "focus" => {
                            show_main_window(app_handle);
                            if let Some(w) = app_handle.get_webview_window("main") {
                                let _ = w.eval("window.__mjOpenFocusTab && window.__mjOpenFocusTab();");
                            }
                        }
                        "quit" => {
                            QUITTING.store(true, Ordering::Relaxed);
                            app_handle.exit(0);
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            show_main_window(tray.app_handle());
                        }
                    });

                if let Some(icon) = app.default_window_icon().cloned() {
                    tray_builder = tray_builder.icon(icon);
                }
                let _ = tray_builder.build(app);

                if let Some(window) = app.get_webview_window("main") {
                    restore_window_state(app.handle(), &window);
                    let app_handle = app.handle().clone();
                    let win_clone = window.clone();
                    window.on_window_event(move |event| match event {
                        WindowEvent::CloseRequested { api, .. } => {
                            persist_window_state(&app_handle, &win_clone);
                            if !QUITTING.load(Ordering::Relaxed)
                                && MINIMIZE_TO_TRAY.load(Ordering::Relaxed)
                            {
                                api.prevent_close();
                                let _ = win_clone.hide();
                            }
                        }
                        WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                            persist_window_state(&app_handle, &win_clone);
                        }
                        _ => {}
                    });
                }
            }
            let _ = app;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running MyJournal");
}
