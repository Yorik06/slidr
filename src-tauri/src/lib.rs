//! Slidr native core: window management, plugins and IPC commands.

mod fsio;
mod open_file;

use open_file::PendingOpen;
use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all())
                .with_denylist(&["audience"])
                .build(),
        )
        .manage(PendingOpen::default())
        .setup(|app| {
            if let Some(path) = open_file::deck_from_args(std::env::args()) {
                if let Ok(mut slot) = app.state::<PendingOpen>().0.lock() {
                    *slot = Some(path);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fsio::read_text_file,
            fsio::write_text_file,
            fsio::read_binary_file,
            fsio::write_binary_file,
            fsio::file_exists,
            fsio::remove_file,
            open_file::take_pending_open,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Slidr");

    app.run(|_handle, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = _event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    open_file::offer(_handle, path.to_string_lossy().into_owned());
                }
            }
        }
    });
}
