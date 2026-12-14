import type { Accessor } from "solid-js";

import type { GridDimensions } from "../constants";

interface Props {
	fps: Accessor<number>;
	cpuStepTimeInMs: Accessor<number>;
	agentCount: Accessor<number>;
	stepCount: Accessor<number>;
	resolutionScale: Accessor<number>;
	gridDimensions: Accessor<GridDimensions>;
}

function getFpsColor(fps: number): string {
	if (fps < 30) return "text-red-400";
	if (fps < 60) return "text-yellow-400";
	return "text-green-400";
}

function getStepTimeColor(cpuStepTimeInMs: number): string {
	if (cpuStepTimeInMs > 33) return "text-red-400";
	if (cpuStepTimeInMs > 16) return "text-yellow-400";
	return "text-gray-100";
}

function getScaleColor(scale: number): string {
	if (scale < 0.8) return "text-yellow-400";
	return "text-gray-100";
}

export const PerformancePanel = (props: Props) => {
	return (
		<div class="glass-panel absolute top-2 right-2 md:top-4 md:right-4 text-white px-2 md:px-3 py-1.5 md:py-2 rounded-lg font-mono text-[10px] md:text-[11px] z-20 pointer-events-none select-none max-w-[calc(100vw-5rem)] md:max-w-none">
			<div class="grid grid-cols-[auto_1fr_auto_auto_1fr] gap-x-1.5 md:gap-x-2 gap-y-0.5 items-center">
				<span
					class="text-gray-400"
					title="Browser animation callbacks per second"
				>
					FPS
				</span>
				<span
					class={`font-semibold tabular-nums text-right ${getFpsColor(props.fps())}`}
				>
					{props.fps()}
				</span>
				<span class="text-gray-600">·</span>
				<span class="text-gray-400">Step</span>
				<span class="tabular-nums text-right text-gray-100">
					{props.stepCount().toLocaleString()}
				</span>

				<span class="text-gray-400">CPU/step</span>
				<span
					class={`tabular-nums text-right ${getStepTimeColor(props.cpuStepTimeInMs())}`}
				>
					{props.cpuStepTimeInMs().toFixed(1)}ms
				</span>
				<span class="text-gray-600">·</span>
				<span class="text-gray-400">Agents</span>
				<span class="tabular-nums text-right text-gray-100">
					{props.agentCount().toLocaleString()}
				</span>

				<span class="text-gray-400">Resolution</span>
				<span
					class={`tabular-nums text-right ${getScaleColor(props.resolutionScale())}`}
					style={{ "grid-column": "2 / -1" }}
				>
					{props.gridDimensions().cols}×{props.gridDimensions().rows}
					{props.resolutionScale() < 1 && (
						<span class="text-gray-500 ml-1">
							@ {Math.round(props.resolutionScale() * 100)}%
						</span>
					)}
				</span>
			</div>
		</div>
	);
};
