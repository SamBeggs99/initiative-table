import { describe, expect, it } from 'vitest';
import { safeJsonParse } from './safe-json';

describe('safeJsonParse', () => {
  it('parses valid JSON normally', () => {
    const res = safeJsonParse('{"name":"Strahd","cr":15,"tags":["undead"]}');
    expect(res).toEqual({
      ok: true,
      value: { name: 'Strahd', cr: 15, tags: ['undead'] },
    });
  });

  it('strips prototype-polluting keys at root and nested levels', () => {
    const raw =
      '{"name":"Safe","__proto__":{"polluted":true},"nested":{"constructor":{"prototype":{"evil":1}},"prototype":{"bad":2},"ok":42}}';
    const res = safeJsonParse(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const obj = res.value as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(obj, '__proto__')).toBe(false);
    const nested = obj.nested as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(nested, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(nested, 'prototype')).toBe(false);
    expect(nested.ok).toBe(42);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it('rejects oversized inputs before calling JSON.parse', () => {
    const res = safeJsonParse('{"a":"1234567890"}', 8);
    expect(res).toEqual({
      ok: false,
      error: 'JSON input is too large to import',
    });
  });

  it('returns an error on malformed JSON', () => {
    expect(safeJsonParse('{not json')).toEqual({
      ok: false,
      error: 'Invalid JSON',
    });
  });
});
