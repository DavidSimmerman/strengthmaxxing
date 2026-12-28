import { json, error } from '@sveltejs/kit';
import * as repo from '$lib/server/repo';
import * as coach from '$lib/server/coach';
import type { RequestHandler } from './$types';

// POST /api/coach/progress/apply body {workoutId, messageId?, adjustments:[{name,suggestedWeightKg,suggestedReps}]}
// → writes the accepted suggestions into the workout template's targets.
export const POST: RequestHandler = async ({ request }) => {
	const b = await request.json().catch(() => null);
	if (typeof b?.workoutId !== 'number' || !Array.isArray(b.adjustments)) throw error(400, 'workoutId and adjustments[] required');
	const w = repo.getWorkout(b.workoutId);
	if (!w) throw error(404, 'workout not found');
	const byName = new Map<string, { suggestedWeightKg?: number; suggestedReps?: number }>(
		b.adjustments.map((a: { name: string }) => [a.name, a])
	);
	const slots = w.exercises.flatMap((we) => {
		const a = byName.get(we.exercise.name);
		if (!a) return [];
		const weight = Number(a.suggestedWeightKg);
		const reps = Number(a.suggestedReps);
		return {
			id: we.id,
			targetReps: Number.isInteger(reps) && reps > 0 ? reps : we.targetReps,
			targetWeightKg: Number.isFinite(weight) && weight >= 0 ? weight : we.targetWeightKg
		};
	});
	repo.updateTargets(slots);
	if (typeof b.messageId === 'string')
		coach.patchChat(b.messageId, { applied: b.adjustments.map((a: { name: string }) => a.name) });
	return json({ ok: true, changed: slots.length });
};
