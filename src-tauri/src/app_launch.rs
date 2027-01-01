//! One checked Shell launch engine shared by the legacy Dock and Launcher.
//! Test builds have no native execution adapter.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Code {
    InvalidSelection,
    Unavailable,
    Unauthorized,
    SessionClosed,
    Busy,
    DuplicateRequest,
    AccessDenied,
    OsRequestFailed,
    OutcomeUnknown,
}
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct LaunchError {
    pub code: Code,
    pub message: String,
    pub os_code: Option<isize>,
}
impl LaunchError {
    pub fn new(code: Code) -> Self {
        let message = match code {
            Code::InvalidSelection => "اختيار غير صالح. اختر تطبيقًا من النتائج.",
            Code::Unavailable => "التطبيق لم يعد متاحًا. حدّث القائمة ثم أعد المحاولة.",
            Code::Unauthorized => "هذه النافذة غير مسموح لها بطلب التشغيل.",
            Code::SessionClosed => "انتهت جلسة البحث؛ لم يُرسل طلب جديد للتشغيل.",
            Code::Busy => "يوجد طلب تشغيل جارٍ بالفعل.",
            Code::DuplicateRequest => "تم التعامل مع طلب التشغيل بالفعل.",
            Code::AccessDenied => "رفض Windows الوصول للتطبيق. راجع صلاحياته ثم أعد المحاولة.",
            Code::OsRequestFailed => "لم يقبل Windows طلب التشغيل. أعد المحاولة أو حدّث القائمة.",
            Code::OutcomeUnknown => {
                "تعذر تأكيد نتيجة الطلب. أعد فتح البحث بدل إعادة التشغيل في نفس الجلسة."
            }
        };
        Self {
            code,
            message: message.into(),
            os_code: None,
        }
    }
    fn shell(code: isize) -> Self {
        let mut error = Self::new(match code {
            2 | 3 => Code::Unavailable,
            5 => Code::AccessDenied,
            _ => Code::OsRequestFailed,
        });
        error.os_code = Some(code);
        error
    }
}
pub type Result<T> = std::result::Result<T, LaunchError>;

pub trait Shell {
    fn is_aumid(&self, path: &str) -> bool;
    fn packaged(&self, path: &str) -> Option<String>;
    fn known_folder(&self, path: &str) -> Option<String>;
    fn moved_exe(&self, path: &str) -> Option<String>;
    fn open(&self, target: &str, commit: impl FnOnce() -> Result<()>) -> Result<()>;
}
/// These branches are the original launch_path ordering. In particular an LNK
/// is submitted intact: its embedded browser profile/app-id/arguments survive.
pub fn launch_using(
    path: &str,
    shell: &impl Shell,
    commit: impl FnOnce() -> Result<()>,
) -> Result<()> {
    launch_observed_using(path, shell, commit).map(|_| ())
}
pub fn launch_observed_using(
    path: &str,
    shell: &impl Shell,
    commit: impl FnOnce() -> Result<()>,
) -> Result<String> {
    let target = if path.to_lowercase().ends_with(".lnk") {
        path.to_owned()
    } else if shell.is_aumid(path) {
        let id = path.trim();
        let id = if id
            .get(..17)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("shell:AppsFolder\\"))
        {
            &id[17..]
        } else {
            id
        };
        format!("shell:AppsFolder\\{id}")
    } else if let Some(target) = shell.packaged(path) {
        target
    } else {
        let target = if path.starts_with('{') {
            shell.known_folder(path).unwrap_or_else(|| path.into())
        } else {
            path.into()
        };
        shell.moved_exe(&target).unwrap_or(target)
    };
    shell.open(&target, commit)?;
    Ok(target)
}
pub fn shell_result(code: isize) -> Result<()> {
    if code > 32 {
        Ok(())
    } else {
        Err(LaunchError::shell(code))
    }
}

/// The folder an app starts in: its own, as when it is opened from Explorer.
/// Without one it inherits Bloom's, and an app that looks for its files beside
/// it does not find them. Shortcuts carry their own.
fn start_folder(target: &str) -> Option<&str> {
    if !target.to_lowercase().ends_with(".exe") {
        return None;
    }
    let drive = target.as_bytes().get(1) == Some(&b':');
    if !drive && !target.starts_with(r"\\") {
        return None;
    }
    let end = target.rfind(['\\', '/'])?;
    // "C:" alone means the current folder of that drive, not its root.
    Some(&target[..if end == 2 { 3 } else { end }])
}

/// A pinned identity has already been resolved by Rust. Never guess a moved
/// executable or map it to a different packaged app. Keep the Dock path intact.
pub fn exact_using(
    path: &str,
    shell: &impl Shell,
    commit: impl FnOnce() -> Result<()>,
) -> Result<()> {
    shell.open(path, commit)
}
#[cfg(not(test))]
pub fn checked_exact(path: &str, commit: impl FnOnce() -> Result<()>) -> Result<()> {
    exact_using(path, &NativeShell, commit)
}
#[cfg(test)]
pub fn checked_exact(_: &str, _: impl FnOnce() -> Result<()>) -> Result<()> {
    Err(LaunchError::new(Code::OsRequestFailed))
}

#[cfg(not(test))]
pub fn checked(path: &str, commit: impl FnOnce() -> Result<()>) -> Result<()> {
    launch_using(path, &NativeShell, commit)
}
#[cfg(test)]
pub fn checked(_: &str, _: impl FnOnce() -> Result<()>) -> Result<()> {
    Err(LaunchError::new(Code::OsRequestFailed))
}
#[cfg(not(test))]
pub fn checked_observed(path: &str, commit: impl FnOnce() -> Result<()>) -> Result<String> {
    launch_observed_using(path, &NativeShell, commit)
}
#[cfg(test)]
pub fn checked_observed(_: &str, _: impl FnOnce() -> Result<()>) -> Result<String> {
    Err(LaunchError::new(Code::OsRequestFailed))
}
#[cfg(not(test))]
pub fn checked_exact_observed(path: &str, commit: impl FnOnce() -> Result<()>) -> Result<String> {
    checked_exact(path, commit)?;
    Ok(path.to_owned())
}
#[cfg(test)]
pub fn checked_exact_observed(_: &str, _: impl FnOnce() -> Result<()>) -> Result<String> {
    Err(LaunchError::new(Code::OsRequestFailed))
}

#[cfg(not(test))]
struct NativeShell;
#[cfg(not(test))]
pub(crate) struct ComGuard(pub bool);
#[cfg(not(test))]
impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe {
                windows::Win32::System::Com::CoUninitialize();
            }
        }
    }
}
#[cfg(not(test))]
impl Shell for NativeShell {
    fn is_aumid(&self, path: &str) -> bool {
        crate::commands::is_aumid_path(path)
    }
    fn packaged(&self, path: &str) -> Option<String> {
        crate::commands::get_uwp_launch_cmd(path)
    }
    fn known_folder(&self, path: &str) -> Option<String> {
        unsafe { crate::tray::resolve_path(path) }.filter(|p| std::path::Path::new(p).exists())
    }
    fn moved_exe(&self, path: &str) -> Option<String> {
        crate::utils::moved_squirrel_exe(path)
    }
    fn open(&self, target: &str, commit: impl FnOnce() -> Result<()>) -> Result<()> {
        use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        use windows::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
        let wide: Vec<u16> = target.encode_utf16().chain(std::iter::once(0)).collect();
        let folder: Option<Vec<u16>> = start_folder(target)
            .map(|folder| folder.encode_utf16().chain(std::iter::once(0)).collect());
        unsafe {
            // A pooled worker may already have a different valid COM apartment.
            let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            if initialized.is_err() && initialized != RPC_E_CHANGED_MODE {
                return Err(LaunchError::new(Code::OsRequestFailed));
            }
            let _com = ComGuard(initialized.is_ok());
            // Last cancellation check after COM/string preparation, immediately
            // before the irreversible OS call. No model lock crosses that call.
            commit()?;
            let code = ShellExecuteW(
                None,
                windows::core::w!("open"),
                windows::core::PCWSTR(wide.as_ptr()),
                None,
                folder
                    .as_ref()
                    .map_or(windows::core::PCWSTR::null(), |folder| {
                        windows::core::PCWSTR(folder.as_ptr())
                    }),
                SW_SHOWNORMAL,
            )
            .0 as isize;
            shell_result(code)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    #[derive(Default)]
    struct Fake {
        calls: RefCell<Vec<String>>,
        packaged: Option<String>,
        known: Option<String>,
        moved: Option<String>,
        code: isize,
    }
    impl Shell for Fake {
        fn is_aumid(&self, p: &str) -> bool {
            !p.contains(':') && !p.contains('\\')
                || p.to_lowercase().starts_with("shell:appsfolder\\")
        }
        fn packaged(&self, _: &str) -> Option<String> {
            self.packaged.clone()
        }
        fn known_folder(&self, _: &str) -> Option<String> {
            self.known.clone()
        }
        fn moved_exe(&self, _: &str) -> Option<String> {
            self.moved.clone()
        }
        fn open(&self, p: &str, commit: impl FnOnce() -> Result<()>) -> Result<()> {
            commit()?;
            self.calls.borrow_mut().push(p.into());
            shell_result(self.code)
        }
    }
    #[test]
    fn observed_legacy_launch_reports_the_actual_target_without_a_second_shell_call() {
        let fake = Fake {
            packaged: Some("actual-package".into()),
            code: 33,
            ..Default::default()
        };
        assert_eq!(
            launch_observed_using(r"C:\Apps\Editor.exe", &fake, || Ok(())).unwrap(),
            "actual-package"
        );
        assert_eq!(fake.calls.borrow().len(), 1);
        assert!(checked_observed("missing", || panic!("No native calls in tests")).is_err());
        assert!(checked_exact_observed("missing", || panic!("No native calls in tests")).is_err());
    }
    #[test]
    fn pinned_launch_never_uses_packaged_or_moved_executable_fallbacks() {
        let fake = Fake {
            packaged: Some("different-package".into()),
            moved: Some(r"C:\Different\editor.exe".into()),
            code: 33,
            ..Default::default()
        };
        exact_using(r"C:\Original\editor.exe", &fake, || Ok(())).unwrap();
        assert_eq!(*fake.calls.borrow(), vec![r"C:\Original\editor.exe"]);
        let denied = Fake {
            code: 2,
            moved: Some(r"C:\Different\editor.exe".into()),
            ..Default::default()
        };
        assert_eq!(
            exact_using(r"C:\Missing\editor.exe", &denied, || Ok(()))
                .unwrap_err()
                .code,
            Code::Unavailable
        );
        assert_eq!(*denied.calls.borrow(), vec![r"C:\Missing\editor.exe"]);
    }
    #[test]
    fn pinned_launch_still_requires_the_last_generation_commit_gate() {
        let fake = Fake {
            code: 33,
            ..Default::default()
        };
        assert_eq!(
            exact_using(r"C:\Original\editor.exe", &fake, || Err(LaunchError::new(
                Code::SessionClosed
            )))
            .unwrap_err()
            .code,
            Code::SessionClosed
        );
        assert!(fake.calls.borrow().is_empty());
        assert!(checked_exact(r"C:\Original\editor.exe", || panic!(
            "Native execution must be disabled in tests"
        ))
        .is_err());
    }
    #[test]
    fn exe_shortcut_aumid_and_pwa_use_the_same_engine_without_argument_reconstruction() {
        let fake = Fake {
            code: 33,
            ..Default::default()
        };
        for (input, expected) in [
            (r"C:\Apps\Editor.exe", r"C:\Apps\Editor.exe"),
            (r"C:\Menu\PWA Profile 2.lnk", r"C:\Menu\PWA Profile 2.lnk"),
            (
                "Package_Publisher!Specific.App",
                r"shell:AppsFolder\Package_Publisher!Specific.App",
            ),
            ("Chrome._crx_webapp", r"shell:AppsFolder\Chrome._crx_webapp"),
            (
                r"SHELL:APPSFOLDER\Package!App",
                r"shell:AppsFolder\Package!App",
            ),
        ] {
            launch_using(input, &fake, || Ok(())).unwrap();
            assert_eq!(fake.calls.borrow().last().unwrap(), expected);
        }
    }
    #[test]
    fn packaged_exes_and_relocated_exes_keep_the_legacy_resolution_order() {
        let packaged = Fake {
            code: 33,
            packaged: Some(r"shell:AppsFolder\Pack!DeclaredApp".into()),
            ..Default::default()
        };
        launch_using(r"C:\WindowsApps\App.exe", &packaged, || Ok(())).unwrap();
        assert_eq!(
            &*packaged.calls.borrow(),
            &[r"shell:AppsFolder\Pack!DeclaredApp"]
        );
        let moved = Fake {
            code: 33,
            known: Some(r"C:\Old\App.exe".into()),
            moved: Some(r"C:\New\App.exe".into()),
            ..Default::default()
        };
        launch_using(r"{folder}\App.exe", &moved, || Ok(())).unwrap();
        assert_eq!(&*moved.calls.borrow(), &[r"C:\New\App.exe"]);
    }
    #[test]
    fn cancelled_commit_performs_no_os_request() {
        let fake = Fake {
            code: 33,
            ..Default::default()
        };
        assert_eq!(
            launch_using(r"C:\App.exe", &fake, || Err(LaunchError::new(
                Code::SessionClosed
            )))
            .unwrap_err()
            .code,
            Code::SessionClosed
        );
        assert!(fake.calls.borrow().is_empty());
    }
    #[test]
    fn windows_acceptance_is_not_ui_readiness_and_errors_are_structured() {
        for code in [33, 42, isize::MAX] {
            assert!(shell_result(code).is_ok());
        }
        for (code, expected) in [
            (2, Code::Unavailable),
            (3, Code::Unavailable),
            (5, Code::AccessDenied),
            (0, Code::OsRequestFailed),
            (31, Code::OsRequestFailed),
            (32, Code::OsRequestFailed),
        ] {
            let error = shell_result(code).unwrap_err();
            assert_eq!(error.code, expected);
            assert_eq!(error.os_code, Some(code));
        }
    }
    #[test]
    fn an_app_starts_in_its_own_folder_and_a_shortcut_in_the_one_it_names() {
        for (target, folder) in [
            (r"D:\برامج\My Tool\tool.EXE", Some(r"D:\برامج\My Tool")),
            (r"C:\tool.exe", Some(r"C:\")),
            (r"\\NAS\apps\tool.exe", Some(r"\\NAS\apps")),
            (r"C:\Menu\Tool.lnk", None),
            (r"shell:AppsFolder\Pack!App", None),
            ("tool.exe", None),
        ] {
            assert_eq!(start_folder(target), folder, "{target}");
        }
    }
    #[test]
    fn unit_tests_cannot_execute_the_native_adapter() {
        assert!(checked(r"C:\Windows\notepad.exe", || panic!("must not run")).is_err());
    }
}
