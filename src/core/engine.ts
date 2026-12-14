export interface Engine {
	start: () => void;
	stop: () => void;
	setSpeed: (intervalMs: number) => void;
	isRunning: () => boolean;
	getFps: () => number;
}

export function createEngine(
	tick: () => void,
	render: () => void,
	scheduler: Pick<
		Window,
		"requestAnimationFrame" | "cancelAnimationFrame"
	> = window,
): Engine {
	let running = false;
	let lastTime = 0;
	let accumulator = 0;
	let targetInterval = 100;
	let animationFrameId: number | null = null;
	let fps = 0;
	let frames = 0;
	let lastFpsUpdate = 0;

	const MAX_TICKS_PER_FRAME = 4;

	function loop(currentTime: number) {
		if (!running) {
			return;
		}

		const deltaTime = currentTime - lastTime;
		lastTime = currentTime;
		accumulator += deltaTime;

		frames++;

		if (currentTime - lastFpsUpdate >= 1000) {
			fps = Math.round((frames * 1_000) / (currentTime - lastFpsUpdate));
			frames = 0;
			lastFpsUpdate = currentTime;
		}

		let ticksThisFrame = 0;

		while (
			accumulator >= targetInterval &&
			ticksThisFrame < MAX_TICKS_PER_FRAME
		) {
			tick();
			accumulator -= targetInterval;
			ticksThisFrame++;
		}

		if (ticksThisFrame > 0) {
			render();
		}

		if (accumulator > targetInterval * MAX_TICKS_PER_FRAME) {
			accumulator = 0;
		}

		animationFrameId = scheduler.requestAnimationFrame(loop);
	}

	function start() {
		if (running) {
			return;
		}

		running = true;
		lastTime = performance.now();
		lastFpsUpdate = lastTime;
		frames = 0;
		fps = 0;
		accumulator = 0;
		animationFrameId = scheduler.requestAnimationFrame(loop);
	}

	function stop() {
		if (!running) {
			return;
		}

		running = false;
		fps = 0;
		if (animationFrameId !== null) {
			scheduler.cancelAnimationFrame(animationFrameId);
			animationFrameId = null;
		}
	}

	function setSpeed(intervalMs: number) {
		targetInterval = intervalMs;
	}

	function isRunning() {
		return running;
	}

	function getFps() {
		return fps;
	}

	return { start, stop, setSpeed, isRunning, getFps };
}
