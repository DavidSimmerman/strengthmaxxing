/**
 * Logs sets in a browser while the connection fails in different ways: nothing may be lost, saved
 * twice or replaced by an error page.
 *   PLAYWRIGHT=/path/to/playwright/index.mjs CHROMIUM=/path/to/chrome \
 *     node scripts/bad-signal-check.mjs [baseUrl] [apiToken]
 * Both are optional when `playwright` and its browser are installed. Use a throwaway DB_PATH.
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

const bench = (await api('GET', '/api/exercises')).d.find((e) => e.name === 'Bench Press');
const w = (await api('POST', '/api/workouts', {
	name: 'Bad signal check',
	exercises: [{ exerciseId: bench.id, orderIndex: 0, targetSets: 4, targetReps: 8, targetWeightKg: 60 }]
})).d;
const { id } = (await api('POST', '/api/sessions', { workoutId: w.id })).d;
const saved = async () => (await api('GET', `/api/sessions/${id}`)).d.sets.length;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: auth });
page.setDefaultTimeout(3000);
const button = (name) => page.getByRole('button', { name, exact: true });
const reps = page.locator('form[action="?/addSet"] input[type=number]').first();
const sees = (locator) => locator.waitFor().then(() => true, () => false);
const message = page.getByText('Not saved, tap to retry');
const resting = page.getByText('Resting');
/** Answer the next post of a form with `handler`, then behave normally again. */
const next = (action, handler) => page.route((u) => u.search.startsWith(`?/${action}`), handler, { times: 1 });
const offline = (route) => route.abort('internetdisconnected');
const tap = async (name) => {
	try { await button(name).click(); } catch { ok(false, `"${name}" can be tapped`); }
};

await page.goto(`${BASE}/session/${id}`, { waitUntil: 'networkidle' });
await reps.fill('11');

for (const [what, handler] of [
	['no signal', offline],
	['proxy 502', (route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })]
]) {
	await next('addSet', handler);
	await tap('Log set');
	ok(await sees(message), `${what}: says it is not saved`);
	ok((await reps.inputValue().catch(() => '')) === '11' && (await resting.count()) === 0, `${what}: reps kept, no rest timer`);
}

// the set is saved, but the answer never arrives
await next('addSet', async (route) => { await route.fetch(); await offline(route); });
await tap('Log set');
ok((await sees(message)) && (await saved()) === 1, 'answer lost: says it is not saved');
await tap('Log set');
ok((await sees(resting)) && (await saved()) === 1, `answer lost: the retry leaves one set (${await saved()})`);
ok((await message.count()) === 0, 'answer lost: message gone after the retry');

// a slow save, tapped twice
let posts = 0;
page.on('request', (r) => { if (r.url().includes('?/addSet')) posts++; });
await sees(button('Log set'));
await next('addSet', async (route) => { await page.waitForTimeout(600); await route.continue(); });
await tap('Log set');
ok((await sees(button('Saving…'))) && (await button('Saving…').isDisabled()), 'slow: shows it is saving');
await reps.press('Enter');
await sees(button('Log set'));
ok(posts === 1 && (await saved()) === 2, `slow: sent and saved once (${posts} sent, ${await saved()} saved)`);

// the other forms on the page
await page.getByTitle('Edit set').first().click();
await next('editSet', offline);
await tap('Save');
ok((await sees(message)) && (await button('Save').count()) === 1, 'edit: stays open and says so');
await tap('Save');
ok(await sees(page.getByTitle('Edit set').nth(1)), 'edit: the retry saves');
await page.locator('select[name=exerciseId]').selectOption({ index: 1 });
await next('addExercise', offline);
await tap('Add');
ok((await sees(message)) && (await button('Add').isEnabled()), 'add exercise: choice kept and says so');
await tap('Finish workout');
await next('finish', offline);
await tap('Finish & save');
ok(await sees(message.last()), 'finish: says so');
await tap('Finish & save');
ok(await page.waitForURL(`**/history/${id}`).then(() => true, () => false), 'finish: the retry finishes');

// leave nothing behind
await api('DELETE', `/api/sessions/${id}`);
await api('DELETE', `/api/workouts/${w.id}`);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
