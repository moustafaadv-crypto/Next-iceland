import { useLayoutEffect, useRef, useState, type HTMLAttributes } from "react";
import { X } from "lucide-react";
import { NotchButton } from "../design-system/controls";
import { isBlankPicture, windowTitle, type PreviewWindow } from "../dockPreview";
import { LIST_FROM } from "../previewGeometry";

interface DockWindowsProps {
	app: string;
	icon?: string | null;
	windows: PreviewWindow[];
	/** The window whose card a dragged file is held over. */
	over: number | null;
	holding: boolean;
	cardProps: (hwnd: number) => HTMLAttributes<HTMLDivElement>;
	onClose: (hwnd: number) => void;
	/** The list now shows another window's picture. */
	onShow: () => void;
}

function Picture({
	window,
	app,
	icon
}: {
	window: PreviewWindow;
	app: string;
	icon?: string | null;
}) {
	const [blank, setBlank] = useState("");
	const usable = window.image && window.image !== blank;
	return (
		<span className="window-picture" data-window-picture={window.hwnd}>
			{usable ? (
				<img
					src={window.image}
					alt=""
					draggable={false}
					onLoad={(e) => {
						const canvas = document.createElement("canvas");
						canvas.width = 16;
						canvas.height = 9;
						const paint = canvas.getContext("2d");
						if (!paint) return;
						paint.drawImage(e.currentTarget, 0, 0, 16, 9);
						if (isBlankPicture(paint.getImageData(0, 0, 16, 9).data)) setBlank(window.image);
					}}
				/>
			) : icon ? (
				<img className="window-icon" src={icon} alt="" draggable={false} />
			) : (
				<span className="window-icon">{app[0]}</span>
			)}
		</span>
	);
}

function Title({
	window,
	app,
	onClose
}: {
	window: PreviewWindow;
	app: string;
	onClose: () => void;
}) {
	const { title, more } = windowTitle(window.title, app);
	return (
		<>
			<span className="window-name" dir="auto" title={title}>
				{title}
			</span>
			{window.minimized && <span className="window-note state">Minimised</span>}
			{more > 0 && (
				<span className="window-note" title={`${more} more tabs`}>
					+{more}
				</span>
			)}
			<NotchButton
				className="window-close"
				aria-label={`Close ${title}`}
				onClick={(e) => {
					e.stopPropagation();
					onClose();
				}}
			>
				<X size={12} strokeWidth={2.4} aria-hidden="true" />
			</NotchButton>
		</>
	);
}

/** An app's open windows: pictures while they fit in one row, then titles
 * beside one large picture. The order holds while the card is open. */
export function DockWindows({
	app,
	icon,
	windows,
	over,
	holding,
	cardProps,
	onClose,
	onShow
}: DockWindowsProps) {
	const [chosen, setChosen] = useState<number | null>(null);
	const place = useRef(0);
	const listRef = useRef<HTMLDivElement>(null);
	const pointer = useRef<[number, number] | null>(null);
	// Closing windows down to four keeps the list, so the next one to close
	// stays under the pointer.
	const [list] = useState(windows.length >= LIST_FROM);
	const found = windows.findIndex((window) => window.hwnd === (over ?? chosen));
	const index = found >= 0 ? found : Math.min(place.current, windows.length - 1);
	const current = windows[index];
	useLayoutEffect(() => {
		place.current = index;
		if (list) onShow();
		// Only another window needs another picture.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [current?.hwnd, list]);

	const edges = () => {
		const rows = listRef.current;
		if (!rows) return;
		rows.dataset.more = [
			rows.scrollTop > 1 && "up",
			rows.scrollTop + rows.clientHeight < rows.scrollHeight - 1 && "down"
		]
			.filter(Boolean)
			.join(" ");
	};
	useLayoutEffect(edges);
	const choose = (hwnd: number) => {
		if (hwnd !== current?.hwnd) setChosen(hwnd);
	};
	const underPointer = () => {
		if (!pointer.current) return;
		const row = document.elementFromPoint(...pointer.current)?.closest<HTMLElement>(".window-row");
		if (row && listRef.current?.contains(row)) choose(Number(row.dataset.previewHwnd));
	};
	const hold = (hwnd: number) => holding && over === hwnd && <span className="file-hold" />;

	if (!list)
		return (
			<div className="preview-items window-cards">
				{windows.map((window) => (
					<div
						key={window.hwnd}
						className="window-card"
						data-preview-hwnd={window.hwnd}
						data-file-drop={over === window.hwnd ? "over" : undefined}
						{...cardProps(window.hwnd)}
					>
						<Picture window={window} app={app} icon={icon} />
						<div className="window-title">
							<Title window={window} app={app} onClose={() => onClose(window.hwnd)} />
						</div>
						{hold(window.hwnd)}
					</div>
				))}
			</div>
		);
	if (!current) return null;
	const { title, more } = windowTitle(current.title, app);
	return (
		<div className="preview-items window-list">
			<div
				className="window-large"
				data-preview-hwnd={current.hwnd}
				{...cardProps(current.hwnd)}
				onWheel={(e) => {
					const next = windows[index + Math.sign(e.deltaY)];
					if (!next) return;
					setChosen(next.hwnd);
					listRef.current
						?.querySelector(`[data-preview-hwnd="${next.hwnd}"]`)
						?.scrollIntoView({ block: "nearest" });
				}}
			>
				<Picture key={current.hwnd} window={current} app={app} icon={icon} />
				<div className="window-caption" dir="auto">
					{title}
					{more > 0 && <span className="window-note"> · {more + 1} tabs</span>}
				</div>
			</div>
			<div
				className="window-rows"
				ref={listRef}
				onPointerMove={(e) => {
					pointer.current = [e.clientX, e.clientY];
					underPointer();
				}}
				onPointerLeave={() => {
					pointer.current = null;
				}}
				onScroll={() => {
					edges();
					underPointer();
				}}
			>
				{windows.map((window) => (
					<div
						key={window.hwnd}
						className="window-row"
						data-preview-hwnd={window.hwnd}
						data-current={window.hwnd === current.hwnd || undefined}
						data-file-drop={over === window.hwnd ? "over" : undefined}
						{...cardProps(window.hwnd)}
						onFocus={() => choose(window.hwnd)}
					>
						<Title window={window} app={app} onClose={() => onClose(window.hwnd)} />
						{hold(window.hwnd)}
					</div>
				))}
			</div>
		</div>
	);
}
