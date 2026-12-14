import type { SlimeConfig, SpawnPattern } from "../slime";
import { generateAgentPositions } from "../spawnPatterns";

export interface GridBuffers {
	bufferA: GPUBuffer;
	bufferB: GPUBuffer;
	width: number;
	height: number;
}

export interface AgentBuffers {
	positionsX: GPUBuffer;
	positionsY: GPUBuffer;
	angles: GPUBuffer;
	species: GPUBuffer;
	count: number;
}

export interface ConfigUniform {
	buffer: GPUBuffer;
	data: Float32Array;
}

export function createGridBuffers(
	device: GPUDevice,
	width: number,
	height: number,
): GridBuffers {
	const size = width * height * 16; // RGBA32Uint

	const bufferA = device.createBuffer({
		size,
		usage:
			GPUBufferUsage.STORAGE |
			GPUBufferUsage.COPY_DST |
			GPUBufferUsage.COPY_SRC,
		label: "Grid Buffer A",
	});

	const bufferB = device.createBuffer({
		size,
		usage:
			GPUBufferUsage.STORAGE |
			GPUBufferUsage.COPY_DST |
			GPUBufferUsage.COPY_SRC,
		label: "Grid Buffer B",
	});

	return { bufferA, bufferB, width, height };
}

export function clearGridBuffers(
	device: GPUDevice,
	gridBuffers: GridBuffers,
): void {
	const encoder = device.createCommandEncoder();
	encoder.clearBuffer(gridBuffers.bufferA);
	encoder.clearBuffer(gridBuffers.bufferB);
	device.queue.submit([encoder.finish()]);
}

export function allocateAgentBuffers(
	device: GPUDevice,
	count: number,
): AgentBuffers {
	const size = count * 4;

	const positionsX = device.createBuffer({
		size,
		usage:
			GPUBufferUsage.STORAGE |
			GPUBufferUsage.COPY_DST |
			GPUBufferUsage.COPY_SRC,
		label: "Agent Positions X",
	});

	const positionsY = device.createBuffer({
		size,
		usage:
			GPUBufferUsage.STORAGE |
			GPUBufferUsage.COPY_DST |
			GPUBufferUsage.COPY_SRC,
		label: "Agent Positions Y",
	});

	const anglesBuffer = device.createBuffer({
		size,
		usage:
			GPUBufferUsage.STORAGE |
			GPUBufferUsage.COPY_DST |
			GPUBufferUsage.COPY_SRC,
		label: "Agent Angles",
	});

	const speciesBuffer = device.createBuffer({
		size,
		usage:
			GPUBufferUsage.STORAGE |
			GPUBufferUsage.COPY_DST |
			GPUBufferUsage.COPY_SRC,
		label: "Agent Species",
	});

	return {
		positionsX,
		positionsY,
		angles: anglesBuffer,
		species: speciesBuffer,
		count,
	};
}

export function createAgentBuffers(
	device: GPUDevice,
	count: number,
	width: number,
	height: number,
	config: SlimeConfig,
	spawnPattern?: SpawnPattern,
): AgentBuffers {
	const {
		positionsX,
		positionsY,
		angles: anglesBuffer,
		species: speciesBuffer,
	} = allocateAgentBuffers(device, count);
	const selectedPattern: SpawnPattern =
		spawnPattern ??
		(() => {
			const enabledPatterns: SpawnPattern[] =
				config.enabledSpawnPatterns.length > 0
					? config.enabledSpawnPatterns
					: ["center", "circle", "multiCircle", "spiral"];
			return enabledPatterns[
				Math.floor(Math.random() * enabledPatterns.length)
			];
		})();
	const { xPositions, yPositions, angles } = generateAgentPositions(
		selectedPattern,
		count,
		width,
		height,
	);

	const species = new Uint32Array(count);
	const [first, second] = config.species;
	const firstEnd = Math.round((count * first.agentCount) / 100);
	const secondEnd = Math.round(
		(count * (first.agentCount + second.agentCount)) / 100,
	);

	for (let i = 0; i < count; i++) {
		if (i < firstEnd) {
			species[i] = 0;
		} else if (i < secondEnd) {
			species[i] = 1;
		} else {
			species[i] = 2;
		}
	}

	device.queue.writeBuffer(positionsX, 0, xPositions);
	device.queue.writeBuffer(positionsY, 0, yPositions);
	device.queue.writeBuffer(anglesBuffer, 0, angles);
	device.queue.writeBuffer(speciesBuffer, 0, species);

	return {
		positionsX,
		positionsY,
		angles: anglesBuffer,
		species: speciesBuffer,
		count,
	};
}

export function createConfigUniform(device: GPUDevice): ConfigUniform {
	// Base config (44 bytes -> 12 floats/uints aligned to 48 bytes)
	// Species configs (3 * 5 floats = 15 floats -> 60 bytes)
	// Interaction matrix (9 floats -> 36 bytes)
	// Total needs to be aligned. Let's use a generous buffer size.
	// 64 floats = 256 bytes
	const data = new Float32Array(64);

	const buffer = device.createBuffer({
		size: data.byteLength,
		usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
		label: "Config Uniform",
	});

	return { buffer, data };
}

export const FRAME_SEED_OFFSET_IN_BYTES = 20;

export function updateConfigUniform(
	device: GPUDevice,
	configUniform: ConfigUniform,
	slimeConfig: SlimeConfig,
	width: number,
	height: number,
	frameSeed: number,
	agentCount: number,
): void {
	packConfig(
		configUniform.data,
		slimeConfig,
		width,
		height,
		frameSeed,
		agentCount,
	);
	device.queue.writeBuffer(configUniform.buffer, 0, configUniform.data);
}

const SPECIES_START_IN_BYTES = 32;
const SPECIES_STRIDE_IN_BYTES = 32;
const MATRIX_START_IN_BYTES = 128;
const MATRIX_STRIDE_IN_BYTES = 16;

export function packConfig(
	values: Float32Array,
	slimeConfig: SlimeConfig,
	width: number,
	height: number,
	frameSeed: number,
	agentCount: number,
) {
	const view = new DataView(
		values.buffer,
		values.byteOffset,
		values.byteLength,
	);
	view.setUint32(0, width, true);
	view.setUint32(4, height, true);
	view.setFloat32(8, slimeConfig.decayRate, true);
	view.setFloat32(12, slimeConfig.diffuseWeight, true);
	view.setUint32(16, agentCount, true);
	view.setFloat32(FRAME_SEED_OFFSET_IN_BYTES, frameSeed, true);

	for (const [index, species] of slimeConfig.species.entries()) {
		const offset = SPECIES_START_IN_BYTES + index * SPECIES_STRIDE_IN_BYTES;
		const fields = [
			species.sensorAngle,
			species.turnAngle,
			species.sensorDist,
			species.agentSpeed,
			species.depositAmount,
		];
		values.set(fields, offset / Float32Array.BYTES_PER_ELEMENT);
	}
	for (const [index, row] of slimeConfig.interactions.entries()) {
		values.set(
			row,
			(MATRIX_START_IN_BYTES + index * MATRIX_STRIDE_IN_BYTES) /
				Float32Array.BYTES_PER_ELEMENT,
		);
	}
}

export function createRenderUniform(device: GPUDevice): ConfigUniform {
	// 3 species * 3 colors (low, mid, high) * 4 floats (rgba padded) = 36 floats
	// + vec2 size + padding = 4 floats
	// Total 40 floats aligned to 160 bytes
	const data = new Float32Array(48); // Generous padding

	const buffer = device.createBuffer({
		size: data.byteLength,
		usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
		label: "Render Uniform",
	});

	return { buffer, data };
}

export function updateRenderUniform(
	device: GPUDevice,
	renderUniform: ConfigUniform,
	width: number,
	height: number,
	speciesColors: Array<{
		low: [number, number, number];
		mid: [number, number, number];
		high: [number, number, number];
	}>,
): void {
	const data = renderUniform.data;
	const dataView = new DataView(data.buffer);

	dataView.setFloat32(0, width, true);
	dataView.setFloat32(4, height, true);
	dataView.setFloat32(8, 0, true);
	dataView.setFloat32(12, 0, true);

	// Starting at offset 16 (float index 4)
	// Each species takes 3 vec4s (48 bytes) -> 3 * 48 = 144 bytes
	// Total size check: 16 + 144 = 160 bytes. Fits in 192 bytes (48 floats).

	for (let i = 0; i < 3; i++) {
		const colors = speciesColors[i];
		const baseIdx = 4 + i * 12; // 3 vec4s per species = 12 floats

		dataView.setFloat32(baseIdx * 4, colors.low[0], true);
		dataView.setFloat32((baseIdx + 1) * 4, colors.low[1], true);
		dataView.setFloat32((baseIdx + 2) * 4, colors.low[2], true);
		dataView.setFloat32((baseIdx + 3) * 4, 0, true);

		dataView.setFloat32((baseIdx + 4) * 4, colors.mid[0], true);
		dataView.setFloat32((baseIdx + 5) * 4, colors.mid[1], true);
		dataView.setFloat32((baseIdx + 6) * 4, colors.mid[2], true);
		dataView.setFloat32((baseIdx + 7) * 4, 0, true);

		dataView.setFloat32((baseIdx + 8) * 4, colors.high[0], true);
		dataView.setFloat32((baseIdx + 9) * 4, colors.high[1], true);
		dataView.setFloat32((baseIdx + 10) * 4, colors.high[2], true);
		dataView.setFloat32((baseIdx + 11) * 4, 0, true);
	}

	device.queue.writeBuffer(renderUniform.buffer, 0, data);
}
