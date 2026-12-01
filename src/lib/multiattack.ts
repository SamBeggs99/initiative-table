import type { Entry } from '../types';

/**
 * Multiattack, read as a routine instead of a sentence.
 *
 * A 5e Multiattack is prose — "the owlbear makes two attacks: one with its
 * beak and one with its claws" — so running one meant reading the sentence
 * and then clicking Beak and Claws yourself, every round, for every monster.
 * The parts are already there in the text and in the creature's own action
 * list; this reads them out so one click can write the whole routine.
 *
 * Nothing is stored. The routine is derived from the description and the
 * actions beside it, which means the whole synced catalogue gains it at once
 * with no migration, and a creature whose wording does not parse keeps
 * behaving exactly as it did — the prose still prints, the chip still logs.
 */
export interface RoutinePart {
  /** The action's name exactly as the creature prints it. */
  action: string;
  count: number;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/** A routine of more than this many attacks is a misread, not a monster. */
const MAX_COUNT = 20;

/**
 * Where the routine stops and something else starts.
 *
 * Two things follow the attacks and are not attacks.
 *
 * Alternatives: a lich "makes four Arcane Death Burst attacks, or it makes
 * three and one Death-Infused Rod attack. It can replace one attack with a
 * use of Spellcasting." Read whole, that is ten attacks, which is not a thing
 * the lich can do — the branches are choices, not additions.
 *
 * Riders: a shambling mound "takes two slam attacks. If both attacks hit one
 * Medium or smaller creature, the target is grappled (escape DC 15), and the
 * shambling mound uses Engulf." The Engulf is a consequence of hitting, not a
 * third attack, and the DC sitting in front of it is not a count.
 *
 * Either way only the text before the first marker is read: the line the DM
 * runs by default. The full prose still prints on the sheet for the rest.
 *
 * "or" is taken at face value, because the choice it offers is as often
 * between two attack names as between two whole clauses — a blood hag "makes
 * three Claw or Blood Bolt attacks", which is three attacks, not six. The
 * innocent "a Medium or smaller target" is reached only inside the rider that
 * "if" has already cut away.
 */
const ROUTINE_END = [
  /\bor\b/,
  /\bif\b/,
  /\bcan\s+replace\b/,
  /\bsubstitute\b/,
  /\bcombination\b/,
  /\binstead\s+of\b/,
  /\brather\s+than\b/,
  /\bin\s+place\s+of\b/,
];

function primaryClause(src: string): string {
  let cut = src.length;
  for (const re of ROUTINE_END) {
    const m = re.exec(src);
    if (m && m.index < cut) cut = m.index;
  }
  return src.slice(0, cut);
}

function normalize(s: string): string {
  return s
    .replace(/[−–—]/g, '-')
    .replace(/ /g, ' ')
    .toLowerCase();
}

export function isMultiattack(entry: Pick<Entry, 'name'>): boolean {
  return /^\s*multiattack\b/i.test(entry.name);
}

function isWordChar(c: string): boolean {
  return /[a-z0-9]/.test(c);
}

/**
 * Plural and singular both appear: an action printed as "Claw" is referred to
 * as "two with its claws" one line below it.
 */
function nameVariants(name: string): string[] {
  const base = normalize(name).trim();
  if (!base) return [];
  const out = new Set<string>([base]);
  if (base.endsWith('s')) out.add(base.slice(0, -1));
  else if (/(?:x|z|ch|sh)$/.test(base)) out.add(`${base}es`);
  else out.add(`${base}s`);
  return [...out];
}

/** Every standalone occurrence of `needle`, by start index. */
function occurrencesOf(haystack: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let from = 0; ; ) {
    const i = haystack.indexOf(needle, from);
    if (i === -1) return out;
    const before = i === 0 ? '' : haystack[i - 1]!;
    const after = haystack[i + needle.length] ?? '';
    if (!isWordChar(before) && !isWordChar(after)) out.push(i);
    from = i + 1;
  }
}

/**
 * How many times the attack named at `index` is made.
 *
 * The number that governs an attack is the last one before it inside the same
 * clause, which is why the segment is cut at the nearest `.`, `:` or `;`
 * first. That cut is what keeps the leading total out of the count: in "makes
 * three attacks: one with its bite and two with its claws" the colon puts
 * "three" out of reach, leaving "one" for the bite and "two" for the claws.
 *
 * No number at all means once — "the lich uses Lich's Gaze" is one use.
 */
function countBefore(src: string, index: number): number {
  const before = src.slice(0, index);
  // "then" starts a new step of the same routine, so it closes the clause as
  // firmly as a full stop does — without it, "two Slam attacks, then Engulf"
  // hands the Engulf the Slams' two.
  let lastThen = -1;
  const thenRe = /\bthen\b/g;
  for (let m = thenRe.exec(before); m; m = thenRe.exec(before)) {
    lastThen = m.index + m[0].length - 1;
  }
  const clauseStart = Math.max(
    before.lastIndexOf('.'),
    before.lastIndexOf(':'),
    before.lastIndexOf(';'),
    lastThen,
  );
  const segment = before
    .slice(clauseStart + 1)
    // A save or escape DC is the one number in this sentence that is never a
    // count, and it loves to sit right in front of the action it protects.
    .replace(/\bdc\s*\d+/g, ' ');

  const re = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/g;
  let last: string | null = null;
  for (let m = re.exec(segment); m; m = re.exec(segment)) last = m[1]!;
  if (last == null) return 1;

  const n = NUMBER_WORDS[last] ?? Number(last);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(Math.floor(n), MAX_COUNT);
}

interface Hit {
  index: number;
  length: number;
  action: string;
}

/**
 * The attacks a Multiattack entry resolves into, or null when the wording
 * names none of the creature's own actions — "makes two melee attacks" says
 * nothing this can act on, and guessing would be worse than the prose.
 */
export function multiattackRoutine(
  entry: Pick<Entry, 'name' | 'desc'>,
  actions: Pick<Entry, 'name'>[],
): RoutinePart[] | null {
  if (!isMultiattack(entry)) return null;
  const src = primaryClause(normalize(entry.desc ?? ''));
  if (!src.trim()) return null;

  const hits: Hit[] = [];
  for (const action of actions) {
    if (isMultiattack(action)) continue;
    const name = action.name?.trim();
    if (!name) continue;
    for (const variant of nameVariants(name)) {
      for (const index of occurrencesOf(src, variant)) {
        hits.push({ index, length: variant.length, action: name });
      }
    }
  }
  if (hits.length === 0) return null;

  /*
   * One mention is one part. Where an action's name contains another's, or a
   * singular and a plural land on the same word, the longer name wins and the
   * span it covers is spent — otherwise "Claws" would also count as "Claw".
   */
  hits.sort((a, b) => a.index - b.index || b.length - a.length);
  const parts: RoutinePart[] = [];
  const byAction = new Map<string, RoutinePart>();
  let consumedTo = -1;

  for (const hit of hits) {
    if (hit.index < consumedTo) continue;
    consumedTo = hit.index + hit.length;

    const count = countBefore(src, hit.index);
    const existing = byAction.get(hit.action);
    if (existing) {
      existing.count = Math.min(existing.count + count, MAX_COUNT);
      continue;
    }
    const part: RoutinePart = { action: hit.action, count };
    byAction.set(hit.action, part);
    parts.push(part);
  }

  return parts.length > 0 ? parts : null;
}

/** Total attacks in the routine. */
export function routineTotal(parts: RoutinePart[]): number {
  return parts.reduce((sum, p) => sum + p.count, 0);
}

/** "Beak, Claws ×2" — a routine at a glance. */
export function formatRoutine(parts: RoutinePart[]): string {
  return parts
    .map((p) => (p.count > 1 ? `${p.action} ×${p.count}` : p.action))
    .join(', ');
}

/**
 * The routine flattened to the attacks in the order they are made, each
 * repetition its own entry, resolved against the creature's real actions so
 * callers get the bonus and damage the sheet prints.
 */
export function routineAttacks(
  parts: RoutinePart[],
  actions: Entry[],
): Entry[] {
  const out: Entry[] = [];
  for (const part of parts) {
    const action = actions.find((a) => a.name === part.action);
    if (!action) continue;
    for (let i = 0; i < part.count; i++) out.push(action);
  }
  return out;
}
