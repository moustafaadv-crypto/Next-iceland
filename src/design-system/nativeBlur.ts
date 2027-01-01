import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";

/** Windows blurs what is behind this window, tinted dark or light with the
    theme. `:root.native-blur` is set only while Windows really does it. */
export function useNativeBlur() {
	useEffect(() => {
		const root = document.documentElement;
		let last: boolean | undefined;
		const sync = () => {
			const dark = !root.classList.contains("light-mode");
			if (dark === last) return;
			last = dark;
			invoke<boolean>("native_blur", { dark })
				.then((on) => root.classList.toggle("native-blur", on === true))
				.catch(() => {});
		};
		sync();
		const themes = new MutationObserver(sync);
		themes.observe(root, { attributes: true, attributeFilter: ["class"] });
		return () => themes.disconnect();
	}, []);
}
