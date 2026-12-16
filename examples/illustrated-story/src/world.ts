import { noise } from '@frame/motion';

// World coordinates. Every layer shares the horizon line; nearer layers are wider than the frame
// so the camera can travel across them. Shapes are built once in setup; render only moves and
// recolors them.

export const W = 1920;
export const H = 1080;
export const HORIZON = 700;
export const SEA_BOTTOM = 1900;
export const SEA_LEFT = -1600;
export const SEA_RIGHT = 4900;

export const PIER = { left: 380, right: 1010, deck: 822 };
export const CHILD = { x: 905, y: PIER.deck };
export const STREETLAMP = { x: 470, y: 694 };
export const LIGHTHOUSE = { x: 2780, base: 712, lamp: 496 };
/** The sun, in the coordinates of the far layer. */
export const SUN = { x: 1350, radius: 58 };
/** The moon, in the coordinates of the sky layer. */
export const MOON = { x: 1800, y: 250, radius: 34 };

/** A ridge line along the horizon, `height` tall at most, from noise. */
function ridge(seed: number, left: number, right: number, height: number, bumps: number[]): string {
  let d = `M${left} ${HORIZON + 4}`;
  for (let x = left; x <= right; x += 24) {
    const hill = bumps.reduce(
      (sum, at, i) => sum + Math.exp(-(((x - at) / 420) ** 2)) * (i % 2 ? 0.7 : 1),
      0,
    );
    const rough = 0.12 * noise(seed, x / 90) + 0.25 * noise(seed + 1, x / 300);
    d += `L${x} ${(HORIZON - height * Math.max(0, hill * 0.85 + rough + 0.08)).toFixed(1)}`;
  }
  return `${d}L${right} ${HORIZON + 4}Z`;
}

export const farHills = ridge(3, -1400, 4600, 70, [-200, 700, 2300, 3300]);
export const nearHills = ridge(5, -1600, 4400, 46, [-400, 300, 3100, 3700]);

/** The shore under the pier, near the viewer, sloping down into the sea. */
export const shore = (() => {
  let d = 'M-1800 1900L-1800 760';
  for (let x = -1800; x <= 640; x += 20) {
    const slope = x > 240 ? ((x - 240) / 380) ** 2 * 400 : 0;
    d += `L${x} ${(786 + slope + 10 * noise(9, x / 60)).toFixed(1)}`;
  }
  return `${d}L820 1900Z`;
})();

export const pier = (() => {
  const posts: string[] = [];
  for (let x = PIER.left + 20; x < PIER.right; x += 70)
    posts.push(`<rect x="${x}" y="${PIER.deck + 12}" width="11" height="82"/>`);
  return `
    ${posts.join('')}
    <rect x="${PIER.left}" y="${PIER.deck}" width="${PIER.right - PIER.left}" height="14" rx="2"/>
    <rect x="${PIER.right - 14}" y="${PIER.deck - 30}" width="8" height="32"/>
    <rect x="${STREETLAMP.x - 3}" y="${STREETLAMP.y + 18}" width="6" height="${PIER.deck - STREETLAMP.y - 18}"/>
    <path d="M${STREETLAMP.x - 12} ${STREETLAMP.y}h24l-4 18h-16z"/>
    <path d="M${STREETLAMP.x - 14} ${STREETLAMP.y}l14 -10l14 10z"/>`;
})();

/** A child in a raincoat, feet at the origin, about 120 units tall. */
export const child = `
  <rect x="-11" y="-30" width="8" height="30" rx="3" class="ink"/>
  <rect x="3" y="-30" width="8" height="30" rx="3" class="ink"/>
  <path class="coat" d="M-16 -74 Q0 -82 16 -74 L22 -26 Q0 -20 -22 -26 Z"/>
  <g class="arm"><rect class="coat" x="-4" y="-4" width="30" height="9" rx="4.5"/><circle class="skin" cx="27" cy="0.5" r="4.5"/></g>
  <circle class="skin" cx="0" cy="-90" r="13"/>
  <path class="coat" d="M-17 -86 Q-17 -110 0 -110 Q17 -110 17 -86 L13 -84 Q12 -100 0 -100 Q-12 -100 -13 -84 Z"/>`;

export const lighthouse = (() => {
  const { x, base, lamp } = LIGHTHOUSE;
  const top = lamp + 22;
  const at = (y: number) => 32 - ((base - y) / (base - top)) * 10;
  const band = (y0: number, y1: number) =>
    `<path class="band" d="M${x - at(y0)} ${y0}L${x + at(y0)} ${y0}L${x + at(y1)} ${y1}L${x - at(y1)} ${y1}Z"/>`;
  return `
    <path class="rock" d="M${x - 170} 744 Q${x - 120} 700 ${x - 40} 704 L${x + 60} 700 Q${x + 150} 702 ${x + 200} 744 Z"/>
    <path class="house" d="M${x + 58} 712 v-22 l20 -16 l20 16 v22 z"/>
    <rect class="window" x="${x + 72}" y="694" width="10" height="9"/>
    <path class="tower" d="M${x - 32} ${base}L${x + 32} ${base}L${x + 22} ${top}L${x - 22} ${top}Z"/>
    ${band(base - 60, base - 100)}${band(base - 140, base - 172)}
    <rect class="tower" x="${x - 34}" y="${top - 6}" width="68" height="6"/>
    <rect class="glass" x="${x - 16}" y="${lamp - 16}" width="32" height="32"/>
    <path class="tower" d="M${x - 20} ${lamp - 16}L${x} ${lamp - 34}L${x + 20} ${lamp - 16}Z"/>`;
})();

/** A paper boat, waterline at the origin, 60 units long. */
export const boat = `
  <path class="paper-shade" d="M-30 0 L30 0 L22 12 L-22 12 Z"/>
  <path class="paper" d="M-14 0 L2 -26 L16 0 Z"/>
  <path class="paper-shade" d="M2 -26 L16 0 L8 0 Z"/>
  <path class="paper" d="M-30 0 L-22 -9 L-14 0 Z M30 0 L24 -9 L16 0 Z"/>`;
