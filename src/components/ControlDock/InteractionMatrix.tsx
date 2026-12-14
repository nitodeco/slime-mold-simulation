import { For } from "solid-js";

import { getColorPreset, type SlimeConfig } from "../../core/slime";
import { LockButton } from "../LockButton";
import { Popover } from "../Popover";

interface InteractionMatrixProps {
	config: SlimeConfig;
	locked: boolean;
	onChange: (row: number, col: number, value: number) => void;
	onToggleLock: () => void;
}

export const InteractionMatrix = (props: InteractionMatrixProps) => {
	const interactionPresets = [
		{
			name: "Cooperative",
			matrix: [
				[1, 0.5, 0.5],
				[0.5, 1, 0.5],
				[0.5, 0.5, 1],
			],
		},
		{
			name: "Competitive",
			matrix: [
				[1, -0.5, -0.5],
				[-0.5, 1, -0.5],
				[-0.5, -0.5, 1],
			],
		},
		{
			name: "Neutral",
			matrix: [
				[1, 0, 0],
				[0, 1, 0],
				[0, 0, 1],
			],
		},
		{
			name: "Predator/Prey",
			matrix: [
				[1, 1, 0], // S1 likes S2
				[-1, 1, 0], // S2 hates S1
				[0, 0, 1], // S3 neutral
			],
		},
	];

	const getCellColor = (value: number) => {
		if (value > 0) return `rgba(0, 255, 100, ${Math.abs(value)})`;
		if (value < 0) return `rgba(255, 50, 50, ${Math.abs(value)})`;
		return "transparent";
	};

	const applyPreset = (matrix: number[][], close: () => void) => {
		for (let rowIndex = 0; rowIndex < 3; rowIndex++) {
			for (let colIndex = 0; colIndex < 3; colIndex++) {
				props.onChange(rowIndex, colIndex, matrix[rowIndex][colIndex]);
			}
		}
		close();
	};

	return (
		<div class="glass-panel-subtle flex flex-col gap-4 p-3 rounded-xl h-full">
			<div class="flex items-center justify-between">
				<div class="flex items-center gap-1 text-xs font-semibold text-white uppercase tracking-wider">
					<LockButton locked={props.locked} onToggle={props.onToggleLock} />
					Interactions
				</div>
				<Popover
					trigger={({ toggle }) => (
						<button
							type="button"
							onClick={toggle}
							class="text-[10px] uppercase font-medium text-cyan-400 hover:text-cyan-300 transition-colors cursor-pointer"
						>
							Presets
						</button>
					)}
				>
					{({ close }) => (
						<div class="flex flex-col gap-1 min-w-[120px]">
							<For each={interactionPresets}>
								{(preset) => (
									<button
										type="button"
										onClick={() => applyPreset(preset.matrix, close)}
										class="text-left px-2.5 py-1.5 text-sm hover:bg-white/10 rounded-xl text-gray-200 hover:text-white transition-all cursor-pointer"
									>
										{preset.name}
									</button>
								)}
							</For>
						</div>
					)}
				</Popover>
			</div>

			<div class="grid grid-cols-[auto_1fr_1fr_1fr] gap-2 items-center">
				<div class="col-start-2 text-center text-[10px] text-gray-500 font-mono">
					S1
				</div>
				<div class="text-center text-[10px] text-gray-500 font-mono">S2</div>
				<div class="text-center text-[10px] text-gray-500 font-mono">S3</div>

				<For each={[0, 1, 2]}>
					{(row) => {
						const rowColor = getColorPreset(
							props.config.species[row].colorPreset,
						).mid;
						return (
							<>
								<div class="flex items-center justify-center">
									<div
										class="w-2 h-2 rounded-full"
										style={{ background: rowColor }}
										title={`Species ${row + 1}`}
									/>
								</div>
								<For each={[0, 1, 2]}>
									{(col) => {
										return (
											<div class="relative group">
												<input
													type="number"
													min="-1"
													max="1"
													step="0.1"
													value={Number(
														props.config.interactions[row][col].toFixed(2),
													)}
													onInput={(event) => {
														const { valueAsNumber } = event.currentTarget;
														if (
															Number.isFinite(valueAsNumber) &&
															Math.abs(valueAsNumber) <= 1
														) {
															props.onChange(row, col, valueAsNumber);
														}
													}}
													onBlur={(event) => {
														event.currentTarget.value = String(
															Number(
																props.config.interactions[row][col].toFixed(2),
															),
														);
													}}
													class="glass-input w-full text-center text-xs p-1.5 rounded-xl outline-none appearance-none cursor-pointer"
													style={{
														"border-color":
															getCellColor(
																props.config.interactions[row][col],
															) || "rgba(255, 255, 255, 0.1)",
													}}
												/>
											</div>
										);
									}}
								</For>
							</>
						);
					}}
				</For>
			</div>
			<div class="text-[10px] text-gray-400 text-center italic">
				Row species attracted to (positive) or repelled by (negative) Column
				species
			</div>
		</div>
	);
};
