// The loaf's outline, as a path: a flat base and a dome, centered on (x, base).

export function loafPath(x: number, base: number, width: number, height: number): string {
  const half = width / 2;
  const shoulder = height * 0.55;
  return [
    `M${x - half} ${base}`,
    `C${x - half} ${base - shoulder} ${x - half * 0.72} ${base - height} ${x} ${base - height}`,
    `C${x + half * 0.72} ${base - height} ${x + half} ${base - shoulder} ${x + half} ${base}`,
    'Z',
  ].join(' ');
}

/** Three diagonal score marks across the top of the dome. */
export function scorePath(x: number, base: number, width: number, height: number): string {
  return [-0.22, 0, 0.22]
    .map(dx => {
      const cx = x + dx * width;
      const cy = base - height * (0.86 - Math.abs(dx) * 0.5);
      return `M${cx - width * 0.07} ${cy + height * 0.06} Q${cx} ${cy - height * 0.05} ${cx + width * 0.07} ${cy - height * 0.02}`;
    })
    .join(' ');
}
