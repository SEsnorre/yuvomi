/**
 * Module: tasks sheet, own priority colours (fork)
 * Purpose: each member picks a light and a dark tone per task priority. Stored in the personal
 *          preference module_colors as `third-party-prio-<level>`; styles/list-row.css reads
 *          `--module-third-party-prio-<level>` and falls back to Yuvomi's own tone.
 * Dependencies: lit-html, /settings/components.ts, /settings/preferences-cache.ts,
 *          /utils/module-color-overrides.ts, /utils/color-picker.ts.
 */
import { html } from 'lit-html';
import { t } from '/i18n.js';
import { settingRowTemplate } from '/settings/components.ts';
import { savePreferences, type Preferences } from '/settings/preferences-cache.ts';
import { colorPickerHtml, familyColorOptions, sameColor, wireColorPicker } from '/utils/color-picker.ts';
import { foreign, type Markup } from '/utils/lit-draw.ts';
import { applyModuleColorOverrides, oneAfterAnother, readThemeDeclarations, resolveThemeColor } from '/utils/module-color-overrides.ts';
import { showToast } from '/utils/toast-show.ts';

const LEVELS = [
  { id: 'urgent', labelKey: 'tasks.priorityUrgent' },
  { id: 'high', labelKey: 'tasks.priorityHigh' },
  { id: 'medium', labelKey: 'tasks.priorityMedium' },
  { id: 'low', labelKey: 'tasks.priorityLow' },
] as const;

const SIDES = [
  { id: 'light', labelKey: 'settings.moduleColorsLightLabel' },
  { id: 'dark', labelKey: 'settings.moduleColorsDarkLabel' },
] as const;

const keyOf = (level: string): string => `third-party-prio-${level}`;

/** Yuvomi's own tones, read from the stylesheet so that an update keeps them right. */
function standardTones(): Record<string, { light: string; dark: string }> {
  const maps = readThemeDeclarations();
  return Object.fromEntries(LEVELS.map(({ id }) => [id, {
    light: resolveThemeColor(maps, `--_color-priority-${id}`, 'light') ?? '',
    dark: resolveThemeColor(maps, `--_color-priority-${id}`, 'dark') ?? '',
  }]));
}

export function taskColorsSection(preferences: Preferences): Markup {
  const standard = standardTones();
  return html`
    <section class="settings-section" id="task-priority-colors">
      <h2 class="settings-section__title">${t('tasks.priorityLabel')}</h2>
      <div class="row-carrier settings-group">
        ${LEVELS.map(({ id, labelKey }) => {
          const saved = preferences.module_colors?.[keyOf(id)];
          const tone = { light: saved?.light || standard[id].light, dark: saved?.dark || standard[id].dark };
          const name = `priority-color-${id}`;
          return settingRowTemplate({
            label: t(labelKey),
            labelId: `${name}-label`,
            control: html`<button type="button" class="settings-module-color__toggle" id="${name}-toggle"
                aria-expanded="false" aria-controls="${name}-panel" aria-labelledby="${name}-label ${name}-toggle">
              ${SIDES.map((side) => html`<span class="settings-module-color__dot" data-side="${side.id}" style="--swatch:${tone[side.id]}"></span>`)}
              <i data-lucide="chevron-down" class="icon-sm settings-module-color__chevron" aria-hidden="true"></i>
            </button>`,
            extra: html`<div class="settings-module-color" id="${name}-panel" role="group" aria-labelledby="${name}-label" hidden>
              ${SIDES.map((side) => html`<div class="settings-module-color__side">
                <span class="settings-module-color__theme-label" id="${name}-${side.id}-label">${t(side.labelKey)}</span>
                ${foreign(colorPickerHtml({
                  id: `${name}-${side.id}`,
                  value: tone[side.id],
                  labelledBy: `${name}-${side.id}-label`,
                  options: [{ value: standard[id][side.id], label: t('colorPicker.standard') }, ...familyColorOptions()],
                }))}
              </div>`)}
            </div>`,
          });
        })}
      </div>
    </section>
  `;
}

export function bindTaskColors(container: HTMLElement): void {
  const section = container.querySelector<HTMLElement>('#task-priority-colors');
  if (!section) return;
  wireColorPicker(section);
  const standard = standardTones();
  // One save at a time: a slow older answer must not undo a newer choice.
  const enqueueSave = oneAfterAnother();

  for (const { id } of LEVELS) {
    const name = `priority-color-${id}`;
    const light = section.querySelector<HTMLInputElement>(`#${name}-light`);
    const dark = section.querySelector<HTMLInputElement>(`#${name}-dark`);
    const toggle = section.querySelector<HTMLButtonElement>(`#${name}-toggle`);
    const panel = section.querySelector<HTMLElement>(`#${name}-panel`);
    if (!light || !dark || !toggle || !panel) continue;

    const save = async (): Promise<void> => {
      // Only a tone that differs from Yuvomi's own is stored; the other follows the update.
      const own = {
        light: sameColor(light.value, standard[id].light) ? null : light.value,
        dark: sameColor(dark.value, standard[id].dark) ? null : dark.value,
      };
      try {
        const saved = await savePreferences({ module_colors: { [keyOf(id)]: own.light || own.dark ? own : null } });
        toggle.querySelector('[data-side="light"]')?.setAttribute('style', `--swatch:${light.value}`);
        toggle.querySelector('[data-side="dark"]')?.setAttribute('style', `--swatch:${dark.value}`);
        applyModuleColorOverrides(saved?.data?.module_colors);
        showToast(t('settings.tasksDefaultsSaved'), 'success');
      } catch {
        showToast(t('settings.preferenceSaveFailed'), 'danger');
      }
    };

    light.addEventListener('change', () => enqueueSave(save));
    dark.addEventListener('change', () => enqueueSave(save));
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
    });
  }
}
