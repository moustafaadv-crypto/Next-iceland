use super::*;
fn target(id: isize) -> FocusTarget {
    FocusTarget {
        hwnd: id,
        pid: id as u32 + 100,
    }
}
fn enabled() -> Model {
    let mut model = Model::default();
    model.event(Event::Enabled(true));
    model
}
fn open(model: &mut Model) -> u64 {
    let effects = model.event(Event::Activate(target(1)));
    let generation = model.generation;
    assert_eq!(effects, vec![Effect::Create(generation)]);
    assert!(model.event(Event::Created(generation)).is_empty());
    assert_eq!(
        model.event(Event::Ready(generation)),
        vec![Effect::Show(generation)]
    );
    model.event(Event::Shown(generation));
    assert_eq!(model.phase, Phase::Open);
    generation
}

#[test]
fn default_disabled_activation_is_inert() {
    let mut model = Model::default();
    assert!(model.event(Event::Activate(target(1))).is_empty());
    assert_eq!(model.phase, Phase::Closed);
    assert_eq!(model.generation, 0);
}
#[test]
fn readiness_can_arrive_before_creation_but_show_runs_once() {
    let mut model = enabled();
    model.event(Event::Activate(target(1)));
    let g = model.generation;
    assert!(model.event(Event::Ready(g)).is_empty());
    assert_eq!(model.event(Event::Created(g)), vec![Effect::Show(g)]);
    assert!(model.event(Event::Ready(g)).is_empty());
    assert!(model.event(Event::Created(g)).is_empty());
}
#[test]
fn repeated_invocation_toggles_open_to_destroy() {
    let mut model = enabled();
    let g = open(&mut model);
    assert_eq!(
        model.event(Event::Activate(target(1))),
        vec![Effect::Destroy(g)]
    );
    assert_eq!(model.phase, Phase::Closing);
    assert!(model.restore);
    model.event(Event::Destroyed(g));
    assert_eq!(model.phase, Phase::Closed);
    assert!(!model.resource);
}
#[test]
fn close_during_create_cancels_all_late_ready_and_show_callbacks() {
    let mut model = enabled();
    model.event(Event::Activate(target(1)));
    let g = model.generation;
    assert_eq!(
        model.event(Event::Dismiss(g, true)),
        vec![Effect::Destroy(g)]
    );
    assert!(model.event(Event::Ready(g)).is_empty());
    assert_eq!(model.event(Event::Created(g)), vec![Effect::Destroy(g)]);
    model.event(Event::Shown(g));
    assert_eq!(model.phase, Phase::Closing);
}
#[test]
fn invocation_while_closing_reopens_after_destruction_not_before() {
    let mut model = enabled();
    let g = open(&mut model);
    model.event(Event::Dismiss(g, false));
    assert!(model.event(Event::Activate(target(2))).is_empty());
    assert!(model.event(Event::Activate(target(3))).is_empty());
    assert_eq!(
        model.event(Event::Destroyed(g)),
        vec![Effect::Create(g + 1)]
    );
    assert_eq!(model.previous, target(3));
    assert_eq!(model.phase, Phase::Creating);
}
#[test]
fn stale_callbacks_cannot_touch_the_replacement_session() {
    let mut model = enabled();
    let g = open(&mut model);
    model.event(Event::Dismiss(g, false));
    model.event(Event::Destroyed(g));
    open(&mut model);
    let new = model.generation;
    for event in [
        Event::Ready(g),
        Event::Shown(g),
        Event::Blur(g),
        Event::Destroyed(g),
        Event::Failed(g),
        Event::Dismiss(g, true),
        Event::Created(g),
    ] {
        assert!(model.event(event).is_empty());
        assert_eq!(model.phase, Phase::Open);
        assert_eq!(model.generation, new);
    }
}
#[test]
fn renderer_failure_tears_down_and_leaves_retriable_failed_state() {
    let mut model = enabled();
    let g = open(&mut model);
    assert_eq!(model.event(Event::Failed(g)), vec![Effect::Destroy(g)]);
    model.event(Event::Destroyed(g));
    assert_eq!(model.phase, Phase::Failed);
    assert!(!model.resource);
    assert_eq!(
        model.event(Event::Activate(target(2))),
        vec![Effect::Create(g + 1)]
    );
}
#[test]
fn creation_failure_before_resource_allocation_still_runs_cleanup() {
    let mut model = enabled();
    model.event(Event::Activate(target(1)));
    let g = model.generation;
    assert_eq!(model.event(Event::Failed(g)), vec![Effect::Destroy(g)]);
    model.event(Event::Destroyed(g));
    assert_eq!(model.phase, Phase::Failed);
}
#[test]
fn cleanup_failure_blocks_duplicate_creation_until_resource_is_gone() {
    let mut model = enabled();
    let g = open(&mut model);
    model.event(Event::Dismiss(g, false));
    model.event(Event::CleanupFailed(g));
    assert_eq!(model.phase, Phase::Failed);
    assert!(model.resource);
    assert_eq!(
        model.event(Event::Activate(target(2))),
        vec![Effect::Destroy(g)]
    );
    assert_eq!(
        model.event(Event::Destroyed(g)),
        vec![Effect::Create(g + 1)]
    );
}
#[test]
fn shutdown_during_creation_prevents_show_and_reopening() {
    let mut model = enabled();
    model.event(Event::Activate(target(1)));
    let g = model.generation;
    assert_eq!(model.event(Event::Shutdown), vec![Effect::Destroy(g)]);
    assert!(model.event(Event::Ready(g)).is_empty());
    assert_eq!(model.event(Event::Created(g)), vec![Effect::Destroy(g)]);
    assert!(model.event(Event::Activate(target(2))).is_empty());
    assert!(model.event(Event::Destroyed(g)).is_empty());
    assert_eq!(model.phase, Phase::Closed);
}
#[test]
fn disable_closes_open_and_cancels_pending_reopen() {
    let mut model = enabled();
    let g = open(&mut model);
    model.event(Event::Dismiss(g, true));
    model.event(Event::Activate(target(2)));
    model.event(Event::Enabled(false));
    assert!(!model.restore);
    assert!(model.event(Event::Destroyed(g)).is_empty());
    assert_eq!(model.phase, Phase::Closed);
}
#[test]
fn blur_dismisses_without_restoring_over_an_outside_click() {
    let mut model = enabled();
    let g = open(&mut model);
    assert_eq!(model.event(Event::Blur(g)), vec![Effect::Destroy(g)]);
    assert!(!model.restore);
    assert!(model.event(Event::Blur(g)).is_empty());
}
#[test]
fn display_change_repositions_only_the_current_open_session() {
    let mut model = enabled();
    let g = open(&mut model);
    assert_eq!(
        model.event(Event::DisplayChanged(g)),
        vec![Effect::Reposition(g)]
    );
    assert!(model.event(Event::DisplayChanged(g - 1)).is_empty());
    model.event(Event::Dismiss(g, false));
    assert!(model.event(Event::DisplayChanged(g)).is_empty());
}
#[test]
fn focus_decisions_reject_invalid_or_changed_foreground() {
    let previous = target(1);
    let launcher = target(2);
    assert!(may_focus(previous, previous, launcher, true));
    assert!(may_focus(previous, launcher, launcher, true));
    assert!(!may_focus(previous, target(3), launcher, true));
    assert!(!may_focus(previous, previous, launcher, false));
    assert!(!may_focus(
        FocusTarget::default(),
        FocusTarget::default(),
        launcher,
        true
    ));
    assert!(!may_focus(
        previous,
        FocusTarget { hwnd: 1, pid: 999 },
        launcher,
        true
    ));
}
#[test]
fn escape_restoration_requires_launcher_still_being_foreground() {
    let previous = target(1);
    let launcher = target(2);
    assert!(may_restore(previous, launcher, launcher, true));
    assert!(!may_restore(previous, target(3), launcher, true));
    assert!(!may_restore(previous, launcher, launcher, false));
    assert!(!may_restore(launcher, launcher, launcher, true));
}
#[test]
fn placement_stays_in_negative_coordinate_work_area_with_mixed_dpi() {
    let work = Rect {
        x: -2560,
        y: -400,
        width: 2560,
        height: 1400,
    };
    for scale in [1.0, 1.25, 1.5, 2.0, 3.0] {
        let rect = place(work, scale).unwrap();
        assert!(rect.x >= work.x && rect.y >= work.y);
        assert!(rect.x as i64 + rect.width as i64 <= work.x as i64 + work.width as i64);
        assert!(rect.y as i64 + rect.height as i64 <= work.y as i64 + work.height as i64);
        assert_eq!(
            rect.width,
            ((520.0 * scale).round() as u32).min(work.width - (32.0 * scale).round() as u32)
        );
    }
}
#[test]
fn tiny_work_areas_are_clamped_and_bad_metrics_rejected() {
    let work = Rect {
        x: 30,
        y: 40,
        width: 10,
        height: 8,
    };
    let rect = place(work, 2.0).unwrap();
    assert!(rect.width <= 10 && rect.height <= 8);
    assert!(rect.x >= 30 && rect.y >= 40);
    for scale in [0.0, -1.0, f64::NAN, f64::INFINITY, 9.0] {
        assert!(place(work, scale).is_err());
    }
    assert!(place(Rect { width: 0, ..work }, 1.0).is_err());
}
#[test]
fn mocked_effect_driver_never_has_two_live_windows() {
    // Drive the same effects as the coordinator, with a fake native dependency.
    let mut model = enabled();
    let mut live = 0;
    for _ in 0..100 {
        let effects = model.event(Event::Activate(target(1)));
        for effect in effects {
            if let Effect::Create(g) = effect {
                live += 1;
                assert_eq!(live, 1);
                model.event(Event::Created(g));
                model.event(Event::Ready(g));
                model.event(Event::Shown(g));
            }
        }
        let g = model.generation;
        assert_eq!(
            model.event(Event::Dismiss(g, true)),
            vec![Effect::Destroy(g)]
        );
        live -= 1;
        model.event(Event::Destroyed(g));
        assert_eq!(live, 0);
    }
}

#[test]
fn activation_gate_requires_a_new_counted_enabled_native_press() {
    let mut gate = ActivationGate::default();
    assert!(!gate.accept(1, 0, true, true, false));
    assert!(!gate.accept(1, 1, false, true, false));
    assert!(!gate.accept(1, 1, true, false, false));
    assert!(!gate.accept(1, 1, true, true, true));
    assert!(gate.accept(1, 1, true, true, false));
    assert!(!gate.accept(1, 1, true, true, false));
    assert!(!gate.accept(3, 2, true, true, false));
    assert!(gate.accept(2, 2, true, true, false));
}
#[test]
fn shell_ipc_rejects_other_windows_and_stale_or_zero_generations() {
    assert!(valid_session("launcher", 2, 2, false));
    assert!(!valid_session("launcher", 2, 1, false));
    assert!(!valid_session("launcher", 0, 0, false));
    assert!(!valid_session("launcher", 2, 2, true));
    for label in ["main", "dock", "overlay", "settings", "launcher-other"] {
        assert!(!valid_session(label, 2, 2, false));
    }
}
#[test]
fn input_deadline_remains_armed_until_native_input_readiness_is_acknowledged() {
    let mut model = enabled();
    let g = open(&mut model);
    assert!(model.waiting_for_input(g));
    model.event(Event::InputReady(g - 1));
    assert!(model.waiting_for_input(g));
    model.event(Event::InputReady(g));
    assert!(!model.waiting_for_input(g));
    model.event(Event::Dismiss(g, false));
    assert!(!model.waiting_for_input(g));
}
#[test]
fn disable_during_create_closes_without_focus_restoration() {
    let mut model = enabled();
    model.event(Event::Activate(target(1)));
    let g = model.generation;
    assert_eq!(model.event(Event::Enabled(false)), vec![Effect::Destroy(g)]);
    assert!(!model.restore);
    assert!(model.event(Event::Ready(g)).is_empty());
    model.event(Event::Destroyed(g));
    assert_eq!(model.phase, Phase::Closed);
}
#[test]
fn a_queued_show_cannot_reopen_after_a_timeout_failure() {
    let mut model = enabled();
    model.event(Event::Activate(target(1)));
    let g = model.generation;
    model.event(Event::Created(g));
    model.event(Event::Ready(g));
    model.event(Event::Failed(g));
    model.event(Event::Shown(g));
    assert_eq!(model.phase, Phase::Closing);
    assert!(!model.current(g, Phase::Creating));
}

#[test]
fn catalog_row_height_is_content_aware_and_bounded_by_work_area_at_any_dpi() {
    let work = Rect {
        x: -1920,
        y: -200,
        width: 1920,
        height: 1080,
    };
    assert_eq!(place_rows(work, 1.0, 0).unwrap(), place(work, 1.0).unwrap());
    assert!(place_rows(work, 1.0, 1).unwrap().height < place_rows(work, 1.0, 7).unwrap().height);
    assert_eq!(
        place_rows(work, 1.0, 255).unwrap(),
        place_rows(work, 1.0, 7).unwrap()
    );
    for scale in [1.0, 1.25, 1.5, 2.0] {
        let placed = place_rows(work, scale, 7).unwrap();
        assert!(placed.x >= work.x && placed.y >= work.y);
        assert!(
            i64::from(placed.y) + i64::from(placed.height)
                <= i64::from(work.y) + i64::from(work.height)
        );
    }
    let tiny = Rect {
        x: 0,
        y: 0,
        width: 220,
        height: 180,
    };
    assert!(place_rows(tiny, 2.0, 7).unwrap().height <= tiny.height);
}

fn reserve_launch(model: &mut Model, id: u64) {
    let request = crate::launcher_launch::Request {
        generation: model.generation,
        request_id: id,
        id: "app-0000000000000001".into(),
    };
    model
        .launch
        .reserve(
            "launcher",
            model.generation,
            model.phase == Phase::Open,
            &request,
        )
        .unwrap();
}
#[test]
fn successful_launch_closes_without_previous_focus_restore() {
    let mut model = enabled();
    let g = open(&mut model);
    reserve_launch(&mut model, 1);
    model.launch.commit(1, true).unwrap();
    assert_eq!(
        model.event(Event::LaunchFinished(g, 1, true)),
        vec![Effect::Destroy(g)]
    );
    assert!(!model.restore);
    assert_eq!(model.phase, Phase::Closing);
    assert!(model.event(Event::Dismiss(g, true)).is_empty());
    assert!(!model.restore);
}
#[test]
fn failed_launch_stays_open_and_escape_preserves_the_original_contract() {
    let mut model = enabled();
    let g = open(&mut model);
    reserve_launch(&mut model, 1);
    model.launch.commit(1, true).unwrap();
    assert!(model.event(Event::LaunchFinished(g, 1, false)).is_empty());
    assert_eq!(model.phase, Phase::Open);
    reserve_launch(&mut model, 2);
    model.event(Event::LaunchFinished(g, 2, false));
    assert_eq!(
        model.event(Event::Dismiss(g, true)),
        vec![Effect::Destroy(g)]
    );
    assert!(model.restore);
}
#[test]
fn close_while_preparing_prevents_execution_and_late_completion_cannot_close_new_session() {
    let mut model = enabled();
    let g = open(&mut model);
    reserve_launch(&mut model, 1);
    model.event(Event::Dismiss(g, true));
    assert!(model.restore);
    let still_open = model.current(g, Phase::Open);
    assert!(model.launch.commit(1, still_open).is_err());
    model.event(Event::Destroyed(g));
    let next = open(&mut model);
    assert!(next > g);
    reserve_launch(&mut model, 1);
    assert!(model.event(Event::LaunchFinished(g, 1, true)).is_empty());
    assert_eq!(model.phase, Phase::Open);
}
#[test]
fn blur_or_escape_after_os_commit_does_not_restore_over_the_target() {
    for blur in [false, true] {
        let mut model = enabled();
        let g = open(&mut model);
        reserve_launch(&mut model, 1);
        model.launch.commit(1, true).unwrap();
        model.event(if blur {
            Event::Blur(g)
        } else {
            Event::Dismiss(g, true)
        });
        assert!(!model.restore);
        assert!(model.event(Event::LaunchFinished(g, 1, true)).is_empty());
        assert!(!model.restore);
    }
}

#[test]
fn command_switches_keep_one_generation_original_destination_and_bounds() {
    let mut model = Model::default();
    let external = FocusTarget {
        hwnd: 1234,
        pid: 42,
    };
    assert_eq!(
        model.request_view(CommandView::Apps, external, false),
        [Effect::Create(1)]
    );
    for event in [
        Event::Created(1),
        Event::Ready(1),
        Event::Shown(1),
        Event::InputReady(1),
    ] {
        model.event(event);
    }
    let work = Rect {
        x: -1920,
        y: -80,
        width: 1920,
        height: 1080,
    };
    let bounds = place_command(work, 1.0).unwrap();
    assert_eq!((bounds.width, bounds.height), (680, 520));
    for n in 0..60 {
        let view = if n % 2 == 0 {
            CommandView::Clipboard
        } else {
            CommandView::Apps
        };
        assert_eq!(
            model.request_view(
                view,
                FocusTarget {
                    hwnd: 999,
                    pid: 999
                },
                false
            ),
            [Effect::Navigate(1, view)]
        );
        assert_eq!(model.previous, external);
        assert_eq!(model.phase, Phase::Open);
        assert_eq!(model.generation, 1);
        assert_eq!(place_command(work, 1.0).unwrap(), bounds);
    }
    assert_eq!(
        model.request_view(CommandView::Apps, external, true),
        [Effect::Destroy(1)]
    );
    model.event(Event::Destroyed(1));
    assert_eq!(model.phase, Phase::Closed);
}
#[test]
fn command_bounds_fit_small_mixed_dpi_and_negative_monitors() {
    for scale in [0.75, 1.0, 1.25, 1.5, 2.0, 3.0] {
        let work = Rect {
            x: -1400,
            y: -600,
            width: 600,
            height: 430,
        };
        let rect = place_command(work, scale).unwrap();
        assert!(rect.x >= work.x && rect.y >= work.y);
        assert!(rect.x as i64 + rect.width as i64 <= work.x as i64 + work.width as i64);
        assert!(rect.y as i64 + rect.height as i64 <= work.y as i64 + work.height as i64);
    }
}

#[test]
fn renderer_navigation_after_dismissal_never_queues_a_reopen() {
    let mut model = enabled();
    let generation = open(&mut model);
    assert_eq!(
        model
            .navigate_view(generation, CommandView::Clipboard)
            .unwrap(),
        [Effect::Navigate(generation, CommandView::Clipboard)]
    );
    model.event(Event::Dismiss(generation, false));
    assert!(model.navigate_view(generation, CommandView::Apps).is_err());
    assert!(model.event(Event::Destroyed(generation)).is_empty());
    assert_eq!(model.phase, Phase::Closed);
    assert!(model.navigate_view(generation, CommandView::Apps).is_err());
    model.request_view(CommandView::Apps, target(7), false);
    assert!(model
        .navigate_view(generation, CommandView::Clipboard)
        .is_err());
    assert_eq!(model.view, CommandView::Apps);
    assert_eq!(model.previous, target(7));
}
