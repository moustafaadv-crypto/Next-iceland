import {
	createContext,
	useContext,
	useLayoutEffect,
	type ComponentProps,
	type HTMLAttributes,
	type RefObject
} from "react";
import { BloomSearchField } from "../design-system/controls";
export type View = "apps" | "clipboard";
export type SearchProps = ComponentProps<typeof BloomSearchField>;
export type Binding = {
	search?: SearchProps;
	surface?: HTMLAttributes<HTMLElement>;
	signature?: string;
};
export type Chrome = {
	view: View;
	active: boolean;
	bindings: Record<View, Binding>;
	input: RefObject<HTMLInputElement | null>;
	update: () => void;
	switchView: (view: View) => Promise<void>;
};
export const ChromeContext = createContext<Chrome | null>(null);
export const useCommandChrome = () => useContext(ChromeContext);
export function CommandSearch(props: SearchProps) {
	const chrome = useCommandChrome();
	useLayoutEffect(() => {
		if (!chrome) return;
		const binding = chrome.bindings[chrome.view];
		binding.search = props;
		if (props.ref && typeof props.ref === "object") props.ref.current = chrome.input.current;
		const signature = JSON.stringify(
			Object.entries(props).filter(
				([, value]) => value == null || ["string", "boolean", "number"].includes(typeof value)
			)
		);
		if (signature !== binding.signature) {
			binding.signature = signature;
			chrome.update();
		}
	});
	return chrome ? null : <BloomSearchField {...props} />;
}
export function CommandSurface({
	ref,
	...props
}: HTMLAttributes<HTMLElement> & { ref?: RefObject<HTMLElement | null> }) {
	const chrome = useCommandChrome();
	if (chrome) chrome.bindings[chrome.view].surface = props;
	return chrome ? <section {...props} ref={ref} /> : <main {...props} ref={ref} />;
}
export function CommandFooter(props: HTMLAttributes<HTMLElement>) {
	return useCommandChrome() ? null : <footer {...props} />;
}
