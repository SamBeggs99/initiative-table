import { useEffect, useState } from 'react';
import { isSafePortraitDataUrl } from '../../lib/portrait';
import { cachedPortraitUrl, resolvePortraitUrl } from '../../lib/portrait-store';

/**
 * Resolve a portrait id to a displayable URL.
 *
 * `src` is the legacy data URL still present on un-migrated records; it wins
 * only when there is no id, and is strictly restricted to bounded raster
 * base64 data URLs so imported records cannot inject SVG scripts or external
 * tracking URLs.
 * A cache hit returns synchronously during render so a frame never flashes empty.
 */
export function usePortraitUrl(
  portraitId: string | undefined,
  src?: string | null,
): string | undefined {
  const syncHit = portraitId ? cachedPortraitUrl(portraitId) : undefined;
  const [resolved, setResolved] = useState<{
    id: string;
    url: string | undefined;
  } | null>(null);

  useEffect(() => {
    if (!portraitId || cachedPortraitUrl(portraitId)) return;
    let cancelled = false;
    void resolvePortraitUrl(portraitId).then((next) => {
      if (!cancelled) setResolved({ id: portraitId, url: next });
    });
    return () => {
      cancelled = true;
    };
  }, [portraitId]);

  if (!portraitId) return isSafePortraitDataUrl(src) ? src.trim() : undefined;
  return syncHit ?? (resolved?.id === portraitId ? resolved.url : undefined);
}
