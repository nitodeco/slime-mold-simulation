import type { SlimeConfig } from "./slime";

const TOTAL_UNITS = 10_000;
const UNITS_PER_PERCENT = 100;

export function balancePopulation(
	config: SlimeConfig,
	locked: readonly boolean[] = [],
	maybeEdit?: { index: number; percentage: number },
): SlimeConfig {
	const shares = config.species.map(({ agentCount }) =>
		Math.round(agentCount * UNITS_PER_PERCENT),
	);
	const fixed = shares.map(
		(_, index) => index !== maybeEdit?.index && Boolean(locked.at(index)),
	);
	const available =
		TOTAL_UNITS -
		shares.reduce<number>(
			(sum, share, index) => sum + (fixed.at(index) ? share : 0),
			0,
		);
	const flexible = shares.flatMap((share, index) =>
		fixed.at(index) || index === maybeEdit?.index ? [] : [{ share, index }],
	);
	const requested = maybeEdit
		? Math.round(maybeEdit.percentage * UNITS_PER_PERCENT)
		: 0;
	const assigned =
		flexible.length === 0 ? available : Math.min(available, requested);
	const total = flexible.reduce<number>((sum, { share }) => sum + share, 0);
	const allocations = new Map<number, number>();
	const remaining = available - assigned;
	const progress = { weight: 0, units: 0 };
	for (const { share, index } of flexible) {
		progress.weight += total === 0 ? 1 : share;
		const cumulative = Math.round(
			(remaining * progress.weight) / (total || flexible.length),
		);
		allocations.set(index, cumulative - progress.units);
		progress.units = cumulative;
	}
	const [first, second, third] = config.species.map((species, index) => ({
		...species,
		agentCount:
			(allocations.get(index) ??
				(index === maybeEdit?.index
					? assigned
					: Math.round(species.agentCount * UNITS_PER_PERCENT))) /
			UNITS_PER_PERCENT,
	}));
	return { ...config, species: [first, second, third] };
}
