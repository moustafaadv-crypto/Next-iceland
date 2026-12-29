let context: AudioContext | null = null;

/** Called on the click that starts a timer, so the page may play sound later. */
export function prepareChime(): AudioContext | null {
	try {
		context ??= new AudioContext();
		if (context.state === "suspended") context.resume().catch(() => {});
		return context;
	} catch {
		return null;
	}
}

/** One short, soft rising bell. */
export function playChime() {
	const ctx = prepareChime();
	if (!ctx) return;
	const start = ctx.currentTime + 0.02;
	const master = ctx.createGain();
	master.gain.value = 0.45;
	master.connect(ctx.destination);
	for (const [freq, at] of [
		[880, 0],
		[1108.73, 0.18],
		[1318.51, 0.36]
	]) {
		const osc = ctx.createOscillator();
		const harmonic = ctx.createOscillator();
		const gain = ctx.createGain();
		const harmonicGain = ctx.createGain();
		osc.frequency.value = freq;
		harmonic.frequency.value = freq * 2.01;
		harmonicGain.gain.value = 0.12;
		gain.gain.setValueAtTime(0.0001, start + at);
		gain.gain.exponentialRampToValueAtTime(0.32, start + at + 0.02);
		gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 1.1);
		osc.connect(gain);
		harmonic.connect(harmonicGain);
		harmonicGain.connect(gain);
		gain.connect(master);
		for (const voice of [osc, harmonic]) {
			voice.start(start + at);
			voice.stop(start + at + 1.2);
		}
	}
}
