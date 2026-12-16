// Palette, type and the few shared layout classes. Scenes use these names, never raw values.

export const COLOR = {
  paper: '#f5efe4',
  flour: '#fbf8f1',
  dough: '#ecd3a6',
  doughDark: '#d9b47a',
  crust: '#a8642c',
  crustDark: '#6e3a16',
  ink: '#2b2118',
  muted: '#7d6d5c',
  line: '#e2d6c2',
  accent: '#c8553d',
  yeast: '#7a8f3a',
  gas: '#ffffff',
  heat: '#e07a2f',
} as const;

export const W = 1280;
export const H = 720;

export const CSS = `
  @font-face { font-family: Text; font-weight: 400; src: url(/assets/fonts/Inter-Regular.woff2); }
  @font-face { font-family: Text; font-weight: 500; src: url(/assets/fonts/Inter-Medium.woff2); }
  @font-face { font-family: Text; font-weight: 600; src: url(/assets/fonts/Inter-SemiBold.woff2); }
  @font-face { font-family: Display; font-weight: 700; src: url(/assets/fonts/InterDisplay-Bold.woff2); }
  @font-face { font-family: Mono; src: url(/assets/fonts/JetBrainsMono-Regular.woff2); }
  .frame { position: absolute; inset: 0; background: ${COLOR.paper}; color: ${COLOR.ink}; font-family: Text; overflow: hidden; }
  .scene { position: absolute; inset: 0; }
  .scene svg { position: absolute; inset: 0; overflow: visible; font-family: Text; font-variant-numeric: tabular-nums; }
  .display { font: 700 64px/1.05 Display; letter-spacing: -0.02em; }
  .lede { font: 400 24px/1.4 Text; color: ${COLOR.muted}; }
  .mono { font-family: Mono; font-size: 15px; letter-spacing: 0.04em; color: ${COLOR.muted}; }
`;
