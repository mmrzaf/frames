import assert from 'node:assert/strict';
import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { type CreateOptions, createProject, type Project, ROOT } from '../src/project.ts';

/** Engine files a throwaway Frame checkout needs. Tests never touch the real videos/ or examples/. */
const ENGINE = ['frame.json', 'package.json', 'bin', 'src', 'template', 'docs'];

/** Chromium refuses to start its sandbox as root; only then may tests opt out, as documented. */
export const env: NodeJS.ProcessEnv = {
  ...process.env,
  ...(process.getuid?.() === 0 ? { FRAME_NO_SANDBOX: '1' } : {}),
};

export interface Workspace {
  root: string;
  /** Run the CLI; returns the raw process result. */
  cli(...args: string[]): SpawnSyncReturns<string>;
  /** Run the CLI with --json, assert success and parse the result. */
  // biome-ignore lint/suspicious/noExplicitAny: a command's JSON result, shaped by the command.
  run<T = any>(...args: string[]): T;
  /** Create a production and optionally replace its src/index.ts. */
  production(id: string, options?: CreateOptions, source?: string): Project;
}

export function workspace(t: TestContext): Workspace {
  const root = mkdtempSync(join(tmpdir(), 'frame-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }));
  for (const name of ENGINE) cpSync(join(ROOT, name), join(root, name), { recursive: true });
  mkdirSync(join(root, 'videos'));
  const cli = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', join(root, 'bin', 'frame'), ...args],
      {
        cwd: tmpdir(),
        encoding: 'utf8',
        timeout: 180_000,
        env,
      },
    );
  return {
    root,
    cli,
    run(...args) {
      const r = cli(...args, '--json');
      assert.equal(r.status, 0, `frame ${args.join(' ')}\n${r.stdout}\n${r.stderr}${r.error ?? ''}`);
      return JSON.parse(r.stdout);
    },
    production(id, options = {}, source) {
      const p = createProject(root, id, { width: 320, height: 180, fps: 12, durationFrames: 12, ...options });
      if (source !== undefined) writeFileSync(join(p.directory, 'src', 'index.ts'), source);
      return p;
    },
  };
}

/** Run FFmpeg for test measurements; returns stdout bytes. */
export function ffmpeg(...args: string[]): Buffer {
  const r = spawnSync(process.env.FRAME_FFMPEG || 'ffmpeg', ['-v', 'error', ...args], {
    maxBuffer: 64 << 20,
    timeout: 60_000,
  });
  assert.equal(r.status, 0, String(r.stderr));
  return r.stdout;
}

/** Average RGB of one decoded frame (scaled to a single pixel). */
export function averageColor(path: string, frame = 0): [number, number, number] {
  const b = ffmpeg(
    '-i',
    path,
    '-vf',
    `select=eq(n\\,${frame}),scale=1:1`,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  );
  return [b[0]!, b[1]!, b[2]!];
}

/** RGB of one pixel of a PNG or video frame. */
export function pixel(path: string, x: number, y: number, frame = 0): [number, number, number] {
  const b = ffmpeg(
    '-i',
    path,
    '-vf',
    `select=eq(n\\,${frame}),crop=1:1:${x}:${y}`,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  );
  return [b[0]!, b[1]!, b[2]!];
}

/** Per-frame MD5 of decoded video, to compare renders exactly. */
export function frameHashes(path: string): string[] {
  return ffmpeg('-i', path, '-map', '0:v:0', '-f', 'framemd5', '-')
    .toString()
    .split('\n')
    .filter(line => line && !line.startsWith('#'))
    .map(line => line.split(',').at(-1)!.trim());
}

/** A solid-color scene; the color can change at a frame, which makes timing visible in pixels. */
export const solidScene = (before = '#2050c0', after = before, at = 0) => `
export function render({ root, frame }: { root: HTMLElement; frame: number }) {
  root.style.background = frame >= ${at} ? '${after}' : '${before}';
}`;

/** A mono 48 kHz WAV of a sine tone, written with no external tools. */
export function writeTone(path: string, seconds: number, hz = 440, amplitude = 0.5): void {
  const rate = 48_000;
  const samples = Math.round(seconds * rate);
  const data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * amplitude * 32767), 44 + i * 2);
  writeFileSync(path, data);
}
