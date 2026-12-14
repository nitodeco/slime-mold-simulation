import { expect, test } from "bun:test";

import { DEFAULT_SLIME_CONFIG } from "../slime";
import { FRAME_SEED_OFFSET_IN_BYTES, packConfig } from "./buffers";

test("full uploads and incremental seeds use the same WGSL layout", () => {
	const values = new Float32Array(64);
	const view = new DataView(values.buffer);
	packConfig(values, DEFAULT_SLIME_CONFIG, 177, 91, 37, 2_000);
	expect(view.getUint32(0, true)).toBe(177);
	expect(view.getUint32(4, true)).toBe(91);
	expect(view.getUint32(16, true)).toBe(2_000);
	expect(view.getFloat32(20, true)).toBe(37);
	expect(FRAME_SEED_OFFSET_IN_BYTES).toBe(20);
	expect(view.getFloat32(28, true)).toBe(0);
	expect(view.getFloat32(32, true)).toBeCloseTo(Math.PI / 4);
	expect(view.getFloat32(112, true)).toBe(50);
	expect(view.getFloat32(128, true)).toBe(1);
	expect(view.getFloat32(144, true)).toBeCloseTo(-0.1);
	expect(view.getFloat32(168, true)).toBe(1);
});
