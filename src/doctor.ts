import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, statfsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { glFlags, launchChromium } from './browser/chromium.ts';
import { messageOf } from './errors.ts';
import { requireFile } from './files.ts';
import { workspace } from './project.ts';
import { pngDimensions } from './render/validate.ts';
import { ffmpegPath, ffprobePath, findChromium, runFfmpeg, toolVersion } from './tools.ts';

export interface Check {
  name: string;
  status: 'ok' | 'warning' | 'error';
  detail: string;
}

export interface DoctorReport {
  ok: boolean;
  checks: Check[];
}

export function supportedNode(version: string): boolean {
  const m = /^v?(\d+)\.(\d+)\.\d+$/u.exec(version);
  if (!m) return false;
  const [major, minor] = [Number(m[1]), Number(m[2])];
  return (major === 22 && minor >= 18) || major >= 24;
}

const ENCODERS = ['libx264', 'aac', 'libvpx-vp9', 'pcm_s16le', 'png'];
const FILTERS = [
  'showinfo',
  'drawtext',
  'xstack',
  'blackdetect',
  'freezedetect',
  'silencedetect',
  'astats',
  'ebur128',
  'showwavespic',
];

/** The WebGL2 renderer string, or null without WebGL2. */
const WEBGL_RENDERER = `(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
})()`;

/** Check everything Frame needs from the host, including one real headless screenshot. */
export async function doctor(root: string): Promise<DoctorReport> {
  const checks: Check[] = [];
  const add = (name: string, status: Check['status'], detail: string) =>
    checks.push({ name, status, detail });
  const attempt = async (
    name: string,
    run: () => string | Promise<string>,
    failure: Check['status'] = 'error',
  ) => {
    try {
      add(name, 'ok', await run());
    } catch (error) {
      add(name, failure, messageOf(error));
    }
  };

  add(
    'node',
    supportedNode(process.version) ? 'ok' : 'error',
    `${process.version}; Frame needs Node 22.18+ or 24+`,
  );
  add(
    'platform',
    process.platform === 'linux' ? 'ok' : 'warning',
    `${process.platform}/${process.arch}; Linux is the tested platform`,
  );
  await attempt('workspace', () => {
    workspace(root);
    requireFile(join(root, 'template', 'index.ts'));
    return 'frame.json and the production template are readable';
  });
  await attempt(
    'disk',
    () => {
      const s = statfsSync(root, { bigint: true });
      const gib = Number(s.bavail * s.bsize) / 1024 ** 3;
      if (gib < 2) throw Error(`${gib.toFixed(1)} GiB free; renders need room for temporary files`);
      return `${gib.toFixed(1)} GiB free`;
    },
    'warning',
  );
  const fonts = spawnSync('fc-list', ['--format=%{file}\n'], {
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 8 << 20,
  });
  add(
    'fontconfig',
    fonts.status === 0 ? 'ok' : 'warning',
    fonts.status === 0
      ? `${new Set(fonts.stdout.split('\n').filter(Boolean)).size} font files; render caching enabled`
      : 'fc-list unavailable: renders still work but are never served from cache',
  );

  const chromium = findChromium();
  add('chromium', chromium.ok ? 'ok' : 'error', `${chromium.executable}: ${chromium.version}`);
  let glValid = true;
  try {
    glFlags(process.env.FRAME_GL);
  } catch (error) {
    glValid = false;
    add('webgl', 'error', messageOf(error));
  }
  if (chromium.ok && glValid) {
    const work = mkdtempSync(join(tmpdir(), 'frame-doctor-'));
    try {
      const browser = await launchChromium(work, join(work, 'chromium.log'));
      try {
        await browser.page.call('Emulation.setDeviceMetricsOverride', {
          width: 64,
          height: 32,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const shot = await browser.page.call('Page.captureScreenshot', { format: 'png' });
        const size = pngDimensions(Buffer.from(shot.data, 'base64'));
        add(
          'browser-render',
          size.width === 64 ? 'ok' : 'error',
          `Headless screenshot ${size.width}x${size.height}`,
        );
        const renderer = await browser.page.evaluate<string | null>(WEBGL_RENDERER);
        const software = !renderer || /SwiftShader|llvmpipe/iu.test(renderer);
        add(
          'webgl',
          !renderer || (process.env.FRAME_GL === 'gpu' && software) ? 'warning' : 'ok',
          !renderer
            ? 'WebGL2 is unavailable: productions that use it will fail'
            : process.env.FRAME_GL === 'gpu' && software
              ? `FRAME_GL=gpu, but Chromium fell back to ${renderer}`
              : `${renderer}${software && process.env.FRAME_GL !== 'software' ? '; FRAME_GL=gpu may use the GPU' : ''}`,
        );
      } finally {
        await browser.close();
      }
    } catch (error) {
      add(
        'browser-render',
        'error',
        `${messageOf(error)}. If this is a container without a usable sandbox, see README (FRAME_NO_SANDBOX).`,
      );
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  const ffmpeg = toolVersion(ffmpegPath());
  const ffprobe = toolVersion(ffprobePath());
  add('ffmpeg', ffmpeg.ok ? 'ok' : 'error', `${ffmpeg.executable}: ${ffmpeg.version}`);
  add('ffprobe', ffprobe.ok ? 'ok' : 'error', `${ffprobe.executable}: ${ffprobe.version}`);
  if (ffmpeg.ok) {
    await attempt('encoders', async () => {
      const stdout = (await runFfmpeg(['-encoders'])).stdout.toString();
      const missing = ENCODERS.filter(
        name => !new RegExp(`^\\s*[VAS][A-Z.]{5}\\s+${name}\\s`, 'mu').test(stdout),
      );
      if (missing.length) throw Error(`Missing ${missing.join(', ')}; install a full FFmpeg build`);
      return 'H.264, AAC, VP9, PCM and PNG';
    });
    await attempt('filters', async () => {
      const stdout = (await runFfmpeg(['-filters'])).stdout.toString();
      const missing = FILTERS.filter(name => !new RegExp(`^\\s*[A-Z.]{3}\\s+${name}\\s`, 'mu').test(stdout));
      if (missing.length) throw Error(`Missing ${missing.join(', ')}; install a full FFmpeg build`);
      await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'color=black:s=32x32:d=0.1',
        '-vf',
        'drawtext=font=Sans:fontsize=12:text=0',
        '-frames:v',
        '1',
        '-f',
        'null',
        '-',
      ]);
      return 'Inspection filters present; contact-sheet labels render';
    });
  }
  return { ok: !checks.some(c => c.status === 'error'), checks };
}
