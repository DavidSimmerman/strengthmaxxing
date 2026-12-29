/**
 * Logging a set twice with the same clientId (a retry after bad signal) must leave one set.
 * Runs the session page's real addSet action against an in-memory stand-in for repo.ts, so it
 * needs no server, database or installed packages:
 *   node scripts/set-retry-check.mjs
 */
import { registerHooks } from 'node:module';

const src = new URL('../src/', import.meta.url);
const stubs = {
	'@sveltejs/kit': `
		export const fail = (status, data) => ({ status, data });
		export const error = (status, message) => Object.assign(new Error(message), { status });
		export const redirect = (status, location) => ({ status, location });`,
	'$lib/server/today': 'export const isPerSide = () => false;',
	'$lib/server/repo': `
		export const db = { sets: [], endedAt: null, breakSide: null };
		let nextId = 1;
		export const listExercises = () => [{ id: 7, category: 'dumbbell' }];
		export const secPerRep = () => null;
		export const bestE1rmByExercise = () => new Map([[7, 50]]);
		export const getSession = (id) => (id === 1 ? { id, endedAt: db.endedAt, sets: db.sets.map((s) => ({ ...s })) } : undefined);
		export const findSetByClientId = (clientId) => db.sets.find((s) => s.clientId === clientId);
		export function addSet(sessionId, s) {
			if (db.breakSide && s.side === db.breakSide) throw new Error('disk full');
			if (s.clientId && findSetByClientId(s.clientId)) throw new Error('UNIQUE constraint failed: session_sets.clientId');
			const row = { id: nextId++, clientId: null, side: null, ...s, sessionId };
			db.sets.push(row);
			return row;
		}
		export function addSets(sessionId, sets) {
			const before = [...db.sets];
			try { return sets.map((s) => addSet(sessionId, s)); } catch (e) { db.sets = before; throw e; }
		}
		export function updateSet(sessionId, id, patch) {
			const row = db.sets.find((s) => s.id === id && s.sessionId === sessionId);
			return row ? Object.assign(row, patch) : null;
		}`
};
registerHooks({
	resolve(spec, ctx, next) {
		if (stubs[spec]) return { url: `stub:${spec}`, format: 'module', shortCircuit: true };
		if (spec.startsWith('$lib/')) return next(new URL(`lib/${spec.slice(5)}.ts`, src).href, ctx);
		return next(spec, ctx);
	},
	load(url, ctx, next) {
		if (url.startsWith('stub:')) return { format: 'module', source: stubs[url.slice(5)], shortCircuit: true };
		return next(url, ctx);
	}
});

const { db } = await import('$lib/server/repo');
const { actions } = await import(new URL('routes/session/[id]/+page.server.ts', src).href);

let failed = 0;
const ok = (cond, msg) => { console.log(cond ? `✓ ${msg}` : `✗ FAIL: ${msg}`); if (!cond) failed++; };
const reset = () => Object.assign(db, { sets: [], endedAt: null, breakSide: null });
const post = (fields) =>
	actions.addSet({
		params: { id: '1' },
		request: new Request('http://x/session/1?/addSet', {
			method: 'POST',
			body: new URLSearchParams({ exerciseId: 7, setIndex: 0, supersetGroup: '', isWarmup: false, reps: 8, weightKg: 60, ...fields })
		})
	});
const sides = () => db.sets.map((s) => `${s.side ?? ''}${s.reps}`).join(' ');

// --- both arms at once
const first = await post({ clientId: 'a' });
const again = await post({ clientId: 'a' });
ok(db.sets.length === 1, `same set sent twice → saved once (${db.sets.length})`);
ok(first.ok && again.ok, 'the retry is told it worked');
ok(first.pr > 0 && again.pr === first.pr, 'the retry still announces the record');
await post({ clientId: 'a', reps: 6 });
ok(sides() === '6', `reps corrected before the retry → the correction is kept (${sides()})`);
await post({ clientId: 'b', setIndex: 1 });
ok(db.sets.length === 2, 'the next set is a new set');
await post({ setIndex: 2 });
await post({ setIndex: 3 });
ok(db.sets.length === 4, 'a page without clientIds (opened before an update) still logs');

// --- the answer to the last set got lost, and the workout was finished elsewhere
db.endedAt = new Date();
ok((await post({ clientId: 'b', setIndex: 1 })).ok === true, 'finished workout: a retry of a saved set is fine');
ok((await post({ clientId: 'c', setIndex: 4 })).status === 409 && db.sets.length === 4, 'finished workout: a new set is refused');

// --- one side at a time: two rows
reset();
await post({ clientId: 'p', repsR: 7 });
await post({ clientId: 'p', repsR: 7 });
ok(sides() === 'L8 R7', `pair sent twice → one left, one right (${sides()})`);
await post({ clientId: 'p', repsR: 5 });
ok(sides() === 'L8 R5', `pair corrected before the retry (${sides()})`);
reset();
db.breakSide = 'R';
await post({ clientId: 'q', repsR: 7 }).catch(() => {});
ok(db.sets.length === 0, `right side can't be saved → left isn't either (${sides() || 'none'})`);
db.breakSide = null;
await post({ clientId: 'q', repsR: 7 });
ok(sides() === 'L8 R7', `and the retry saves both (${sides()})`);

console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
