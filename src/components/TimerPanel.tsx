import { useRef, useState } from "react";
import { Check, Flag, Pause, Play } from "lucide-react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { NotchButton, NotchField } from "../design-system/controls";
import { useNow } from "../hooks/useNow";
import type { NotchTimer } from "../hooks/useNotchTimer";
import { isActionKey, isComposing } from "../keyboardInput";
import {
	BREAK_NAME,
	LAST_MINUTE,
	MINUTE,
	TIMER_PRESETS,
	elapsed,
	formatClock,
	lapRows,
	timerLeft,
	typedLength
} from "../timer";

/** What a finished timer offers; the person decides what comes next. */
export function TimerAnswers({ timer }: { timer: NotchTimer }) {
	return (
		<div className="notch-row">
			<NotchButton className="notch-pill primary" onClick={timer.clear}>
				Done
			</NotchButton>
			{timer.timer?.name !== BREAK_NAME && (
				<NotchButton className="notch-pill" onClick={timer.takeBreak}>
					Break 5
				</NotchButton>
			)}
			<NotchButton className="notch-pill" onClick={timer.fiveMore}>
				5 more
			</NotchButton>
		</div>
	);
}

/** "Time's up", in the closed Notch until it is answered. */
export function TimerDone({ timer }: { timer: NotchTimer }) {
	const now = useNow(true);
	const name = timer.timer?.name;
	return (
		<div className="timer-done" role="status" onClick={(e) => e.stopPropagation()}>
			<div className="timer-done-head">
				<Check size={16} strokeWidth={2.8} aria-hidden="true" />
				<strong>Time’s up</strong>
				{name && <span dir="auto">{name}</span>}
				<span className="digits">
					+{formatClock(timer.timer ? -timerLeft(timer.timer, now) : 0)}
				</span>
			</div>
			<TimerAnswers timer={timer} />
		</div>
	);
}

interface TimerPanelProps {
	timer: NotchTimer;
	use24h: boolean;
	/** Keeps the Notch open while something is being typed. */
	onPinChange: (pinned: boolean) => void;
	onCopyLaps: () => void;
}

/** The full timer and stopwatch, the same one wherever it opens. */
export function TimerPanel({ timer, use24h, onPinChange, onCopyLaps }: TimerPanelProps) {
	const [side, setSide] = useState<"timer" | "stopwatch">(timer.stopwatch ? "stopwatch" : "timer");
	const [name, setName] = useState("");
	const [typed, setTyped] = useState<string | null>(null);
	const lengthRef = useRef<HTMLInputElement>(null);
	const { timer: run, stopwatch, done } = timer;
	const now = useNow(
		side === "timer" ? run?.endsAt != null : stopwatch?.startedAt != null,
		side === "stopwatch" ? 100 : 1000
	);

	// The Notch never takes the keyboard by itself.
	const focusNotch = () => {
		onPinChange(true);
		void getCurrentWebviewWindow()
			.setFocus()
			.catch(() => {});
	};
	const editLength = () => {
		if (run) return;
		setTyped(formatClock(timer.lastLength));
		focusNotch();
		window.setTimeout(() => lengthRef.current?.select(), 60);
	};
	const start = (length: number) => {
		if (timer.start(length, name)) setName("");
	};
	const finishTyping = (begin: boolean) => {
		if (typed === null) return;
		const length = typedLength(typed);
		if (begin && length === null) return;
		setTyped(null);
		onPinChange(false);
		if (length === null) return;
		if (begin) start(length);
		else timer.setLength(length);
	};

	const left = run ? timerLeft(run, now) : timer.lastLength;
	const spent = stopwatch ? elapsed(stopwatch, now) : 0;
	const ends = run?.endsAt
		? new Date(run.endsAt).toLocaleTimeString([], {
				hour: use24h ? "2-digit" : "numeric",
				minute: "2-digit",
				hour12: !use24h
			})
		: null;

	return (
		<div className="timer-panel" onClick={(e) => e.stopPropagation()}>
			<div className="notch-segments" role="tablist">
				{(["timer", "stopwatch"] as const).map((value) => (
					<NotchButton
						key={value}
						role="tab"
						aria-selected={side === value}
						onClick={() => setSide(value)}
					>
						{value === "timer" ? "Timer" : "Stopwatch"}
					</NotchButton>
				))}
			</div>
			{timer.asking ? (
				<>
					<div className="timer-question">
						{stopwatch
							? "Clear the stopwatch?"
							: `Replace the timer with ${formatClock(left, "up")} left?`}
					</div>
					<div className="notch-row">
						<NotchButton className="notch-pill primary" onClick={() => timer.answer(true)}>
							Replace
						</NotchButton>
						<NotchButton className="notch-pill" onClick={() => timer.answer(false)}>
							Keep it
						</NotchButton>
					</div>
				</>
			) : side === "timer" ? (
				<>
					{typed === null ? (
						<NotchButton
							className={`timer-big ${run && !done && left <= LAST_MINUTE ? "soon" : ""}`}
							aria-label={run ? `${formatClock(left, "up")} left` : "Set the length"}
							title={run ? undefined : "Click to type, scroll to change"}
							onClick={editLength}
							onWheel={(e) => {
								e.stopPropagation();
								if (Math.abs(e.deltaY) >= 5) timer.turn(e.deltaY > 0 ? -1 : 1);
							}}
						>
							{done ? "0:00" : formatClock(left, "up")}
						</NotchButton>
					) : (
						<NotchField
							ref={lengthRef}
							className="timer-big"
							aria-label="Length in minutes, or minutes and seconds like 1:30"
							aria-invalid={typedLength(typed) === null}
							maxLength={6}
							autoFocus
							value={typed}
							onChange={(e) => setTyped(e.target.value)}
							onKeyDown={(e) => {
								if (isComposing(e)) return;
								if (isActionKey(e, "Enter")) finishTyping(true);
								else if (isActionKey(e, "Escape")) {
									setTyped(null);
									onPinChange(false);
								}
							}}
							onBlur={() => finishTyping(false)}
						/>
					)}
					<div className="timer-sub">
						{run ? (
							<>
								{run.name && <span dir="auto">{run.name}</span>}
								<span>{done ? "Time’s up" : ends ? `Ends at ${ends}` : "Paused"}</span>
							</>
						) : (
							<NotchField
								dir="auto"
								aria-label="Timer name, optional"
								placeholder="Name (optional)"
								maxLength={40}
								value={name}
								onChange={(e) => setName(e.target.value)}
								onFocus={focusNotch}
								onBlur={() => onPinChange(false)}
								onKeyDown={(e) => {
									if (isActionKey(e, "Enter") && !isComposing(e)) start(timer.lastLength);
								}}
							/>
						)}
					</div>
					{done ? (
						<TimerAnswers timer={timer} />
					) : run ? (
						<div className="notch-row">
							<NotchButton className="notch-pill primary" onClick={timer.toggle}>
								{run.endsAt ? <Pause size={13} /> : <Play size={13} />}
								{run.endsAt ? "Pause" : "Resume"}
							</NotchButton>
							<NotchButton className="notch-pill" onClick={() => timer.addMinutes(5)}>
								+5 min
							</NotchButton>
							<NotchButton className="notch-pill" onClick={timer.clear}>
								Stop
							</NotchButton>
						</div>
					) : (
						<div className="notch-row">
							<NotchButton
								className="notch-pill primary"
								aria-label={`Start ${formatClock(timer.lastLength)}`}
								onClick={() => start(timer.lastLength)}
							>
								<Play size={13} />
							</NotchButton>
							{TIMER_PRESETS.map((minutes) => (
								<NotchButton
									key={minutes}
									className="notch-pill"
									aria-label={`Start ${minutes} minutes`}
									onClick={() => start(minutes * MINUTE)}
								>
									{minutes}
									<small>min</small>
								</NotchButton>
							))}
						</div>
					)}
				</>
			) : (
				<>
					<div className="timer-big">
						{formatClock(spent)}
						{stopwatch && <small>.{Math.floor((spent / 100) % 10)}</small>}
					</div>
					<div className="timer-sub">
						{stopwatch
							? stopwatch.startedAt === null
								? "Paused"
								: `Lap ${stopwatch.laps.length + 1}`
							: "Ready"}
					</div>
					{stopwatch ? (
						<div className="notch-row">
							<NotchButton
								className="notch-pill primary"
								disabled={stopwatch.startedAt === null}
								onClick={timer.lap}
							>
								<Flag size={13} />
								Lap
							</NotchButton>
							<NotchButton className="notch-pill" onClick={timer.toggle}>
								{stopwatch.startedAt === null ? "Resume" : "Pause"}
							</NotchButton>
							{stopwatch.laps.length > 0 && (
								<NotchButton className="notch-pill" onClick={onCopyLaps}>
									Copy
								</NotchButton>
							)}
							<NotchButton className="notch-pill" onClick={timer.clear}>
								Clear
							</NotchButton>
						</div>
					) : (
						<div className="notch-row">
							<NotchButton className="notch-pill primary" onClick={timer.startStopwatch}>
								<Play size={13} />
								Start
							</NotchButton>
						</div>
					)}
					{stopwatch && stopwatch.laps.length > 0 && (
						<ol className="timer-laps" onWheel={(e) => e.stopPropagation()}>
							{lapRows(stopwatch.laps).map((lap) => (
								<li key={lap.number} className={lap.fastest ? "fastest" : ""}>
									<strong>
										Lap {lap.number}
										{lap.fastest ? ", fastest" : ""}
									</strong>
									<span>{formatClock(lap.length)}</span>
									<span>{formatClock(lap.total)}</span>
								</li>
							))}
						</ol>
					)}
				</>
			)}
		</div>
	);
}
