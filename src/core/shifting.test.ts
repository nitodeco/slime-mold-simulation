import { expect, test } from "bun:test";

import { DEFAULT_LOCKED_SETTINGS } from "../utils/storage";
import { interpolateConfig } from "./shifting";
import { DEFAULT_SLIME_CONFIG } from "./slime";

test("tiny changes accumulate and new locks apply before the next target", () => {
	const target = { ...DEFAULT_SLIME_CONFIG, diffuseWeight: 0.11 };
	const shifted = interpolateConfig(
		DEFAULT_LOCKED_SETTINGS,
		DEFAULT_SLIME_CONFIG,
		target,
		0.015,
	);
	expect(shifted.diffuseWeight).toBeCloseTo(0.10015, 8);
	expect(
		interpolateConfig(
			{ ...DEFAULT_LOCKED_SETTINGS, diffuseWeight: true },
			shifted,
			target,
			0.015,
		).diffuseWeight,
	).toBe(shifted.diffuseWeight);
});
