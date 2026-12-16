// Benchmark scene: 240 SVG circles, a gradient and text, rebuilt every frame from time alone.
// Deliberately heavy on DOM churn and rasterization, the costs a typical production pays.
export function render({
  root,
  width,
  height,
  time,
  frame,
}: {
  root: HTMLElement;
  width: number;
  height: number;
  time: number;
  frame: number;
}) {
  const items: string[] = [];
  for (let i = 0; i < 240; i++) {
    const a = i * 0.137 + time * (0.4 + (i % 7) * 0.05);
    const r = (0.15 + (i % 13) / 30) * Math.min(width, height);
    const x = width / 2 + Math.cos(a) * r,
      y = height / 2 + Math.sin(a * 1.3) * r * 0.6;
    items.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${6 + (i % 9)}" fill="hsl(${(i * 17 + frame) % 360} 70% 60%)" opacity="0.8"/>`,
    );
  }
  root.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" height="100%">
    <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#101828"/><stop offset="1" stop-color="#2a1040"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>${items.join('')}
    <text x="${width / 2}" y="${height * 0.9}" text-anchor="middle" font-family="sans-serif" font-size="${height / 14}" fill="white">Frame ${frame} · ${time.toFixed(2)}s</text>
  </svg>`;
}
