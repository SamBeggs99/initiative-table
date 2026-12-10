/**
 * A seam so code outside the store can say "write any batched save now"
 * without importing the store. LazyOverlay used to import it directly, and
 * that one edge was enough for Rollup to fold five lazy chunks (Dexie, the
 * spell catalogue and friends, about 60 kB) into the entry bundle.
 */
let flush: () => void = () => {};

export function registerSaveFlush(fn: () => void): void {
  flush = fn;
}

export function flushSaves(): void {
  flush();
}
