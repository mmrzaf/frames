import { episode } from '../../shared/episode.ts';
import { BODY } from './film.ts';
import { equator, LAPS, moon } from './scenes.ts';

// Episode 1 supplies only its content; the running order, look and cards come from the series kit.
export const { setup, render } = episode({
  number: 1,
  title: 'A light-second',
  question: 'How far does light travel in one second?',
  body: BODY,
  scenes: { equator: equator(), moon: moon() },
  answer: {
    value: LAPS,
    decimals: 1,
    unit: 'laps of the equator, every second',
    working: '299,792 km ÷ 40,075 km = 7.48',
  },
  next: 'Next episode · How heavy is a cloud?',
});
