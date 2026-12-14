import { expect, test } from "bun:test";

import { createEngine } from "./engine";

test("catch-up work is capped and presented once, with no ticks after stop", () => {
	const callbacks: FrameRequestCallback[] = [];
	const events: string[] = [];
	const engine = createEngine(
		() => events.push("tick"),
		() => events.push("render"),
		{
			requestAnimationFrame: (callback) => callbacks.push(callback),
			cancelAnimationFrame: () => callbacks.pop(),
		},
	);
	engine.setSpeed(10);
	engine.start();
	engine.start();
	expect(callbacks).toHaveLength(1);
	callbacks.shift()?.(performance.now() + 1_000);
	expect(events).toEqual(["tick", "tick", "tick", "tick", "render"]);
	engine.stop();
	expect(callbacks).toHaveLength(0);
	expect(engine.getFps()).toBe(0);
});
