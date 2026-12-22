import type { ConditionDef } from '../systems/types';

/** Look a typed condition name up in the system's set, by id or name. */
export function findConditionDef(
  conditionSet: ConditionDef[] | undefined,
  name: string,
): ConditionDef | undefined {
  const key = name.trim().toLowerCase();
  if (!key || !conditionSet) return undefined;
  return conditionSet.find((c) => c.id === key || c.name.toLowerCase() === key);
}
