const scene = new URLSearchParams(location.search).get("scene");
setTimeout(() => {
	const b = (t) =>
		[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click();
	const select = (selector, value) => {
		const el = document.querySelector(selector);
		Object.getOwnPropertyDescriptor(
			el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype,
			"value"
		).set.call(el, value);
		el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
	};
	if (scene === "search") select('[aria-label="Search"]', "فيجما");
	if (scene === "clipboard") b("Clipboard");
	if (scene === "editor") b("Workspace");
	if (scene === "workspace") b("Workspaces");
	if (scene === "launch") b("Launch Workspace");
	if (scene === "context") document.querySelector('[aria-label="Actions for Figma"]')?.click();
	if (scene === "error" || scene === "empty") select('[aria-label="Review state"]', scene);
}, 400);
