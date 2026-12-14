import type { SlimeConfig, SpawnPattern } from "../slime";
import { getColorPresetFloats } from "../slime";
import {
	FRAME_SEED_OFFSET_IN_BYTES,
	allocateAgentBuffers,
	type AgentBuffers,
	type ConfigUniform,
	clearGridBuffers,
	createAgentBuffers,
	createConfigUniform,
	createGridBuffers,
	createRenderUniform,
	type GridBuffers,
	updateConfigUniform,
	updateRenderUniform,
} from "./buffers";
import type { WebGPUContext } from "./context";
import {
	type ComputePipelines,
	createComputePipelines,
	createRenderPipeline,
	type RenderPipeline,
} from "./pipelines";

export interface GPUSimulation {
	tick(): void;
	render(): void;
	setConfig(config: SlimeConfig): void;
	clear(): void;
	reinitAgents(count: number, spawnPattern?: SpawnPattern): void;
	resize(width: number, height: number, agentCount: number): void;
	getGridDimensions(): { width: number; height: number };
	destroy(): void;
	configureCanvas(canvas: HTMLCanvasElement): boolean;
	exportScreenshot(width: number, height: number): Promise<Uint8Array>;
}

interface CachedBindGroups {
	diffuseAToB: GPUBindGroup;
	diffuseBToA: GPUBindGroup;
	agentMoveDepositAToB: GPUBindGroup;
	agentMoveDepositBToA: GPUBindGroup;
	renderA: GPUBindGroup;
	renderB: GPUBindGroup;
}

interface GPUSimulationState {
	context: WebGPUContext;
	gridBuffers: GridBuffers;
	agentBuffers: AgentBuffers;
	configUniform: ConfigUniform;
	renderUniform: ConfigUniform;
	computePipelines: ComputePipelines;
	renderPipeline: RenderPipeline;
	exportPipeline: RenderPipeline;
	cachedBindGroups: CachedBindGroups;
	canvasContext: GPUCanvasContext | null;
	width: number;
	height: number;
	frameIndex: number;
	currentSourceIsA: boolean;
	currentConfig: SlimeConfig;
	configDirty: boolean;
	renderDirty: boolean;
}
const frameSeedArray = new Float32Array(1);

function updateRenderColors(state: GPUSimulationState): void {
	if (!state.renderDirty) {
		return;
	}
	updateRenderUniform(
		state.context.device,
		state.renderUniform,
		state.width,
		state.height,
		state.currentConfig.species.map((species) =>
			getColorPresetFloats(species.colorPreset),
		),
	);
	state.renderDirty = false;
}

function createCachedBindGroups(
	device: GPUDevice,
	gridBuffers: GridBuffers,
	agentBuffers: AgentBuffers,
	configUniform: ConfigUniform,
	renderUniform: ConfigUniform,
	computePipelines: ComputePipelines,
	renderPipeline: RenderPipeline,
): CachedBindGroups {
	const diffuseAToB = device.createBindGroup({
		layout: computePipelines.diffuseDecay.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: gridBuffers.bufferA } },
			{ binding: 1, resource: { buffer: gridBuffers.bufferB } },
			{ binding: 2, resource: { buffer: configUniform.buffer } },
		],
	});

	const diffuseBToA = device.createBindGroup({
		layout: computePipelines.diffuseDecay.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: gridBuffers.bufferB } },
			{ binding: 1, resource: { buffer: gridBuffers.bufferA } },
			{ binding: 2, resource: { buffer: configUniform.buffer } },
		],
	});

	const agentMoveDepositAToB = device.createBindGroup({
		layout: computePipelines.agentMoveDeposit.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: gridBuffers.bufferA } },
			{ binding: 1, resource: { buffer: agentBuffers.positionsX } },
			{ binding: 2, resource: { buffer: agentBuffers.positionsY } },
			{ binding: 3, resource: { buffer: agentBuffers.angles } },
			{ binding: 4, resource: { buffer: agentBuffers.species } },
			{ binding: 5, resource: { buffer: gridBuffers.bufferB } },
			{ binding: 6, resource: { buffer: configUniform.buffer } },
		],
	});

	const agentMoveDepositBToA = device.createBindGroup({
		layout: computePipelines.agentMoveDeposit.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: gridBuffers.bufferB } },
			{ binding: 1, resource: { buffer: agentBuffers.positionsX } },
			{ binding: 2, resource: { buffer: agentBuffers.positionsY } },
			{ binding: 3, resource: { buffer: agentBuffers.angles } },
			{ binding: 4, resource: { buffer: agentBuffers.species } },
			{ binding: 5, resource: { buffer: gridBuffers.bufferA } },
			{ binding: 6, resource: { buffer: configUniform.buffer } },
		],
	});

	const renderA = device.createBindGroup({
		layout: renderPipeline.pipeline.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: gridBuffers.bufferA } },
			{ binding: 1, resource: { buffer: renderUniform.buffer } },
		],
	});

	const renderB = device.createBindGroup({
		layout: renderPipeline.pipeline.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: gridBuffers.bufferB } },
			{ binding: 1, resource: { buffer: renderUniform.buffer } },
		],
	});

	return {
		diffuseAToB,
		diffuseBToA,
		agentMoveDepositAToB,
		agentMoveDepositBToA,
		renderA,
		renderB,
	};
}

export function createGPUSimulation(
	gpuContext: WebGPUContext,
	width: number,
	height: number,
	initialAgentCount: number,
	initialConfig: SlimeConfig,
): GPUSimulation {
	const { device } = gpuContext;

	const gridBuffers = createGridBuffers(device, width, height);
	const agentBuffers = createAgentBuffers(
		device,
		initialAgentCount,
		width,
		height,
		initialConfig,
	);
	const configUniform = createConfigUniform(device);
	const renderUniform = createRenderUniform(device);
	const computePipelines = createComputePipelines(device);
	const renderPipeline = createRenderPipeline(device);
	const exportPipeline = createRenderPipeline(device, "rgba8unorm");

	const cachedBindGroups = createCachedBindGroups(
		device,
		gridBuffers,
		agentBuffers,
		configUniform,
		renderUniform,
		computePipelines,
		renderPipeline,
	);

	const state: GPUSimulationState = {
		context: gpuContext,
		gridBuffers,
		agentBuffers,
		configUniform,
		renderUniform,
		computePipelines,
		renderPipeline,
		exportPipeline,
		cachedBindGroups,
		canvasContext: null,
		width,
		height,
		frameIndex: 0,
		currentSourceIsA: true,
		currentConfig: initialConfig,
		configDirty: true,
		renderDirty: true,
	};

	return {
		tick: () => tick(state),
		render: () => render(state),
		setConfig: (config: SlimeConfig) => setConfig(state, config),
		clear: () => clear(state),
		reinitAgents: (count: number, spawnPattern?: SpawnPattern) =>
			reinitAgents(state, count, spawnPattern),
		resize: (width: number, height: number, agentCount: number) =>
			resize(state, width, height, agentCount),
		getGridDimensions: () => ({ width: state.width, height: state.height }),
		destroy: () => destroy(state),
		configureCanvas: (canvas: HTMLCanvasElement) =>
			configureCanvas(state, canvas),
		exportScreenshot: (width: number, height: number) =>
			exportScreenshot(state, width, height),
	};
}

function tick(state: GPUSimulationState): void {
	const { device } = state.context;

	if (state.configDirty) {
		updateConfigUniform(
			device,
			state.configUniform,
			state.currentConfig,
			state.width,
			state.height,
			state.frameIndex,
			state.agentBuffers.count,
		);
		state.configDirty = false;
	} else {
		frameSeedArray[0] = state.frameIndex;
		device.queue.writeBuffer(
			state.configUniform.buffer,
			FRAME_SEED_OFFSET_IN_BYTES,
			frameSeedArray,
		);
	}

	const commandEncoder = device.createCommandEncoder();

	const diffuseBindGroup = state.currentSourceIsA
		? state.cachedBindGroups.diffuseAToB
		: state.cachedBindGroups.diffuseBToA;

	const diffusePass = commandEncoder.beginComputePass();
	diffusePass.setPipeline(state.computePipelines.diffuseDecay);
	diffusePass.setBindGroup(0, diffuseBindGroup);
	diffusePass.dispatchWorkgroups(
		Math.ceil(state.width / 16),
		Math.ceil(state.height / 16),
	);
	diffusePass.end();

	const agentMoveDepositBindGroup = state.currentSourceIsA
		? state.cachedBindGroups.agentMoveDepositAToB
		: state.cachedBindGroups.agentMoveDepositBToA;

	const agentMoveDepositPass = commandEncoder.beginComputePass();
	agentMoveDepositPass.setPipeline(state.computePipelines.agentMoveDeposit);
	agentMoveDepositPass.setBindGroup(0, agentMoveDepositBindGroup);
	agentMoveDepositPass.dispatchWorkgroups(
		Math.ceil(state.agentBuffers.count / 256),
	);
	agentMoveDepositPass.end();

	device.queue.submit([commandEncoder.finish()]);

	state.currentSourceIsA = !state.currentSourceIsA;
	state.frameIndex++;
}

function render(state: GPUSimulationState): void {
	const { device } = state.context;

	updateRenderColors(state);

	const commandEncoder = device.createCommandEncoder();

	if (state.canvasContext) {
		const renderBindGroup = state.currentSourceIsA
			? state.cachedBindGroups.renderA
			: state.cachedBindGroups.renderB;

		const textureView = state.canvasContext.getCurrentTexture().createView();

		const renderPass = commandEncoder.beginRenderPass({
			colorAttachments: [
				{
					view: textureView,
					clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 1.0 },
					loadOp: "clear",
					storeOp: "store",
				},
			],
		});

		renderPass.setPipeline(state.renderPipeline.pipeline);
		renderPass.setBindGroup(0, renderBindGroup);
		renderPass.draw(3);
		renderPass.end();
	}

	device.queue.submit([commandEncoder.finish()]);
}

function setConfig(state: GPUSimulationState, config: SlimeConfig): void {
	state.renderDirty ||= config.species.some(
		(species, index) =>
			species.colorPreset !==
			state.currentConfig.species.at(index)?.colorPreset,
	);
	state.currentConfig = config;
	state.configDirty = true;
}

function clear(state: GPUSimulationState): void {
	const { device } = state.context;
	clearGridBuffers(device, state.gridBuffers);
	state.currentSourceIsA = true;
}

function reinitAgents(
	state: GPUSimulationState,
	count: number,
	spawnPattern?: SpawnPattern,
): void {
	const { device } = state.context;

	state.agentBuffers.positionsX.destroy();
	state.agentBuffers.positionsY.destroy();
	state.agentBuffers.angles.destroy();
	state.agentBuffers.species.destroy();

	// Reinit with current config to preserve species distribution
	state.agentBuffers = createAgentBuffers(
		device,
		count,
		state.width,
		state.height,
		state.currentConfig,
		spawnPattern,
	);

	state.cachedBindGroups = createCachedBindGroups(
		device,
		state.gridBuffers,
		state.agentBuffers,
		state.configUniform,
		state.renderUniform,
		state.computePipelines,
		state.renderPipeline,
	);

	state.configDirty = true;
}

function resize(
	state: GPUSimulationState,
	newWidth: number,
	newHeight: number,
	agentCount: number,
): void {
	const { device } = state.context;

	if (
		state.width === newWidth &&
		state.height === newHeight &&
		state.agentBuffers.count === agentCount
	) {
		return;
	}
	const nextGrid = createGridBuffers(device, newWidth, newHeight);
	const nextAgents = allocateAgentBuffers(device, agentCount);
	const dimensions = new Uint32Array([
		state.width,
		state.height,
		newWidth,
		newHeight,
	]);
	const uniform = device.createBuffer({
		size: dimensions.byteLength,
		usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
	});
	device.queue.writeBuffer(uniform, 0, dimensions);
	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass();
	const { resizeGrid, resizeAgents } = state.computePipelines;
	pass.setPipeline(resizeGrid);
	pass.setBindGroup(
		0,
		device.createBindGroup({
			layout: resizeGrid.getBindGroupLayout(0),
			entries: [
				{ binding: 0, resource: { buffer: uniform } },
				{
					binding: 9,
					resource: {
						buffer: state.currentSourceIsA
							? state.gridBuffers.bufferA
							: state.gridBuffers.bufferB,
					},
				},
				{ binding: 10, resource: { buffer: nextGrid.bufferA } },
			],
		}),
	);
	pass.dispatchWorkgroups(Math.ceil(newWidth / 16), Math.ceil(newHeight / 16));
	pass.setPipeline(resizeAgents);
	pass.setBindGroup(
		0,
		device.createBindGroup({
			layout: resizeAgents.getBindGroupLayout(0),
			entries: [
				uniform,
				...[state.agentBuffers, nextAgents].flatMap((agents) => [
					agents.positionsX,
					agents.positionsY,
					agents.angles,
					agents.species,
				]),
			].map((buffer, binding) => ({ binding, resource: { buffer } })),
		}),
	);
	pass.dispatchWorkgroups(Math.ceil(agentCount / 256));
	pass.end();
	device.queue.submit([encoder.finish()]);
	uniform.destroy();
	state.gridBuffers.bufferA.destroy();
	state.gridBuffers.bufferB.destroy();

	state.agentBuffers.positionsX.destroy();
	state.agentBuffers.positionsY.destroy();
	state.agentBuffers.angles.destroy();
	state.agentBuffers.species.destroy();

	state.width = newWidth;
	state.height = newHeight;

	state.gridBuffers = nextGrid;
	state.agentBuffers = nextAgents;

	state.cachedBindGroups = createCachedBindGroups(
		device,
		state.gridBuffers,
		state.agentBuffers,
		state.configUniform,
		state.renderUniform,
		state.computePipelines,
		state.renderPipeline,
	);

	state.renderDirty = true;
	state.currentSourceIsA = true;
	state.configDirty = true;
}

function destroy(state: GPUSimulationState): void {
	state.gridBuffers.bufferA.destroy();
	state.gridBuffers.bufferB.destroy();

	state.agentBuffers.positionsX.destroy();
	state.agentBuffers.positionsY.destroy();
	state.agentBuffers.angles.destroy();
	state.agentBuffers.species.destroy();
	state.canvasContext?.unconfigure();
	state.configUniform.buffer.destroy();
	state.renderUniform.buffer.destroy();
	state.context.device.destroy();
}

function configureCanvas(
	state: GPUSimulationState,
	canvas: HTMLCanvasElement,
): boolean {
	const { device } = state.context;

	const canvasContext = canvas.getContext("webgpu");
	if (!canvasContext) {
		console.warn(
			"Failed to get WebGPU canvas context. WebGPU is required to run this simulation.",
		);
		return false;
	}

	canvasContext.configure({
		device,
		format: state.renderPipeline.format,
		alphaMode: "premultiplied",
	});

	state.canvasContext = canvasContext;
	return true;
}

async function exportScreenshot(
	state: GPUSimulationState,
	targetWidth: number,
	targetHeight: number,
): Promise<Uint8Array> {
	const { device } = state.context;

	const currentColors = state.currentConfig.species.map((s) =>
		getColorPresetFloats(s.colorPreset),
	);

	/*
	 * Specific render pipeline for export,
	 * ensures we get RGBA bytes regardless of the systems preferred canvas format
	 */
	const exportPipeline = state.exportPipeline;

	const exportRenderUniform = createRenderUniform(device);
	updateRenderUniform(
		device,
		exportRenderUniform,
		state.width,
		state.height,
		currentColors,
	);

	const offscreenTexture = device.createTexture({
		size: { width: targetWidth, height: targetHeight },
		format: exportPipeline.format,
		usage:
			GPUTextureUsage.RENDER_ATTACHMENT |
			GPUTextureUsage.COPY_SRC |
			GPUTextureUsage.TEXTURE_BINDING,
		label: "Export Offscreen Texture",
	});

	const bytesPerRow = Math.ceil((targetWidth * 4) / 256) * 256;
	const bufferSize = bytesPerRow * targetHeight;

	const stagingBuffer = device.createBuffer({
		size: bufferSize,
		usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
		label: "Export Staging Buffer",
	});

	try {
		const gridBuffer = state.currentSourceIsA
			? state.gridBuffers.bufferA
			: state.gridBuffers.bufferB;

		const commandEncoder = device.createCommandEncoder();

		const exportBindGroup = device.createBindGroup({
			layout: exportPipeline.pipeline.getBindGroupLayout(0),
			entries: [
				{ binding: 0, resource: { buffer: gridBuffer } },
				{ binding: 1, resource: { buffer: exportRenderUniform.buffer } },
			],
		});

		const textureView = offscreenTexture.createView();

		const renderPass = commandEncoder.beginRenderPass({
			colorAttachments: [
				{
					view: textureView,
					clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 1.0 },
					loadOp: "clear",
					storeOp: "store",
				},
			],
		});

		renderPass.setPipeline(exportPipeline.pipeline);
		renderPass.setBindGroup(0, exportBindGroup);
		renderPass.draw(3);
		renderPass.end();

		commandEncoder.copyTextureToBuffer(
			{ texture: offscreenTexture },
			{ buffer: stagingBuffer, bytesPerRow },
			{ width: targetWidth, height: targetHeight },
		);

		device.queue.submit([commandEncoder.finish()]);

		await stagingBuffer.mapAsync(GPUMapMode.READ);
		const mappedRange = stagingBuffer.getMappedRange();
		const rawData = new Uint8Array(mappedRange);

		const pixelData = new Uint8Array(targetWidth * targetHeight * 4);
		for (let row = 0; row < targetHeight; row++) {
			const srcOffset = row * bytesPerRow;
			const dstOffset = row * targetWidth * 4;
			pixelData.set(
				rawData.subarray(srcOffset, srcOffset + targetWidth * 4),
				dstOffset,
			);
		}

		return pixelData;
	} finally {
		stagingBuffer.unmap();
		stagingBuffer.destroy();
		offscreenTexture.destroy();
		exportRenderUniform.buffer.destroy();
	}
}
