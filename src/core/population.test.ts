import { expect, test } from "bun:test";

import { balancePopulation } from "./population";
import { DEFAULT_SLIME_CONFIG } from "./slime";

test("every slider controls its share including zero and all agents", () => {
	for (const index of [0, 1, 2]) {
		for (const percentage of [0, 12.34, 50, 100]) {
			const { species } = balancePopulation(DEFAULT_SLIME_CONFIG, [], {
				index,
				percentage,
			});
			expect(species.at(index)?.agentCount).toBe(percentage);
			expect(
				species.reduce<number>((sum, entry) => sum + entry.agentCount, 0),
			).toBeCloseTo(100, 8);
		}
	}
});

test("locked shares survive redistribution and cap edits", () => {
	const { species } = balancePopulation(
		DEFAULT_SLIME_CONFIG,
		[true, false, false],
		{ index: 2, percentage: 100 },
	);
	expect(species.map((entry) => entry.agentCount)).toEqual([33.33, 0, 66.67]);
});

test("zero-weight species share the remainder when a monopoly ends", () => {
	const monopoly = balancePopulation(DEFAULT_SLIME_CONFIG, [], {
		index: 2,
		percentage: 100,
	});
	expect(
		balancePopulation(monopoly, [], { index: 2, percentage: 0 }).species.map(
			(entry) => entry.agentCount,
		),
	).toEqual([50, 50, 0]);
});
