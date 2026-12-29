/**
 * Correcting a set must never delete it or turn an empty weight into 0. Runs the real editSet and
 * addSet actions and the real unit conversion against an in-memory stand-in for repo.ts, and reads
 * which button Enter presses from the edit forms, so it needs no server, database, browser or
 * installed packages:
 *   node scripts/set-edit-check.mjs
 */
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const src = new URL('../src/', import.meta.url);
const stubs = {
	'@sveltejs/kit': `
		export const fail = (status, data) => ({ status, data });
		export const error = (status, message) => Object.assign(new Error(message), { status });
		export const redirect = (status, location) => ({ status, location });`,
	'drizzle-orm': 'export const eq = () => null;',
	'$lib/db': 'export const db = {};',
	'$lib/db/schema': 'export const sessionSets = {};',
	'$lib/server/today': 'export const isPerSide = () => false;',
	'$lib/server/repo': `
		export const db = { sets: [] };
		export const listExercises = () => [{ id: 7, category: 'dumbbell' }];
		export const secPerRep = () => null;
		export const bestE1rmByExercise = () => new Map();
		export const getSession = (id) => ({ id, endedAt: null, sets: [] });
		export const findSetByClientId = () => undefined;
		export const addSets = (sessionId, sets) => db.sets.push(...sets);
		export function updateSet(sessionId, id, patch) {
			const row = db.sets.find((s) => s.id === id);
			return row ? Object.assign(row, patch) : null;
		}`
};
registerHooks({
	resolve(spec, ctx, next) {
		if (stubs[spec]) return { url: `stub:${spec}`, format: 'module', shortCircuit: true };
		if (spec.startsWith('$lib/')) return next(new URL(`lib/${spec.slice(5)}.ts`, src).href, ctx);
		if (/^\.\/\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
		return next(spec, ctx);
	},
	load(url, ctx, next) {
		if (url.startsWith('stub:')) return { format: 'module', source: stubs[url.slice(5)], shortCircuit: true };
		return next(url, ctx);
	}
});
globalThis.$state = (v) => v;

const { db } = await import('$lib/server/repo');
const { fromDisplay, toDisplay } = await import('$lib/units.svelte');
const route = async (name) => (await import(new URL(`routes/${name}/[id]/+page.server.ts`, src).href)).actions;
const pages = {
	session: { actions: await route('session'), form: 'lib/components/ExerciseLogger.svelte' },
	history: { actions: await route('history'), form: 'routes/history/[id]/+page.svelte' }
};

let failed = 0;
const ok = (cond, msg) => { console.log(cond ? `✓ ${msg}` : `✗ FAIL: ${msg}`); if (!cond) failed++; };
const KG_160 = fromDisplay(160, 'lb');
const reset = () => (db.sets = [
	{ id: 1, side: 'L', reps: 8, weightKg: KG_160 },
	{ id: 2, side: 'R', reps: 8, weightKg: KG_160 }
]);
const sets = () => db.sets.map((s) => `${s.side ?? ''}${s.reps}x${toDisplay(s.weightKg, 'lb')}`).join(' ');
/** Post like the page does: numbers in the user's unit, an emptied field is null and posts as ''. */
const post = (action, { reps, weight, unit = 'lb', ...rest }) =>
	action({
		params: { id: '1' },
		request: new Request('http://x/', {
			method: 'POST',
			body: new URLSearchParams({ reps: reps ?? '', weightKg: fromDisplay(weight, unit) ?? '', ...rest })
		})
	});

for (const [name, { actions, form }] of Object.entries(pages)) {
	for (const unit of ['lb', 'kg']) {
		reset();
		const r = await post(actions.editSet, { setId: 1, reps: 8, weight: null, unit });
		ok(sets() === 'L8x160 R8x160', `${name}: weight emptied in ${unit} → the set is left alone (${sets()})`);
		ok(r.data?.error === 'Enter a weight (0 for bodyweight)', `${name}: weight emptied in ${unit} → asks for one (${r.data?.error})`);
	}
	reset();
	const noReps = await post(actions.editSet, { setId: 1, reps: null, weight: 160 });
	ok(noReps.data?.error === 'Reps must be at least 1' && sets() === 'L8x160 R8x160', `${name}: reps emptied → asks for them`);
	await post(actions.editSet, { setId: 1, reps: 7, weight: 0 });
	ok(sets() === 'L7x0 R8x160', `${name}: a typed 0 is still bodyweight (${sets()})`);

	// Enter presses the first submit button in the form.
	const source = readFileSync(new URL(form, src), 'utf8');
	const markup = source.slice(source.indexOf('action="?/editSet"')).split('</form>')[0];
	const [first] = markup.match(/<button\b[^>]*>[^<]*/g).filter((b) => !b.includes('type="button"'));
	ok(!first.includes('formaction') && first.endsWith('>Save'), `${name}: Enter saves (${first.includes('deleteSet') ? 'it deletes' : first.split('>').at(-1)})`);
	ok(/\{#if editError\}.*\{editError\}/.test(markup), `${name}: the edit form shows why it did not save`);
}

reset();
const right = await post(pages.session.actions.editSet, { setId: 1, setIdR: 2, reps: 6, repsR: '', weight: 160 });
ok(right.data?.error === 'Right-side reps must be at least 1' && sets() === 'L8x160 R8x160', `one side emptied → neither side changes (${sets()})`);

db.sets = [];
const log = await post(pages.session.actions.addSet, { exerciseId: 7, setIndex: 0, reps: 6, weight: null });
ok(log.data?.error === 'Enter a weight (0 for bodyweight)' && !db.sets.length, `Log set with no weight → not logged (${sets() || 'none'})`);

console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
