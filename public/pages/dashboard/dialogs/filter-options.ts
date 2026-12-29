/**
 * Module: filters among the options of the Tasks and Calendar tiles (fork)
 * Purpose: people, priority, tag and "due by today" for the overview. The dialog opens at once;
 *          the choices follow when they are loaded. Until then, and if loading fails, the saved
 *          filters stay as they are. dashboardQuery() sends them, services/overview-filters.ts
 *          reads them.
 * Dependencies: lit-html, /api.js, /i18n.js, /components/modal.js, /utils/lit-draw.ts.
 */
import { html, nothing } from 'lit-html';
import { api } from '/api.js';
import { t } from '/i18n.js';
import { swapFieldsKeepingDirtyBase } from '/components/modal/index.ts';
import { draw } from '/utils/lit-draw.ts';
import type { WidgetOptions } from '../widgets.ts';

type FilterKey = 'people' | 'priorities' | 'tags' | 'due_today';
type FilterGroup = { key: FilterKey; label: string; choices: Array<[value: string, name: string]> };
type FilterOptions = Pick<WidgetOptions, FilterKey>;
type Member = { id: number; display_name: string };

/** As many values of one option as the server stores. */
const MAX_VALUES = 50;
const KEYS: FilterKey[] = ['people', 'priorities', 'tags', 'due_today'];

/** Where the filters go in the form of the dialog. */
export const filterOptionsSlot = html`<div data-filter-options hidden></div>`;

function peopleGroup(label: string, members: Member[], first: FilterGroup['choices'] = []): FilterGroup {
  const people = members.map(({ id, display_name }): [string, string] => [String(id), display_name]);
  return { key: 'people', label, choices: members.length > 1 ? [...first, ...people, ['none', t('calendar.filterUnassigned')]] : [] };
}

async function loadGroups(widget: string): Promise<FilterGroup[]> {
  // The calendar has "assigned to me" as a choice of its own already.
  if (widget === 'calendar') return [peopleGroup(t('calendar.filtersPeople'), (await api.get('/family/members')).data)];
  const [{ users }, { data: tags }] = await Promise.all([api.get('/tasks/meta/options'), api.get('/tasks/tags')]);
  return [
    peopleGroup(t('tasks.filterGroupPerson'), users, [['me', t('tasks.assignedToMe')]]),
    { key: 'priorities', label: t('tasks.filterGroupPriority'), choices: [
      ['urgent', t('tasks.priorityUrgent')], ['high', t('tasks.priorityHigh')], ['medium', t('tasks.priorityMedium')],
      ['low', t('tasks.priorityLow')], ['none', t('tasks.priorityNone')],
    ] },
    { key: 'tags', label: t('tasks.filterGroupTag'), choices: tags.map(({ tag }: { tag: string }) => [tag, tag]) },
    { key: 'due_today', label: t('tasks.filterGroupShow'), choices: [['yes', t('tasks.filterDueToday')]] },
  ];
}

const fields = (groups: FilterGroup[], saved: FilterOptions) => groups.map(({ key, label, choices }) => {
  const picked = key === 'due_today' ? [saved.due_today ? 'yes' : ''] : (saved[key] ?? []).map((value) => String(value).toLowerCase());
  return choices.length ? html`
    <fieldset class="form-group widget-options__group">
      <legend class="form-label">${label}</legend>
      <div class="widget-options__filters">${choices.map(([value, name]) => html`
        <label class="widget-options__choice">
          <input type="checkbox" name="filter-${key}" .value=${value} ?checked=${picked.includes(value.toLowerCase())}>
          <span>${name}</span>
        </label>`)}</div>
    </fieldset>` : nothing;
});

/**
 * Fills the slot of the open dialog.
 *
 * @param panel the dialog
 * @param widget the tile
 * @param saved its options so far
 * @returns reads the filters to save
 */
export function wireFilterOptions(panel: Element, widget: string, saved: WidgetOptions): () => FilterOptions {
  if (widget !== 'tasks' && widget !== 'calendar') return () => ({});
  const slot = panel.querySelector<HTMLElement>('[data-filter-options]');
  let loaded = false;
  if (slot) {
    loadGroups(widget).then((groups) => {
      // The dialog starts at its first field. If the filters now stand before it and nobody has
      // gone elsewhere in the form yet, it starts at the filters.
      const form = panel.querySelector('#widget-options-form');
      const first = form?.querySelector('input');
      const atStart = Boolean(first && (slot.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)
        && (document.activeElement === first || !form?.contains(document.activeElement)));
      swapFieldsKeepingDirtyBase(panel, () => draw(slot, html`${fields(groups, saved)}`));
      loaded = true;
      slot.hidden = false;
      if (atStart) {
        slot.querySelector('input')?.focus({ preventScroll: true });
        slot.scrollIntoView({ block: 'start' });
      }
    }).catch(() => {
      draw(slot, html`<p class="widget-options__hint" role="status">${t('dashboard.loadError')}</p>`);
      slot.hidden = false;
    });
  }
  return () => {
    if (!loaded || !slot) return Object.fromEntries(KEYS.filter((key) => saved[key]).map((key) => [key, saved[key]]));
    const picked: FilterOptions = {};
    for (const key of KEYS) {
      const values = [...slot.querySelectorAll<HTMLInputElement>(`input[name="filter-${key}"]:checked`)].map((el) => el.value);
      if (!values.length) continue;
      if (key === 'due_today') picked.due_today = true;
      else picked[key] = values.slice(0, MAX_VALUES);
    }
    return picked;
  };
}
