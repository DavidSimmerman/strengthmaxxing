/** Superset bookkeeping for lists of exercises that get edited. */

/** A superset whose partner was removed is just a normal exercise again. */
export function dropLoneSupersets(xs: { supersetGroup: number | null; supersetWith?: boolean }[]) {
	for (const x of xs)
		if (x.supersetGroup != null && xs.filter((y) => y.supersetGroup === x.supersetGroup).length < 2) {
			x.supersetGroup = null;
			x.supersetWith = false;
		}
}

/**
 * The coach's new list for a workout says nothing about supersets, so take them from the saved one:
 * an exercise that stays keeps its group, and one swapped in takes the group of the exercise it
 * replaced in that position.
 */
export function carrySupersets<T extends { exerciseId: number | null }>(
	current: { exerciseId: number; supersetGroup: number | null }[],
	next: T[]
): (T & { supersetGroup: number | null })[] {
	const left = [...current];
	const kept = next.map((x) => {
		const i = left.findIndex((c) => c.exerciseId === x.exerciseId);
		return i < 0 ? null : left.splice(i, 1)[0];
	});
	// whatever is still in `left` was taken out of the workout
	return next.map((x, i) => ({
		...x,
		supersetGroup: (kept[i] ?? left.find((c) => c === current[i]))?.supersetGroup ?? null
	}));
}
