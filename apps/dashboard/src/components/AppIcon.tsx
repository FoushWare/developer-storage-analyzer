/**
 * A monogram tile for an application: its initial on a colour derived from the bundle id,
 * so an app keeps its colour between visits. Real app icons are not extracted (that needs
 * native tools and reading the bundle's resources), so nothing is read from the app.
 */
export function AppIcon({ name, seed, size = 32 }: { name: string; seed: string; size?: number }) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?';
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center font-semibold text-white"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.24,
        fontSize: size * 0.45,
        background: `linear-gradient(135deg, hsl(${h} 62% 52%), hsl(${(h + 40) % 360} 62% 40%))`,
        boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / 0.12)',
      }}
    >
      {initial}
    </span>
  );
}
