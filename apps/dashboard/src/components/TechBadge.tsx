import { techLabel } from '../scanCoverage';

/**
 * Technology marks for projects: a short monogram on the technology's own colour. Drawn
 * locally (no logos or brand assets are shipped); the full name is the accessible label.
 */
const TECH: Record<string, [string, string]> = {
  javascript: ['JS', '#d4b106'],
  typescript: ['TS', '#3178c6'],
  'next.js': ['N', '#5f6b7a'],
  nuxt: ['Nu', '#00a870'],
  angular: ['A', '#d6293d'],
  svelte: ['Sv', '#f05a28'],
  vite: ['Vi', '#8b5cf6'],
  nx: ['Nx', '#3b6fb6'],
  turborepo: ['Tu', '#e0245e'],
  storybook: ['Sb', '#ff4785'],
  deno: ['De', '#4b5563'],
  dart: ['Da', '#0175c2'],
  swift: ['Sw', '#f05138'],
  xcode: ['X', '#1c7cf4'],
  cocoapods: ['Po', '#ee3322'],
  gradle: ['Gr', '#209bc4'],
  maven: ['Mv', '#c71a36'],
  python: ['Py', '#3776ab'],
  rust: ['Rs', '#b7410e'],
  go: ['Go', '#00a7d0'],
  ruby: ['Rb', '#cc342d'],
  php: ['Ph', '#777bb4'],
  dotnet: ['.N', '#6d4aff'],
  elixir: ['Ex', '#6e4a7e'],
  scala: ['Sc', '#dc322f'],
  haskell: ['Hs', '#5e5086'],
  zig: ['Zg', '#e8a33e'],
  cmake: ['CM', '#2f9e44'],
  terraform: ['Tf', '#7b42bc'],
  vagrant: ['Vg', '#1868f2'],
  docker: ['Dk', '#2496ed'],
};

export function TechBadge({ tech, size = 28 }: { tech: string; size?: number }) {
  const [mono, color] = TECH[tech] ?? [
    tech.slice(0, 2).replace(/^./, (c) => c.toUpperCase()),
    '#64748b',
  ];
  return (
    <span
      role="img"
      aria-label={techLabel(tech)}
      title={techLabel(tech)}
      className="inline-grid shrink-0 place-items-center rounded-lg font-bold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: `color-mix(in srgb, ${color} 20%, transparent)`,
        color: `color-mix(in srgb, ${color} 45%, var(--ink))`,
        border: `1px solid color-mix(in srgb, ${color} 35%, transparent)`,
      }}
      dir="ltr"
    >
      {mono}
    </span>
  );
}

/** The project's main technology: the most specific one we know. */
export function primaryTech(techs: readonly string[]): string | null {
  const order = ['next.js', 'nuxt', 'angular', 'svelte', 'typescript', 'swift', 'xcode', 'dart'];
  return order.find((x) => techs.includes(x)) ?? techs[0] ?? null;
}
