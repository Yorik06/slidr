//! Files handed to Slidr by the OS: a CLI argument (Windows/Linux file association) or an
//! "open documents" Apple Event (macOS).

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct PendingOpen(pub Mutex<Option<String>>);

/// First argument that looks like a deck file.
pub fn deck_from_args<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    args.into_iter().skip(1).find(|a| a.to_lowercase().ends_with(".slidr"))
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
/// Remember the file for the frontend to pick up, and notify it if it is already running.
pub fn offer(app: &AppHandle, path: String) {
    if let Some(state) = app.try_state::<PendingOpen>() {
        if let Ok(mut slot) = state.0.lock() {
            *slot = Some(path.clone());
        }
    }
    let _ = app.emit_to("main", "slidr://open-file", path);
}

#[tauri::command]
pub fn take_pending_open(state: tauri::State<'_, PendingOpen>) -> Option<String> {
    state.0.lock().ok().and_then(|mut s| s.take())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_deck_argument() {
        let args = vec!["slidr".to_string(), "--flag".into(), "/tmp/Talk.SLIDR".into()];
        assert_eq!(deck_from_args(args), Some("/tmp/Talk.SLIDR".into()));
        assert_eq!(deck_from_args(vec!["slidr".to_string()]), None);
    }
}
