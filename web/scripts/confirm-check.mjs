/**
 * Clicks through every "are you sure?" the way the iPhone app sees the site: its web view shows no
 * confirm() box and answers "no", so each question has to be asked in the page itself.
 *   PLAYWRIGHT=/path/to/playwright/index.mjs CHROMIUM=/path/to/chrome \
 *     node scripts/confirm-check.mjs [baseUrl] [apiToken]
 * Both are optional when `playwright` and its browser are installed. Use a throwaway DB_PATH: this
 * starts and deletes workouts and clears the coach chat.
 */
const BASE = process.argv[2] || 'http://localhost:5173';
const TOKEN = process.argv[3] || process.env.API_TOKEN || '';
const auth = TOKEN ? { authorization: `Bearer ${TOKEN}` } : {};
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
let failed = 0;
const ok = (cond, msg) => { console.log(cond ? `✓ ${msg}` : `✗ FAIL: ${msg}`); if (!cond) failed++; };
const api = async (m, p, body) => {
	const r = await fetch(BASE + p, { method: m, headers: { 'content-type': 'application/json', ...auth }, body: body ? JSON.stringify(body) : undefined });
	return { s: r.status, d: await r.json().catch(() => null) };
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, extraHTTPHeaders: auth });
await ctx.addInitScript(() => { window.confirm = () => false; });
const page = await ctx.newPage();
page.setDefaultTimeout(1500);
const open = (p) => page.goto(BASE + p, { waitUntil: 'networkidle' });
const button = (name) => page.getByRole('button', { name, exact: true });
/** Tap, and report a button that is not there as a failure instead of stopping the run. */
const tap = async (name) => {
	try { await button(name).tap(); } catch { ok(false, `"${name}" can be tapped`); }
};
/** True once `check` holds (the page posts in the background). */
const until = async (check) => {
	for (let i = 0; i < 20; i++) { if (await check()) return true; await page.waitForTimeout(100); }
	return false;
};
/** On screen, and not under the bottom tab bar or anything else. */
const reachable = (name) =>
	until(async () => (await button(name).count()) === 1 && button(name).evaluate((el) => {
		const r = el.getBoundingClientRect();
		return el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 2));
	}));

const ex = (await api('GET', '/api/exercises')).d;
const bench = ex.find((e) => e.name === 'Bench Press');
const row = ex.find((e) => e.name === 'Barbell Row') ?? ex.find((e) => e.id !== bench.id);
const w = (await api('POST', '/api/workouts', {
	name: 'Confirm check',
	exercises: [bench, row].map((e, orderIndex) => ({ exerciseId: e.id, orderIndex, targetSets: 3, targetReps: 8, targetWeightKg: 60 }))
})).d;
const start = async () => (await api('POST', '/api/sessions', { workoutId: w.id })).d.id;
const exists = async (id) => (await api('GET', `/api/sessions/${id}`)).s === 200;
const logSet = (id, exerciseId) => api('POST', `/api/sessions/${id}/sets`, { exerciseId, setIndex: 0, reps: 8, weightKg: 60 });

// --- discard a workout started by mistake (no sets, so it can't be finished either)
let id = await start();
await open(`/session/${id}`);
await tap('Discard workout');
ok((await exists(id)) && (await reachable('Delete')), 'workout: discard asks first, on screen');
await tap('Keep');
ok((await exists(id)) && (await button('Discard workout').count()) === 1, 'workout: Keep leaves it alone');
await tap('Discard workout');
await tap('Delete');
ok(await until(async () => !(await exists(id))), 'workout: Delete discards it');
ok(await until(() => new URL(page.url()).pathname === '/'), 'workout: back on Today afterwards');

// --- remove an exercise, with and without a logged set
id = await start();
await logSet(id, bench.id);
await open(`/session/${id}`);
const trash = `Remove ${bench.name} from this workout`;
const setsLeft = async () => (await api('GET', `/api/sessions/${id}`)).d.sets.length;
await tap(trash);
ok((await reachable('Remove')) && (await page.getByText('Its 1 logged set is deleted.').count()) === 1, 'exercise: remove asks first and names the logged set');
await tap('Keep');
ok((await button(trash).count()) === 1 && (await setsLeft()) === 1, 'exercise: Keep leaves it alone');
await tap(trash);
await tap('Remove');
ok(await until(async () => (await button(trash).count()) === 0), 'exercise: Remove takes it off the page');
ok((await setsLeft()) === 0, 'exercise: its set is deleted');
await open(`/session/${id}`);
ok((await button(trash).count()) === 0 && (await button(`Remove ${row.name} from this workout`).count()) === 1, 'exercise: still gone after a reload, the other one stays');

// --- discard from Today, with an older unfinished workout behind it
const newer = await start();
await open('/');
await tap('Discard this workout');
ok((await exists(newer)) && (await reachable('Delete')), 'today: discard asks first, on screen');
await tap('Keep');
ok(await exists(newer), 'today: Keep leaves it alone');
await tap('Discard this workout');
await tap('Delete');
ok(await until(async () => !(await exists(newer))), 'today: Delete discards it');
ok(await until(async () => (await page.locator(`a[href="/session/${id}"]`).count()) === 1), 'today: the older workout shows next');
ok((await button('Delete').count()) === 0 && (await exists(id)), 'today: the older workout is not already half-discarded');

// --- clear the coach chat
await api('POST', '/api/coach/chat', { text: 'hello coach' });
await until(async () => (await api('GET', '/api/coach/chat')).d.messages.every((m) => !m.pending));
const messages = async () => (await api('GET', '/api/coach/chat')).d.messages.length;
await open('/coach');
await tap('Clear');
ok((await messages()) > 0 && (await reachable('Keep')), 'coach: clear asks first');
await tap('Keep');
ok((await messages()) > 0, 'coach: Keep leaves the chat alone');
await tap('Clear');
await tap('Clear');
ok(await until(async () => (await messages()) === 0), 'coach: the chat is cleared');
ok(await until(async () => (await page.getByText('hello coach').count()) === 0), 'coach: and gone from the page');

// leave nothing behind
await api('DELETE', `/api/sessions/${id}`);
await api('DELETE', `/api/workouts/${w.id}`);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
