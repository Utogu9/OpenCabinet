use serde::Deserialize;
use std::sync::Mutex;
use tauri::{
    AppHandle, Emitter, Manager, Wry,
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const ID: &str = "opencabinet-tray";
const RECENT_PREFIX: &str = "tray-game:";

#[derive(Default)]
pub struct TrayState(Mutex<Option<TrayMenu>>);

struct TrayMenu {
    recent: Submenu<Wry>,
    soundtrack: Submenu<Wry>,
}

#[derive(Deserialize)]
pub struct RecentGame {
    id: i32,
    title: String,
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    match event.id().as_ref() {
        "tray-show" => show(app),
        "tray-quit" => app.exit(0),
        action @ ("tray-toggle" | "tray-previous" | "tray-next") => {
            let _ = app.emit_to("main", "tray-soundtrack", action);
        }
        item => {
            if let Some(id) = item
                .strip_prefix(RECENT_PREFIX)
                .and_then(|id| id.parse::<i32>().ok())
            {
                show(app);
                let _ = app.emit_to("main", "tray-recent-game", id);
            }
        }
    }
}

fn create(app: &AppHandle) -> tauri::Result<TrayMenu> {
    let t = crate::i18n::text;
    let open = MenuItem::with_id(app, "tray-show", t("tray.show"), true, None::<&str>)?;
    let recent = Submenu::new(app, t("tray.recent"), false)?;
    let previous = MenuItem::with_id(app, "tray-previous", t("ost.previous"), true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "tray-toggle", t("tray.toggle"), true, None::<&str>)?;
    let next = MenuItem::with_id(app, "tray-next", t("ost.next"), true, None::<&str>)?;
    let soundtrack = Submenu::with_items(app, t("ost.title"), false, &[&previous, &toggle, &next])?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "tray-quit", t("tray.quit"), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &recent, &soundtrack, &separator, &quit])?;
    let builder = TrayIconBuilder::with_id(ID)
        .menu(&menu)
        .tooltip("OpenCabinet")
        .show_menu_on_left_click(cfg!(target_os = "linux"))
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                show(tray.app_handle());
            }
        });
    let icon = app.default_window_icon().ok_or_else(|| {
        tauri::Error::InvalidIcon(std::io::Error::other("OpenCabinet icon unavailable"))
    })?;
    builder.icon(icon.clone()).build(app)?;
    Ok(TrayMenu { recent, soundtrack })
}

#[tauri::command]
pub fn set_system_tray(
    app: AppHandle,
    state: tauri::State<'_, TrayState>,
    enabled: bool,
) -> Result<(), String> {
    let mut recent = state.0.lock().map_err(|error| error.to_string())?;
    if enabled && recent.is_none() {
        *recent = Some(create(&app).map_err(|error| error.to_string())?);
    } else if !enabled && recent.take().is_some() {
        app.remove_tray_by_id(ID);
    }
    Ok(())
}

#[tauri::command]
pub fn update_tray_menu(
    app: AppHandle,
    state: tauri::State<'_, TrayState>,
    games: Vec<RecentGame>,
    soundtrack_available: bool,
) -> Result<(), String> {
    let recent = state.0.lock().map_err(|error| error.to_string())?;
    let Some(menu) = recent.as_ref() else {
        return Ok(());
    };
    let recent = &menu.recent;
    let update = || -> tauri::Result<()> {
        menu.soundtrack.set_enabled(soundtrack_available)?;
        for item in recent.items()? {
            recent.remove(&item)?;
        }
        for game in games.iter().take(5) {
            let title: String = game
                .title
                .chars()
                .filter(|character| !character.is_control())
                .take(90)
                .collect();
            let item = MenuItem::with_id(
                &app,
                format!("{RECENT_PREFIX}{}", game.id),
                title.replace('&', "&&"),
                true,
                None::<&str>,
            )?;
            recent.append(&item)?;
        }
        recent.set_enabled(!games.is_empty())?;
        Ok(())
    };
    update().map_err(|error| error.to_string())
}

pub fn hide_on_close(window: &tauri::Window<Wry>) -> bool {
    window.app_handle().tray_by_id(ID).is_some() && window.hide().is_ok()
}
