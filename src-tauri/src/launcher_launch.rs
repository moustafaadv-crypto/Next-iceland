//! Catalog-only launch authorization, single-flight policy and M4 IPC.
use crate::app_launch::{Code, LaunchError, Result};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;

/// Bound even a slow/uncancellable Shell call across shell generations.
#[derive(Default)]
pub struct WorkerSlot(Arc<AtomicBool>);
pub struct WorkerLease(Arc<AtomicBool>);
impl WorkerSlot {
    pub fn acquire(&self) -> Result<WorkerLease> {
        self.0
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| LaunchError::new(Code::Busy))?;
        Ok(WorkerLease(self.0.clone()))
    }
}
impl Drop for WorkerLease {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Request {
    pub generation: u64,
    pub request_id: u64,
    pub id: String,
}
impl Request {
    pub fn parse(value: serde_json::Value) -> Result<Self> {
        let request: Self =
            serde_json::from_value(value).map_err(|_| LaunchError::new(Code::InvalidSelection))?;
        if request.generation == 0
            || request.generation > 9_007_199_254_740_991
            || request.request_id == 0
            || request.request_id > 9_007_199_254_740_991
            || !(valid_id(&request.id)
                || crate::launcher_pins::valid_key(&request.id)
                || crate::launcher_usage::valid_key(&request.id))
        {
            return Err(LaunchError::new(Code::InvalidSelection));
        }
        Ok(request)
    }
}
pub fn valid_id(id: &str) -> bool {
    id.len() == 20
        && id.starts_with("app-")
        && id.as_bytes()[4..]
            .iter()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(c))
}
/// Validate the *catalog value*, never a query, name, supplied path or arguments.
pub fn valid_target(path: &str) -> bool {
    if path.is_empty()
        || matches!(path, "start" | "bloom-settings")
        || path.encode_utf16().count() > 32767
        || path.chars().any(char::is_control)
        || path.contains('"')
    {
        return false;
    }
    let lower = path.to_lowercase();
    let id = if lower.starts_with("shell:appsfolder\\") {
        Some(&path[17..])
    } else if !path.contains(['\\', '/', ':'])
        && !lower.ends_with(".exe")
        && !lower.ends_with(".lnk")
    {
        Some(path)
    } else {
        None
    };
    if let Some(id) = id {
        return id.len() >= 3
            && id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._!-".contains(&c));
    }
    let drive = path.as_bytes().get(0..3).is_some_and(|p| {
        p[0].is_ascii_alphabetic() && p[1] == b':' && matches!(p[2], b'\\' | b'/')
    });
    let unc = path.starts_with(r"\\")
        && !path.starts_with(r"\\?\")
        && !path.starts_with(r"\\.\")
        && path[2..].contains('\\');
    let known = path.starts_with('{')
        && path.find('}').is_some_and(|end| {
            end == 37
                && path.get(end + 1..end + 2) == Some("\\")
                && path[1..end]
                    .bytes()
                    .all(|c| c.is_ascii_hexdigit() || c == b'-')
        });
    (drive || unc || known) && (lower.ends_with(".exe") || lower.ends_with(".lnk"))
}
fn catalog_target(path: &str) -> Result<String> {
    if !valid_target(path) {
        return Err(LaunchError::new(Code::InvalidSelection));
    }
    // Catalog AppUserModelIDs must stay namespace objects even if a file with
    // the same bare name exists in the process working directory.
    if !path.contains(['\\', '/', ':']) {
        Ok(format!("shell:AppsFolder\\{path}"))
    } else {
        Ok(path.into())
    }
}

#[derive(Default, Clone, Copy, Debug, PartialEq, Eq)]
enum Stage {
    #[default]
    Idle,
    Preparing(u64),
    Committed(u64),
    Accepted(u64),
}
#[derive(Default)]
pub struct Gate {
    last: u64,
    stage: Stage,
    accepted: Option<Instant>,
}
impl Gate {
    pub fn reserve(
        &mut self,
        label: &str,
        current: u64,
        open: bool,
        request: &Request,
    ) -> Result<()> {
        if label != "launcher" {
            return Err(LaunchError::new(Code::Unauthorized));
        }
        if current != request.generation || !open {
            return Err(LaunchError::new(Code::SessionClosed));
        }
        if request.request_id <= self.last || matches!(self.stage, Stage::Accepted(_)) {
            return Err(LaunchError::new(Code::DuplicateRequest));
        }
        if self.stage != Stage::Idle {
            return Err(LaunchError::new(Code::Busy));
        }
        self.last = request.request_id;
        self.stage = Stage::Preparing(request.request_id);
        Ok(())
    }
    pub fn commit(&mut self, id: u64, open: bool) -> Result<()> {
        if !open || self.stage != Stage::Preparing(id) {
            return Err(LaunchError::new(Code::SessionClosed));
        }
        self.stage = Stage::Committed(id);
        Ok(())
    }
    pub fn finish(&mut self, id: u64, accepted: bool) -> bool {
        if !matches!(self.stage,Stage::Preparing(active)|Stage::Committed(active) if active==id) {
            return false;
        }
        if accepted {
            if self.stage != Stage::Committed(id) {
                return false;
            }
            self.stage = Stage::Accepted(id);
            self.accepted = Some(Instant::now());
        } else {
            self.stage = Stage::Idle;
        }
        true
    }
    pub fn destination_available(&self) -> bool {
        self.stage == Stage::Idle
    }
    pub fn prevents_restore(&self) -> bool {
        matches!(self.stage, Stage::Committed(_) | Stage::Accepted(_))
    }
    pub fn accepted_elapsed_us(&self) -> Option<u128> {
        self.accepted.map(|time| time.elapsed().as_micros())
    }
}

#[derive(Debug, serde::Serialize)]
pub struct Acceptance {
    status: &'static str,
    request_id: u64,
    os_request_us: u128,
}
fn completion(result: &Result<Acceptance>) -> Option<bool> {
    if result
        .as_ref()
        .err()
        .is_some_and(|error| error.code == Code::OutcomeUnknown)
    {
        None
    } else {
        Some(result.is_ok())
    }
}

#[tauri::command]
pub async fn launcher_launch_selected(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request: serde_json::Value,
) -> Result<Acceptance> {
    let started = Instant::now();
    if window.label() != "launcher" {
        return Err(LaunchError::new(Code::Unauthorized));
    }
    let request = Request::parse(request)?;
    let (coordinator, lease) = crate::launcher_window::reserve_launch(&window, &request)?;
    let task = coordinator.clone();
    let usage_app = app.clone();
    let work = request.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        let pinned = crate::launcher_pins::valid_key(&work.id);
        let resolve_current = || {
            if pinned {
                crate::launcher_pins::resolve_launch(&app, &work.id)
            } else if crate::launcher_usage::valid_key(&work.id) {
                crate::launcher_usage::resolve_launch(&app, &work.id)
            } else {
                crate::launcher_catalog::resolve_launch_id(&work.id)
            }
        };
        let path = resolve_current()?;
        let usage_ticket = crate::launcher_usage::prepare_launch(&app, &path);
        let target = catalog_target(&path)?;
        let mut os_started = None;
        let commit = || {
            // Recheck catalog membership after potentially slow target resolution.
            if resolve_current()?.to_lowercase() != path.to_lowercase() {
                return Err(LaunchError::new(Code::Unavailable));
            }
            task.commit_launch(&work)?;
            os_started = Some(Instant::now());
            Ok(())
        };
        let actual_target = if pinned || crate::launcher_usage::valid_key(&work.id) {
            crate::app_launch::checked_exact_observed(&target, commit)?
        } else {
            crate::app_launch::checked_observed(&target, commit)?
        };
        Ok((
            Acceptance {
                status: "accepted",
                request_id: work.request_id,
                os_request_us: os_started
                    .map(|time| time.elapsed().as_micros())
                    .unwrap_or(0),
            },
            usage_ticket,
            actual_target,
        ))
    })
    .await
    .unwrap_or_else(|_| Err(LaunchError::new(Code::OutcomeUnknown)));
    // Only a completed, accepted native outcome reaches the recorder. A failed
    // worker/unknown outcome cannot write history, and storage errors never retry launch.
    let result = match result {
        Ok((accepted, ticket, target)) => {
            if let Some(ticket) = ticket {
                let _ = tauri::async_runtime::spawn_blocking(move || {
                    crate::launcher_usage::record_result(&usage_app, ticket, &Ok(target))
                })
                .await;
            }
            Ok(accepted)
        }
        Err(error) => Err(error),
    };
    crate::diagnostics::record("launcher_launch_result",&format!("generation={} request_id={} accepted={} ipc_elapsed_us={} os_request_us={:?} error={:?}",request.generation,request.request_id,result.is_ok(),started.elapsed().as_micros(),result.as_ref().ok().map(|value|value.os_request_us),result.as_ref().err().map(|value|value.code)));
    // Generation/token checking and success dismissal are backend-owned. A late
    // completion cannot close a newer shell, even if its WebView missed a reply.
    if let Some(accepted) = completion(&result) {
        coordinator.dispatch(crate::launcher_lifecycle::Event::LaunchFinished(
            request.generation,
            request.request_id,
            accepted,
        ));
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn destination_handoff_is_denied_during_every_reserved_launch_stage() {
        let mut gate = Gate::default();
        assert!(gate.destination_available());
        gate.reserve("launcher", 7, true, &request(1)).unwrap();
        assert!(!gate.destination_available());
        gate.commit(1, true).unwrap();
        assert!(!gate.destination_available());
        gate.finish(1, false);
        assert!(gate.destination_available());
        gate.reserve("launcher", 7, true, &request(2)).unwrap();
        gate.commit(2, true).unwrap();
        gate.finish(2, true);
        assert!(!gate.destination_available());
    }
    #[test]
    fn worker_capacity_is_shared_across_sessions_and_freed_on_unwind() {
        let slot = WorkerSlot::default();
        let lease = slot.acquire().unwrap();
        assert!(matches!(
            slot.acquire(),
            Err(LaunchError {
                code: Code::Busy,
                ..
            })
        ));
        drop(lease);
        let result = std::panic::catch_unwind(|| {
            let _lease = slot.acquire().unwrap();
            panic!("mock OS worker failed");
        });
        assert!(result.is_err());
        assert!(slot.acquire().is_ok());
    }
    #[test]
    fn unconfirmed_worker_outcome_does_not_release_or_retry_a_committed_request() {
        let mut gate = Gate::default();
        gate.reserve("launcher", 7, true, &request(1)).unwrap();
        gate.commit(1, true).unwrap();
        assert_eq!(
            completion(&Err(LaunchError::new(Code::OutcomeUnknown))),
            None
        );
        assert_eq!(
            gate.reserve("launcher", 7, true, &request(2))
                .unwrap_err()
                .code,
            Code::Busy
        );
        assert!(gate.prevents_restore());
        assert_eq!(
            completion(&Err(LaunchError::new(Code::AccessDenied))),
            Some(false)
        );
        assert_eq!(
            completion(&Ok(Acceptance {
                status: "accepted",
                request_id: 1,
                os_request_us: 0
            })),
            Some(true)
        );
    }
    fn request(id: u64) -> Request {
        Request {
            generation: 7,
            request_id: id,
            id: "app-0000000000000001".into(),
        }
    }
    #[test]
    fn malformed_manipulated_and_raw_command_payloads_are_rejected() {
        for value in [
            serde_json::json!({}),
            serde_json::json!({"generation":7,"requestId":1,"id":"C:\\App.exe"}),
            serde_json::json!({"generation":7,"requestId":1,"id":"app-0000000000000001","args":"/c run"}),
            serde_json::json!({"generation":7,"requestId":0,"id":"app-0000000000000001"}),
            serde_json::json!({"generation":-1,"requestId":1,"id":"app-0000000000000001"}),
        ] {
            assert_eq!(
                Request::parse(value).unwrap_err().code,
                Code::InvalidSelection
            );
        }
        assert!(Request::parse(
            serde_json::json!({"generation":7,"requestId":1,"id":"app-0000000000000001"})
        )
        .is_ok());
    }
    #[test]
    fn durable_pin_handles_share_the_existing_generation_and_single_flight_gate() {
        let value = serde_json::json!({"generation":7,"requestId":1,"id":"pin-00000000000000000000000000000001"});
        let request = Request::parse(value).unwrap();
        let mut gate = Gate::default();
        assert_eq!(
            gate.reserve("launcher", 8, true, &request)
                .unwrap_err()
                .code,
            Code::SessionClosed
        );
        gate.reserve("launcher", 7, true, &request).unwrap();
        assert_eq!(
            gate.reserve("launcher", 7, true, &request)
                .unwrap_err()
                .code,
            Code::DuplicateRequest
        );
        assert!(!valid_id(&request.id)); // Pin handles must never be accepted as catalog/icon ids.
    }
    #[test]
    fn unauthorized_and_old_sessions_never_reserve_execution() {
        let mut gate = Gate::default();
        for label in ["dock", "main", "overlay", "settings", "launcher-other"] {
            assert_eq!(
                gate.reserve(label, 7, true, &request(1)).unwrap_err().code,
                Code::Unauthorized
            );
        }
        assert_eq!(
            gate.reserve("launcher", 8, true, &request(1))
                .unwrap_err()
                .code,
            Code::SessionClosed
        );
        assert_eq!(
            gate.reserve("launcher", 7, false, &request(1))
                .unwrap_err()
                .code,
            Code::SessionClosed
        );
        assert!(gate.reserve("launcher", 7, true, &request(1)).is_ok());
    }
    #[test]
    fn single_flight_duplicate_and_retry_policy_is_bounded_per_session() {
        let mut gate = Gate::default();
        gate.reserve("launcher", 7, true, &request(1)).unwrap();
        assert_eq!(
            gate.reserve("launcher", 7, true, &request(1))
                .unwrap_err()
                .code,
            Code::DuplicateRequest
        );
        assert_eq!(
            gate.reserve("launcher", 7, true, &request(2))
                .unwrap_err()
                .code,
            Code::Busy
        );
        assert!(gate.finish(1, false));
        assert!(!gate.finish(1, true));
        assert_eq!(
            gate.reserve("launcher", 7, true, &request(1))
                .unwrap_err()
                .code,
            Code::DuplicateRequest
        );
        gate.reserve("launcher", 7, true, &request(2)).unwrap();
        gate.commit(2, true).unwrap();
        assert!(gate.finish(2, true));
        assert_eq!(
            gate.reserve("launcher", 7, true, &request(3))
                .unwrap_err()
                .code,
            Code::DuplicateRequest
        );
    }
    #[test]
    fn close_before_commit_cancels_and_close_after_commit_suppresses_restore() {
        let mut gate = Gate::default();
        gate.reserve("launcher", 7, true, &request(1)).unwrap();
        assert!(!gate.prevents_restore());
        assert_eq!(gate.commit(1, false).unwrap_err().code, Code::SessionClosed);
        gate.commit(1, true).unwrap();
        assert!(gate.prevents_restore());
        assert!(!gate.finish(2, true));
        assert!(gate.finish(1, false));
        assert!(!gate.prevents_restore());
    }
    #[test]
    fn only_supported_catalog_target_shapes_are_accepted() {
        assert_eq!(
            catalog_target("Chrome._crx_pwa").unwrap(),
            r"shell:AppsFolder\Chrome._crx_pwa"
        );
        assert_eq!(
            catalog_target(r"C:\Menu\PWA.lnk").unwrap(),
            r"C:\Menu\PWA.lnk"
        );
        for path in [
            r"C:\Apps\Editor.exe",
            r"C:\Menu\PWA.lnk",
            r"\\server\share\App.exe",
            r"{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}\App.exe",
            "Package_pub!Declared.App",
            "Chrome._crx_pwa",
            r"shell:AppsFolder\Pack!App",
        ] {
            assert!(valid_target(path), "{path}");
        }
        for path in [
            "",
            "cmd /c calc",
            "https://host/app.exe",
            "powershell.exe -command run",
            r"C:\App.exe /c run",
            "relative.exe",
            "start",
            "bloom-settings",
            r"C:\file.txt",
            "C:\\App.exe\0tail",
            r"\\.\pipe\a.exe",
            r"shell:AppsFolder\Pack!App /c run",
        ] {
            assert!(!valid_target(path), "{path}");
        }
    }
}
