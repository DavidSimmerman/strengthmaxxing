// Run: node --experimental-strip-types --test src/lib/coach/supersets.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carrySupersets, dropLoneSupersets } from './supersets.ts';

type Slot = { exerciseId: number; supersetGroup: number | null };
const saved: Slot[] = [
	{ exerciseId: 1, supersetGroup: null },
	{ exerciseId: 2, supersetGroup: 1 },
	{ exerciseId: 3, supersetGroup: 1 }
];
const edit = (current: Slot[], ids: (number | null)[]) => {
	const out = carrySupersets(current, ids.map((exerciseId) => ({ exerciseId }))).filter((x) => x.exerciseId != null);
	dropLoneSupersets(out);
	return out.map((x) => [x.exerciseId, x.supersetGroup]);
};

test('exercises that stay keep their superset, also when moved', () => {
	assert.deepEqual(edit(saved, [1, 2, 3]), [[1, null], [2, 1], [3, 1]]);
	assert.deepEqual(edit(saved, [3, 2, 1]), [[3, 1], [2, 1], [1, null]]);
});

test('an exercise swapped in joins the superset of the one it replaced', () => {
	assert.deepEqual(edit(saved, [1, 2, 9]), [[1, null], [2, 1], [9, 1]]);
	assert.deepEqual(edit(saved, [9, 2, 3]), [[9, null], [2, 1], [3, 1]]);
});

test('an exercise only added does not join a superset', () => {
	assert.deepEqual(edit(saved, [1, 9, 2, 3]), [[1, null], [9, null], [2, 1], [3, 1]]);
	assert.deepEqual(edit(saved, [1, 2, 3, 9]), [[1, null], [2, 1], [3, 1], [9, null]]);
});

test('a superset left with one exercise is cleared', () => {
	assert.deepEqual(edit(saved, [1, 2]), [[1, null], [2, null]]);
	assert.deepEqual(edit(saved, [1, 2, null]), [[1, null], [2, null]]); // swapped for something not in the library
});

test('the same exercise listed twice keeps each place its own superset', () => {
	const twice: Slot[] = [{ exerciseId: 1, supersetGroup: null }, { exerciseId: 1, supersetGroup: 2 }, { exerciseId: 3, supersetGroup: 2 }];
	assert.deepEqual(edit(twice, [1, 1, 3]), [[1, null], [1, 2], [3, 2]]);
});
