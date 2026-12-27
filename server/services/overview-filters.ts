/**
 * Module: extra filters of GET /dashboard (fork)
 * Purpose: people, priority, tag and "due by today" for the task blocks, people for the
 *          appointments. The tiles' options send them (public/utils/dashboard-widgets.ts).
 *
 * Kept apart from overview-query.ts, tasks-slices.ts and calendar-event-reader.js, which only
 * call in here, so that updates of the original project seldom touch the same lines.
 *
 * Dependencies: services/task-scope.js, authorize/index.ts. Erasable TS syntax only.
 */

import { normalizeCategoryFilter } from './task-scope.js';
import { asksHouseholdAudience } from '../authorize/index.ts';
import type { OverviewQuery, OverviewViewer } from './overview-query.ts';

const NOBODY = 'none';
const PRIORITIES = ['urgent', 'high', 'medium', 'low', 'none'];

export type TaskFilter = Readonly<{
  /** User ids as strings, and "none" for unassigned tasks. */
  people: readonly string[];
  priorities: readonly string[];
  /** In the spelling of `task_tags.tag_key`. */
  tags: readonly string[];
  dueToday: boolean;
}>;

/** Appointments of these people, within "only mine" (`me`) if that is on too. */
export type EventPeople = Readonly<{ me: number | null; people: readonly string[] }>;

/** Reads the filters from `req.query`; anything that is not a filter is ignored. */
export function overviewFilters(query: OverviewQuery, viewer: OverviewViewer): { tasks: TaskFilter; eventPeople: string[] } {
  const q = query ?? {};
  // A wall is nobody in particular: "me" falls away there, as for `events_scope=mine`.
  const me = viewer.display || asksHouseholdAudience(q) ? '' : String(viewer.userId);
  const people = (raw: unknown): string[] => normalizeCategoryFilter(raw)
    .map((id: string) => (id === 'me' ? me : id))
    .filter((id: string) => id === NOBODY || /^[1-9]\d{0,14}$/.test(id));
  return {
    tasks: {
      people: people(q.tasks_person),
      priorities: normalizeCategoryFilter(q.tasks_priority).filter((priority: string) => PRIORITIES.includes(priority)),
      tags: [...new Set<string>(normalizeCategoryFilter(q.tasks_tag).map((tag: string) => tag.normalize('NFC').toLowerCase()))],
      dueToday: q.tasks_due === 'today',
    },
    eventPeople: people(q.events_person),
  };
}

/** The condition on the task row `t` (starts with " AND ") and its values; the query binds `@today`. */
export function taskFilterWhere(filter?: TaskFilter): { sql: string; binds: Record<string, string> } {
  let sql = '';
  const binds: Record<string, string> = {};
  if (!filter) return { sql, binds };
  const inList = (name: string, values: readonly unknown[]): string => {
    binds[name] = JSON.stringify(values);
    return `IN (SELECT value FROM json_each(@${name}))`;
  };

  const assigned = 'SELECT 1 FROM task_assignments fa WHERE fa.task_id = t.id';
  const ids = filter.people.filter((id) => id !== NOBODY).map(Number);
  const anyOf: string[] = [];
  if (ids.length < filter.people.length) anyOf.push(`NOT EXISTS (${assigned})`);
  if (ids.length) anyOf.push(`EXISTS (${assigned} AND fa.user_id ${inList('fPeople', ids)})`);
  if (anyOf.length) sql += ` AND (${anyOf.join(' OR ')})`;

  if (filter.priorities.length) sql += ` AND t.priority ${inList('fPriorities', filter.priorities)}`;
  if (filter.tags.length) {
    // Every tag has to be there, as in the task list.
    sql += ` AND (SELECT COUNT(DISTINCT ft.tag_key) FROM task_tags ft
                  WHERE ft.task_id = t.id AND ft.tag_key ${inList('fTags', filter.tags)}) = json_array_length(@fTags)`;
  }
  if (filter.dueToday) sql += ' AND t.due_date <= @today';
  return { sql, binds };
}

/** Birthdays belong to no member and have their own switch, so they stay. */
export function eventFitsPeople(event: { birthday_name?: unknown; assigned_users_json?: string | null }, people: readonly string[]): boolean {
  if (event.birthday_name) return true;
  const ids: string[] = JSON.parse(event.assigned_users_json || '[]').map((user: { id: number }) => String(user.id));
  return ids.length ? ids.some((id) => people.includes(id)) : people.includes(NOBODY);
}
