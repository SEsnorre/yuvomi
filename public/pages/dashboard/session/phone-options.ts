/**
 * Module: tile options while a phone's arrangement is edited (fork)
 * Purpose: Yuvomi saves only order and visibility for a phone. The options are offered there too
 *          and saved with the computer's arrangement, so both share one set.
 * Dependencies: ./types.ts, ../widgets.ts.
 */
import type { OverviewSession } from './types.ts';
import type { WidgetConfig } from '../widgets.ts';

const optionsIn = (config: WidgetConfig[], id: string) => config.find((tile) => tile.id === id)?.options;

/** Gives the phone's tiles, about to be edited, the options of the computer's. */
export function takePhoneOptions(ses: OverviewSession): void {
  const desktop = ses.desktopWidgetConfig;
  if (!desktop) return;
  const withOptions = (tile: WidgetConfig): WidgetConfig => ({ ...tile, options: optionsIn(desktop, tile.id) });
  ses.widgetConfig = ses.widgetConfig.map(withOptions);
  ses.savedWidgetConfig = ses.savedWidgetConfig.map(withOptions);
}

/** Saves the arrangement; on a phone, changed options go to the computer's. */
export async function persistWithPhoneOptions(ses: OverviewSession): Promise<void> {
  const { desktopWidgetConfig: desktop, widgetConfig: phone, savedWidgetConfig: saved } = ses;
  const differs = (pick: (tile: WidgetConfig) => unknown) => JSON.stringify(phone.map(pick)) !== JSON.stringify(saved.map(pick));
  if (!desktop || !differs(({ id, options }) => [id, options])) return ses.persistWidgetConfig(phone);

  const next = desktop.map((tile) => ({ ...tile, options: optionsIn(phone, tile.id) }));
  const moved = differs(({ id, visible, order }) => [id, visible, order]);
  try {
    // Saving the phone's tiles ends its edit mode; the options then save as on a computer.
    if (moved) await ses.persistWidgetConfig(phone);
    else Object.assign(ses, { desktopWidgetConfig: null, savedWidgetConfig: desktop });
    await ses.persistWidgetConfig(next);
  } catch (error) {
    if (moved && !ses.desktopWidgetConfig) ses.widgetConfig = ses.savedWidgetConfig;
    else Object.assign(ses, { desktopWidgetConfig: desktop, widgetConfig: phone, savedWidgetConfig: saved });
    throw error;
  }
}
