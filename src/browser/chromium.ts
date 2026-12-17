import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { FrameError } from '../errors.ts';
import { logTail } from '../files.ts';
import { onInterrupt } from '../lifecycle.ts';
import { chromiumPath } from '../tools.ts';
import { Cdp, type Payload } from './cdp.ts';

export interface Browser {
  page: Cdp;
  close(): Promise<void>;
}

/**
 * Chromium flags for FRAME_GL. Unset leaves the choice to Chromium, which on Linux headless means
 * SwiftShader: WebGL rasterized on the CPU. `gpu` asks ANGLE for Vulkan on the real GPU;
 * `software` pins SwiftShader explicitly. `doctor` reports which renderer was obtained.
 */
export function glFlags(mode: string | undefined): string[] {
  if (!mode) return [];
  if (mode === 'software')
    return ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  if (mode === 'gpu') return ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'];
  throw new FrameError('INVALID_CONFIG', `FRAME_GL is "${mode}"; it must be gpu or software`, {
    hint: 'Unset FRAME_GL to let Chromium choose',
  });
}

/**
 * Launch a private headless Chromium with its profile inside `work`, connected to its first page.
 * Chromium runs in its own process group so that it and all its helpers can be killed together,
 * including from a signal handler.
 */
export async function launchChromium(work: string, log: string): Promise<Browser> {
  const profile = join(work, 'chromium');
  const args = [
    '--headless',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-features=Translate,MediaRouter',
    '--hide-scrollbars',
    '--mute-audio',
    '--force-color-profile=srgb',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
  ];
  args.push(...glFlags(process.env.FRAME_GL));
  // Only for a trusted container where the sandbox cannot start; never a default.
  if (process.env.FRAME_NO_SANDBOX === '1') args.push('--no-sandbox');
  args.push('about:blank');

  const fd = openSync(log, 'a');
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(chromiumPath(), args, { stdio: ['ignore', fd, fd], detached: true });
  } finally {
    closeSync(fd);
  }
  let spawnError: Error | undefined;
  child.on('error', error => {
    spawnError = error;
  });
  const exited = new Promise<void>(resolve => child.once('close', () => resolve()));
  const killGroup = () => {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  };
  const disposeInterrupt = onInterrupt(killGroup);

  let cdp: Cdp | undefined;
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      // A graceful Browser.close lets Chromium flush; the group kill then removes stray helpers.
      if (cdp) await cdp.call('Browser.close', {}, 2000).catch(() => {});
      cdp?.close();
      await Promise.race([exited, sleep(2000, undefined, { ref: false })]);
      killGroup();
      await exited;
      disposeInterrupt();
    })());

  try {
    let port = '';
    for (let i = 0; i < 200 && !port; i++) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null || child.signalCode !== null)
        throw new FrameError('BROWSER_FAILED', `Chromium exited during startup: ${logTail(log)}`);
      try {
        port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0] ?? '';
      } catch {
        await sleep(50);
      }
    }
    if (!port) throw new FrameError('BROWSER_FAILED', `Chromium did not start within 10 s: ${logTail(log)}`);
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) });
    const target = ((await response.json()) as Payload[]).find(t => t.type === 'page');
    if (!target) throw new FrameError('BROWSER_FAILED', 'Chromium has no page target');
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    return { page: cdp, close };
  } catch (error) {
    await close();
    throw error;
  }
}
