import { describe, expect, it } from 'vitest';
import {
  SIDE_PANEL_DEFAULT,
  SIDE_PANEL_MAX,
  SIDE_PANEL_MIN,
  clampSidePanelWidth,
  parseSidePanelPrefs,
  shouldSnapClosed,
} from './side-panel';

describe('side panel prefs', () => {
  it('clamps width to the allowed range and rounds it', () => {
    expect(clampSidePanelWidth(10)).toBe(SIDE_PANEL_MIN);
    expect(clampSidePanelWidth(5000)).toBe(SIDE_PANEL_MAX);
    expect(clampSidePanelWidth(300.6)).toBe(301);
    expect(clampSidePanelWidth(NaN)).toBe(SIDE_PANEL_DEFAULT.width);
  });

  it('falls back to defaults for missing, broken or partial storage', () => {
    expect(parseSidePanelPrefs(null)).toEqual(SIDE_PANEL_DEFAULT);
    expect(parseSidePanelPrefs('{nope')).toEqual(SIDE_PANEL_DEFAULT);
    expect(parseSidePanelPrefs('null')).toEqual(SIDE_PANEL_DEFAULT);
    expect(parseSidePanelPrefs('{"collapsed":true,"width":"wide"}')).toEqual({
      ...SIDE_PANEL_DEFAULT,
      collapsed: true,
    });
  });

  it('keeps valid stored values, clamping the width', () => {
    expect(
      parseSidePanelPrefs('{"width":9999,"collapsed":false,"logOpen":false}'),
    ).toEqual({ ...SIDE_PANEL_DEFAULT, width: SIDE_PANEL_MAX, logOpen: false });
  });

  it('reads the left panel independently of the right', () => {
    expect(
      parseSidePanelPrefs('{"leftWidth":100,"leftCollapsed":true}'),
    ).toMatchObject({ leftWidth: SIDE_PANEL_MIN, leftCollapsed: true, width: SIDE_PANEL_DEFAULT.width });
  });

  it('snaps closed only when dragged well past the minimum', () => {
    expect(shouldSnapClosed(SIDE_PANEL_MIN - 10)).toBe(false);
    expect(shouldSnapClosed(SIDE_PANEL_MIN - 100)).toBe(true);
  });
});
