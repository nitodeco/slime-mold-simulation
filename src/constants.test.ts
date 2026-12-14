import { expect, test } from "bun:test";

import { getGridDimensions } from "./constants";

test("each adaptive step reduces grid work at 1080p and 4K", () => {
	for (const [width, height] of [
		[1_920, 1_080],
		[3_840, 2_160],
	]) {
		const sizes = [1, 0.95, 0.9, 0.85, 0.8, 0.75].map((scale) => {
			const { cols, rows } = getGridDimensions(scale, width, height);
			expect(cols * rows * 16).toBeLessThanOrEqual(64 * 1_024 * 1_024);
			return cols * rows;
		});
		expect(new Set(sizes).size).toBe(sizes.length);
		expect(sizes).toEqual(
			[...sizes].sort((larger, smaller) => smaller - larger),
		);
	}
});

test("both buffer limits and the dimension limit constrain allocation", () => {
	for (const budget of ["maxBufferSize", "maxStorageBufferBindingSize"]) {
		const { cols, rows } = getGridDimensions(1, 3_840, 2_160, {
			maxBufferSize: 2 ** 28,
			maxStorageBufferBindingSize: 2 ** 27,
			maxTextureDimension2D: 2_048,
			[budget]: 2 ** 24,
		});
		expect(cols * rows * 16).toBeLessThanOrEqual(2 ** 24);
		expect(cols).toBeLessThanOrEqual(2_048);
	}
});
