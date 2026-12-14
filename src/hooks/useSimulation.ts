import {
	createEffect,
	createMemo,
	createSignal,
	onCleanup,
	onMount,
} from "solid-js";

import {
	getGridDimensions,
	MAX_RESOLUTION_SCALE,
	MIN_RESOLUTION_SCALE,
	RESOLUTION_SCALE_STEP,
} from "../constants";
import { createEngine, type Engine } from "../core/engine";
import { balancePopulation } from "../core/population";
import {
	COLOR_PRESET_NAMES,
	DEFAULT_SLIME_CONFIG,
	type SlimeConfig,
	type SpeciesConfig,
} from "../core/slime";
import { initWebGPU } from "../core/webgpu/context";
import {
	createGPUSimulation,
	type GPUSimulation,
} from "../core/webgpu/gpuSimulation";
import {
	clampedGaussianRandom,
	generateRandomPopulationRatios,
} from "../utils/math";
import {
	DEFAULT_LOCKED_SETTINGS,
	decodeSimulationSettings,
	encodeSimulationSettings,
	type LockedSettings,
	loadLockedSettings,
	loadSimulationSettings,
	type SimulationSettings,
	type SpeciesLockedSettings,
	saveLockedSettings,
	saveSimulationSettings,
} from "../utils/storage";

const TARGET_FPS = 55;
const SCALE_UP_FPS_THRESHOLD = 75;
const SCALE_DOWN_CONSECUTIVE_CHECKS = 3;
const SCALE_UP_CONSECUTIVE_CHECKS = 5;

function stopTracks(stream: MediaStream) {
	for (const track of stream.getTracks()) {
		track.stop();
	}
}

const SAVE_DELAY_IN_MS = 300;
const MIN_RECOVERY_INTERVAL_IN_MS = 5_000;

export function useSimulation() {
	function loadSettingsFromQuery(): SimulationSettings | null {
		if (typeof window === "undefined") {
			return null;
		}

		const searchParams = new URLSearchParams(window.location.search);
		const encodedSettings = searchParams.get("config");

		if (!encodedSettings) {
			return null;
		}

		return decodeSimulationSettings(encodedSettings);
	}

	const [running, setRunning] = createSignal(false);

	const querySettings = loadSettingsFromQuery();
	const storedSettings = loadSimulationSettings();
	const initialSettings = querySettings ?? storedSettings;

	const [speed, setSpeed] = createSignal(initialSettings?.speed ?? 80);
	const [slimeConfig, setSlimeConfig] = createSignal<SlimeConfig>(
		initialSettings?.slimeConfig
			? balancePopulation(initialSettings.slimeConfig)
			: balancePopulation(DEFAULT_SLIME_CONFIG),
	);
	const [gpuAvailable, setGpuAvailable] = createSignal(false);
	const [webGPUSupported, setWebGPUSupported] = createSignal<boolean | null>(
		null,
	);
	const [lockedSettings, setLockedSettings] = createSignal<LockedSettings>(
		loadLockedSettings() ?? DEFAULT_LOCKED_SETTINGS,
	);
	const [gpuInitializing, setGpuInitializing] = createSignal(true);
	const [fps, setFps] = createSignal(0);
	const [averageFrameTime, setAverageFrameTime] = createSignal(0);
	const [isExporting, setIsExporting] = createSignal(false);
	const [isRecording, setIsRecording] = createSignal(false);
	const [stepCount, setStepCount] = createSignal(0);
	const [resolutionScale, setResolutionScale] =
		createSignal(MAX_RESOLUTION_SCALE);
	const [shifting, setShifting] = createSignal(false);
	const [shiftTargetConfig, setShiftTargetConfig] =
		createSignal<SlimeConfig | null>(null);

	let isInitialLoad = true;
	let internalStepCount = 0;
	let lowFpsConsecutiveChecks = 0;
	let highFpsConsecutiveChecks = 0;

	let engine: Engine | undefined;
	let gpuSimulation: GPUSimulation | null = null;
	let canvasRef: HTMLCanvasElement | null = null;
	let mediaRecorder: MediaRecorder | null = null;
	const lifecycle = {
		isDisposed: false,
		isStarting: false,
		lastRecoveryInMs: -Infinity,
	};
	const persistence: { timer?: number } = {};
	let lastFrameTime = 0;
	let shiftInterpolationIntervalId: number | null = null;
	let shiftTargetUpdateIntervalId: number | null = null;
	const SHIFT_INTERPOLATION_FACTOR = 0.015;
	const SHIFT_TARGET_UPDATE_INTERVAL = 5000;

	const [viewport, setViewport] = createSignal({
		width: window.innerWidth,
		height: window.innerHeight,
	});
	const [limits, setLimits] = createSignal<GPUSupportedLimits>();
	const gridDimensions = createMemo(() => {
		return getGridDimensions(
			resolutionScale(),
			viewport().width,
			viewport().height,
			limits(),
		);
	});

	const agentCount = createMemo(() => {
		return calculateAgentCount(slimeConfig(), gridDimensions());
	});

	function speedToInterval(speedValue: number): number {
		const interval = 100 - speedValue;

		return interval === 0 ? 1 : interval;
	}

	function calculateAgentCount(
		config: SlimeConfig,
		dimensions?: { cols: number; rows: number },
	): number {
		const dims = dimensions ?? gridDimensions();

		return Math.max(
			1,
			Math.floor(dims.rows * dims.cols * (config.agentCount / 100)),
		);
	}

	function tick() {
		const startTime = performance.now();

		if (!gpuSimulation) {
			return;
		}
		gpuSimulation.tick();

		internalStepCount++;
		const endTime = performance.now();
		lastFrameTime = endTime - startTime;
	}

	function handlePlayPause() {
		if (!engine) {
			return;
		}

		if (running()) {
			engine.stop();
			setRunning(false);
		} else {
			if (gpuAvailable()) {
				engine.start();
			}
			setRunning(gpuAvailable() || gpuInitializing());
		}
	}

	function handleClear() {
		internalStepCount = 0;
		setStepCount(0);

		if (gpuSimulation) {
			gpuSimulation.clear();

			const config = slimeConfig();
			const count = calculateAgentCount(config);

			gpuSimulation.reinitAgents(count);
			gpuSimulation.render();
		}
	}

	function handleSpeedChange(newSpeed: number) {
		setSpeed(newSpeed);
		engine?.setSpeed(speedToInterval(newSpeed));
	}

	function handleSlimeConfigChange(
		key: keyof SlimeConfig,
		value: number | string | object,
		speciesIndex?: number,
		speciesKey?: keyof SpeciesConfig,
		interactionRow?: number,
		interactionCol?: number,
	) {
		const current = slimeConfig();
		let newConfig = { ...current };

		if (
			speciesIndex !== undefined &&
			speciesKey === "agentCount" &&
			typeof value === "number"
		) {
			newConfig = balancePopulation(
				current,
				lockedSettings().species.map((lock) => lock.agentCount),
				{ index: speciesIndex, percentage: value },
			);
		} else if (speciesIndex !== undefined && speciesKey) {
			const species = [...current.species];
			species[speciesIndex] = {
				...species[speciesIndex],
				[speciesKey]: value as number | string,
			};
			newConfig.species = species as [
				SpeciesConfig,
				SpeciesConfig,
				SpeciesConfig,
			];
		} else if (interactionRow !== undefined && interactionCol !== undefined) {
			const interactions = current.interactions.map((row) => [...row]);
			interactions[interactionRow][interactionCol] = value as number;
			newConfig.interactions = interactions;
		} else {
			newConfig = {
				...current,
				[key]: value,
			};
		}

		setSlimeConfig(newConfig);

		const requiresReinit =
			key === "agentCount" ||
			key === "enabledSpawnPatterns" ||
			(speciesIndex !== undefined && speciesKey === "agentCount");

		if (gpuSimulation) {
			gpuSimulation.setConfig(newConfig);

			if (!running() && speciesKey === "colorPreset") {
				gpuSimulation.render();
			}
			if (requiresReinit) {
				internalStepCount = 0;
				setStepCount(0);
				const count = calculateAgentCount(newConfig);

				gpuSimulation.reinitAgents(count);
				gpuSimulation.clear();
				gpuSimulation.render();
			}
		}
	}

	function handleToggleLock(key: keyof Omit<LockedSettings, "species">) {
		const current = lockedSettings();
		const newSettings = {
			...current,
			[key]: !current[key],
		};
		setLockedSettings(newSettings);
		saveLockedSettings(newSettings);
	}

	function handleToggleSpeciesLock(
		speciesIndex: number,
		key: keyof SpeciesLockedSettings,
	) {
		const current = lockedSettings();

		const newSpecies = [...current.species] as [
			SpeciesLockedSettings,
			SpeciesLockedSettings,
			SpeciesLockedSettings,
		];

		newSpecies[speciesIndex] = {
			...newSpecies[speciesIndex],
			[key]: !newSpecies[speciesIndex][key],
		};

		const newSettings = {
			...current,
			species: newSpecies,
		};

		setLockedSettings(newSettings);
		saveLockedSettings(newSettings);
	}

	function roundToTwoDecimals(value: number): number {
		return Math.round(value * 100) / 100;
	}

	function generateRandomTargetConfig(): SlimeConfig {
		const currentConfig = slimeConfig();
		const locks = lockedSettings();

		const randomSpecies = currentConfig.species.map((species, index) => {
			const speciesLocks = locks.species[index];

			return {
				...species,
				sensorAngle: speciesLocks.sensorAngle
					? species.sensorAngle
					: roundToTwoDecimals(
							clampedGaussianRandom(
								(10 * Math.PI) / 180,
								(90 * Math.PI) / 180,
								(45 * Math.PI) / 180,
								(20 * Math.PI) / 180,
							),
						),
				turnAngle: speciesLocks.turnAngle
					? species.turnAngle
					: roundToTwoDecimals(
							clampedGaussianRandom(
								(10 * Math.PI) / 180,
								(90 * Math.PI) / 180,
								(45 * Math.PI) / 180,
								(20 * Math.PI) / 180,
							),
						),
				sensorDist: speciesLocks.sensorDist
					? species.sensorDist
					: roundToTwoDecimals(clampedGaussianRandom(5, 35, 15, 8)),
				depositAmount: speciesLocks.depositAmount
					? species.depositAmount
					: roundToTwoDecimals(clampedGaussianRandom(20, 150, 60, 30)),
				agentSpeed: speciesLocks.agentSpeed
					? species.agentSpeed
					: roundToTwoDecimals(clampedGaussianRandom(0.5, 3, 1.5, 0.5)),
				colorPreset: species.colorPreset,
				agentCount: species.agentCount,
			};
		}) as [SpeciesConfig, SpeciesConfig, SpeciesConfig];

		const randomInteractions = locks.interactions
			? currentConfig.interactions
			: Array(3)
					.fill(0)
					.map((_, rowIndex) =>
						Array(3)
							.fill(0)
							.map((_, colIndex) => {
								if (rowIndex === colIndex) {
									return roundToTwoDecimals(
										clampedGaussianRandom(0.5, 1, 0.8, 0.2),
									);
								}
								return roundToTwoDecimals(
									clampedGaussianRandom(-0.5, 0.5, 0, 0.3),
								);
							}),
					);

		return {
			...currentConfig,
			decayRate: locks.decayRate
				? currentConfig.decayRate
				: roundToTwoDecimals(clampedGaussianRandom(0.5, 8, 2.5, 2)),
			diffuseWeight: locks.diffuseWeight
				? currentConfig.diffuseWeight
				: roundToTwoDecimals(clampedGaussianRandom(0.05, 0.5, 0.15, 0.1)),
			agentCount: currentConfig.agentCount,
			enabledSpawnPatterns: currentConfig.enabledSpawnPatterns,
			species: randomSpecies,
			interactions: randomInteractions,
		};
	}

	function lerp(start: number, end: number, factor: number): number {
		return start + (end - start) * factor;
	}

	function interpolateConfig(
		current: SlimeConfig,
		target: SlimeConfig,
		factor: number,
	): SlimeConfig {
		const locks = lockedSettings();
		const interpolatedSpecies = current.species.map((currentSpecies, index) => {
			const targetSpecies = target.species[index];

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
		}) as [SpeciesConfig, SpeciesConfig, SpeciesConfig];

		const interpolatedInteractions = current.interactions.map((row, rowIndex) =>
			row.map((value, colIndex) =>
				lerp(value, target.interactions[rowIndex][colIndex], factor),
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
			species: interpolatedSpecies,
			interactions: locks.interactions
				? current.interactions
				: interpolatedInteractions,
		};
	}

	function handleRandomize() {
		const currentConfig = slimeConfig();
		const locks = lockedSettings();

		const populationRatios = generateRandomPopulationRatios(3, 10);

		const randomSpecies = currentConfig.species.map((species, index) => {
			const speciesLocks = locks.species[index];

			return {
				...species,
				sensorAngle: speciesLocks.sensorAngle
					? species.sensorAngle
					: Math.round(
							clampedGaussianRandom(
								(10 * Math.PI) / 180,
								(90 * Math.PI) / 180,
								(45 * Math.PI) / 180,
								(20 * Math.PI) / 180,
							) * 100,
						) / 100,
				turnAngle: speciesLocks.turnAngle
					? species.turnAngle
					: Math.round(
							clampedGaussianRandom(
								(10 * Math.PI) / 180,
								(90 * Math.PI) / 180,
								(45 * Math.PI) / 180,
								(20 * Math.PI) / 180,
							) * 100,
						) / 100,
				sensorDist: speciesLocks.sensorDist
					? species.sensorDist
					: Math.round(clampedGaussianRandom(5, 35, 15, 8)),
				depositAmount: speciesLocks.depositAmount
					? species.depositAmount
					: Math.round(clampedGaussianRandom(20, 150, 60, 30)),
				agentSpeed: speciesLocks.agentSpeed
					? species.agentSpeed
					: Math.round(clampedGaussianRandom(0.5, 3, 1.5, 0.5) * 100) / 100,
				colorPreset: speciesLocks.colorPreset
					? species.colorPreset
					: COLOR_PRESET_NAMES[
							Math.floor(Math.random() * COLOR_PRESET_NAMES.length)
						],
				agentCount: speciesLocks.agentCount
					? species.agentCount
					: populationRatios[index],
			};
		}) as [SpeciesConfig, SpeciesConfig, SpeciesConfig];

		const randomInteractions = locks.interactions
			? currentConfig.interactions
			: Array(3)
					.fill(0)
					.map((_, rowIndex) =>
						Array(3)
							.fill(0)
							.map((_, colIndex) => {
								if (rowIndex === colIndex) {
									return (
										Math.round(clampedGaussianRandom(0.5, 1, 0.8, 0.2) * 10) /
										10
									);
								}
								return (
									Math.round(clampedGaussianRandom(-0.5, 0.5, 0, 0.3) * 10) / 10
								);
							}),
					);

		const enabledPatterns = currentConfig.enabledSpawnPatterns;

		const randomSpawnPattern =
			enabledPatterns[Math.floor(Math.random() * enabledPatterns.length)];

		const newConfig = balancePopulation(
			{
				...currentConfig,
				decayRate: locks.decayRate
					? currentConfig.decayRate
					: Math.round(clampedGaussianRandom(0.5, 8, 2.5, 2) * 100) / 100,
				diffuseWeight: locks.diffuseWeight
					? currentConfig.diffuseWeight
					: Math.round(clampedGaussianRandom(0.05, 0.5, 0.15, 0.1) * 100) / 100,
				agentCount: locks.agentCount
					? currentConfig.agentCount
					: Math.round(clampedGaussianRandom(5, 20, 10, 4) * 100) / 100,
				enabledSpawnPatterns: currentConfig.enabledSpawnPatterns,
				species: randomSpecies,
				interactions: randomInteractions,
			},
			locks.species.map((lock) => lock.agentCount),
		);

		setSlimeConfig(newConfig);
		internalStepCount = 0;
		setStepCount(0);

		if (gpuSimulation) {
			gpuSimulation.setConfig(newConfig);

			const count = calculateAgentCount(newConfig);

			gpuSimulation.reinitAgents(count, randomSpawnPattern);
			gpuSimulation.clear();
			gpuSimulation.render();
		}
	}

	function handleToggleShifting() {
		const newShiftingState = !shifting();
		setShifting(newShiftingState);

		if (newShiftingState) {
			setShiftTargetConfig(generateRandomTargetConfig());
		} else {
			setShiftTargetConfig(null);

			if (shiftInterpolationIntervalId !== null) {
				clearInterval(shiftInterpolationIntervalId);
				shiftInterpolationIntervalId = null;
			}

			if (shiftTargetUpdateIntervalId !== null) {
				clearInterval(shiftTargetUpdateIntervalId);
				shiftTargetUpdateIntervalId = null;
			}
		}
	}

	async function initGPU() {
		if (
			lifecycle.isDisposed ||
			lifecycle.isStarting ||
			gpuSimulation ||
			!canvasRef
		) {
			return;
		}
		lifecycle.isStarting = true;
		setGpuInitializing(true);
		const context = await initWebGPU();
		try {
			if (lifecycle.isDisposed) {
				context?.device.destroy();
				return;
			}
			if (!context) {
				throw new Error("No WebGPU device available");
			}
			const { device } = context;
			setLimits(device.limits);
			const { cols, rows } = gridDimensions();
			const simulation = createGPUSimulation(
				context,
				cols,
				rows,
				agentCount(),
				slimeConfig(),
			);
			gpuSimulation = simulation;
			if (!simulation.configureCanvas(canvasRef)) {
				throw new Error("Canvas configuration failed");
			}
			setGpuAvailable(true);
			setWebGPUSupported(true);
			if (running()) {
				engine?.start();
			}
			void device.lost.then((info) => {
				if (lifecycle.isDisposed || simulation !== gpuSimulation) {
					return;
				}
				engine?.stop();
				stopRecording();
				setGpuAvailable(false);
				simulation.destroy();
				gpuSimulation = null;
				internalStepCount = 0;
				setStepCount(0);
				if (
					info.reason === "destroyed" ||
					performance.now() - lifecycle.lastRecoveryInMs <
						MIN_RECOVERY_INTERVAL_IN_MS
				) {
					setRunning(false);
					setWebGPUSupported(false);
					return;
				}
				lifecycle.lastRecoveryInMs = performance.now();
				void initGPU();
			});
		} catch (error) {
			console.error("Failed to initialize WebGPU", error);
			if (gpuSimulation) {
				gpuSimulation.destroy();
			} else {
				context?.device.destroy();
			}
			gpuSimulation = null;
			setGpuAvailable(false);
			setWebGPUSupported(false);
			setRunning(false);
		} finally {
			lifecycle.isStarting = false;
			if (!lifecycle.isDisposed) {
				setGpuInitializing(false);
			}
		}
	}

	async function handleExportScreenshot(width: number, height: number) {
		if (isExporting()) {
			return;
		}

		setIsExporting(true);

		try {
			if (gpuSimulation) {
				const pixelData = await gpuSimulation.exportScreenshot(width, height);
				downloadPixelDataAsPng(pixelData, width, height);
			}
		} catch (error) {
			console.error("Failed to export screenshot:", error);
		} finally {
			setIsExporting(false);
		}
	}

	function downloadPixelDataAsPng(
		pixelData: Uint8Array,
		width: number,
		height: number,
	) {
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;

		const context = canvas.getContext("2d");

		if (!context) {
			console.error("Failed to get 2D context for export canvas");
			return;
		}

		const imageData = context.createImageData(width, height);
		imageData.data.set(pixelData);
		context.putImageData(imageData, 0, 0);

		canvas.toBlob((blob) => {
			if (!blob) {
				console.error("Failed to create blob from canvas");
				return;
			}

			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = `slime-mold-${width}x${height}-${Date.now()}.png`;
			link.click();

			URL.revokeObjectURL(url);
		}, "image/png");
	}

	function setCanvasRef(canvas: HTMLCanvasElement) {
		canvasRef = canvas;
		void initGPU();
	}

	function stopRecording() {
		if (mediaRecorder && mediaRecorder.state !== "inactive") {
			mediaRecorder.stop();
		}
	}

	function handleToggleRecording() {
		if (mediaRecorder) {
			stopRecording();
			return;
		}
		if (!canvasRef || !gpuAvailable()) {
			return;
		}
		const capture: { stream?: MediaStream } = {};
		try {
			const codecOptions = [
				{ mimeType: "video/webm; codecs=vp9", videoBitsPerSecond: 8_000_000 },
				{ mimeType: "video/webm; codecs=vp8", videoBitsPerSecond: 5_000_000 },
				{ mimeType: "video/webm", videoBitsPerSecond: 3_000_000 },
				{ mimeType: "video/mp4", videoBitsPerSecond: 5_000_000 },
			];
			const maybeCodec = codecOptions.find((option) =>
				MediaRecorder.isTypeSupported(option.mimeType),
			);
			if (!maybeCodec) {
				throw new Error("No supported recording codec");
			}
			const stream = canvasRef.captureStream(Math.min(60, fps() || 60));
			capture.stream = stream;
			const recorder = new MediaRecorder(stream, maybeCodec);
			const chunks: Blob[] = [];
			recorder.ondataavailable = (event) => {
				if (event.data.size > 0) {
					chunks.push(event.data);
				}
			};
			recorder.onerror = () => {
				stopTracks(stream);
			};
			recorder.onstop = () => {
				stopTracks(stream);
				if (lifecycle.isDisposed) {
					return;
				}
				mediaRecorder = null;
				setIsRecording(false);
				if (chunks.length === 0) {
					return;
				}
				const url = URL.createObjectURL(
					new Blob(chunks, { type: maybeCodec.mimeType }),
				);
				const link = document.createElement("a");
				link.href = url;
				const extension = maybeCodec.mimeType === "video/mp4" ? "mp4" : "webm";
				link.download = `slime-simulation-${Date.now()}.${extension}`;
				link.click();
				URL.revokeObjectURL(url);
			};
			recorder.start(1_000);
			mediaRecorder = recorder;
			setIsRecording(true);
		} catch (error) {
			if (capture.stream) {
				stopTracks(capture.stream);
			}
			console.error("Error starting recording", error);
			setIsRecording(false);
		}
	}

	function getShareUrl(): string {
		if (typeof window === "undefined") {
			return "";
		}

		const currentSettings: SimulationSettings = {
			speed: speed(),
			slimeConfig: slimeConfig(),
		};

		const encodedSettings = encodeSimulationSettings(currentSettings);
		const shareUrl = new URL(window.location.href);
		shareUrl.searchParams.set("config", encodedSettings);

		return shareUrl.toString();
	}

	function adjustResolutionScale(currentFps: number): void {
		if (!gpuAvailable() || !gpuSimulation || !running()) {
			lowFpsConsecutiveChecks = 0;
			highFpsConsecutiveChecks = 0;

			return;
		}

		const currentScale = resolutionScale();

		if (currentFps < TARGET_FPS && currentScale > MIN_RESOLUTION_SCALE) {
			lowFpsConsecutiveChecks++;
			highFpsConsecutiveChecks = 0;

			if (lowFpsConsecutiveChecks >= SCALE_DOWN_CONSECUTIVE_CHECKS) {
				const newScale = Math.max(
					MIN_RESOLUTION_SCALE,
					Math.round((currentScale - RESOLUTION_SCALE_STEP) * 100) / 100,
				);

				applyResolutionScale(newScale);
				lowFpsConsecutiveChecks = 0;
			}
		} else if (
			currentFps > SCALE_UP_FPS_THRESHOLD &&
			currentScale < MAX_RESOLUTION_SCALE
		) {
			highFpsConsecutiveChecks++;
			lowFpsConsecutiveChecks = 0;

			if (highFpsConsecutiveChecks >= SCALE_UP_CONSECUTIVE_CHECKS) {
				const newScale = Math.min(
					MAX_RESOLUTION_SCALE,
					Math.round((currentScale + RESOLUTION_SCALE_STEP) * 100) / 100,
				);

				applyResolutionScale(newScale);
				highFpsConsecutiveChecks = 0;
			}
		} else {
			lowFpsConsecutiveChecks = 0;
			highFpsConsecutiveChecks = 0;
		}
	}

	function applyResolutionScale(newScale: number): void {
		if (!gpuSimulation) {
			return;
		}

		setResolutionScale(newScale);
		const newDimensions = gridDimensions();
		const config = slimeConfig();
		const newAgentCount = calculateAgentCount(config, newDimensions);

		gpuSimulation.resize(newDimensions.cols, newDimensions.rows, newAgentCount);
		gpuSimulation.render();
	}

	function setSimulationSettings(settings: SimulationSettings) {
		setSpeed(settings.speed);
		engine?.setSpeed(speedToInterval(settings.speed));

		const newConfig = balancePopulation(settings.slimeConfig);
		internalStepCount = 0;
		setStepCount(0);

		setSlimeConfig(newConfig);

		if (gpuSimulation) {
			gpuSimulation.setConfig(newConfig);
			const count = calculateAgentCount(newConfig);
			gpuSimulation.reinitAgents(count);
			gpuSimulation.clear();
			gpuSimulation.render();
		}
	}

	function flushSettings() {
		if (persistence.timer === undefined) {
			return;
		}
		window.clearTimeout(persistence.timer);
		delete persistence.timer;
		saveSimulationSettings({ speed: speed(), slimeConfig: slimeConfig() });
	}

	createEffect(() => {
		speed();
		slimeConfig();
		if (isInitialLoad) {
			return;
		}
		window.clearTimeout(persistence.timer);
		persistence.timer = window.setTimeout(flushSettings, SAVE_DELAY_IN_MS);
	});

	createEffect(() => {
		if (!shifting()) {
			return;
		}

		const interpolationInterval = setInterval(() => {
			if (!running()) {
				return;
			}

			const current = slimeConfig();
			const target = shiftTargetConfig();

			if (!target) {
				return;
			}

			const interpolated = interpolateConfig(
				current,
				target,
				SHIFT_INTERPOLATION_FACTOR,
			);

			setSlimeConfig(interpolated);

			if (gpuSimulation) {
				gpuSimulation.setConfig(interpolated);
			}
		}, 16);

		const targetUpdateInterval = setInterval(() => {
			if (!running()) {
				return;
			}

			setShiftTargetConfig(generateRandomTargetConfig());
		}, SHIFT_TARGET_UPDATE_INTERVAL);

		shiftInterpolationIntervalId = interpolationInterval;
		shiftTargetUpdateIntervalId = targetUpdateInterval;

		onCleanup(() => {
			clearInterval(interpolationInterval);
			clearInterval(targetUpdateInterval);
			shiftInterpolationIntervalId = null;
			shiftTargetUpdateIntervalId = null;
		});
	});

	onMount(() => {
		isInitialLoad = false;
		window.addEventListener("pagehide", flushSettings);

		engine = createEngine(tick, () => gpuSimulation?.render());
		engine.setSpeed(speedToInterval(speed()));

		const resizeTimer: { id?: number } = {};
		const handleResize = () => {
			window.clearTimeout(resizeTimer.id);
			resizeTimer.id = window.setTimeout(() => {
				setViewport({ width: window.innerWidth, height: window.innerHeight });
				applyResolutionScale(resolutionScale());
			}, 150);
		};
		window.addEventListener("resize", handleResize);
		const scaleTimer = setInterval(() => {
			const measuredFps = engine?.getFps() ?? 0;
			if (measuredFps > 0) {
				adjustResolutionScale(measuredFps);
			}
		}, 1_000);
		const metricsInterval = setInterval(() => {
			if (engine) {
				const currentFps = engine.getFps();
				setFps(currentFps);
			}

			setAverageFrameTime(lastFrameTime);
			setStepCount(internalStepCount);
		}, 500);

		onCleanup(() => {
			lifecycle.isDisposed = true;
			window.removeEventListener("pagehide", flushSettings);
			flushSettings();
			stopRecording();
			if (mediaRecorder) {
				stopTracks(mediaRecorder.stream);
			}
			window.removeEventListener("resize", handleResize);
			window.clearTimeout(resizeTimer.id);
			engine?.stop();
			gpuSimulation?.destroy();
			clearInterval(scaleTimer);
			clearInterval(metricsInterval);
		});
	});

	return {
		running,
		speed,
		slimeConfig,
		gpuAvailable,
		webGPUSupported,
		gpuInitializing,
		fps,
		averageFrameTime,
		agentCount,
		stepCount,
		isExporting,
		lockedSettings,
		resolutionScale,
		gridDimensions,
		shifting,
		handlePlayPause,
		handleClear,
		handleSpeedChange,
		handleSlimeConfigChange,
		handleRandomize,
		handleExportScreenshot,
		handleToggleRecording,
		handleToggleLock,
		handleToggleSpeciesLock,
		handleToggleShifting,
		setCanvasRef,
		isRecording,
		getShareUrl,
		setSimulationSettings,
	};
}
