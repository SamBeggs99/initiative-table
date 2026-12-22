import { useCallback, useEffect, useState } from 'react';

/**
 * The panes either side of the tracker are reference, not the work: some
 * sessions want them wide open, some want them out of the way. Their widths,
 * whether each is folded away, and which log section shows are the DM's to
 * set, and they persist on this device between sessions.
 */
export interface SidePanelPrefs {
  /** Right pane: the stat block. */
  width: number;
  collapsed: boolean;
  /** Whether the scratchpad / log section of the Trackers tab is unfolded. */
  logOpen: boolean;
  /** Which tab the bottom section shows. */
  bottomTab: 'scratch' | 'log';
  /** Left pane: the DM dock. */
  leftWidth: number;
  leftCollapsed: boolean;
}

export const SIDE_PANEL_MIN = 200;
export const SIDE_PANEL_MAX = 560;
export const SIDE_PANEL_DEFAULT: SidePanelPrefs = {
  width: 365,
  collapsed: false,
  logOpen: true,
  bottomTab: 'scratch',
  leftWidth: 305,
  leftCollapsed: false,
};

/**
 * Dragging a panel this far past its minimum folds it to its rail, so the
 * same gesture that narrows a panel also puts it away.
 */
export const SIDE_PANEL_SNAP = 64;

/** Whether a drag has gone far enough below the minimum to mean "close it". */
export function shouldSnapClosed(rawWidth: number): boolean {
  return rawWidth < SIDE_PANEL_MIN - SIDE_PANEL_SNAP;
}

// Renamed with the cockpit layout: widths saved for the old panels, which held
// different things, would open the new ones at the wrong size.
const STORAGE_KEY = 'dmmt.cockpitPanes';

export function clampSidePanelWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDE_PANEL_DEFAULT.width;
  return Math.round(Math.min(SIDE_PANEL_MAX, Math.max(SIDE_PANEL_MIN, width)));
}

/** Read stored prefs, falling back field by field so a bad value costs only itself. */
export function parseSidePanelPrefs(raw: string | null): SidePanelPrefs {
  if (!raw) return SIDE_PANEL_DEFAULT;
  try {
    const p = JSON.parse(raw) as Partial<SidePanelPrefs> | null;
    if (!p || typeof p !== 'object') return SIDE_PANEL_DEFAULT;
    return {
      width:
        typeof p.width === 'number'
          ? clampSidePanelWidth(p.width)
          : SIDE_PANEL_DEFAULT.width,
      collapsed:
        typeof p.collapsed === 'boolean' ? p.collapsed : SIDE_PANEL_DEFAULT.collapsed,
      logOpen: typeof p.logOpen === 'boolean' ? p.logOpen : SIDE_PANEL_DEFAULT.logOpen,
      bottomTab:
        p.bottomTab === 'log' || p.bottomTab === 'scratch'
          ? p.bottomTab
          : SIDE_PANEL_DEFAULT.bottomTab,
      leftWidth:
        typeof p.leftWidth === 'number'
          ? clampSidePanelWidth(p.leftWidth)
          : SIDE_PANEL_DEFAULT.leftWidth,
      leftCollapsed:
        typeof p.leftCollapsed === 'boolean'
          ? p.leftCollapsed
          : SIDE_PANEL_DEFAULT.leftCollapsed,
    };
  } catch {
    return SIDE_PANEL_DEFAULT;
  }
}

function readPrefs(): SidePanelPrefs {
  try {
    return parseSidePanelPrefs(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return SIDE_PANEL_DEFAULT;
  }
}

export function useSidePanelPrefs(): [
  SidePanelPrefs,
  (patch: Partial<SidePanelPrefs>) => void,
] {
  const [prefs, setPrefs] = useState<SidePanelPrefs>(readPrefs);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Private mode or full storage: the panel still works, it just forgets.
    }
  }, [prefs]);

  const update = useCallback((patch: Partial<SidePanelPrefs>) => {
    setPrefs((p) => ({
      ...p,
      ...patch,
      width: patch.width != null ? clampSidePanelWidth(patch.width) : p.width,
      leftWidth:
        patch.leftWidth != null ? clampSidePanelWidth(patch.leftWidth) : p.leftWidth,
    }));
  }, []);

  return [prefs, update];
}
