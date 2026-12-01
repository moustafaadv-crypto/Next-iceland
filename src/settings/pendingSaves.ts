const additionalSaves = new Set<Promise<unknown>>();

/** Include transactional feature saves in the existing Settings close barrier. */
export function trackSettingsSave<T>(save: Promise<T>): Promise<T> {
	additionalSaves.add(save);
	void save.then(
		() => additionalSaves.delete(save),
		() => additionalSaves.delete(save)
	);
	return save;
}

/** Include follow-up writes queued by continuations of a completed save. */
export async function waitForPendingSaves(getPending: () => Promise<void>): Promise<void> {
	let pending: Promise<void>;
	do {
		pending = getPending();
		await Promise.all([pending, ...additionalSaves]);
	} while (pending !== getPending() || additionalSaves.size > 0);
}
