const tick = () => new Promise((r) => setTimeout(r, 80));
const checks = [];
const check = (name, pass) => {
	checks.push({ name, pass: !!pass });
};
const byText = (text) =>
	[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === text);
const click = async (text) => {
	const b = byText(text);
	if (!b) throw Error("Missing button " + text);
	b.click();
	await tick();
};
const set = async (el, value) => {
	const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
	Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
	el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
	await tick();
};
setTimeout(async () => {
	try {
		const option = new URLSearchParams(location.search).get("option");
		check("concept selected", document.querySelector(".option-" + option));
		check(
			"home has global, local, suggestions and recent",
			document.querySelectorAll(".app-group").length === 4
		);
		const input = document.querySelector('[aria-label="Search"]');
		await set(input, "فيجما");
		check(
			"actual Arabic alias search",
			document.querySelectorAll(".app-row").length === 1 &&
				document.querySelector(".app-row").textContent.includes("Figma")
		);
		const editing = new KeyboardEvent("keydown", {
			key: "p",
			ctrlKey: true,
			bubbles: true,
			cancelable: true
		});
		input.dispatchEvent(editing);
		await tick();
		check(
			"Ctrl+P preserved in text editing",
			!editing.defaultPrevented && !document.querySelector("[role=menu]")
		);
		const ime = new KeyboardEvent("keydown", {
			key: "2",
			ctrlKey: true,
			isComposing: true,
			bubbles: true,
			cancelable: true
		});
		input.dispatchEvent(ime);
		check("IME preserved", !ime.defaultPrevented);
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		await tick();
		check(
			"Enter simulates action",
			document.querySelector(".feedback").textContent.includes("simulated launch")
		);
		await set(input, "");
		document.querySelector('[aria-label="Actions for Figma"]').click();
		await tick();
		await click("Pin to Launcher globally");
		check(
			"global/workspace duplicate removed",
			document.querySelectorAll(".app-row").length ===
				new Set([...document.querySelectorAll(".app-main b")].map((n) => n.textContent)).size
		);
		check(
			"Dock pins independent",
			document.querySelector("footer").textContent.includes("2 independent Dock pins")
		);
		const ws = document.querySelector('[aria-label="Active Workspace"]');
		await set(ws, "dev");
		check(
			"Workspace switch updates local pins",
			document.querySelector(".content").textContent.includes("Development pins")
		);
		check(
			"global pin available after switch",
			document.querySelector(".content").textContent.includes("Figma")
		);
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "2", ctrlKey: true, bubbles: true, cancelable: true })
		);
		await tick();
		check("Ctrl+2 opens Clipboard", document.querySelector(".privacy-note"));
		await click("Frequently Used");
		check("frequent samples", document.querySelectorAll(".clip-row").length === 3);
		await click("Workspace collections");
		check(
			"Workspace collection privacy",
			document.querySelectorAll(".clip-row").length === 1 &&
				document.querySelector(".clip-row").textContent.includes("const theme")
		);
		await click("Applications");
		await click("Workspace");
		check(
			"editor opens with all inheritance sections",
			document.querySelectorAll(".inherit-row").length === 10
		);
		const name = document.querySelector('[aria-label="Workspace name"]');
		await set(name, "Review workspace");
		await click("Duplicate");
		check(
			"duplicate Workspace",
			document.querySelector('[aria-label="Workspace name"]').value === "Review workspace copy"
		);
		await click("Restore Global inheritance");
		check(
			"restore inheritance",
			[...document.querySelectorAll(".inherit-row select")].every((s) => s.value === "inherit")
		);
		await click("Delete Workspace");
		check(
			"delete returns to Global",
			document.querySelector('[aria-label="Active Workspace"]').value === ""
		);
		await set(document.querySelector('[aria-label="Active Workspace"]'), "design");
		await click("Launch Workspace");
		check("launch chooser", document.querySelector('[aria-label="Launch Workspace"]'));
		await click("Simulate selected actions");
		check(
			"launch remains simulation",
			document.querySelector(".feedback").textContent.includes("Nothing opened")
		);
		await click("Clear usage history");
		check(
			"history cleared, pins preserved",
			document.querySelector(".content").textContent.includes("Figma") &&
				!document.querySelector(".content").textContent.includes("Recently launched in Bloom")
		);
		await set(document.querySelector('[aria-label="Review state"]'), "error");
		check("error + retry", document.querySelector("[role=alert]"));
		await click("Retry");
		check("retry restores content", document.querySelectorAll(".app-row").length > 0);
		await set(input, "no-such-app");
		check(
			"search empty state",
			document.querySelector(".content").textContent.includes("No matching applications")
		);
		await set(input, "");
	} catch (e) {
		checks.push({ name: String(e), pass: false });
	}
	const p = document.createElement("pre");
	p.hidden = true;
	p.id = "smoke-report";
	p.textContent = JSON.stringify(checks);
	document.body.append(p);
}, 500);
