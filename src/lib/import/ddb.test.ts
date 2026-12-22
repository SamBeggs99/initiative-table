import { describe, expect, it } from 'vitest';
import { importDdbJson } from './ddb';

const character = {
  name: 'Kael',
  classes: [{ level: 5, definition: { name: 'Paladin' } }],
  race: { fullName: 'Human' },
  stats: [1, 2, 3, 4, 5, 6].map((id) => ({ id, value: 12 })),
};

describe('importDdbJson wrappers', () => {
  it.each([
    ['bare', character],
    ['{ data }', { data: character }],
    ['{ character }', { character }],
    ['{ data: { character } }', { data: { character } }],
    ['{ success, data: { character } }', { success: true, data: { character, id: 1 } }],
  ])('reads the character from a %s paste', (_label, wrapped) => {
    const result = importDdbJson(JSON.stringify(wrapped), 'camp');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.member.name).toBe('Kael');
      expect(result.unreadFields).not.toContain('name');
    }
  });

  it('ignores prototype-polluting keys in pasted character JSON', () => {
    const raw = JSON.stringify({ ...character }).replace(
      '{',
      '{"__proto__":{"polluted":true},',
    );
    const result = importDdbJson(raw, 'camp');
    expect(result.ok).toBe(true);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });
});
