import { expect, test } from "bun:test";
import {
	leadDisplay,
	notchDisplay,
	sharedCell,
	type SharedMessage
} from "../src/hooks/useLeadNotch";
import { endedBefore, startedTimer, toggledTimer } from "../src/timer";

test("the lowest selected display that is connected leads", () => {
	expect(leadDisplay("primary", 2)).toBe(1);
	expect(leadDisplay("both", 2)).toBe(1);
	expect(leadDisplay("2", 2)).toBe(2);
	expect(leadDisplay("3,2", 3)).toBe(2);
	expect(leadDisplay("1,2", 2)).toBe(1);
	// Its display was unplugged, or none is selected: display 1 keeps the Shelf.
	expect(leadDisplay("2", 1)).toBe(1);
	expect(leadDisplay("2,3", 1)).toBe(1);
	expect(leadDisplay("", 2)).toBe(1);
});

test("exactly one Notch window leads, whatever is chosen", () => {
	const labels = ["main", "main-secondary", "main-display-3"];
	for (const setting of ["primary", "both", "2", "3", "2,3", "1,3", "", "9"])
		for (const count of [1, 2, 3]) {
			const leads = labels
				.slice(0, count)
				.filter((label) => notchDisplay(label) === leadDisplay(setting, count));
			expect(leads).toHaveLength(1);
		}
	for (const label of ["dock", "dock-secondary", "main-display-2", "settings"])
		expect(notchDisplay(label)).toBeNull();
});

/** Windows on one wire; messages wait until `deliver`, to cross on the way. */
function wire() {
	const hearing: ((message: SharedMessage<string>) => void)[] = [];
	let waiting: SharedMessage<string>[] = [];
	let sent = 0;
	return {
		join(id: string, start = "start", settled = true) {
			const shown: string[] = [];
			const cell = sharedCell<string>(
				id,
				start,
				(message) => {
					sent++;
					waiting.push(message);
				},
				(value) => shown.push(value),
				() => settled
			);
			hearing.push(cell.hear);
			return { ...cell, shown };
		},
		deliver(order: (list: SharedMessage<string>[]) => SharedMessage<string>[] = (list) => list) {
			for (let round = 0; waiting.length > 0; round++) {
				if (round > 5) throw new Error("The windows keep answering each other.");
				const now = order(waiting);
				waiting = [];
				for (const message of now) for (const hear of hearing) hear(message);
			}
		},
		sent: () => sent
	};
}

test("a change in one window shows in the others and is not echoed", () => {
	const line = wire();
	const [a, b, c] = ["a", "b", "c"].map((id) => line.join(id));
	a.set("one");
	line.deliver();
	expect([a.get(), b.get(), c.get()]).toEqual(["one", "one", "one"]);
	expect(line.sent()).toBe(1);
	b.set("two");
	line.deliver();
	expect([a.get(), b.get(), c.get()]).toEqual(["two", "two", "two"]);
	expect(a.shown).toEqual(["one", "two"]);
	expect(line.sent()).toBe(2);
});

test("two changes at once settle the same way in every window, in any order", () => {
	for (const order of [
		(list: SharedMessage<string>[]) => list,
		(list: SharedMessage<string>[]) => [...list].reverse()
	]) {
		const line = wire();
		const [a, b, c] = ["a", "b", "c"].map((id) => line.join(id));
		a.set("from a");
		b.set("from b");
		line.deliver(order);
		expect([a.get(), b.get(), c.get()]).toEqual(["from b", "from b", "from b"]);
		// Two changes from one window that land the wrong way round.
		a.set("first");
		a.set("second");
		line.deliver(order);
		expect([a.get(), b.get(), c.get()]).toEqual(["second", "second", "second"]);
	}
});

test("a window created later gets the current state, and brings nothing of its own", () => {
	const line = wire();
	const a = line.join("a");
	a.set("now");
	line.deliver();
	const late = line.join("late", "older copy");
	late.ask();
	line.deliver();
	expect(late.get()).toBe("now");
	expect(a.get()).toBe("now");
});

test("what was never changed still reaches a later window that began with less", () => {
	// Files restored at the start, then keeping them was turned off.
	const line = wire();
	const old = line.join("old", "restored");
	const one = line.join("one", "", false);
	const two = line.join("two", "", false);
	one.ask();
	two.ask();
	line.deliver((list) => [...list].reverse());
	expect([old.get(), one.get(), two.get()]).toEqual(["restored", "restored", "restored"]);
	one.set("more");
	line.deliver();
	expect([old.get(), one.get(), two.get()]).toEqual(["more", "more", "more"]);
});

test("a timer that ended long ago is not announced again by a new window", () => {
	const timer = startedTimer(60_000, 0);
	expect(endedBefore(timer, 59_000)).toBe(false);
	// On its way between two windows as it ends.
	expect(endedBefore(timer, 60_500)).toBe(false);
	expect(endedBefore(timer, 300_000)).toBe(true);
	expect(endedBefore(toggledTimer(timer, 30_000), 300_000)).toBe(false);
	expect(endedBefore(null, 300_000)).toBe(false);
});
