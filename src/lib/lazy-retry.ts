import { createElement, lazy, type ComponentType } from 'react';

/**
 * React.lazy remembers a failed import for the life of the page: once the
 * chunk for, say, the encounter library fails to download (the venue wifi
 * dropped), every later attempt rethrows the same error without fetching.
 * That made "try again" impossible short of a reload, and a reload offline is
 * a blank page.
 *
 * `lazyRetry` is React.lazy with a reset. A failed loader registers itself,
 * and `retryFailedChunks()` swaps each one for a fresh lazy component so the
 * next render fetches again.
 */
const failed = new Set<() => void>();

export function retryFailedChunks(): void {
  for (const reset of failed) reset();
  failed.clear();
}

// Same shape as React.lazy's own signature, so call sites infer identically.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): T {
  const make = () =>
    lazy(() =>
      factory().catch((err: unknown) => {
        failed.add(reset);
        throw err;
      }),
    );
  let current = make();
  function reset() {
    current = make();
  }
  function LazyRetry(props: object) {
    return createElement(current as unknown as ComponentType<object>, props);
  }
  return LazyRetry as unknown as T;
}
