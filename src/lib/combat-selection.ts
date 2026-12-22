import { create } from 'zustand';

export interface CombatFlashEvent {
  id: string;
  type?: string;
  label?: string;
}

type FlashListener = (ev: CombatFlashEvent) => void;
const flashListeners = new Set<FlashListener>();

/** Notify the combat tracker to trigger a HitEffect flash on a combatant row. */
export function emitCombatFlash(
  id: string,
  type?: string,
  label?: string,
): void {
  const ev: CombatFlashEvent = { id, type, label };
  for (const fn of flashListeners) fn(ev);
}

export function subscribeCombatFlash(fn: FlashListener): () => void {
  flashListeners.add(fn);
  return () => {
    flashListeners.delete(fn);
  };
}

interface CombatSelectionState {
  selectedIds: string[];
  setSelectedIds: (next: string[] | ((prev: string[]) => string[])) => void;
  toggleSelected: (id: string) => void;
  clearSelection: () => void;
}

/**
 * Ephemeral UI selection shared between the Initiative Tracker and utility
 * panels (such as Scratchpad quick-apply) without touching persisted campaign
 * state or cloud sync dirty flags.
 */
export const useCombatSelection = create<CombatSelectionState>((set) => ({
  selectedIds: [],
  setSelectedIds: (next) =>
    set((state) => ({
      selectedIds:
        typeof next === 'function' ? next(state.selectedIds) : next,
    })),
  toggleSelected: (id) =>
    set((state) => ({
      selectedIds: state.selectedIds.includes(id)
        ? state.selectedIds.filter((x) => x !== id)
        : [...state.selectedIds, id],
    })),
  clearSelection: () => set({ selectedIds: [] }),
}));
