import type { SpawnPattern } from "../core/slime";
import {
	type SimulationSettings,
	isValidSimulationSettings,
	migrateSlimeConfig,
	VALID_SPAWN_PATTERNS,
	isValidSpawnPattern,
} from "./settings";
export type { SimulationSettings } from "./settings";
export interface SpeciesLockedSettings {
	sensorAngle: boolean;
	turnAngle: boolean;
	sensorDist: boolean;
	agentSpeed: boolean;
	depositAmount: boolean;
	colorPreset: boolean;
	agentCount: boolean;
}

export interface LockedSettings {
	decayRate: boolean;
	diffuseWeight: boolean;
	agentCount: boolean;
	enabledSpawnPatterns: SpawnPattern[];
	interactions: boolean;
	species: [
		SpeciesLockedSettings,
		SpeciesLockedSettings,
		SpeciesLockedSettings,
	];
}

export const DEFAULT_SPECIES_LOCKED_SETTINGS: SpeciesLockedSettings = {
	sensorAngle: false,
	turnAngle: false,
	sensorDist: false,
	agentSpeed: false,
	depositAmount: false,
	colorPreset: false,
	agentCount: false,
};

export const DEFAULT_LOCKED_SETTINGS: LockedSettings = {
	decayRate: false,
	diffuseWeight: false,
	agentCount: false,
	enabledSpawnPatterns: ["center", "circle", "multiCircle", "spiral"],
	interactions: false,
	species: [
		{ ...DEFAULT_SPECIES_LOCKED_SETTINGS },
		{ ...DEFAULT_SPECIES_LOCKED_SETTINGS },
		{ ...DEFAULT_SPECIES_LOCKED_SETTINGS },
	],
};

export const SIMULATION_SETTINGS_KEY = "simulation-settings";
export const LOCKED_SETTINGS_KEY = "locked-settings";

export function loadSimulationSettings(): SimulationSettings | null {
	try {
		const stored = localStorage.getItem(SIMULATION_SETTINGS_KEY);
		if (stored === null) {
			return null;
		}

		const parsed = JSON.parse(stored);
		if (parsed?.slimeConfig) {
			migrateSlimeConfig(parsed.slimeConfig);
		}
		return isValidSimulationSettings(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

export function saveSimulationSettings(settings: SimulationSettings): void {
	try {
		localStorage.setItem(SIMULATION_SETTINGS_KEY, JSON.stringify(settings));
	} catch {}
}

function isValidSpeciesLockedSettings(
	value: unknown,
): value is SpeciesLockedSettings {
	if (typeof value !== "object" || value === null) {
		return false;
	}

	const settings = value as Record<string, unknown>;

	return (
		typeof settings.sensorAngle === "boolean" &&
		typeof settings.turnAngle === "boolean" &&
		typeof settings.sensorDist === "boolean" &&
		typeof settings.agentSpeed === "boolean" &&
		typeof settings.depositAmount === "boolean" &&
		typeof settings.colorPreset === "boolean" &&
		typeof settings.agentCount === "boolean"
	);
}

function isValidLockedSettings(value: unknown): value is LockedSettings {
	if (typeof value !== "object" || value === null) {
		return false;
	}

	const settings = value as Record<string, unknown>;

	if (
		typeof settings.decayRate !== "boolean" ||
		typeof settings.diffuseWeight !== "boolean" ||
		typeof settings.agentCount !== "boolean" ||
		typeof settings.interactions !== "boolean"
	) {
		return false;
	}

	if (!Array.isArray(settings.enabledSpawnPatterns)) {
		return false;
	}

	for (const pattern of settings.enabledSpawnPatterns) {
		if (!isValidSpawnPattern(pattern)) {
			return false;
		}
	}

	if (!Array.isArray(settings.species) || settings.species.length !== 3) {
		return false;
	}

	return (
		isValidSpeciesLockedSettings(settings.species[0]) &&
		isValidSpeciesLockedSettings(settings.species[1]) &&
		isValidSpeciesLockedSettings(settings.species[2])
	);
}

function migrateLockedSettings(settings: Record<string, unknown>): void {
	if ("spawnPattern" in settings && !("enabledSpawnPatterns" in settings)) {
		const oldLocked = settings.spawnPattern;

		if (typeof oldLocked === "boolean") {
			if (oldLocked) {
				settings.enabledSpawnPatterns = [];
			} else {
				const patternsWithoutRandom = VALID_SPAWN_PATTERNS.filter(
					(pattern) => pattern !== "random",
				);
				settings.enabledSpawnPatterns = patternsWithoutRandom;
			}

			delete settings.spawnPattern;
		}
	}
}

export function loadLockedSettings(): LockedSettings | null {
	try {
		const stored = localStorage.getItem(LOCKED_SETTINGS_KEY);

		if (stored === null) {
			return null;
		}

		const parsed = JSON.parse(stored);
		migrateLockedSettings(parsed);

		return isValidLockedSettings(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

export function saveLockedSettings(settings: LockedSettings): void {
	try {
		localStorage.setItem(LOCKED_SETTINGS_KEY, JSON.stringify(settings));
	} catch {}
}

export interface Favorite {
	id: string;
	name: string;
	settings: SimulationSettings;
	createdAt: number;
}

export const FAVORITES_KEY = "simulation-favorites";

function isValidFavorite(value: unknown): value is Favorite {
	if (typeof value !== "object" || value === null) {
		return false;
	}

	const favorite = value as Record<string, unknown>;

	return (
		typeof favorite.id === "string" &&
		typeof favorite.name === "string" &&
		isValidSimulationSettings(favorite.settings) &&
		typeof favorite.createdAt === "number"
	);
}

export function loadFavorites(): Favorite[] {
	try {
		const stored = localStorage.getItem(FAVORITES_KEY);
		if (stored === null) {
			return [];
		}

		const parsed = JSON.parse(stored);
		if (!Array.isArray(parsed)) {
			return [];
		}

		const favorites: Favorite[] = [];
		for (const item of parsed) {
			if (item?.settings?.slimeConfig) {
				migrateSlimeConfig(item.settings.slimeConfig);
			}
			if (isValidFavorite(item)) {
				favorites.push(item);
			}
		}

		return favorites.sort((a, b) => b.createdAt - a.createdAt);
	} catch {
		return [];
	}
}

export function saveFavorites(favorites: Favorite[]): void {
	try {
		localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
	} catch {}
}

export function addFavorite(
	name: string,
	settings: SimulationSettings,
): Favorite[] {
	const favorites = loadFavorites();
	const newFavorite: Favorite = {
		id: crypto.randomUUID(),
		name,
		settings,
		createdAt: Date.now(),
	};
	const updated = [newFavorite, ...favorites];
	saveFavorites(updated);
	return updated;
}

export function removeFavorite(id: string): Favorite[] {
	const favorites = loadFavorites();
	const updated = favorites.filter((f) => f.id !== id);
	saveFavorites(updated);
	return updated;
}

export function renameFavorite(id: string, newName: string): Favorite[] {
	const favorites = loadFavorites();
	const maybeFavorite = favorites.find((favorite) => favorite.id === id);

	if (maybeFavorite) {
		maybeFavorite.name = newName;
		saveFavorites(favorites);
	}

	return favorites;
}
