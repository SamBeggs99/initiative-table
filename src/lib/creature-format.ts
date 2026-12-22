import type { StatBlock } from '../types';

/** Level/CR and source (with page when present) for the creature sheet header. */
export function creatureCatalogLine(
  block: StatBlock,
  showPf2eBlock: boolean,
): string {
  const rank = showPf2eBlock
    ? `Level ${block.pf2e?.level ?? block.cr}`
    : `CR ${block.cr}`;
  const source = block.source.trim();
  return source ? `${rank} · ${source}` : rank;
}
