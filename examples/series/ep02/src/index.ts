import { episode } from '../../shared/episode.ts';
import { BODY } from './film.ts';
import { balance, cloud, TONNES } from './scenes.ts';

// Episode 2 supplies only its content; the running order, look and cards come from the series kit.
export const { setup, render } = episode({
  number: 2,
  title: "A cloud's weight",
  question: 'How heavy is a cloud?',
  body: BODY,
  scenes: { cloud: cloud(), balance: balance() },
  answer: {
    value: TONNES,
    decimals: 0,
    unit: 'tonnes of water, floating',
    working: '10⁹ m³ × 0.5 g/m³ = 5 × 10⁸ g = 500 t',
  },
  next: 'Episode 2 of 2 · Thanks for watching',
});
