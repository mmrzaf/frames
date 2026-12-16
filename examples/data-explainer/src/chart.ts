// Small chart helpers: plain functions over SVG elements, no chart library.

const SVG = 'http://www.w3.org/2000/svg';

/** Create an SVG element with attributes and optional text, appended to `parent`. */
export function svg<K extends keyof SVGElementTagNameMap>(
  parent: Element,
  tag: K,
  attributes: Record<string, string | number> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

/** A linear map from a domain to a range. */
export function scale(d0: number, d1: number, r0: number, r1: number) {
  return (v: number) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
}

/** Show the first `p` (0..1) of a path's length, as if drawn by a pen. */
export function drawPath(path: SVGPathElement, p: number): void {
  const length = path.getTotalLength();
  path.style.strokeDasharray = `${length} ${length}`;
  path.style.strokeDashoffset = String(length * (1 - p));
}

/** A smooth path through points (Catmull-Rom converted to cubic Béziers). */
export function smoothPath(points: readonly (readonly [number, number])[]): string {
  let d = `M${points[0]![0]},${points[0]![1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/** Show an element at `p` (0..1): fade and a short rise. */
export function appear(el: Element & ElementCSSInlineStyle, p: number, rise = 16): void {
  el.style.opacity = String(p);
  el.style.transform = `translateY(${(1 - p) * rise}px)`;
}
