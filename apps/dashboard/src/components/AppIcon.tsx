import { useState } from 'react';
import { api } from '../api';

/**
 * An application's own icon when the bundle ships one as PNG data in its icns file (the
 * local server cuts it out read-only, by inventory id), otherwise a monogram tile: the
 * app's initial on a colour derived from the bundle id, so it keeps its colour.
 */
export function AppIcon({
  name,
  seed,
  id,
  size = 32,
}: {
  name: string;
  seed: string;
  /** Inventory id; without it only the monogram is drawn. */
  id?: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?';
  return (
    <span
      aria-hidden="true"
      className="relative inline-grid shrink-0 place-items-center font-semibold text-white"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.24,
        fontSize: size * 0.45,
        background: loaded
          ? 'transparent'
          : `linear-gradient(135deg, hsl(${h} 62% 52%), hsl(${(h + 40) % 360} 62% 40%))`,
        boxShadow: loaded ? 'none' : 'inset 0 0 0 1px rgb(255 255 255 / 0.12)',
      }}
    >
      {!loaded && initial}
      {id && !failed && (
        <img
          src={api.appIconUrl(id)}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain"
          // Covers the monogram only once the icon has really loaded.
          style={{ opacity: loaded ? 1 : 0 }}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
