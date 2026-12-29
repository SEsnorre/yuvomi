/**
 * Behaviour tests of the own priority colours (public/settings/pages/personal-task-colors.ts):
 * what Settings > Modules > Tasks shows, sends and applies.
 *
 * Run: npm run build:browser-tests && node --test fork/task-colors.browser.test.js
 */
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness } from '../test/document-guards-harness.js';
import { openSheetPage, refusal, PREFERENCES } from '../test/settings-sheet-harness.js';

process.env.DB_PATH = process.env.DB_PATH || ':memory:';

/** @type {Awaited<ReturnType<typeof startHarness>>} */
let harness;
/** @type {Awaited<ReturnType<typeof openSheetPage>>} */
let sheet;

before(async () => {
  harness = await startHarness();
  sheet = await openSheetPage(harness);
}, { timeout: 120_000 });

afterEach(async () => {
  assert.deepEqual(await sheet.finish(), [], 'the page reported errors');
}, { timeout: 60_000 });

after(async () => { await harness?.close(); }, { timeout: 60_000 });

/** Opens the tasks sheet as a member with these saved colours, in the light theme. @param {object} [colors] */
async function open(colors = {}) {
  await sheet.page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  sheet.answer('GET /preferences', { data: { ...PREFERENCES, module_colors: colors } });
  await sheet.open('/settings/modules/tasks', { role: 'member' });
  // Where the app's own page has the rule that reads the chosen colours.
  await sheet.page.addStyleTag({ url: '/styles/list-row.css' });
}

/** The chosen tone. @param {string} level @param {string} side */
const tone = async (level, side) => (await sheet.see(`#priority-color-${level}-${side}`)).value.toLowerCase();

/** The tone the app paints this priority with. @param {string} level */
const painted = (level) => sheet.page.evaluate((name) => {
  const probe = document.createElement('i');
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return `#${(color.match(/\d+/g) ?? []).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
}, `--color-priority-${level}`);

/** Chooses a swatch by its place and returns its colour. @param {string} level @param {string} side @param {number} place */
const choose = (level, side, place) => sheet.page.evaluate((label, n) => {
  const swatch = /** @type {HTMLElement} */ (document.querySelectorAll(`[aria-labelledby="${label}"] .color-swatch`)[n]);
  swatch.click();
  return swatch.dataset.color ?? '';
}, `priority-color-${level}-${side}-label`, place);

test('a member sees their saved tone, and Yuvomi\'s own for the rest', async () => {
  await open({ 'third-party-prio-urgent': { light: '#112233' } });
  assert.equal(await tone('urgent', 'light'), '#112233');
  assert.equal(await tone('urgent', 'dark'), '#fca5a5');
  assert.equal(await tone('low', 'light'), '#5f5e5a');
  assert.equal(await painted('low'), '#5f5e5a', 'untouched priorities keep their colour');
});

test('each theme paints its own saved tone', async () => {
  const colors = { 'third-party-prio-urgent': { light: '#112233', dark: '#ddeeff' } };
  await open(colors);
  // The app does this at sign-in, which this page skips.
  await sheet.page.evaluate(`import('/utils/module-color-overrides.js').then((m) => m.applyModuleColorOverrides(${JSON.stringify(colors)}))`);
  assert.equal(await painted('urgent'), '#112233');
  await sheet.page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  assert.equal(await painted('urgent'), '#ddeeff');
});

// The add-on this page replaces writes "initial" for every priority without a colour of its own.
test('a colour that was cleared falls back to Yuvomi\'s own', async () => {
  await open();
  await sheet.page.evaluate(() => document.documentElement.style.setProperty('--module-third-party-prio-low', 'initial'));
  const background = await sheet.page.evaluate(() => {
    const dot = document.createElement('i');
    dot.className = 'priority-dot priority-dot--low';
    document.body.append(dot);
    const { backgroundColor } = getComputedStyle(dot);
    dot.remove();
    return backgroundColor;
  });
  assert.equal(background, 'rgb(95, 94, 90)');
});

test('each priority folds open on its own', async () => {
  await open();
  assert.equal((await sheet.see('#priority-color-high-panel')).shown, false);
  await sheet.click('#priority-color-high-toggle');
  assert.equal((await sheet.see('#priority-color-high-panel')).shown, true);
  assert.equal((await sheet.see('#priority-color-high-toggle')).attrs['aria-expanded'], 'true');
  assert.equal((await sheet.see('#priority-color-low-panel')).shown, false);
});

test('a chosen colour is saved for that theme only, and shows at once', async () => {
  await open();
  const swatch = await sheet.page.evaluate(() => /** @type {HTMLElement} */ (document.querySelectorAll('[aria-labelledby="priority-color-high-light-label"] .color-swatch')[1]).dataset.color ?? '');
  sheet.answer('PUT /preferences', { data: { module_colors: { 'third-party-prio-high': { light: swatch } } } });
  assert.equal(await choose('high', 'light', 1), swatch);
  assert.deepEqual((await sheet.writes()).map(({ body }) => body), [{ module_colors: { 'third-party-prio-high': { light: swatch, dark: null } } }]);
  assert.deepEqual(await sheet.toast(), ['success', await sheet.t('settings.tasksDefaultsSaved')]);
  assert.equal(await painted('high'), swatch.toLowerCase());
});

test('the standard colour is the way back: nothing of one\'s own is left', async () => {
  await open({ 'third-party-prio-high': { light: '#112233' } });
  sheet.answer('PUT /preferences', { data: { module_colors: {} } });
  await choose('high', 'light', 0);
  assert.deepEqual((await sheet.writes()).map(({ body }) => body), [{ module_colors: { 'third-party-prio-high': null } }]);
  await sheet.toast();
  assert.equal(await painted('high'), '#b4400e');
});

test('a refused save is said and changes nothing on the page', async () => {
  await open();
  sheet.answer('PUT /preferences', refusal(undefined, 500), 500);
  await choose('low', 'light', 1);
  assert.deepEqual(await sheet.toast(), ['danger', await sheet.t('settings.preferenceSaveFailed')]);
  assert.equal(await painted('low'), '#5f5e5a');
});
