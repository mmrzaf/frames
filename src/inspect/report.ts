import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { FrameError, messageOf } from '../errors.ts';
import { json } from '../files.ts';
import { onInterrupt } from '../lifecycle.ts';
import { ffmpegPath, LOCAL_PROTOCOLS, runFfmpeg } from '../tools.ts';

/** FFmpeg input arguments for a trusted local media file. */
export const input = (path: string): string[] => [...LOCAL_PROTOCOLS, '-i', path];

/** Run FFmpeg for inspection; failures carry the INSPECTION_FAILED code. */
export const inspectFfmpeg = (args: string[], verbose = false) =>
  runFfmpeg(['-xerror', ...args], { code: 'INSPECTION_FAILED', verbose });

/**
 * Run a diagnostic scan with its verbose output on disk, not in memory or the agent's context.
 * A failed scan is a result, not an exception: verification reports it.
 */
export function runScan(
  args: string[],
  log: string,
): { ok: true; stdout: string; text: string } | { ok: false; error: string } {
  try {
    const { stdout } = runFfmpeg(['-xerror', ...args], { log });
    if (statSync(log).size > 16 << 20) return { ok: false, error: `Diagnostic log exceeds 16 MiB: ${log}` };
    return { ok: true, stdout, text: readFileSync(log, 'utf8') };
  } catch (error) {
    return { ok: false, error: messageOf(error).slice(-600) || `${ffmpegPath()} failed` };
  }
}

export function pngSize(path: string): { width: number; height: number } {
  if (!existsSync(path)) throw new FrameError('NO_FRAME', 'FFmpeg did not extract a frame');
  const header = Buffer.alloc(24);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, header, 0, 24, 0);
  } finally {
    closeSync(fd);
  }
  if (!header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    throw new FrameError('INVALID_OUTPUT', `Not a PNG: ${path}`);
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

/**
 * Build a report in a private directory and publish it under a unique name in one rename, so a
 * reader never sees a half-written report. `make` receives the work directory and the final one.
 */
export function publishReport<T extends object>(
  parent: string,
  kind: string,
  make: (work: string, target: string) => { summary: T; detail: object },
): T {
  const work = mkdtempSync(join(parent, '.frame-tmp-report-'));
  const target = join(parent, `${kind}-${basename(work).slice('.frame-tmp-report-'.length)}`);
  const dispose = onInterrupt(() => rmSync(work, { recursive: true, force: true }));
  try {
    const result = make(work, target);
    writeFileSync(join(work, 'report.json'), json(result.detail), { flag: 'wx' });
    renameSync(work, target);
    return result.summary;
  } finally {
    dispose();
    rmSync(work, { recursive: true, force: true });
  }
}
