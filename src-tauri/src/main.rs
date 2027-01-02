#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod clipboard_image;

mod activation;
mod app_launch;
mod battery;
mod bluetooth;
mod buds;
mod catalog_scan;
mod clipboard;
mod clipboard_bitmap;
mod clipboard_hotkey;
mod clipboard_native;
mod clipboard_paste;
mod clipboard_preferences;
mod clipboard_service;
mod commands;
mod desktop_recovery;
mod diagnostics;
mod dock_drop;
mod dock_window_drag;
mod dock_extras;
mod dock_menu;
mod emergency_exit;
mod hang_capture;
mod hotkey;
mod hotkey_service;
mod jack;
mod launcher_catalog;
mod launcher_ipc;
mod launcher_launch;
mod launcher_lifecycle;
mod launcher_native;
mod launcher_pins;
mod launcher_usage;
mod launcher_window;
mod media;
mod multi_monitor;
mod glass;
mod native_blur;
mod native_frame;
mod runtime_identity;
mod services;
mod settings_window;
mod shelf;
mod shelf_actions;
mod shelf_files;
mod shelf_preview;
mod smart_overlap;
mod startup_gate;
mod state;
mod tray;
mod types;
mod ui_reconcile;
mod updater;
mod usb;
mod utils;
mod wifi;
mod window_commands;
mod window_peek;
mod window_region;

use std::sync::atomic::Ordering;
use tauri::Manager;
use windows::core::BOOL;
use windows::Win32::System::Console::SetConsoleCtrlHandler;
use windows::Win32::System::Console::{CTRL_BREAK_EVENT, CTRL_CLOSE_EVENT, CTRL_C_EVENT};

use crate::commands::*;
use crate::services::*;
use crate::state::*;
use crate::utils::*;

unsafe extern "system" fn ctrl_handler(ctrl_type: u32) -> BOOL {
    if ctrl_type == CTRL_C_EVENT || ctrl_type == CTRL_BREAK_EVENT || ctrl_type == CTRL_CLOSE_EVENT {
        set_taskbar_visibility(true, true);
        NATIVE_TASKBAR_HIDDEN.store(false, Ordering::Relaxed);
        set_native_osd_suppressed(false);
    }
    BOOL(0)
}

// Runs while the setup handle is still usable, before Tauri tears it down.
struct SetupRollback {
    handle: tauri::AppHandle,
    armed: bool,
}
impl Drop for SetupRollback {
    fn drop(&mut self) {
        if !self.armed {
            return;
        }
        SHUTTING_DOWN.store(true, Ordering::Relaxed);
        commands::release_appbars(&self.handle);
        if NATIVE_TASKBAR_HIDDEN.load(Ordering::Relaxed)
            || taskbar_marker_owned_by_current_process()
        {
            if restore_taskbar_after_crash() {
                NATIVE_TASKBAR_HIDDEN.store(false, Ordering::Relaxed);
            }
        }
        diagnostics::record(
            "startup_rollback",
            "partial desktop handoff rolled back; recovery journal retained if incomplete",
        );
    }
}

fn main() {
    let mut args = std::env::args_os().skip(1);
    match args.next().as_deref().and_then(|arg| arg.to_str()) {
        Some("--recover-desktop") => {
            if let Err(error) = desktop_recovery::emergency() {
                diagnostics::record("emergency_recovery_refused", &error);
                eprintln!("{error}");
                std::process::exit(2);
            }
            return;
        }
        Some("--taskbar-watchdog") => {
            if let (Some(pid), Some(marker), Some(ready)) = (args.next(), args.next(), args.next())
            {
                if let (Ok(pid), Some(ready)) =
                    (pid.to_string_lossy().parse::<u32>(), ready.to_str())
                {
                    utils::run_taskbar_watchdog(pid, marker.into(), ready);
                }
            }
            return;
        }
        _ => {}
    }
    // Acquire every ownership handle before any console handler, Tauri window,
    // worker or taskbar service. Partial acquisitions drop on failure.
    let ownership = runtime_identity::acquire();
    let _ownership = match ownership {
        Ok(Some(guard)) => guard,
        Ok(None) => return,
        Err(message) => {
            eprintln!("{message}");
            unsafe {
                use windows::Win32::UI::WindowsAndMessaging::{
                    MessageBoxW, MB_ICONINFORMATION, MB_OK,
                };
                let text: Vec<u16> = message.encode_utf16().chain(std::iter::once(0)).collect();
                let _ = MessageBoxW(
                    None,
                    windows::core::PCWSTR(text.as_ptr()),
                    windows::core::w!("Bloom Next"),
                    MB_OK | MB_ICONINFORMATION,
                );
            }
            return;
        }
    };
    let _hotkey_shutdown = hotkey_service::ShutdownGuard;
    let _launcher_shutdown = launcher_window::ShutdownGuard;
    let _clipboard_shutdown = clipboard_service::ShutdownGuard;
    unsafe {
        let _ = SetConsoleCtrlHandler(Some(ctrl_handler), true);
    }
    diagnostics::initialize();
    setup_brightness_worker();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name(runtime_identity::APP_NAME)
                .build(),
        )
        .invoke_handler(|invoke| {
            clipboard_service::handle(
                invoke,
                tauri::generate_handler![
                    startup_gate::startup_show,
                    launcher_window::command_view,
                    clipboard_service::clipboard_status,
                    clipboard_paste::clipboard_paste_status,
                    clipboard_paste::clipboard_paste_configure,
                    clipboard_hotkey::clipboard_hotkey_status,
                    clipboard_hotkey::clipboard_hotkey_configure,
                    clipboard_service::clipboard_image,
                    clipboard_service::clipboard_open_launcher,
                    clipboard_service::clipboard_images_configure,
                    clipboard_service::clipboard_theme,
                    clipboard_service::launcher_open_clipboard,
                    clipboard_service::clipboard_configure,
                    clipboard_service::clipboard_open,
                    clipboard_service::clipboard_snapshot,
                    clipboard_service::clipboard_action,
                    clipboard_service::clipboard_close,
                    clipboard_service::clipboard_ready,
                    launcher_catalog::launcher_catalog_snapshot,
                    launcher_catalog::launcher_catalog_icons,
                    launcher_pins::launcher_pins_snapshot,
                    launcher_pins::launcher_pins_mutate,
                    launcher_usage::launcher_usage_snapshot,
                    launcher_usage::launcher_usage_settings_snapshot,
                    launcher_usage::launcher_usage_configure,
                    launcher_launch::launcher_launch_selected,
                    launcher_window::launcher_shell_ready,
                    launcher_window::launcher_shell_dismiss,
                    launcher_window::launcher_shell_input_ready,
                    launcher_window::launcher_shell_rows,
                    hotkey_service::hotkey_status,
                    hotkey_service::hotkey_configure,
                    hide_native_osd,
                    keyboard_layouts,
                    select_keyboard_layout,
                    multi_monitor::get_display_count,
                    open_settings_window,
                    native_blur::native_blur,
                    glass::set_glass,
                    open_setting,
                    take_settings_target,
                    windows_units,
                    close_settings_window,
                    open_wifi_settings,
                    open_sound_settings,
                    open_notification_center,
                    open_system_tray,
                    set_ignore_cursor_events,
                    set_window_height,
                    resize_settings_window,
                    hide_overlay,
                    set_splash_fullscreen,
                    sync_overlay_position,
                    media_play_pause,
                    media_next,
                    media_previous,
                    media_seek,
                    media_switch_source,
                    open_media_source_app,
                    init_dock,
                    toggle_dock,
                    change_dock_mode,
                    change_notch_mode,
                    sync_appbar,
                    open_app,
                    launch_new_instance,
                    update_dock_rect,
                    update_notch_rect,
                    window_region::set_window_region,
                    activation::dock_pointer,
                    set_dock_hovered,
                    set_dock_popup_active,
                    set_notch_hovered,
                    set_notch_visible,
                    setup_shelf_drop,
                    shelf_thumbnail,
                    shelf_drag_icon,
                    shelf_prune,
                    shelf_actions::shelf_locate,
                    shelf_actions::shelf_put,
                    shelf_actions::shelf_copy_files,
                    shelf_actions::shelf_paste,
                    shelf_actions::shelf_make_smaller,
                    shelf_actions::shelf_undo_smaller,
                    shelf_actions::shelf_find,
                    launcher_window::launcher_open_shelf,
                    launcher_window::launcher_open_setting,
                    shelf_open,
                    get_active_windows,
                    get_tray_apps,
                    show_tray_context_menu,
                    activate_tray_icon,
                    open_system_action,
                    get_app_icon,
                    get_installed_apps,
                    save_pinned_apps,
                    load_pinned_apps,
                    clear_icon_cache,
                    set_custom_icon,
                    remove_custom_icon,
                    get_custom_icons,
                    dock_menu::set_menu_open,
                    focus_window,
                    focus_app_windows,
                    close_window,
                    quit_bloom,
                    restart_bloom,
                    get_volume,
                    get_volume_state,
                    get_brightness,
                    set_volume,
                    get_audio_sessions,
                    set_app_volume,
                    set_app_mute,
                    set_volume_mixer_rect,
                    clear_volume_mixer_rect,
                    save_setting,
                    load_settings,
                    settings_file_readable,
                    get_cached_window_thumbnail,
                    capture_window_thumbnail,
                    dock_window_info,
                    get_wifi_status,
                    set_wifi_state,
                    get_bluetooth_state,
                    set_bluetooth_state,
                    open_bluetooth_settings,
                    open_airplane_mode_settings,
                    set_brightness,
                    get_battery_saver_state,
                    open_battery_saver_settings,
                    battery::get_battery_details,
                    get_system_accent_color,
                    export_settings_to_file,
                    import_settings_from_file,
                    reset_settings,
                    updater::check_for_updates,
                    updater::install_update,
                    updater::get_update_state,
                    dock_drop::setup_dock_drop,
                    dock_drop::dock_drop_accept,
                    dock_drop::dock_drop_support,
                    dock_drop::dock_drop_open,
                    dock_drop::dock_drop_raise,
                    dock_drop::dock_drop_cancel,
                    dock_window_drag::dock_window_drag,
                    window_peek::dock_window_peek,
                    dock_extras::get_dock_extras,
                    dock_extras::open_dock_extra,
                    dock_extras::eject_dock_extra,
                    dock_extras::get_dock_drives,
                    wifi::wifi_list_networks,
                    wifi::wifi_scan,
                    wifi::wifi_connect,
                    wifi::wifi_disconnect,
                    wifi::wifi_forget,
                    wifi::wifi_open_settings,
                    bluetooth::bluetooth_list_devices,
                    bluetooth::bluetooth_set_connected,
                    bluetooth::bluetooth_discovery,
                    bluetooth::bluetooth_pair,
                    bluetooth::bluetooth_pairing_respond,
                    bluetooth::bluetooth_unpair,
                    bluetooth::bluetooth_refresh_buds,
                    usb::usb_list_devices,
                    jack::jack_list_devices
                ],
            )
        })
        .setup(|app| {
            let _startup = diagnostics::stage("startup_setup");
            // Duplicate before any services: allocation failure is still inert.
            let settings_event =
                runtime_identity::settings_event().map_err(std::io::Error::other)?;
            let quit_event = emergency_exit::create_quit_event()?;
            let mut rollback = SetupRollback {
                handle: app.handle().clone(),
                armed: true,
            };
            init_taskbar_marker(app.handle());
            // Populate the settings cache before anything else: a webview can
            // invoke save_setting as soon as it loads, which happens before the
            // rest of this hook runs.
            crate::utils::init_settings_cache(app.handle());
            // Crash-recovery: if a previous session was force-killed while the native
            // taskbar was hidden, restore it now. Runs before the frontend re-hides it
            // (init_dock fires after a delay), so the flag must be removed first.
            if taskbar_marker_exists() {
                if restore_taskbar_after_crash() {
                    NATIVE_TASKBAR_HIDDEN.store(false, Ordering::Relaxed);
                }
            }

            let window = app.get_webview_window("main").unwrap();
            // tao rebuilds the extended style from its own flags whenever one
            // changes (show, hide, ...). With its ignore-cursor flag on, every
            // rebuild keeps the notch window layered, which its window region
            // needs to stay transparent; set_click_through then drives the
            // click-through bit directly. The worst a rebuild does is make the
            // window click-through until the next cursor update.
            let _ = window.set_ignore_cursor_events(true);
            let dock_win = app.get_webview_window("dock").unwrap();
            // Same for the dock window, which has a region too.
            let _ = dock_win.set_ignore_cursor_events(true);
            if let Ok(hwnd) = dock_win.hwnd() {
                DOCK_HWND.store(hwnd.0 as isize, Ordering::Relaxed);
            }

            // Sync window rects initially and on event
            let win_clone = window.clone();
            let update_main_rect = move || {
                if let (Ok(p), Ok(s)) = (win_clone.outer_position(), win_clone.outer_size()) {
                    if let Ok(mut lock) = MAIN_WINDOW_RECT.lock() {
                        *lock = Some((p, s));
                    }
                }
            };

            let dock_clone = dock_win.clone();
            let update_dock_window_rect = move || {
                if let (Ok(p), Ok(s)) = (dock_clone.outer_position(), dock_clone.outer_size()) {
                    if let Ok(mut lock) = DOCK_WINDOW_RECT.lock() {
                        *lock = Some((p, s));
                    }
                }
            };

            update_main_rect();
            update_dock_window_rect();
            activation::watch(&window);
            activation::watch(&dock_win);

            let u_main = update_main_rect.clone();
            let handle_for_events = app.handle().clone();
            window.on_window_event(move |e| match e {
                tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                    u_main();
                    sync_overlays(&handle_for_events);
                }
                tauri::WindowEvent::ScaleFactorChanged { .. } => {
                    // Re-evaluate against the configured notch mode instead of
                    // registering unconditionally: on wake / display re-init a
                    // scale change in smart/peek mode must not reserve the top
                    // strip (issue #109).
                    let h = handle_for_events.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                        reconcile_main_appbar(&h);
                        sync_overlays(&h);
                    });
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    restore_taskbar_and_exit(&handle_for_events);
                }
                _ => {}
            });

            let u_dock = update_dock_window_rect.clone();
            let dock_for_events = dock_win.clone();
            let handle_for_dock_events = app.handle().clone();
            dock_win.on_window_event(move |e| match e {
                tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                    u_dock();
                    sync_overlays(&handle_for_dock_events);
                }
                tauri::WindowEvent::ScaleFactorChanged { .. } => {
                    let h = handle_for_dock_events.clone();
                    if DOCK_APPBAR_REGISTERED.load(Ordering::Relaxed) {
                        let w = dock_for_events.clone();
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                            register_dock_appbar(w);
                            sync_overlays(&h);
                        });
                    } else {
                        sync_overlays(&h);
                    }
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    restore_taskbar_and_exit(&handle_for_dock_events);
                }
                _ => {}
            });

            sync_overlays(app.handle());

            // Initialize the overlay window — on Windows, set_position doesn't
            // take effect on a window that has never been shown. Show it once
            // to register it with the compositor, then hide immediately.
            if let Some(ov_win) = app.get_webview_window("overlay") {
                // Layered from the start, like the notch and dock (see
                // set_click_through): the overlay has a window region too.
                let _ = ov_win.set_ignore_cursor_events(true);
                let _ = crate::startup_gate::show(&ov_win);
                let _ = ov_win.hide();
                activation::watch(&ov_win);
                let overlay_handle = app.handle().clone();
                ov_win.on_window_event(move |e| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                        api.prevent_close();
                        restore_taskbar_and_exit(&overlay_handle);
                    }
                });
            }

            watch_webview_processes(app.handle());
            setup_mouse_hook(app.handle().clone());
            setup_display_change_monitor(app.handle().clone());
            // Only captures/persists original state and prepares the guardian; no takeover.
            let _ = prepare_taskbar_takeover();
            setup_window_change_hook(app.handle().clone());
            {
                let _ = crate::state::THUMBNAIL_CACHE
                    .set(std::sync::Mutex::new(std::collections::HashMap::new()));
                let _ = crate::state::FOCUS_TIMESTAMPS
                    .set(std::sync::Mutex::new(std::collections::HashMap::new()));
                // Initialize before the scan so its results are actually stored.
                let _ = crate::state::INSTALLED_APPS_CACHE.set(std::sync::Mutex::new(Vec::new()));
            }
            setup_thumbnail_capture(app.handle().clone());
            trigger_app_scan();
            let tx = setup_system_worker(app.handle().clone());
            let _ = COMMAND_SENDER.set(tx.clone());
            services::setup_keyboard_hook(app.handle().clone());
            setup_taskbar_hook();
            setup_audio_visualization(app.handle().clone());
            setup_settings_watcher(app.handle().clone());
            diagnostics::record("services_ready", "hooks and settings watcher initialized");
            wifi::setup_wifi_notifications(app.handle().clone());
            bluetooth::setup_bluetooth_notifications(app.handle().clone());
            usb::setup_usb_notifications(app.handle().clone());
            jack::setup_jack_notifications(app.handle().clone());
            {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    runtime_identity::follow_autostart_choice(&handle, false);
                });
            }

            // Listen for second-instance signal to open settings
            {
                use std::os::windows::io::AsRawHandle;
                // The waiter owns a duplicate; restart must not close a handle
                // that the settings/emergency waiter is still using.
                let event = settings_event;
                let app_handle = app.handle().clone();
                std::thread::spawn(move || {
                    use windows::Win32::Foundation::{HANDLE, WAIT_OBJECT_0};
                    use windows::Win32::System::Threading::{WaitForMultipleObjects, INFINITE};
                    let h_event = HANDLE(event.as_raw_handle());
                    while !SHUTTING_DOWN.load(Ordering::Relaxed) {
                        let h_quit = HANDLE(quit_event.as_raw_handle());
                        let result =
                            unsafe { WaitForMultipleObjects(&[h_event, h_quit], false, INFINITE) };
                        if result.0 == WAIT_OBJECT_0.0 + 1 {
                            SHUTTING_DOWN.store(true, Ordering::Release);
                            app_handle.exit(0);
                            break;
                        }
                        if result == WAIT_OBJECT_0 {
                            if !SHUTTING_DOWN.load(Ordering::Relaxed) {
                                crate::commands::open_settings_window(app_handle.clone());
                            }
                        } else {
                            break;
                        }
                    }
                });
            }

            {
                use tauri::menu::{Menu, MenuItem};
                use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
                let quit_item =
                    MenuItem::with_id(app, "quit", "Quit Bloom Next", true, None::<&str>)?;
                let restart_item =
                    MenuItem::with_id(app, "restart", "Restart Bloom Next", true, None::<&str>)?;
                let settings_item =
                    MenuItem::with_id(app, "settings", "Open Settings", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&settings_item, &restart_item, &quit_item])?;
                let ah = app.handle().clone();
                TrayIconBuilder::new()
                    .icon(app.default_window_icon().unwrap().clone())
                    .tooltip(runtime_identity::APP_NAME)
                    .menu(&menu)
                    .on_menu_event(move |_, event| match event.id().as_ref() {
                        "quit" => {
                            diagnostics::record("shutdown", "source=tray");
                            SHUTTING_DOWN.store(true, Ordering::Relaxed);
                            crate::commands::release_appbars(&ah);
                            set_taskbar_visibility(true, true);
                            NATIVE_TASKBAR_HIDDEN.store(false, Ordering::Relaxed);
                            set_native_osd_suppressed(false);

                            ah.exit(0);
                        }
                        "restart" => {
                            diagnostics::record("restart", "source=tray");
                            SHUTTING_DOWN.store(true, Ordering::Relaxed);
                            crate::commands::release_appbars(&ah);
                            if let Some(w) = ah.get_webview_window("settings") {
                                let _ = w.destroy();
                            }
                            set_taskbar_visibility(true, true);
                            NATIVE_TASKBAR_HIDDEN.store(false, Ordering::Relaxed);
                            set_native_osd_suppressed(false);
                            close_single_instance_handles();

                            ah.restart();
                        }
                        "settings" => {
                            crate::commands::open_settings_window(ah.clone());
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
                            crate::commands::open_settings_window(tray.app_handle().clone());
                        }
                    })
                    .build(app)?;
            }
            launcher_window::initialize(app.handle().clone()).map_err(std::io::Error::other)?;
            if let Err(error) = hotkey_service::initialize(app.handle().clone()) {
                diagnostics::record("hotkey_initialization_failed", &error);
            }
            clipboard_service::initialize(app.handle().clone());
            rollback.armed = false;
            diagnostics::record("startup_complete", "all setup stages completed");
            Ok(())
        })
        .build(tauri::generate_context!());
    let app = match app {
        Ok(app) => app,
        Err(error) => {
            // A failed build must be terminal: do not leave partial workers
            // running or enter a restart loop. Only undo a taskbar handoff this
            // process actually performed; a pre-setup failure touches no shell.
            SHUTTING_DOWN.store(true, Ordering::Relaxed);
            if NATIVE_TASKBAR_HIDDEN.load(Ordering::Relaxed)
                || taskbar_marker_owned_by_current_process()
            {
                if restore_taskbar_after_crash() {
                    NATIVE_TASKBAR_HIDDEN.store(false, Ordering::Relaxed);
                }
            }
            eprintln!("Bloom Next startup failed: {error}");
            return;
        }
    };
    app.run(|_, event| {
        if matches!(
            &event,
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
        ) {
            launcher_window::shutdown();
            hotkey_service::shutdown();
            clipboard_service::shutdown();
        }
        if let tauri::RunEvent::Exit = event {
            diagnostics::record("exit", "restoring native taskbar");
            set_taskbar_visibility(true, true);
            NATIVE_TASKBAR_HIDDEN.store(false, Ordering::Relaxed);
            set_native_osd_suppressed(false);
        }
    });
}
