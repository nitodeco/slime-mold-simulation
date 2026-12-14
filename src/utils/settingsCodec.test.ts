import { expect, test } from "bun:test";

import { DEFAULT_SLIME_CONFIG } from "../core/slime";
import {
	decodeSimulationSettings,
	encodeSimulationSettings,
} from "./settingsCodec";

test("all supported angles and fractional settings round-trip without loss", () => {
	const settings = {
		speed: 80,
		slimeConfig: structuredClone(DEFAULT_SLIME_CONFIG),
	};
	for (const degrees of Array.from({ length: 181 }, (_, index) => index)) {
		for (const species of settings.slimeConfig.species) {
			species.sensorAngle = (degrees * Math.PI) / 180;
			species.turnAngle = species.sensorAngle;
			species.agentSpeed = 1.234567;
		}
		expect(
			decodeSimulationSettings(encodeSimulationSettings(settings)),
		).toEqual(settings);
	}
});

test("legacy JSON and version two links remain readable", () => {
	const settings = { speed: 80, slimeConfig: DEFAULT_SLIME_CONFIG };
	expect(decodeSimulationSettings(btoa(JSON.stringify(settings)))).toEqual(
		settings,
	);
	expect(decodeSimulationSettings("AgA")?.speed).toBe(5);
});

test("reject truncated and out-of-range settings", () => {
	expect(decodeSimulationSettings("AgE")).toBeNull();
	for (const agentCount of [-1, 0, 21, Infinity]) {
		expect(
			decodeSimulationSettings(
				encodeSimulationSettings({
					speed: 80,
					slimeConfig: { ...DEFAULT_SLIME_CONFIG, agentCount },
				}),
			),
		).toBeNull();
	}
});
