/**
 * Architectural Obsidian & Brass geometric emblems.
 * Export names are preserved for backward compatibility across the workspace.
 * Every mark is purely decorative (aria-hidden, pointer-events-none) and
 * inherits live theme tokens cleanly in both Obsidian and Alabaster modes.
 */

const BRASS = 'var(--color-accent)';
const BRASS_HI = 'var(--color-accent-2)';
const LINE = 'var(--color-border-strong)';
const SURFACE = 'var(--color-panel-2)';

/** Faceted brass D20 emblem — pairs with the Dungeon Master MultiTool title. */
export function SproutMark({
  size = 24,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden
      focusable="false"
      className={`pointer-events-none shrink-0 ${className}`.trim()}
    >
      {/* Outer icosahedron hexagon */}
      <polygon
        points="14,2 25,8.2 25,19.8 14,26 3,19.8 3,8.2"
        fill={SURFACE}
        stroke={BRASS}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Upper bevel highlight */}
      <polygon
        points="14,2 25,8.2 14,13.6 3,8.2"
        fill={BRASS}
        opacity="0.16"
      />
      {/* Central upward triangle facet */}
      <polygon
        points="14,6.4 20.6,18.2 7.4,18.2"
        fill={BRASS}
        fillOpacity="0.18"
        stroke={BRASS_HI}
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
      {/* Facet ridge lines */}
      <g stroke={BRASS} strokeWidth="0.95" opacity="0.65">
        <line x1="14" y1="2" x2="14" y2="6.4" />
        <line x1="25" y1="8.2" x2="20.6" y2="18.2" />
        <line x1="3" y1="8.2" x2="7.4" y2="18.2" />
        <line x1="25" y1="19.8" x2="20.6" y2="18.2" />
        <line x1="3" y1="19.8" x2="7.4" y2="18.2" />
        <line x1="14" y1="26" x2="7.4" y2="18.2" />
        <line x1="14" y1="26" x2="20.6" y2="18.2" />
      </g>
      {/* Center brass pip */}
      <circle cx="14" cy="14.2" r="1.45" fill={BRASS_HI} />
    </svg>
  );
}

/** Architectural hairline divider with a centered brass diamond. */
export function VineRule({ className = '' }: { className?: string }) {
  return (
    <div
      className={`vine-rule pointer-events-none flex select-none items-center gap-3 ${className}`}
      aria-hidden
    >
      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-border to-border-strong/70" />
      <svg width="16" height="10" viewBox="0 0 16 10" focusable="false">
        <polygon
          points="8,1 13,5 8,9 3,5"
          fill="none"
          stroke={BRASS}
          strokeWidth="1.1"
        />
        <circle cx="8" cy="5" r="1.1" fill={BRASS_HI} />
      </svg>
      <span className="h-px flex-1 bg-gradient-to-l from-transparent via-border to-border-strong/70" />
    </div>
  );
}

/** Subtle architectural brass corner bracket for dialogs and hero cards. */
export function CornerVine({
  corner = 'top-right',
  size = 56,
  className = 'ornament',
}: {
  corner?: 'top-right' | 'bottom-left';
  size?: number;
  className?: string;
}) {
  const flip = corner === 'bottom-left';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden
      focusable="false"
      className={`${className} pointer-events-none absolute ${
        flip ? 'bottom-0 left-0 -scale-x-100 -scale-y-100' : 'right-0 top-0'
      }`}
    >
      <path
        d="M16 10 H54 V48"
        fill="none"
        stroke={BRASS}
        strokeWidth="1"
        opacity="0.35"
      />
      <path
        d="M32 16 H48 V32"
        fill="none"
        stroke={LINE}
        strokeWidth="0.75"
        opacity="0.35"
      />
      <rect
        x="51.5"
        y="7.5"
        width="5"
        height="5"
        transform="rotate(45 54 10)"
        fill={BRASS}
        opacity="0.55"
      />
    </svg>
  );
}

/** Compact inline diamond mark for quiet empty states. */
export function Sprig({
  size = 18,
  className = 'ornament-soft',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden
      focusable="false"
      className={`${className} pointer-events-none shrink-0`}
    >
      <polygon
        points="10,2.5 17.5,10 10,17.5 2.5,10"
        fill="none"
        stroke={BRASS}
        strokeWidth="1.25"
        opacity="0.7"
      />
      <polygon
        points="10,6.5 13.5,10 10,13.5 6.5,10"
        fill={BRASS}
        opacity="0.35"
      />
    </svg>
  );
}

/** Precision brass compass & icosahedron crest for empty states and onboarding. */
export function BloomCluster({ size = 88 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      aria-hidden
      focusable="false"
      className="pointer-events-none shrink-0"
    >
      {/* Subtle outer astrolabe ring */}
      <circle
        cx="48"
        cy="48"
        r="41"
        fill="none"
        stroke={LINE}
        strokeWidth="1"
        strokeDasharray="2 4"
        opacity="0.55"
      />
      <circle
        cx="48"
        cy="48"
        r="33"
        fill={SURFACE}
        fillOpacity="0.65"
        stroke={BRASS}
        strokeWidth="1"
        opacity="0.45"
      />
      {/* Cardinal tick marks */}
      <g stroke={BRASS} strokeWidth="1.2" strokeLinecap="round" opacity="0.7">
        <line x1="48" y1="3" x2="48" y2="11" />
        <line x1="48" y1="85" x2="48" y2="93" />
        <line x1="3" y1="48" x2="11" y2="48" />
        <line x1="85" y1="48" x2="93" y2="48" />
      </g>
      {/* Central faceted icosahedron */}
      <polygon
        points="48,20 71,33.5 71,62.5 48,76 25,62.5 25,33.5"
        fill={SURFACE}
        stroke={BRASS}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <polygon
        points="48,20 71,33.5 48,47 25,33.5"
        fill={BRASS}
        opacity="0.14"
      />
      <polygon
        points="48,30 62,56 34,56"
        fill={BRASS}
        fillOpacity="0.16"
        stroke={BRASS_HI}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <g stroke={BRASS} strokeWidth="0.95" opacity="0.55">
        <line x1="48" y1="20" x2="48" y2="30" />
        <line x1="71" y1="33.5" x2="62" y2="56" />
        <line x1="25" y1="33.5" x2="34" y2="56" />
        <line x1="71" y1="62.5" x2="62" y2="56" />
        <line x1="25" y1="62.5" x2="34" y2="56" />
        <line x1="48" y1="76" x2="34" y2="56" />
        <line x1="48" y1="76" x2="62" y2="56" />
      </g>
      <circle cx="48" cy="47.5" r="2.5" fill={BRASS_HI} />
    </svg>
  );
}
