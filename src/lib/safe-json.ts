/**
 * Safe JSON parser for untrusted paste/file imports.
 *
 * Enforces an upper size bound before parsing and strips prototype-polluting
 * property names (`__proto__`, `constructor`, `prototype`) at every depth so
 * downstream object spreads and lookups cannot be poisoned by crafted files.
 */

export const MAX_IMPORT_JSON_BYTES = 15 * 1024 * 1024;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type SafeJsonResult =
  | { ok: true; value: unknown }
  | { ok: false; error: string };

export function safeJsonParse(
  raw: string,
  maxChars: number = MAX_IMPORT_JSON_BYTES,
): SafeJsonResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Invalid JSON' };
  }
  if (raw.length > maxChars) {
    return { ok: false, error: 'JSON input is too large to import' };
  }
  try {
    const value: unknown = JSON.parse(raw, (key, val: unknown) =>
      FORBIDDEN_KEYS.has(key) ? undefined : val,
    );
    return { ok: true, value };
  } catch {
    return { ok: false, error: 'Invalid JSON' };
  }
}
