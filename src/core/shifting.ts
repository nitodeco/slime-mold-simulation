import type { LockedSettings } from "../utils/storage";
import type { SlimeConfig } from "./slime";
function lerp(start: number, end: number, factor: number): number {
	return start + (end - start) * factor;
}

export function interpolateConfig(
	locks: LockedSettings,
	current: SlimeConfig,
	target: SlimeConfig,
	factor: number,
): SlimeConfig {
	const [first, second, third] = current.species.map(
		(currentSpecies, index) => {
			const targetSpecies = target.species.at(index) ?? currentSpecies;

			return {
				...currentSpecies,
				sensorAngle: locks.species.at(index)?.sensorAngle
					? currentSpecies.sensorAngle
					: lerp(currentSpecies.sensorAngle, targetSpecies.sensorAngle, factor),
				turnAngle: locks.species.at(index)?.turnAngle
					? currentSpecies.turnAngle
					: lerp(currentSpecies.turnAngle, targetSpecies.turnAngle, factor),
				sensorDist: locks.species.at(index)?.sensorDist
					? currentSpecies.sensorDist
					: lerp(currentSpecies.sensorDist, targetSpecies.sensorDist, factor),
				depositAmount: locks.species.at(index)?.depositAmount
					? currentSpecies.depositAmount
					: lerp(
							currentSpecies.depositAmount,
							targetSpecies.depositAmount,
							factor,
						),
				agentSpeed: locks.species.at(index)?.agentSpeed
					? currentSpecies.agentSpeed
					: lerp(currentSpecies.agentSpeed, targetSpecies.agentSpeed, factor),
			};
		},
	);

	const interpolatedInteractions = current.interactions.map((row, rowIndex) =>
		row.map((value, colIndex) =>
			lerp(
				value,
				target.interactions.at(rowIndex)?.at(colIndex) ?? value,
				factor,
			),
		),
	);

	return {
		...current,
		decayRate: locks.decayRate
			? current.decayRate
			: lerp(current.decayRate, target.decayRate, factor),
		diffuseWeight: locks.diffuseWeight
			? current.diffuseWeight
			: lerp(current.diffuseWeight, target.diffuseWeight, factor),
		species: [first, second, third],
		interactions: locks.interactions
			? current.interactions
			: interpolatedInteractions,
	};
}
