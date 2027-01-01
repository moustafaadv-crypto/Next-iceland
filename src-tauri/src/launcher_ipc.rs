//! Launcher exposes catalog reads and one catalog-only M4 launch operation.
//! Legacy commands stay denied; other windows keep their original dispatcher.
pub fn allowed(label: &str, command: &str) -> bool {
    label != "launcher"
        || matches!(
            command,
            "command_view"
                | "clipboard_snapshot"
                | "clipboard_action"
                | "clipboard_image"
                | "clipboard_ready"
                | "clipboard_close"
                | "clipboard_open_launcher"
                | "clipboard_theme"
                | "launcher_open_clipboard"
                | "launcher_open_shelf"
                | "launcher_open_setting"
                | "launcher_shell_ready"
                | "launcher_shell_dismiss"
                | "launcher_shell_input_ready"
                | "launcher_shell_rows"
                | "launcher_catalog_snapshot"
                | "launcher_catalog_icons"
                | "launcher_pins_snapshot"
                | "launcher_pins_mutate"
                | "launcher_usage_snapshot"
                | "launcher_launch_selected"
                | "load_settings"
                | "get_system_accent_color"
                | "native_blur"
        )
}
pub fn handle<R: tauri::Runtime>(
    invoke: tauri::ipc::Invoke<R>,
    handler: impl FnOnce(tauri::ipc::Invoke<R>) -> bool,
) -> bool {
    if allowed(
        invoke.message.webview_ref().label(),
        invoke.message.command(),
    ) {
        handler(invoke)
    } else {
        invoke
            .resolver
            .reject("This command is not permitted from the Launcher.");
        true
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn launcher_cannot_launch_or_mutate_other_features() {
        for command in [
            "open_app",
            "launch_new_instance",
            "focus_window",
            "quit_bloom",
            "open_setting",
            "restart_bloom",
            "save_setting",
            "launcher_usage_configure",
            "launcher_usage_settings_snapshot",
            "reset_settings",
            "get_installed_apps",
            "get_app_icon",
            "launcher_activate",
            "plugin:clipboard-manager|write_text",
        ] {
            assert!(!allowed("launcher", command), "{command}");
        }
    }
    #[test]
    fn reads_lifecycle_and_theme_are_allowed_but_unknown_commands_are_denied() {
        for command in [
            "launcher_catalog_snapshot",
            "launcher_catalog_icons",
            "launcher_pins_snapshot",
            "launcher_pins_mutate",
            "launcher_open_clipboard",
            "launcher_open_shelf",
            "launcher_open_setting",
            "launcher_shell_ready",
            "launcher_shell_dismiss",
            "load_settings",
            "get_system_accent_color",
            "native_blur",
        ] {
            assert!(allowed("launcher", command));
        }
        assert!(!allowed("launcher", "future_command"));
        assert!(allowed("launcher", "launcher_launch_selected"));
    }
    #[test]
    fn dock_and_existing_windows_keep_their_dispatch_contract() {
        for label in [
            "main",
            "dock",
            "overlay",
            "settings",
            "dock-secondary",
            "main-display-3",
        ] {
            for command in [
                "open_app",
                "get_installed_apps",
                "get_app_icon",
                "save_setting",
            ] {
                assert!(allowed(label, command));
            }
        }
    }
}
