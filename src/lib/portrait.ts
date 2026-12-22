import { autoAssignPortraitId } from './portrait-bank';

/** Max edge length after resize (keeps localStorage / Dexie lean). */
export const PORTRAIT_MAX_PX = 256;

/** Soft cap for encoded size; we re-encode tighter if we exceed this. */
export const PORTRAIT_MAX_BYTES = 120_000;

export const ALLOWED_PORTRAIT_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

/** Max inline data-URL length accepted for legacy un-migrated records. */
export const PORTRAIT_DATA_URL_MAX_CHARS = 256_000;

const SAFE_PORTRAIT_DATA_URL_RE =
  /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

/**
 * True only for bounded base64 raster image data URLs (JPEG, PNG, WebP, GIF).
 * Rejects SVG data URLs (which can embed scripts), external HTTP(S) URLs
 * (which leak IP/referrer metadata), and `javascript:` / unknown schemes.
 */
export function isSafePortraitDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > PORTRAIT_DATA_URL_MAX_CHARS) {
    return false;
  }
  return SAFE_PORTRAIT_DATA_URL_RE.test(trimmed);
}

/** Return the trimmed data URL if it is a safe raster image, else `undefined`. */
export function sanitizePortraitDataUrl(value: unknown): string | undefined {
  return isSafePortraitDataUrl(value) ? value.trim() : undefined;
}


export type PortraitResult =
  | { ok: true; dataUrl: string; bytes: number }
  | { ok: false; error: string };

export type PortraitBlobResult =
  | { ok: true; blob: Blob; bytes: number }
  | { ok: false; error: string };

export function dataUrlByteLength(dataUrl: string): number {
  const i = dataUrl.indexOf(',');
  if (i < 0) return dataUrl.length;
  const b64 = dataUrl.slice(i + 1);
  // Base64 → bytes ≈ 3/4 of length (ignore padding noise)
  return Math.floor((b64.length * 3) / 4);
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image.'));
    };
    img.src = url;
  });
}

function canvasToJpeg(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not encode portrait.'));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not encode portrait.'));
        reader.readAsDataURL(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error('Could not encode portrait.')),
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Read a user-picked image file, downscale it, and return the encoded JPEG as a
 * Blob for the portrait store. Same resize and quality ladder as the data-URL
 * version below, without the base64 round trip.
 */
export async function readPortraitBlob(
  file: File,
): Promise<PortraitBlobResult> {
  const prepared = await prepareCanvas(file);
  if (!prepared.ok) return prepared;

  try {
    let quality = 0.82;
    let blob = await canvasToJpegBlob(prepared.canvas, quality);
    while (blob.size > PORTRAIT_MAX_BYTES && quality > 0.45) {
      quality -= 0.12;
      blob = await canvasToJpegBlob(prepared.canvas, quality);
    }
    if (blob.size > PORTRAIT_MAX_BYTES * 1.4) {
      return {
        ok: false,
        error:
          'Portrait is still too large after compression — try a simpler image.',
      };
    }
    return { ok: true, blob, bytes: blob.size };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not read that image.',
    };
  }
}

/** Validate, decode, and downscale onto a canvas. Shared by both encoders. */
async function prepareCanvas(
  file: File,
): Promise<{ ok: true; canvas: HTMLCanvasElement } | { ok: false; error: string }> {
  if (!file.type || !ALLOWED_PORTRAIT_TYPES.has(file.type)) {
    return { ok: false, error: 'Use a JPEG, PNG, WebP, or GIF image.' };
  }
  if (file.size > 8 * 1024 * 1024) {
    return { ok: false, error: 'Image is too large (max 8 MB before resize).' };
  }
  try {
    const img = await loadImage(file);
    const scale = Math.min(
      1,
      PORTRAIT_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight, 1),
    );
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, error: 'Could not process image.' };
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { ok: true, canvas };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not read that image.',
    };
  }
}

/**
 * Read a user-picked image file, downscale to a square-ish max edge, and
 * return a JPEG data URL. Retained for the cloud payload, which has to carry
 * portraits as text, and for the one-time migration of existing data URLs.
 */
export async function readPortraitFile(file: File): Promise<PortraitResult> {
  const prepared = await prepareCanvas(file);
  if (!prepared.ok) return prepared;

  try {
    let quality = 0.82;
    let dataUrl = await canvasToJpeg(prepared.canvas, quality);
    let bytes = dataUrlByteLength(dataUrl);
    while (bytes > PORTRAIT_MAX_BYTES && quality > 0.45) {
      quality -= 0.12;
      dataUrl = await canvasToJpeg(prepared.canvas, quality);
      bytes = dataUrlByteLength(dataUrl);
    }
    if (bytes > PORTRAIT_MAX_BYTES * 1.4) {
      return {
        ok: false,
        error: 'Portrait is still too large after compression — try a simpler image.',
      };
    }
    return { ok: true, dataUrl, bytes };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not read that image.',
    };
  }
}

/** What a portrait can be referenced by, during and after the migration. */
export interface PortraitRef {
  portraitId?: string;
  /** @deprecated legacy inline data URL */
  portraitDataUrl?: string;
}

function refOf(source: PortraitRef | undefined): PortraitRef | undefined {
  if (!source) return undefined;
  if (source.portraitId || source.portraitDataUrl) return source;
  return undefined;
}

/**
 * Resolve which portrait a combat row should show: the live sheet first, then
 * the embedded stat block, and finally an automatic match from the built-in
 * headshot bank so every combatant has a crisp icon on the side.
 *
 * Sheet-before-statblock is deliberate and unchanged — a renamed, re-portraited
 * PC should look right on the tape without touching the fight. Returning a ref
 * rather than a URL is what lets the caller resolve it out of the blob store.
 */
export function resolveCombatantPortrait(
  combatant: {
    name?: string;
    kind?: 'pc' | 'npc' | 'lair';
    charClass?: string;
    sourcePartyMemberId?: string;
    sourceNpcId?: string;
    statBlock?: PortraitRef & { name?: string; type?: string };
  },
  campaign: {
    party: ({ id: string; name?: string; class?: string } & PortraitRef)[];
    npcs: ({
      id: string;
      name?: string;
      role?: string;
      tags?: string[];
      statBlock?: PortraitRef & { name?: string; type?: string };
    } & PortraitRef)[];
  } | null,
): PortraitRef | undefined {
  if (combatant.sourcePartyMemberId && campaign) {
    const m = campaign.party.find((p) => p.id === combatant.sourcePartyMemberId);
    const hit = refOf(m);
    if (hit) return hit;
    if (m) {
      return {
        portraitId: autoAssignPortraitId({
          name: m.name ?? combatant.name,
          charClass: m.class ?? combatant.charClass,
          kind: 'pc',
        }),
      };
    }
  }
  if (combatant.sourceNpcId && campaign) {
    const n = campaign.npcs.find((npc) => npc.id === combatant.sourceNpcId);
    const hit = refOf(n) ?? refOf(n?.statBlock);
    if (hit) return hit;
    if (n) {
      return {
        portraitId: autoAssignPortraitId({
          name: n.name ?? combatant.name,
          role: n.role,
          type: n.statBlock?.type,
          tags: n.tags,
          kind: n.statBlock ? 'monster' : 'npc',
        }),
      };
    }
  }
  const explicit = refOf(combatant.statBlock);
  if (explicit) return explicit;

  if (combatant.name || combatant.statBlock?.type) {
    return {
      portraitId: autoAssignPortraitId({
        name: combatant.statBlock?.name ?? combatant.name,
        type: combatant.statBlock?.type,
        charClass: combatant.charClass,
        kind: combatant.kind === 'pc' ? 'pc' : 'monster',
      }),
    };
  }
  return undefined;
}
