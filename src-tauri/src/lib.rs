//! Slidr native core: window management, plugins and IPC commands.

mod export;
mod fsio;
mod github;
mod keychain;
mod lfs;
#[cfg(test)]
mod live_test;
mod media;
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
                .with_denylist(&["player"])
                .build(),
        )
        .manage(PendingOpen::default())
        .manage(export::ExportState::default())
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
            media::scan_media,
            media::allow_media,
            media::stat_files,
            media::find_media,
            export::find_ffmpeg,
            export::probe_media,
            export::run_ffmpeg,
            export::cancel_ffmpeg,
            export::export_temp_dir,
            export::remove_temp_dir,
            github::gh_builtin_client_id,
            github::gh_device_start,
            github::gh_device_poll,
            github::gh_status,
            github::gh_logout,
            github::gh_list_repos,
            github::gh_find_decks,
            github::gh_get_file,
            github::gh_put_file,
            github::gh_commit,
            github::gh_branch_head,
            lfs::lfs_hash_files,
            lfs::lfs_upload,
            lfs::lfs_download,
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
