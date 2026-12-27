/**
 * Behaviour tests of the fork's filters in the real app: "Unassigned" in the tasks filter, the
 * filters among the options of the Tasks and Calendar tiles, and those options on a phone.
 *
 * Run: npm run build:browser-tests && node --test fork/filters.browser.test.js
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, openPage, gotoRoute, settle } from '../test/document-guards-harness.js';

process.env.DB_PATH = process.env.DB_PATH || ':memory:';

const LAYOUT = [
  { id: 'tasks', visible: true, size: '2x2', order: 0, options: { categories: ['household'] } },
  { id: 'calendar', visible: true, size: '2x1', order: 1, options: { limit: 8 } },
  { id: 'notes', visible: true, size: '1x1', order: 2 },
];

/** @type {any} */
let harness;
let seeded = false;
before(async () => { harness = await startHarness(); }, { timeout: 120_000 });
after(async () => { await harness?.close(); }, { timeout: 60_000 });

/** A page of the signed-in admin with this arrangement and a task of nobody. @param {'desktop' | 'mobile'} device */
async function start(device = 'desktop', layout = LAYOUT) {
  /** Answers instead of the server, by "METHOD path". @type {Map<string, number>} */
  const refused = new Map();
  /** @type {string[]} */
  const asked = [];
  const page = /** @type {any} */ (await openPage(harness, {
    device,
    requestInterceptor: (request) => {
      const { pathname, search } = new URL(request.url());
      asked.push(pathname.replace('/api/v1', '') + search);
      const status = refused.get(`${request.method()} ${pathname.replace('/api/v1', '')}`);
      if (!status) return false;
      request.respond({ status, contentType: 'application/json', body: JSON.stringify({ error: 'no', code: status }) });
      return true;
    },
  }));
  page.setDefaultTimeout(8000);
  const api = (/** @type {'get' | 'post' | 'put'} */ method, /** @type {string} */ path, /** @type {any} */ body) => page.evaluate(
    async (/** @type {any[]} */ [m, p, b]) => (await import('/api.js')).api[m](p, b), [method, path, body]);
  if (!seeded) await api('post', '/tasks', { title: 'Nobody does this', category: 'household', priority: 'low' });
  seeded = true;
  await api('put', '/preferences', { dashboard_widgets: layout, dashboard_widgets_phone: null });
  await page.evaluate(() => localStorage.setItem('yuvomi-dash-customize-hint', '1'));
  const click = async (/** @type {string} */ selector) => {
    await page.waitForSelector(selector);
    await page.$eval(selector, (/** @type {HTMLElement} */ el) => el.click());
  };
  const label = (/** @type {string} */ key) => page.evaluate(async (/** @type {string} */ k) => (await import('/i18n.js')).t(k), key);
  const preferences = async () => (await api('get', '/preferences')).data;
  return { page, api, click, label, preferences, refused, asked };
}
/** @typedef {Awaited<ReturnType<typeof start>>} App */

const FORM = '#widget-options-form';

/** Opens the overview for editing. @param {App} app */
async function edit({ page, click }) {
  await gotoRoute(page, '/');
  await click('#dashboard-customize-btn');
  await page.waitForSelector('#dashboard-widget-grid .widget-wrapper--editing');
}

/** Opens the options of a tile, with its filters loaded. @param {App} app @param {string} widget */
async function openOptions({ page, click }, widget, loaded = true) {
  await click(`.widget-edit-controls__options--direct[data-widget-options="${widget}"]`);
  await page.waitForSelector(FORM);
  if (loaded) await page.waitForSelector(`${FORM} input[name="filter-people"]`);
}

/** Saves the options and waits for the dialog to go. @param {App} app */
async function saveOptions({ page, click }) {
  await click('.modal-panel button[type="submit"]');
  await page.waitForFunction((/** @type {string} */ form) => !document.querySelector(form), {}, FORM);
}

/** Saves the overview. @param {App} app */
async function saveOverview({ page, click }) {
  await click('#dashboard-customize-save');
  await page.waitForFunction(() => !document.querySelector('#dashboard-widget-grid .widget-wrapper--editing'));
  await settle(page);
}

const ticked = (/** @type {App} */ { page }) => page.$$eval(`${FORM} input[type="checkbox"]:checked`,
  (/** @type {HTMLInputElement[]} */ boxes) => boxes.map(({ name, value }) => `${name}=${value}`));
const optionsOf = (/** @type {any[]} */ widgets, /** @type {string} */ id) => widgets.find((widget) => widget.id === id).options;

test('Tasks: "Unassigned" filters the list and keeps its name under recently used', async () => {
  const app = await start();
  const { page, click, label, asked } = app;
  await gotoRoute(page, '/tasks');
  const titles = () => page.$$eval('.task-card__title, .task-title', (/** @type {HTMLElement[]} */ els) => els.map((el) => el.textContent?.trim()));
  assert.ok((await titles()).length > 1, 'before: more than the task of nobody');

  await click('#tasks-filter-btn');
  const chip = '[data-person-chips="assigned_to"] [data-value="none"]';
  await page.waitForSelector(chip);
  const name = await label('calendar.filterUnassigned');
  assert.equal(await page.$eval(chip, (/** @type {HTMLElement} */ el) => el.textContent?.trim()), name);
  await click(chip);
  await page.waitForFunction((/** @type {string} */ selector) => document.querySelector(selector)?.getAttribute('aria-pressed') === 'true', {}, chip);
  await settle(page);
  assert.ok(asked.some((path) => path.startsWith('/tasks?') && path.includes('unassigned=1') && !path.includes('assigned_to=')), 'asked by its own option');
  assert.deepEqual([...new Set(await titles())], ['Nobody does this']);

  await gotoRoute(page, '/tasks');
  await click('#tasks-filter-btn');
  await page.waitForSelector('[data-recent-filter]');
  assert.ok((await page.$$eval('[data-recent-filter]', (/** @type {HTMLElement[]} */ els) => els.map((el) => el.textContent ?? '')))
    .some((/** @type {string} */ text) => text.includes(name)), 'recently used names it');
  await page.close();
});

test('Overview: the Tasks tile takes the filters and keeps its category and size', async () => {
  const app = await start();
  const { page, click, preferences, asked } = app;
  await edit(app);
  await openOptions(app, 'tasks');
  assert.deepEqual(await ticked(app), ['task-category=household']);
  for (const box of ['[name="filter-people"][value="none"]', '[name="filter-priorities"][value="low"]']) await click(`${FORM} ${box}`);
  await saveOptions(app);
  await saveOverview(app);

  const saved = (await preferences()).dashboard_widgets;
  assert.deepEqual(optionsOf(saved, 'tasks'), { categories: ['household'], people: ['none'], priorities: ['low'] });
  assert.equal(saved.find((/** @type {any} */ widget) => widget.id === 'tasks').size, '2x2');
  assert.ok(asked.some((path) => path.startsWith('/dashboard?') && path.includes('tasks_person=none') && path.includes('tasks_priority=low')));
  const tile = await page.$eval('[data-widget-id="tasks"]', (/** @type {HTMLElement} */ el) => el.textContent);
  assert.match(tile, /Nobody does this/);

  await edit(app);
  await openOptions(app, 'tasks');
  assert.deepEqual((await ticked(app)).sort(), ['filter-people=none', 'filter-priorities=low', 'task-category=household'], 'ticked again next time');
  await page.close();
});

test('Overview: the Calendar tile takes people and keeps its number of rows', async () => {
  const app = await start();
  await edit(app);
  await openOptions(app, 'calendar');
  assert.equal((await app.page.$$(`${FORM} [name="filter-priorities"]`)).length, 0, 'only people');
  assert.equal((await app.page.$$(`${FORM} [name="filter-people"][value="me"]`)).length, 0, 'it has "assigned to me" already');
  await app.click(`${FORM} [name="filter-people"][value="none"]`);
  await saveOptions(app);
  await saveOverview(app);
  assert.deepEqual(optionsOf((await app.preferences()).dashboard_widgets, 'calendar'), { limit: 8, people: ['none'] });
  assert.ok(app.asked.some((path) => path.startsWith('/dashboard?') && path.includes('events_person=none')));
  await app.page.close();
});

for (const device of /** @type {const} */ (['desktop', 'mobile'])) {
  test(`Overview: the options open at their top, where the people stand (${device})`, async () => {
    const app = await start(device);
    await edit(app);
    await openOptions(app, 'tasks');
    await new Promise((resolve) => { setTimeout(resolve, 600); });
    assert.deepEqual(await app.page.evaluate((/** @type {string} */ form) => {
      const first = /** @type {HTMLInputElement} */ (document.querySelector(`${form} input`));
      const { x, y, width, height } = /** @type {Element} */ (document.querySelector(`${form} legend`)).getBoundingClientRect();
      return { first: first.name, focused: document.activeElement === first, legendShown: document.elementFromPoint(x + width / 2, y + height / 2)?.tagName };
    }, FORM), { first: 'filter-people', focused: true, legendShown: 'LEGEND' });
    await app.page.close();
  });
}

test('Overview: opening and closing the options is no change', async () => {
  const app = await start();
  await edit(app);
  await openOptions(app, 'tasks');
  await app.click('.modal-panel [data-action="cancel"]');
  await app.page.waitForFunction((/** @type {string} */ form) => !document.querySelector(form), {}, FORM);
  await app.click('.widget-edit-controls__options--direct[data-widget-options="tasks"]');
  await app.page.waitForSelector(`${FORM} input[name="filter-people"]`);
  await app.page.keyboard.press('Escape');
  await app.page.waitForFunction((/** @type {string} */ form) => !document.querySelector(form), {}, FORM);
  assert.equal((await app.page.$$('dialog[open]')).length, 0, 'no question about discarding');
  await app.page.close();
});

test('Overview: if the people cannot be loaded, the dialog says so and the saved filters stay', async () => {
  const options = { categories: ['household'], people: ['me'], priorities: ['high'], tags: ['Kinder'], due_today: true };
  const app = await start('desktop', LAYOUT.map((widget) => (widget.id === 'tasks' ? { ...widget, options } : widget)));
  await edit(app);
  app.refused.set('GET /tasks/meta/options', 500);
  await openOptions(app, 'tasks', false);
  await app.page.waitForFunction(async (/** @type {string} */ text) => document.querySelector('#widget-options-form')?.textContent?.includes(text),
    {}, await app.label('dashboard.loadError'));
  await saveOptions(app);
  await saveOverview(app);
  assert.deepEqual(optionsOf((await app.preferences()).dashboard_widgets, 'tasks'), options);
  await app.page.close();
});

test('Phone: a filter is shared with the computer and leaves the phone\'s order alone', async () => {
  const app = await start('mobile');
  await edit(app);
  await openOptions(app, 'tasks');
  await app.click(`${FORM} [name="filter-people"][value="none"]`);
  await saveOptions(app);
  await saveOverview(app);
  const saved = await app.preferences();
  assert.deepEqual(optionsOf(saved.dashboard_widgets, 'tasks'), { categories: ['household'], people: ['none'] });
  assert.equal(saved.dashboard_widgets_phone ?? null, null, 'the phone still follows the computer');
  assert.ok(app.asked.some((path) => path.startsWith('/dashboard?') && path.includes('tasks_person=none')));
  await app.page.close();
});

test('Phone: a hidden tile and a filter are saved together, each where it belongs', async () => {
  const app = await start('mobile');
  await edit(app);
  await openOptions(app, 'tasks');
  await app.click(`${FORM} [name="filter-people"][value="none"]`);
  await saveOptions(app);
  await app.click('[data-widget-hide="notes"]');
  await saveOverview(app);
  const saved = await app.preferences();
  assert.deepEqual(optionsOf(saved.dashboard_widgets, 'tasks'), { categories: ['household'], people: ['none'] });
  assert.equal(saved.dashboard_widgets.find((/** @type {any} */ widget) => widget.id === 'notes').visible, true, 'the computer keeps the tile');
  assert.equal(saved.dashboard_widgets_phone.find((/** @type {any} */ widget) => widget.id === 'notes').visible, false);
  await app.page.close();
});

test('Phone: a refused save keeps the edit, and the next one goes through', async () => {
  const app = await start('mobile');
  await edit(app);
  await openOptions(app, 'tasks');
  await app.click(`${FORM} [name="filter-people"][value="none"]`);
  await saveOptions(app);
  app.refused.set('PUT /preferences', 500);
  await app.click('#dashboard-customize-save');
  await app.page.waitForSelector('.toast--danger');
  assert.ok(await app.page.$('#dashboard-widget-grid .widget-wrapper--editing'), 'still editing');
  app.refused.clear();
  await saveOverview(app);
  assert.deepEqual(optionsOf((await app.preferences()).dashboard_widgets, 'tasks'), { categories: ['household'], people: ['none'] });
  await app.page.close();
});

test('Phone: cancelling the edit discards the filter', async () => {
  const app = await start('mobile');
  await edit(app);
  const before = await app.preferences();
  await openOptions(app, 'tasks');
  await app.click(`${FORM} [name="filter-people"][value="none"]`);
  await saveOptions(app);
  await app.click('#dashboard-customize-cancel');
  await app.click('#confirm-modal-ok');
  await app.page.waitForFunction(() => !document.querySelector('#dashboard-widget-grid .widget-wrapper--editing'));
  const after = await app.preferences();
  assert.deepEqual([after.dashboard_widgets, after.dashboard_widgets_phone], [before.dashboard_widgets, before.dashboard_widgets_phone]);
  await app.click('#dashboard-customize-btn');
  await openOptions(app, 'tasks');
  assert.deepEqual(await ticked(app), ['task-category=household'], 'the next edit starts without it');
  await app.page.close();
});
