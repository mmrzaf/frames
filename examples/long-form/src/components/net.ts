import { lerp, noise, random } from '@frame/motion';
import { COLOR } from '../style.ts';
import { attrs, svg } from './svg.ts';

// The gluten net: protein nodes that start scattered and, as `knead` goes from 0 to 1, settle
// onto a lattice while the links between neighbors appear. Gluten and fermentation both draw it.

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NetState {
  /** 0 scattered and unlinked, 1 a regular, fully linked net. */
  knead: number;
  /** Horizontal stretch, 1 = none. */
  stretch: number;
  /** Outward push from the center in pixels, as when gas inflates the net. */
  swell: number;
  time: number;
}

export interface Net {
  draw(state: NetState): void;
  /** Lattice cell centers: where gas bubbles sit. */
  cells: { x: number; y: number }[];
}

export function net(parent: SVGElement, area: Area, cols: number, rows: number, seed: number): Net {
  const edgesGroup = svg('g', { stroke: COLOR.crust, 'stroke-linecap': 'round' }, parent);
  const nodesGroup = svg('g', {}, parent);
  const dx = area.width / (cols - 1);
  const dy = area.height / (rows - 1);
  const nodes = Array.from({ length: cols * rows }, (_, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const lattice = { x: area.x + col * dx + (row % 2 ? dx / 4 : -dx / 4), y: area.y + row * dy };
    const scattered = {
      x: area.x + random(seed, i) * area.width,
      y: area.y + random(seed + 1, i) * area.height,
    };
    const glutenin = random(seed + 2, i) < 0.5;
    const shape = svg(
      'circle',
      { r: glutenin ? 6 : 4.5, fill: glutenin ? COLOR.crust : COLOR.doughDark },
      nodesGroup,
    );
    return { lattice, scattered, shape, i };
  });
  const at = (col: number, row: number) => (col >= 0 && col < cols && row < rows ? row * cols + col : -1);
  const edges: { a: number; b: number; line: SVGLineElement; threshold: number }[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const shift = row % 2;
      for (const other of [at(col + 1, row), at(col - 1 + shift, row + 1), at(col + shift, row + 1)])
        if (other >= 0)
          edges.push({
            a: at(col, row),
            b: other,
            line: svg('line', {}, edgesGroup),
            threshold: random(seed + 3, edges.length) * 0.85,
          });
    }
  const cells = edges
    .filter((_, i) => i % 3 === 0)
    .map(e => ({
      x: (nodes[e.a]!.lattice.x + nodes[e.b]!.lattice.x) / 2,
      y: (nodes[e.a]!.lattice.y + nodes[e.b]!.lattice.y) / 2 + dy / 3,
    }))
    .filter(c => c.y < area.y + area.height);
  const center = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const place = new Map<number, { x: number; y: number }>();
  return {
    cells,
    draw({ knead, stretch, swell, time }) {
      for (const node of nodes) {
        // Loose proteins wander in the water; the more they are linked, the less they can.
        const jitter = (1 - knead) * 14;
        let x =
          lerp(node.scattered.x, node.lattice.x, knead) + jitter * noise(seed + 5, node.i * 0.3, time * 0.9);
        let y =
          lerp(node.scattered.y, node.lattice.y, knead) + jitter * noise(seed + 6, node.i * 0.3, time * 0.9);
        x = center.x + (x - center.x) * stretch;
        const d = Math.hypot(x - center.x, y - center.y) || 1;
        const push = swell * Math.max(0, 1 - d / (area.width * 0.7));
        x += ((x - center.x) / d) * push;
        y += ((y - center.y) / d) * push;
        place.set(node.i, { x, y });
        attrs(node.shape, { cx: x, cy: y });
      }
      for (const edge of edges) {
        const a = place.get(edge.a)!;
        const b = place.get(edge.b)!;
        const shown = Math.max(0, Math.min(1, (knead - edge.threshold) / 0.15));
        attrs(edge.line, {
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          'stroke-width': 2.4 * shown,
          opacity: shown * 0.8,
        });
      }
    },
  };
}
