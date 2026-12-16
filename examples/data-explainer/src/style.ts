export const COLOR = {
  paper: '#f6f4ee',
  ink: '#1c2229',
  muted: '#6b7178',
  grid: '#dcd8ce',
  water: '#2f6fdb',
  waterSoft: '#9db9ec',
  warn: '#e0662f',
  uses: ['#2f6fdb', '#5f93e6', '#9db9ec', '#e0662f'],
} as const;

export const CSS = `
  @font-face { font-family: Text; font-weight: 400; src: url(/assets/fonts/Inter-Regular.woff2); }
  @font-face { font-family: Text; font-weight: 500; src: url(/assets/fonts/Inter-Medium.woff2); }
  @font-face { font-family: Text; font-weight: 600; src: url(/assets/fonts/Inter-SemiBold.woff2); }
  @font-face { font-family: Display; font-weight: 700; src: url(/assets/fonts/InterDisplay-Bold.woff2); }
  .scene { position: absolute; inset: 0; background: ${COLOR.paper}; color: ${COLOR.ink}; font-family: Text; }
  .scene svg { position: absolute; inset: 0; font-family: Text; font-variant-numeric: tabular-nums; }
  .kicker { position: absolute; left: 160px; top: 110px; font: 600 26px Text; letter-spacing: 0.12em;
            text-transform: uppercase; color: ${COLOR.water}; }
  .headline { position: absolute; left: 160px; top: 150px; width: 1500px; font: 700 58px/1.1 Display; letter-spacing: -0.01em; }
  .note { position: absolute; left: 160px; bottom: 70px; font: 400 22px Text; color: ${COLOR.muted}; }
`;
