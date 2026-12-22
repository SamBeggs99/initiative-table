import { create } from 'zustand';

/**
 * Which combatant the stat block pane is showing. Null means "whoever has the
 * turn". It is its own small store because the dock, the tracker and the pane
 * all touch it, and none of the rest of the table should re-render for it.
 * Never persisted: it is a glance, not data.
 */
interface InspectState {
  id: string | null;
  /** Set when something outside the tracker asked to see a sheet. */
  requested: boolean;
  setInspected: (id: string | null) => void;
  requestInspect: (id: string) => void;
  clearRequest: () => void;
}

export const useInspect = create<InspectState>((set) => ({
  id: null,
  requested: false,
  setInspected: (id) => set({ id }),
  requestInspect: (id) => set({ id, requested: true }),
  clearRequest: () => set({ requested: false }),
}));
