/**
 * API tests of the fork's filters: "Unassigned" in the task list, and people, priority, tag
 * and "due by today" for the overview (server/services/overview-filters.ts).
 *
 * Run: node --test fork/filters.api.test.js
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import test, { mock } from 'node:test';
import Database from '../server/utils/sqlite-driver.js';
import { buildMigratedDatabase } from '../test/helpers/migrated-database.js';

process.env.DB_PATH = ':memory:';
process.env.SESSION_SECRET = 'fork-filters-api-test-secret';

const { MIGRATIONS, get, _setTestDatabase } = await import('../server/db.js');
const { createCalendarApp } = await import('../test/calendar-app.js');
const { default: tasksRouter } = await import('../server/routes/tasks/index.ts');

const db = buildMigratedDatabase(Database, MIGRATIONS);
const moduleDatabase = get();
_setTestDatabase(db);
moduleDatabase.close();
db.prepare("INSERT OR REPLACE INTO sync_config (key, value) VALUES ('household_timezone', 'Europe/Berlin')").run();

/** @param {string} sql @param {...any} values */
const insert = (sql, ...values) => Number(db.prepare(sql).run(...values).lastInsertRowid);
const user = (/** @type {string} */ name) => insert(
  "INSERT INTO users (username, display_name, password_hash, avatar_color, role) VALUES (?, ?, 'hash', '#007AFF', 'admin')", name, name);
const ANNA = user('anna');
const BEN = user('ben');

/** @param {string} title @param {{ who?: number[], priority?: string, due?: string | null, tags?: string[] }} options */
function addTask(title, { who = [], priority = 'none', due = null, tags = [] }) {
  const id = insert("INSERT INTO tasks (title, priority, due_date, visibility, created_by, assigned_to) VALUES (?, ?, ?, 'all', ?, ?)",
    title, priority, due, ANNA, who[0] ?? null);
  for (const person of who) insert('INSERT INTO task_assignments (task_id, user_id) VALUES (?, ?)', id, person);
  for (const tag of tags) insert('INSERT INTO task_tags (task_id, tag, tag_key) VALUES (?, ?, ?)', id, tag, tag.toLowerCase());
}
addTask('for Anna', { who: [ANNA], priority: 'high', due: '2026-10-28', tags: ['Garden'] });
addTask('for Ben', { who: [BEN], priority: 'urgent', due: '2026-10-29', tags: ['Garden', 'House'] });
addTask('for nobody', { priority: 'low' });

/** @param {string} title @param {number[]} who @param {string} hour */
function addEvent(title, who, hour) {
  const id = insert("INSERT INTO calendar_events (title, start_datetime, end_datetime, all_day, visibility, created_by) VALUES (?, ?, ?, 0, 'all', ?)",
    title, `2026-10-29T${hour}:00`, `2026-10-29T${hour}:30`, ANNA);
  for (const person of who) insert('INSERT INTO event_assignments (event_id, user_id) VALUES (?, ?)', id, person);
  return id;
}
addEvent('with Anna', [ANNA], '09');
addEvent('with Ben', [BEN], '10');
addEvent('with nobody', [], '11');
insert('INSERT INTO birthdays (name, birth_date, created_by, calendar_event_id) VALUES (?, ?, ?, ?)',
  'Oma', '1950-10-29', ANNA, addEvent('Birthday', [], '12'));

let method = 'session';
const app = await createCalendarApp({
  mount: ['dashboard'],
  auth: (req, _res, next) => {
    Object.assign(req, { authUserId: ANNA, authRole: 'admin', authMethod: method, session: { userId: ANNA, role: 'admin' } });
    next();
  },
  after: [['/api/v1/tasks', tasksRouter]],
});
const server = http.createServer(app);
await new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(undefined)); });
const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/api/v1`;

test.after(async () => {
  await new Promise((resolve) => { server.close(resolve); });
  db.close();
});

/** @param {string} path */
async function request(path) {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-28T08:00:00Z') });
  try {
    return await fetch(base + path);
  } finally {
    mock.timers.reset();
  }
}
/** @param {string} path @returns {Promise<any>} */
async function getJson(path) {
  const res = await request(path);
  assert.equal(res.status, 200, `${path}: ${res.status}`);
  return res.json();
}
const list = async (/** @type {string} */ query) => (await getJson(`/tasks?${query}`)).data.map((/** @type {any} */ task) => task.title).sort();
const overview = (/** @type {string} */ query) => getJson(`/dashboard?${query}`);
const tasks = async (/** @type {string} */ query) => (await overview(query)).urgentTasks.map((/** @type {any} */ task) => task.title).sort();
const events = async (/** @type {string} */ query) => (await overview(query)).upcomingEvents.map((/** @type {any} */ event) => event.title);

const ALL_TASKS = ['for Anna', 'for Ben', 'for nobody'];
const ALL_EVENTS = ['with Anna', 'with Ben', 'with nobody', 'Birthday'];

test('the task list knows "nobody", alone and together with a person', async () => {
  assert.deepEqual(await list('unassigned=1'), ['for nobody']);
  assert.deepEqual(await list(`unassigned=1&assigned_to=${ANNA}`), ['for Anna', 'for nobody']);
  assert.deepEqual(await list(`assigned_to=${BEN}`), ['for Ben']);
  assert.deepEqual(await list(''), ALL_TASKS);
});

test('the counts of the statistics follow "nobody" too', async () => {
  const open = async (/** @type {string} */ query) => (await getJson(`/tasks/stats?${query}`)).data.counts.open;
  assert.equal(await open(''), 3);
  assert.equal(await open('unassigned=1'), 1);
  assert.equal(await open(`unassigned=1&assigned_to=${BEN}`), 2);
});

test('the task list still refuses what is no person', async () => {
  for (const value of ['abc', '0', '-1', 'none']) assert.equal((await request(`/tasks?assigned_to=${value}`)).status, 400, value);
});

test('without filters the overview shows everything', async () => {
  assert.deepEqual(await tasks(''), ALL_TASKS);
  assert.deepEqual(await events(''), ALL_EVENTS);
});

test('the overview filters tasks by person, "me" and "nobody"', async () => {
  assert.deepEqual(await tasks('tasks_person=none'), ['for nobody']);
  assert.deepEqual(await tasks('tasks_person=me'), ['for Anna']);
  assert.deepEqual(await tasks(`tasks_person=${BEN}&tasks_person=none`), ['for Ben', 'for nobody']);
});

test('two priorities widen, two tags narrow, whatever their case', async () => {
  assert.deepEqual(await tasks('tasks_priority=urgent&tasks_priority=low'), ['for Ben', 'for nobody']);
  assert.deepEqual(await tasks('tasks_tag=GARDEN'), ['for Anna', 'for Ben']);
  assert.deepEqual(await tasks('tasks_tag=garden&tasks_tag=House'), ['for Ben']);
});

test('"due by today" leaves out tomorrow and tasks without a date', async () => {
  assert.deepEqual(await tasks('tasks_due=today'), ['for Anna']);
});

test('the filters narrow each other, and the counts follow the list', async () => {
  const body = await overview('tasks_tag=garden&tasks_person=me');
  assert.deepEqual(body.urgentTasks.map((/** @type {any} */ task) => task.title), ['for Anna']);
  assert.equal(body.openTaskCount, 1);
  assert.deepEqual(body.memberTodayTasks, [{ user_id: ANNA, open_count: 1 }]);
  assert.deepEqual(await tasks('tasks_category=nothing-like-it&tasks_person=me'), [], 'Yuvomi\'s own category filter still counts');
});

test('the overview filters appointments by person and keeps birthdays', async () => {
  const body = await overview(`events_person=${ANNA}`);
  assert.deepEqual(body.upcomingEvents.map((/** @type {any} */ event) => event.title), ['with Anna', 'Birthday']);
  assert.deepEqual(body.weekEvents.map((/** @type {any} */ event) => event.title), ['with Anna', 'Birthday']);
  assert.ok(body.familyEvents.some((/** @type {any} */ event) => event.title === 'with Ben'), 'the Family card shows everyone');
  assert.deepEqual(await events('events_person=none'), ['with nobody', 'Birthday']);
  assert.deepEqual(await events(`events_person=${BEN}&events_person=none`), ['with Ben', 'with nobody', 'Birthday']);
  assert.deepEqual(await events(`events_person=${BEN}&events_scope=mine`), [], 'both have to fit');
  assert.deepEqual(await events(`events_person=${ANNA}&events_birthdays=hide`), ['with Anna']);
});

test('a birthday that came back from another calendar stays as well', async () => {
  const series = addEvent('Birthday of Opa', [], '13');
  const moved = addEvent('Opa, moved', [], '14');
  const birthday = insert('INSERT INTO birthdays (name, birth_date, created_by, calendar_event_id) VALUES (?, ?, ?, ?)', 'Opa', '1948-10-29', ANNA, series);
  const imported = db.prepare("UPDATE calendar_events SET external_source = 'apple', external_calendar_id = ? WHERE id = ?");
  imported.run('opa', series);
  imported.run('opa::20261029', moved);
  try {
    assert.deepEqual(await events(`events_person=${ANNA}`), ['with Anna', 'Birthday', 'Birthday of Opa', 'Opa, moved']);
  } finally {
    db.prepare('DELETE FROM birthdays WHERE id = ?').run(birthday);
    db.prepare('DELETE FROM calendar_events WHERE id IN (?, ?)').run(series, moved);
  }
});

test('on a wall there is no "me": the filter falls away instead of hiding everything', async () => {
  const mine = ['me', 'none', String(BEN)];
  const everyChoice = [mine.slice(0, 1), mine.slice(0, 2), mine];
  const asked = (/** @type {string} */ key, /** @type {string[]} */ people) => people.map((id) => `${key}=${id}`).join('&');
  for (const people of everyChoice) {
    assert.deepEqual(await tasks(`${asked('tasks_person', people)}&audience=household`), ALL_TASKS, people.join());
    assert.deepEqual(await events(`${asked('events_person', people)}&audience=household`), ALL_EVENTS, people.join());
  }
  assert.deepEqual(await tasks('tasks_person=none&audience=household'), ['for nobody'], 'without "me" the filter counts');
  method = 'display';
  try {
    for (const people of everyChoice) assert.deepEqual(await tasks(asked('tasks_person', people)), ALL_TASKS, people.join());
  } finally {
    method = 'session';
  }
});

test('what is not a filter is ignored, never an error', async () => {
  for (const query of ['tasks_person=nonsense', 'tasks_person=0', 'tasks_priority=nonsense', 'tasks_due=tomorrow', 'tasks_person=', 'tasks_tag=']) {
    assert.deepEqual(await tasks(query), ALL_TASKS, query);
  }
  assert.deepEqual(await events('events_person=nonsense'), ALL_EVENTS);
});
