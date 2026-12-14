import type {
	ColorPresetName,
	SlimeConfig,
	SpawnPattern,
	SpeciesConfig,
} from "../core/slime";

export interface SimulationSettings {
	speed: number;
	slimeConfig: SlimeConfig;
}

export const VALID_COLOR_PRESET_NAMES: readonly ColorPresetName[] = [
	"neon",
	"ocean",
	"ember",
	"toxic",
	"void",
	"sunset",
	"forest",
	"arctic",
	"lava",
	"plasma",
	"aurora",
	"fire",
] as const;

export const VALID_SPAWN_PATTERNS: readonly SpawnPattern[] = [
	"random",
	"center",
	"circle",
	"multiCircle",
	"spiral",
] as const;

function isValidColorPresetName(value: unknown): value is ColorPresetName {
	return (
		typeof value === "string" &&
		VALID_COLOR_PRESET_NAMES.includes(value as ColorPresetName)
	);
}

export function isValidSpawnPattern(value: unknown): value is SpawnPattern {
	return (
		typeof value === "string" &&
		VALID_SPAWN_PATTERNS.includes(value as SpawnPattern)
	);
}

function isInRange(
	value: unknown,
	minimum: number,
	maximum: number,
): value is number {
	return (
		typeof value === "number" &&
		Number.isFinite(value) &&
		value >= minimum &&
		value <= maximum
	);
}

function isValidSpeciesConfig(value: unknown): value is SpeciesConfig {
	if (typeof value !== "object" || value === null) {
		return false;
	}

	const config = value as Record<string, unknown>;

	return (
		isInRange(config.sensorAngle, 0, Math.PI) &&
		isInRange(config.turnAngle, 0, Math.PI) &&
		isInRange(config.sensorDist, 1, 64) &&
		isInRange(config.agentSpeed, 0.1, 5) &&
		isInRange(config.depositAmount, 1, 255) &&
		isValidColorPresetName(config.colorPreset) &&
		isInRange(config.agentCount, 0, 100)
	);
}

function isValidSlimeConfig(value: unknown): value is SlimeConfig {
	if (typeof value !== "object" || value === null) {
		return false;
	}

	const config = value as Record<string, unknown>;

	if (
		!isInRange(config.decayRate, 0.1, 20) ||
		!isInRange(config.diffuseWeight, 0, 1) ||
		!isInRange(config.agentCount, 0.5, 20)
	) {
		return false;
	}

	if (!Array.isArray(config.enabledSpawnPatterns)) {
		return false;
	}

	if (config.enabledSpawnPatterns.length === 0) {
		return false;
	}

	for (const pattern of config.enabledSpawnPatterns) {
		if (!isValidSpawnPattern(pattern)) {
			return false;
		}
	}

	if (!Array.isArray(config.species) || config.species.length !== 3) {
		return false;
	}

	if (
		!isValidSpeciesConfig(config.species[0]) ||
		!isValidSpeciesConfig(config.species[1]) ||
		!isValidSpeciesConfig(config.species[2])
	) {
		return false;
	}

	if (!Array.isArray(config.interactions) || config.interactions.length !== 3) {
		return false;
	}

	for (const interaction of config.interactions) {
		if (
			!Array.isArray(interaction) ||
			interaction.length !== 3 ||
			!interaction.every((value) => isInRange(value, -1, 1))
		) {
			return false;
		}
	}

	return true;
}

export function isValidSimulationSettings(
	value: unknown,
): value is SimulationSettings {
	if (typeof value !== "object" || value === null) {
		return false;
	}

	const settings = value as Record<string, unknown>;

	return (
		isInRange(settings.speed, 0, 100) &&
		isValidSlimeConfig(settings.slimeConfig)
	);
}

export function migrateSlimeConfig(config: Record<string, unknown>): void {
	if ("spawnPattern" in config && !("enabledSpawnPatterns" in config)) {
		const oldPattern = config.spawnPattern;
		if (isValidSpawnPattern(oldPattern)) {
			const patternsWithoutRandom = VALID_SPAWN_PATTERNS.filter(
				(pattern) => pattern !== "random",
			);
			config.enabledSpawnPatterns =
				oldPattern === "random"
					? patternsWithoutRandom
					: [oldPattern as SpawnPattern];
			delete config.spawnPattern;
		}
	}
}
