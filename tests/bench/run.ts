/**
 * Render benchmark: `npm run bench [-- --repeat N] [-- --only NAME]`.
 * Times the CLI end to end (process start, browsers, encode, validation) on fixed scenes in a
 * throwaway workspace, after one warm-up, and prints the median of N runs.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createProject, ROOT } from '../../src/project.ts';

const { values } = parseArgs({
  options: { repeat: { type: 'string', default: '3' }, only: { type: 'string' } },
});
const repeat = Number(values.repeat);
if (!Number.isSafeInteger(repeat) || repeat < 1) throw Error('--repeat must be a positive integer');

const cases = [
  { name: 'square still', id: 'sq', args: ['still', 'sq', '--at', '45'], frames: 1 },
  { name: 'square final', id: 'sq', args: ['render', 'sq', '--fresh'], frames: 90 },
  { name: 'square preview', id: 'sq', args: ['preview', 'sq', '--fresh'], frames: 90 },
  { name: '1080p final', id: 'hd', args: ['render', 'hd', '--fresh'], frames: 150 },
  { name: '1080p preview', id: 'hd', args: ['preview', 'hd', '--fresh'], frames: 150 },
  { name: '720p final, 60 s', id: 'long', args: ['render', 'long', '--fresh'], frames: 1800 },
].filter(c => !values.only || c.name.includes(values.only));

const root = mkdtempSync(join(tmpdir(), 'frame-bench-'));
try {
  for (const name of ['frame.json', 'package.json', 'bin', 'src', 'template'])
    cpSync(join(ROOT, name), join(root, name), { recursive: true });
  mkdirSync(join(root, 'videos'));
  const scene = join(ROOT, 'tests', 'bench', 'scene.ts');
  for (const [id, width, height, durationFrames] of [
    ['sq', 640, 640, 90],
    ['hd', 1920, 1080, 150],
    ['long', 1280, 720, 1800],
  ] as const) {
    const p = createProject(root, id, { width, height, fps: 30, durationFrames });
    cpSync(scene, join(p.directory, 'src', 'index.ts'));
  }
  const time = (args: string[]) => {
    const started = performance.now();
    const r = spawnSync(process.execPath, [join(root, 'bin', 'frame'), ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw Error(`frame ${args.join(' ')} failed:\n${r.stderr}`);
    return (performance.now() - started) / 1000;
  };
  time(['still', 'sq', '--at', '0']);
  console.log(
    `${cpus()[0]?.model ?? 'unknown CPU'}, ${availableParallelism()} threads, median of ${repeat}\n`,
  );
  console.log('case                 seconds   frames/s');
  for (const c of cases) {
    const runs = Array.from({ length: repeat }, () => time(c.args)).sort((a, b) => a - b);
    const median = runs[Math.floor(runs.length / 2)]!;
    console.log(
      `${c.name.padEnd(20)} ${median.toFixed(2).padStart(7)}   ${(c.frames / median).toFixed(1).padStart(8)}`,
    );
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
