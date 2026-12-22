import { sanitizePortraitDataUrl } from './portrait';
import { safeJsonParse } from './safe-json';
import type {
  Campaign,
  CombatState,
  LedgerEntry,
  NpcRecord,
  PartyMember,
  SavedEncounter,
  StatBlock,
  System,
  Tracker,
  Vendor,
} from '../types';

export const CAMPAIGN_EXPORT_VERSION = 1;

export interface CampaignExportPayload {
  version: number;
  exportedAt: number;
  campaign: Campaign;
  combat?: CombatState;
  /** Optional: encounter ids from the global library tagged for this campaign. */
  linkedEncounterIds?: string[];
}

export type CampaignImportResult =
  | { ok: true; payload: CampaignExportPayload }
  | { ok: false; error: string };

export function exportCampaignPayload(
  campaign: Campaign,
  combat?: CombatState,
  linkedEncounterIds?: string[],
): CampaignExportPayload {
  return {
    version: CAMPAIGN_EXPORT_VERSION,
    exportedAt: Date.now(),
    campaign: structuredClone(campaign),
    combat: combat ? structuredClone(combat) : undefined,
    linkedEncounterIds,
  };
}

export function parseCampaignImport(raw: string): CampaignImportResult {
  const parsed = safeJsonParse(raw);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  const data = parsed.value;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Expected an object' };
  }
  const obj = data as Record<string, unknown>;
  const campaign = obj.campaign;
  try {
    if (!campaign || typeof campaign !== 'object') {
      // Allow bare Campaign
      if (typeof obj.id === 'string' && typeof obj.name === 'string' && Array.isArray(obj.party)) {
        const invalid = campaignShapeError(obj);
        if (invalid) return { ok: false, error: invalid };
        const bare = campaignAsImport(obj as unknown as Campaign);
        return {
          ok: true,
          payload: {
            version: CAMPAIGN_EXPORT_VERSION,
            exportedAt: Date.now(),
            campaign: bare.campaign,
          },
        };
      }
      return { ok: false, error: 'Missing campaign object' };
    }
    const invalid = campaignShapeError(campaign as Record<string, unknown>);
    if (invalid) return { ok: false, error: invalid };
    const imported = campaignAsImport(
      campaign as Campaign,
      obj.combat && typeof obj.combat === 'object'
        ? (obj.combat as CombatState)
        : undefined,
    );
    return {
      ok: true,
      payload: {
        version: typeof obj.version === 'number' ? obj.version : CAMPAIGN_EXPORT_VERSION,
        exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
        campaign: imported.campaign,
        combat: imported.combat,
        linkedEncounterIds: Array.isArray(obj.linkedEncounterIds)
          ? obj.linkedEncounterIds.map(String)
          : undefined,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `Could not read campaign: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

const SYSTEMS: readonly System[] = ['dnd5e', 'pf2e'];

/** The fields nothing downstream can do without. */
function campaignShapeError(c: Record<string, unknown>): string | null {
  if (typeof c.name !== 'string') return 'Campaign has no name';
  if (!SYSTEMS.includes(c.system as System)) {
    return 'Campaign has no recognised game system';
  }
  return null;
}

/** Array fields from a file are only trusted when they are arrays of objects. */
function listOf<T>(value: unknown): T[] {
  return Array.isArray(value)
    ? (value.filter((v) => v != null && typeof v === 'object') as T[])
    : [];
}

function sanitizeStatBlockPortrait(
  block: StatBlock | undefined,
): StatBlock | undefined {
  if (!block || typeof block !== 'object') return undefined;
  return {
    ...block,
    portraitDataUrl: sanitizePortraitDataUrl(block.portraitDataUrl),
  };
}

/**
 * Re-key an imported campaign so it cannot collide with existing records.
 * Combatants and NPC relationships travel through the same old→new maps —
 * without that, an export taken mid-fight loses HP write-back and end-of-combat
 * roster sync, because every source id points at a character that no longer exists.
 */
function campaignAsImport(
  c: Campaign,
  combat?: CombatState,
): { campaign: Campaign; combat: CombatState | undefined } {
  const campaignId = crypto.randomUUID();
  const partyIds = new Map<string, string>();
  const npcIds = new Map<string, string>();

  const party = listOf<PartyMember>(c.party).map((p) => {
    const id = crypto.randomUUID();
    partyIds.set(p.id, id);
    return {
      ...p,
      id,
      campaignId,
      portraitDataUrl: sanitizePortraitDataUrl(p.portraitDataUrl),
    };
  });

  const npcs = listOf<NpcRecord>(c.npcs).map((n) => {
    const id = crypto.randomUUID();
    npcIds.set(n.id, id);
    return {
      ...n,
      id,
      portraitDataUrl: sanitizePortraitDataUrl(n.portraitDataUrl),
      statBlock: sanitizeStatBlockPortrait(n.statBlock),
      relationships: listOf<{ partyMemberId: string; note: string }>(
        n.relationships,
      )
        .map((r) => {
          const partyMemberId = partyIds.get(r.partyMemberId);
          // Drop links that didn't survive re-keying — stale UUIDs look like
          // real party members and poison the NPC detail pane.
          return partyMemberId ? { ...r, partyMemberId } : null;
        })
        .filter((r): r is { partyMemberId: string; note: string } => r != null),
    };
  });

  const vendorIds = new Map<string, string>();
  const itemIds = new Map<string, string>();

  const vendors = listOf<Vendor>(c.vendors).map((v) => {
    const id = crypto.randomUUID();
    vendorIds.set(v.id, id);
    return {
      ...v,
      id,
      campaignId,
      npcId: v.npcId ? npcIds.get(v.npcId) : undefined,
      stock: listOf<Vendor['stock'][number]>(v.stock).map((item) => {
        const itemId = crypto.randomUUID();
        itemIds.set(item.id, itemId);
        return { ...item, id: itemId };
      }),
    };
  });

  // Ledger lines keep their money and their name snapshots either way; only
  // the links are re-keyed. A vendor or buyer link that cannot be remapped
  // (shop or member deleted before export) is kept as-is: it still identifies
  // that departed buyer, so their spend does not fold into the party purse.
  const ledger = listOf<LedgerEntry>(c.ledger).map((e) => ({
    ...e,
    id: crypto.randomUUID(),
    vendorId: vendorIds.get(e.vendorId) ?? e.vendorId,
    itemId: e.itemId ? itemIds.get(e.itemId) : undefined,
    buyerId: e.buyerId ? (partyIds.get(e.buyerId) ?? e.buyerId) : undefined,
  }));

  return {
    campaign: {
      ...c,
      id: campaignId,
      lastOpened: Date.now(),
      vendors,
      ledger,
      notes: typeof c.notes === 'string' ? c.notes : '',
      sessionNotes: listOf<NonNullable<Campaign['sessionNotes']>[number]>(
        c.sessionNotes,
      ).map((n) => ({
        ...n,
        id: crypto.randomUUID(),
      })),
      party,
      npcs,
      trackers: listOf<Tracker>(c.trackers).map((t) => ({ ...t, id: crypto.randomUUID() })),
    },
    combat: combat
      ? {
          ...combat,
          loot: listOf<CombatState['loot'][number]>(combat.loot),
          combatants: listOf<CombatState['combatants'][number]>(
            combat.combatants,
          ).map((cb) => ({
            ...cb,
            statBlock: sanitizeStatBlockPortrait(cb.statBlock),
            // An unresolvable link is dropped rather than kept — a dangling id
            // would write HP back onto whoever later takes that uuid.
            sourcePartyMemberId: cb.sourcePartyMemberId
              ? partyIds.get(cb.sourcePartyMemberId)
              : undefined,
            sourceNpcId: cb.sourceNpcId ? npcIds.get(cb.sourceNpcId) : undefined,
          })),
        }
      : undefined,
  };
}

export function serializeEncountersExport(encounters: SavedEncounter[]): string {
  return JSON.stringify(
    { version: CAMPAIGN_EXPORT_VERSION, exportedAt: Date.now(), encounters },
    null,
    2,
  );
}
