import type {
	ColorPresetName,
	SlimeConfig,
	SpawnPattern,
	SpeciesConfig,
} from "../core/slime";
import {
	type SimulationSettings,
	isValidSimulationSettings,
	migrateSlimeConfig,
	VALID_SPAWN_PATTERNS,
	VALID_COLOR_PRESET_NAMES,
} from "./settings";
const DELTA_VERSION = 2;
const FIXED_BINARY_VERSION = 1;
const FIXED_BINARY_BUFFER_SIZE = 37;
const DEFAULT_SPEED = 5;
const DEFAULT_DECAY_RATE = 2;
const DEFAULT_DIFFUSE_WEIGHT = 0.1;
const DEFAULT_AGENT_COUNT = 5;
const DEFAULT_SPAWN_PATTERNS_BITMASK = 0b11110;
const DEFAULT_SENSOR_ANGLE = Math.round((Math.PI / 4) * 100);
const DEFAULT_TURN_ANGLE = Math.round((Math.PI / 4) * 100);
const DEFAULT_SENSOR_DIST = 9;
const DEFAULT_AGENT_SPEED = 10;
const DEFAULT_DEPOSIT_AMOUNT = 50;
const DEFAULT_SPECIES_AGENT_COUNT = 33;
const DEFAULT_COLOR_PRESETS = [0, 11, 1];
const DEFAULT_INTERACTION_DIAGONAL = 100;
const DEFAULT_INTERACTION_OFF_DIAGONAL = -10;

enum FieldId {
	Speed = 0,
	UseWebGPU = 1,
	DecayRate = 2,
	DiffuseWeight = 3,
	SpawnPatterns = 4,
	AgentCount = 5,

	Species0SensorAngle = 10,
	Species0TurnAngle = 11,
	Species0SensorDist = 12,
	Species0AgentSpeed = 13,
	Species0DepositAmount = 14,
	Species0ColorPreset = 15,
	Species0AgentCount = 16,

	Species1SensorAngle = 20,
	Species1TurnAngle = 21,
	Species1SensorDist = 22,
	Species1AgentSpeed = 23,
	Species1DepositAmount = 24,
	Species1ColorPreset = 25,
	Species1AgentCount = 26,

	Species2SensorAngle = 30,
	Species2TurnAngle = 31,
	Species2SensorDist = 32,
	Species2AgentSpeed = 33,
	Species2DepositAmount = 34,
	Species2ColorPreset = 35,
	Species2AgentCount = 36,

	Interaction00 = 40,
	Interaction01 = 41,
	Interaction02 = 42,
	Interaction10 = 43,
	Interaction11 = 44,
	Interaction12 = 45,
	Interaction20 = 46,
	Interaction21 = 47,
	Interaction22 = 48,
}

const FIELD_SIZES: Record<number, number> = {
	[FieldId.AgentCount]: 2,
};

function getFieldSize(fieldId: number): number {
	return FIELD_SIZES[fieldId] ?? 1;
}

function spawnPatternsToBitmask(patterns: SpawnPattern[]): number {
	let bitmask = 0;

	for (const pattern of patterns) {
		const index = VALID_SPAWN_PATTERNS.indexOf(pattern);

		if (index !== -1) {
			bitmask |= 1 << index;
		}
	}

	return bitmask;
}

function bitmaskToSpawnPatterns(bitmask: number): SpawnPattern[] {
	const patterns: SpawnPattern[] = [];

	for (let index = 0; index < VALID_SPAWN_PATTERNS.length; index++) {
		if (bitmask & (1 << index)) {
			patterns.push(VALID_SPAWN_PATTERNS[index]);
		}
	}

	return patterns;
}

function colorPresetToIndex(preset: ColorPresetName): number {
	return VALID_COLOR_PRESET_NAMES.indexOf(preset);
}

function indexToColorPreset(index: number): ColorPresetName {
	return VALID_COLOR_PRESET_NAMES[index] ?? "neon";
}

function toUrlSafeBase64(base64: string): string {
	return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromUrlSafeBase64(urlSafe: string): string {
	let base64 = urlSafe.replace(/-/g, "+").replace(/_/g, "/");

	while (base64.length % 4 !== 0) {
		base64 += "=";
	}

	return base64;
}

const PRECISE_VERSION = 3;
const HEADER_BYTES = 1;
const SPECIES_FIELDS = 7;
const GLOBAL_FIELDS = 5;
const SPECIES_COUNT = 3;
const MATRIX_START = GLOBAL_FIELDS + SPECIES_COUNT * SPECIES_FIELDS;
const SETTINGS_BYTES =
	HEADER_BYTES +
	(MATRIX_START + SPECIES_COUNT ** 2) * Float64Array.BYTES_PER_ELEMENT;

export function encodeSimulationSettings({
	speed,
	slimeConfig,
}: SimulationSettings): string {
	const fields = [
		speed,
		slimeConfig.decayRate,
		slimeConfig.diffuseWeight,
		slimeConfig.agentCount,
		spawnPatternsToBitmask(slimeConfig.enabledSpawnPatterns),
		...slimeConfig.species.flatMap((species) => [
			species.sensorAngle,
			species.turnAngle,
			species.sensorDist,
			species.agentSpeed,
			species.depositAmount,
			colorPresetToIndex(species.colorPreset),
			species.agentCount,
		]),
		...slimeConfig.interactions.flat(),
	];
	const bytes = new Uint8Array(SETTINGS_BYTES);
	const view = new DataView(bytes.buffer);
	view.setUint8(0, PRECISE_VERSION);
	for (const [index, value] of fields.entries()) {
		view.setFloat64(
			HEADER_BYTES + index * Float64Array.BYTES_PER_ELEMENT,
			value,
			true,
		);
	}
	return toUrlSafeBase64(btoa(String.fromCharCode(...bytes)));
}

function decodePreciseSettings(view: DataView): SimulationSettings | null {
	if (view.byteLength !== SETTINGS_BYTES) {
		return null;
	}
	const fields = Array.from(
		{
			length: (SETTINGS_BYTES - HEADER_BYTES) / Float64Array.BYTES_PER_ELEMENT,
		},
		(_, index) =>
			view.getFloat64(
				HEADER_BYTES + index * Float64Array.BYTES_PER_ELEMENT,
				true,
			),
	);
	if (!fields.every((value) => Number.isFinite(value))) {
		return null;
	}
	const [speed, decayRate, diffuseWeight, agentCount, patterns] = fields;
	const [first, second, third] = Array.from(
		{ length: SPECIES_COUNT },
		(_, index) => {
			const [
				sensorAngle,
				turnAngle,
				sensorDist,
				agentSpeed,
				depositAmount,
				colorIndex,
				population,
			] = fields.slice(GLOBAL_FIELDS + index * SPECIES_FIELDS);
			return {
				sensorAngle,
				turnAngle,
				sensorDist,
				agentSpeed,
				depositAmount,
				colorPreset: indexToColorPreset(colorIndex),
				agentCount: population,
			};
		},
	);
	const interactions = Array.from({ length: SPECIES_COUNT }, (_, row) =>
		fields.slice(
			MATRIX_START + row * SPECIES_COUNT,
			MATRIX_START + (row + 1) * SPECIES_COUNT,
		),
	);
	const settings = {
		speed,
		slimeConfig: {
			decayRate,
			diffuseWeight,
			agentCount,
			enabledSpawnPatterns: bitmaskToSpawnPatterns(patterns),
			species: [first, second, third],
			interactions,
		},
	};
	return isValidSimulationSettings(settings) ? settings : null;
}

export function decodeSimulationSettings(
	encoded: string,
): SimulationSettings | null {
	try {
		const base64 = fromUrlSafeBase64(encoded);
		const binaryString = atob(base64);

		if (binaryString.length < 2) {
			return decodeLegacyJsonSettings(encoded);
		}

		const bytes = new Uint8Array(binaryString.length);

		for (let charIndex = 0; charIndex < binaryString.length; charIndex++) {
			bytes[charIndex] = binaryString.charCodeAt(charIndex);
		}

		const view = new DataView(bytes.buffer);
		const version = view.getUint8(0);

		if (version === PRECISE_VERSION) {
			return decodePreciseSettings(view);
		}
		if (version === DELTA_VERSION) {
			return decodeDeltaSettings(view, bytes.length);
		}

		if (
			version === FIXED_BINARY_VERSION &&
			binaryString.length === FIXED_BINARY_BUFFER_SIZE
		) {
			return decodeFixedBinarySettings(view);
		}

		return decodeLegacyJsonSettings(encoded);
	} catch {
		return decodeLegacyJsonSettings(encoded);
	}
}

function decodeDeltaSettings(
	view: DataView,
	length: number,
): SimulationSettings | null {
	const numFields = view.getUint8(1);

	const settings: SimulationSettings = {
		speed: DEFAULT_SPEED,
		slimeConfig: {
			decayRate: DEFAULT_DECAY_RATE,
			diffuseWeight: DEFAULT_DIFFUSE_WEIGHT,
			enabledSpawnPatterns: bitmaskToSpawnPatterns(
				DEFAULT_SPAWN_PATTERNS_BITMASK,
			),
			agentCount: DEFAULT_AGENT_COUNT,
			species: [
				{
					sensorAngle: DEFAULT_SENSOR_ANGLE / 100,
					turnAngle: DEFAULT_TURN_ANGLE / 100,
					sensorDist: DEFAULT_SENSOR_DIST,
					agentSpeed: DEFAULT_AGENT_SPEED / 10,
					depositAmount: DEFAULT_DEPOSIT_AMOUNT,
					colorPreset: indexToColorPreset(DEFAULT_COLOR_PRESETS[0]),
					agentCount: DEFAULT_SPECIES_AGENT_COUNT,
				},
				{
					sensorAngle: DEFAULT_SENSOR_ANGLE / 100,
					turnAngle: DEFAULT_TURN_ANGLE / 100,
					sensorDist: DEFAULT_SENSOR_DIST,
					agentSpeed: DEFAULT_AGENT_SPEED / 10,
					depositAmount: DEFAULT_DEPOSIT_AMOUNT,
					colorPreset: indexToColorPreset(DEFAULT_COLOR_PRESETS[1]),
					agentCount: DEFAULT_SPECIES_AGENT_COUNT,
				},
				{
					sensorAngle: DEFAULT_SENSOR_ANGLE / 100,
					turnAngle: DEFAULT_TURN_ANGLE / 100,
					sensorDist: DEFAULT_SENSOR_DIST,
					agentSpeed: DEFAULT_AGENT_SPEED / 10,
					depositAmount: DEFAULT_DEPOSIT_AMOUNT,
					colorPreset: indexToColorPreset(DEFAULT_COLOR_PRESETS[2]),
					agentCount: DEFAULT_SPECIES_AGENT_COUNT,
				},
			],
			interactions: [
				[
					DEFAULT_INTERACTION_DIAGONAL / 100,
					DEFAULT_INTERACTION_OFF_DIAGONAL / 100,
					DEFAULT_INTERACTION_OFF_DIAGONAL / 100,
				],
				[
					DEFAULT_INTERACTION_OFF_DIAGONAL / 100,
					DEFAULT_INTERACTION_DIAGONAL / 100,
					DEFAULT_INTERACTION_OFF_DIAGONAL / 100,
				],
				[
					DEFAULT_INTERACTION_OFF_DIAGONAL / 100,
					DEFAULT_INTERACTION_OFF_DIAGONAL / 100,
					DEFAULT_INTERACTION_DIAGONAL / 100,
				],
			],
		},
	};

	let offset = 2;

	for (let fieldIdx = 0; fieldIdx < numFields; fieldIdx++) {
		if (offset >= length) {
			return null;
		}

		const fieldId = view.getUint8(offset);
		offset++;

		const size = getFieldSize(fieldId);

		if (offset + size > length) {
			return null;
		}

		let value: number;

		if (size === 2) {
			value = view.getUint16(offset, true);
			offset += 2;
		} else {
			value = view.getUint8(offset);
			offset++;
		}

		applyFieldValue(settings, fieldId, value);
	}

	return isValidSimulationSettings(settings) ? settings : null;
}

function applyFieldValue(
	settings: SimulationSettings,
	fieldId: number,
	value: number,
): void {
	const config = settings.slimeConfig;

	switch (fieldId) {
		case FieldId.Speed:
			settings.speed = value;
			break;
		case FieldId.UseWebGPU:
			break;
		case FieldId.DecayRate:
			config.decayRate = value / 10;
			break;
		case FieldId.DiffuseWeight:
			config.diffuseWeight = value / 100;
			break;
		case FieldId.SpawnPatterns:
			config.enabledSpawnPatterns = bitmaskToSpawnPatterns(value);
			break;
		case FieldId.AgentCount:
			config.agentCount = value / 100;
			break;
		default:
			applySpeciesOrInteractionField(config, fieldId, value);
	}
}

function applySpeciesOrInteractionField(
	config: SlimeConfig,
	fieldId: number,
	value: number,
): void {
	if (
		fieldId >= FieldId.Species0SensorAngle &&
		fieldId <= FieldId.Species0AgentCount
	) {
		applySpeciesField(
			config.species[0],
			fieldId - FieldId.Species0SensorAngle,
			value,
		);
	} else if (
		fieldId >= FieldId.Species1SensorAngle &&
		fieldId <= FieldId.Species1AgentCount
	) {
		applySpeciesField(
			config.species[1],
			fieldId - FieldId.Species1SensorAngle,
			value,
		);
	} else if (
		fieldId >= FieldId.Species2SensorAngle &&
		fieldId <= FieldId.Species2AgentCount
	) {
		applySpeciesField(
			config.species[2],
			fieldId - FieldId.Species2SensorAngle,
			value,
		);
	} else if (
		fieldId >= FieldId.Interaction00 &&
		fieldId <= FieldId.Interaction22
	) {
		const interactionIdx = fieldId - FieldId.Interaction00;
		const row = Math.floor(interactionIdx / 3);
		const col = interactionIdx % 3;
		const signedValue = value > 127 ? value - 256 : value;
		config.interactions[row][col] = signedValue / 100;
	}
}

function applySpeciesField(
	species: SpeciesConfig,
	fieldOffset: number,
	value: number,
): void {
	switch (fieldOffset) {
		case 0:
			species.sensorAngle = value / 100;
			break;
		case 1:
			species.turnAngle = value / 100;
			break;
		case 2:
			species.sensorDist = value;
			break;
		case 3:
			species.agentSpeed = value / 10;
			break;
		case 4:
			species.depositAmount = value;
			break;
		case 5:
			species.colorPreset = indexToColorPreset(value);
			break;
		case 6:
			species.agentCount = value;
			break;
	}
}

function decodeFixedBinarySettings(view: DataView): SimulationSettings | null {
	const speed = view.getUint8(1);
	const flags = view.getUint8(2);
	const spawnBitmask = flags >> 1;
	const enabledSpawnPatterns = bitmaskToSpawnPatterns(spawnBitmask);

	const agentCount = view.getUint16(3, true) / 100;
	const decayRate = view.getUint8(5) / 10;
	const diffuseWeight = view.getUint8(6) / 100;

	const decodeSpecies = (offset: number): SpeciesConfig => ({
		sensorAngle: view.getUint8(offset) / 100,
		turnAngle: view.getUint8(offset + 1) / 100,
		sensorDist: view.getUint8(offset + 2),
		agentSpeed: view.getUint8(offset + 3) / 10,
		depositAmount: view.getUint8(offset + 4),
		colorPreset: indexToColorPreset(view.getUint8(offset + 5)),
		agentCount: view.getUint8(offset + 6),
	});

	const species0 = decodeSpecies(7);
	const species1 = decodeSpecies(14);
	const species2 = decodeSpecies(21);

	const interactions: number[][] = [[], [], []];
	let interactionOffset = 28;

	for (let row = 0; row < 3; row++) {
		for (let col = 0; col < 3; col++) {
			interactions[row][col] = view.getInt8(interactionOffset) / 100;
			interactionOffset++;
		}
	}

	const settings: SimulationSettings = {
		speed,
		slimeConfig: {
			decayRate,
			diffuseWeight,
			enabledSpawnPatterns,
			agentCount,
			species: [species0, species1, species2],
			interactions,
		},
	};

	return isValidSimulationSettings(settings) ? settings : null;
}

function decodeLegacyJsonSettings(encoded: string): SimulationSettings | null {
	try {
		const parsed = JSON.parse(atob(encoded));

		if (parsed?.slimeConfig) {
			migrateSlimeConfig(parsed.slimeConfig);
		}

		return isValidSimulationSettings(parsed) ? parsed : null;
	} catch {
		return null;
	}
}
