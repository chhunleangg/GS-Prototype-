import { useCallback, useState } from 'react';

export type WidgetId = 'today' | 'kpis' | 'live';

export interface WidgetDef {
  id: WidgetId;
  label: string;
  sub: string;
}

/**
 * Every Overview widget, in page order. The Overview is the day's to-do; charts and analysis
 * are on the Management page.
 */
export const WIDGETS: WidgetDef[] = [
  {
    id: 'today',
    label: 'Needs attention',
    sub: 'Late jobs, arrivals, customs, container loading and invoicing to do',
  },
  { id: 'kpis', label: 'Month totals', sub: 'Shipments, imports, exports and customs cleared' },
  { id: 'live', label: 'Live Consignments Tracking', sub: 'Shipments on the move right now' },
];

/** The widgets one person can pick from (every one, whatever their access). */
export const widgetsFor = (_canProfit: boolean) => WIDGETS;

// Every widget shows until someone switches it off in Edit widgets.
export const shownByDefault = (_id: WidgetId, _canProfit: boolean) => true;

type Choices = Partial<Record<WidgetId, boolean>>;
const key = (userId: string) => `gs:overview-widgets:${userId}`;

function read(userId: string): Choices {
  try {
    const stored = JSON.parse(localStorage.getItem(key(userId)) ?? '{}') as Record<string, boolean>;
    // Choices for widgets that no longer exist (the old chart cards) are dropped.
    return Object.fromEntries(
      Object.entries(stored).filter(([id]) => WIDGETS.some((w) => w.id === id)),
    ) as Choices;
  } catch {
    return {};
  }
}

/**
 * Which Overview widgets this person shows, kept in this browser per user. Only the ones they
 * changed are stored, so a widget added to the Overview later shows by default.
 */
export function useOverviewWidgets(userId: string, canProfit: boolean) {
  const [choices, setChoices] = useState(() => read(userId));
  const save = (next: Choices) => {
    setChoices(next);
    try {
      if (Object.keys(next).length) localStorage.setItem(key(userId), JSON.stringify(next));
      else localStorage.removeItem(key(userId));
    } catch {
      /* private window: the choice lasts until the page reloads */
    }
  };
  const shown = useCallback(
    (id: WidgetId) => choices[id] ?? shownByDefault(id, canProfit),
    [choices, canProfit],
  );
  const toggle = (id: WidgetId) => {
    const on = !shown(id);
    // Back to its default: forget the choice rather than store it.
    const { [id]: _was, ...rest } = choices;
    save(on === shownByDefault(id, canProfit) ? rest : { ...rest, [id]: on });
  };
  return {
    shown,
    toggle,
    reset: () => save({}),
    customized: Object.keys(choices).length > 0,
  };
}
