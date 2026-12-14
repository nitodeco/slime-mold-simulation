export const MIN_RESOLUTION_SCALE = 0.75;
export const MAX_RESOLUTION_SCALE = 1;
export const RESOLUTION_SCALE_STEP = 0.05;

const GRID_BYTES_PER_CELL = 16;
const GRID_BUFFER_BUDGET_IN_BYTES = 64 * 1_024 * 1_024;
const MIN_GRID_SIZE = 16;
const ROW_ALIGNMENT_IN_CELLS = 256 / GRID_BYTES_PER_CELL;

export interface GridDimensions {
	cols: number;
	rows: number;
}

export function getGridDimensions(
	scale: number,
	width: number,
	height: number,
	maybeLimits?: Pick<
		GPUSupportedLimits,
		"maxStorageBufferBindingSize" | "maxBufferSize" | "maxTextureDimension2D"
	>,
): GridDimensions {
	const maxBytes = Math.min(
		GRID_BUFFER_BUDGET_IN_BYTES,
		maybeLimits?.maxStorageBufferBindingSize ?? Infinity,
		maybeLimits?.maxBufferSize ?? Infinity,
	);
	const maxDimension = maybeLimits?.maxTextureDimension2D ?? 8_192;
	const viewportWidth = Math.max(MIN_GRID_SIZE, width);
	const viewportHeight = Math.max(MIN_GRID_SIZE, height);
	const fit = Math.min(
		1,
		maxDimension / viewportWidth,
		maxDimension / viewportHeight,
		Math.sqrt(maxBytes / GRID_BYTES_PER_CELL / viewportWidth / viewportHeight),
	);
	const cols = Math.max(
		MIN_GRID_SIZE,
		Math.floor((viewportWidth * fit * scale) / ROW_ALIGNMENT_IN_CELLS) *
			ROW_ALIGNMENT_IN_CELLS,
	);
	const rows = Math.max(
		MIN_GRID_SIZE,
		Math.floor(viewportHeight * fit * scale),
	);
	return { cols, rows };
}
