// The series look. Every episode uses these and nothing else, so all of them stay one series.

export const COLOR = {
  night: '#0d141b',
  panel: '#15202b',
  line: '#2b3a48',
  paper: '#eef2f5',
  muted: '#8b9bab',
  amber: '#f2b84b',
  sky: '#7cc4f0',
} as const;

export const CSS = `
@font-face { font-family: 'Measure Display'; src: url(/shared/fonts/InterDisplay-Bold.woff2); }
@font-face { font-family: 'Measure Text'; src: url(/shared/fonts/Inter-Medium.woff2); }
@font-face { font-family: 'Measure Mono'; src: url(/shared/fonts/JetBrainsMono-Regular.woff2); }
.frame { position: absolute; inset: 0; overflow: hidden; background: ${COLOR.night}; color: ${COLOR.paper};
  font-family: 'Measure Text'; }
.scene { position: absolute; inset: 0; background: ${COLOR.night}; }
.display { font-family: 'Measure Display'; letter-spacing: -0.02em; line-height: 1.02; }
.mono { font-family: 'Measure Mono'; letter-spacing: 0.04em; }
.kicker { font-family: 'Measure Mono'; font-size: 18px; letter-spacing: 0.24em; text-transform: uppercase;
  color: ${COLOR.amber}; }
.caption { position: absolute; left: 96px; right: 96px; bottom: 92px; font-size: 30px; line-height: 1.3;
  color: ${COLOR.paper}; }
`;

/** Seconds every episode spends in the shared parts, and the crossfade between any two parts. */
export const PACE = { ident: 3, question: 4, answer: 4.5, end: 3.5, crossfade: 0.6 } as const;
