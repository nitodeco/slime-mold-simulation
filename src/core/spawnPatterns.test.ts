import { expect, test } from "bun:test";

import { VALID_SPAWN_PATTERNS } from "./slime";
import { generateAgentPositions } from "./spawnPatterns";

test("spawn patterns stay inside small and non-square grids", () => {
	for (const pattern of VALID_SPAWN_PATTERNS) {
		for (const [width, height] of [
			[16, 16],
			[177, 91],
			[39, 71],
		]) {
			const { xPositions, yPositions } = generateAgentPositions(
				pattern,
				1_024,
				width,
				height,
			);
			expect(
				xPositions.every((position) => position >= 0 && position < width),
			).toBe(true);
			expect(
				yPositions.every((position) => position >= 0 && position < height),
			).toBe(true);
		}
	}
});
