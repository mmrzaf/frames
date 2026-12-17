import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchChromium } from '../browser/chromium.ts';
import { FrameError, messageOf, withDeadline } from '../errors.ts';

export interface RenderPage {
  /** Render one source frame and return its PNG screenshot. */
  frame(index: number): Promise<Buffer>;
  close(): Promise<void>;
}

export interface PageOptions {
  origin: string;
  width: number;
  height: number;
  /** Device pixel ratio: 1 for final output, 0.5 for previews. Layout stays in logical pixels. */
  scale: number;
  work: string;
  log: string;
  /** Upper bound for one frame, including asset loading. */
  frameTimeoutMs?: number;
}

/**
 * A browser page that renders frames of one production. Any page exception, console.error,
 * failed or blocked request fails the next frame: a render never silently includes a broken frame.
 */
export async function openRenderPage(options: PageOptions): Promise<RenderPage> {
  mkdirSync(options.work, { recursive: true });
  const browser = await launchChromium(options.work, options.log);
  const { page } = browser;
  const problems: string[] = [];
  const pending = new Map<string, string>();
  let idle: (() => void)[] = [];
  const report = (problem: string) => {
    if (problems.length < 10) problems.push(problem.slice(0, 1000));
  };
  const settled = (id: string) => {
    pending.delete(id);
    if (!pending.size) {
      for (const resolve of idle) resolve();
      idle = [];
    }
  };
  page.on((method, p) => {
    if (method === 'Runtime.exceptionThrown')
      report(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? 'Page exception');
    else if (method === 'Runtime.consoleAPICalled' && p.type === 'error')
      report(
        `console.error: ${p.args.map((a: { value?: unknown; description?: string }) => a.value ?? a.description).join(' ')}`,
      );
    else if (method === 'Network.requestWillBeSent') pending.set(p.requestId, p.request.url);
    else if (method === 'Network.loadingFinished') settled(p.requestId);
    else if (method === 'Network.loadingFailed') {
      if (!p.canceled)
        report(`Request failed (${p.blockedReason ?? p.errorText}): ${pending.get(p.requestId)}`);
      settled(p.requestId);
    } else if (method === 'Network.responseReceived' && p.response.status >= 400)
      report(`HTTP ${p.response.status} for ${p.response.url}`);
  });
  const check = () => {
    if (problems.length)
      throw new FrameError('PAGE_FAILED', problems.join('\n'), {
        hint: 'Fix the production source or the missing asset; the full browser log is next to the output.',
      });
  };
  const timeout = options.frameTimeoutMs ?? 60_000;
  const networkIdle = async () => {
    if (!pending.size) return;
    await withDeadline(
      Promise.race([
        new Promise<void>(resolve => idle.push(resolve)),
        page.closed.then(error => Promise.reject(error)),
      ]),
      timeout,
      () =>
        new FrameError(
          'PAGE_FAILED',
          `Still loading after ${timeout} ms: ${[...pending.values()].join(', ')}`,
        ),
    );
  };

  try {
    await page.call('Page.enable');
    await page.call('Runtime.enable');
    await page.call('Network.enable');
    await page.call('Emulation.setDeviceMetricsOverride', {
      width: options.width,
      height: options.height,
      deviceScaleFactor: options.scale,
      mobile: false,
    });
    await page.call('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
    await page.call('Emulation.setLocaleOverride', { locale: 'en-US' });
    // Animations created with element.animate() would otherwise advance in wall-clock time.
    await page.call('Animation.setPlaybackRate', { playbackRate: 0 });
    const loaded = page.waitFor('Page.loadEventFired', timeout);
    // Observed below, after the navigation's own result; a failed navigation reports first.
    loaded.catch(() => {});
    const navigation = await page.call('Page.navigate', { url: `${options.origin}/__frame/host.html` });
    if (navigation.errorText)
      throw new FrameError('PAGE_FAILED', `Host page failed: ${navigation.errorText}`);
    await loaded;
    try {
      await page.evaluate('window.__frame.boot', timeout);
    } catch (error) {
      check();
      throw new FrameError('PAGE_FAILED', `Production failed to load: ${messageOf(error)}`);
    }
    check();
  } catch (error) {
    await browser.close();
    throw error;
  }

  return {
    async frame(index) {
      check();
      try {
        await page.evaluate(`window.__frame.render(${index})`, timeout);
      } catch (error) {
        check();
        throw new FrameError('PAGE_FAILED', `Frame ${index}: ${messageOf(error)}`);
      }
      await networkIdle();
      check();
      // optimizeForSpeed trades PNG compression for encoding time; the bytes stay lossless.
      const shot = await page.call(
        'Page.captureScreenshot',
        { format: 'png', optimizeForSpeed: true },
        timeout,
      );
      check();
      return Buffer.from(shot.data, 'base64');
    },
    close: () => browser.close(),
  };
}

export const workerDirectory = (work: string, index: number): string => join(work, `worker-${index}`);
