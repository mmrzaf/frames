import { setTimeout as sleep } from 'node:timers/promises';
import type { Cdp } from '../browser/cdp.ts';
import { FrameError } from '../errors.ts';
export interface PointerEventSample {
  time: number;
  kind: 'move' | 'click';
  x: number;
  y: number;
}
/** Trusted capture scripts use this small, viewport-based interface. */
export class CapturePage {
  private readonly cdp: Cdp;
  private readonly width: number;
  private readonly height: number;
  private actionOrigin: number | undefined;
  private events: PointerEventSample[] = [];
  private overflow = false;
  constructor(cdp: Cdp, width: number, height: number) {
    this.cdp = cdp;
    this.width = width;
    this.height = height;
  }
  beginActions(start = performance.now()) {
    this.actionOrigin = start;
    this.events = [];
    this.overflow = false;
  }
  actionReport() {
    return { pointerEvents: [...this.events], pointerEventsTruncated: this.overflow };
  }
  private note(kind: PointerEventSample['kind'], x: number, y: number) {
    if (this.actionOrigin === undefined) return;
    if (this.events.length >= 256) {
      this.overflow = true;
      return;
    }
    this.events.push({
      time: Math.round(performance.now() - this.actionOrigin) / 1000,
      kind,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
    });
  }
  async evaluate<T = unknown>(expression: string): Promise<T> {
    const r = await this.cdp.call(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      15000,
    );
    if (r.exceptionDetails)
      throw new FrameError(
        'CAPTURE_PAGE',
        String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 600),
      );
    return r.result?.value as T;
  }
  async wait(ms: number) {
    if (!Number.isFinite(ms) || ms < 0 || ms > 30000)
      throw new FrameError('CAPTURE_SCRIPT', 'wait expects 0–30000 milliseconds');
    await sleep(ms);
  }
  async waitFor(selector: string, timeout = 10000) {
    if (!Number.isFinite(timeout) || timeout < 0 || timeout > 30000)
      throw new FrameError('CAPTURE_SCRIPT', 'waitFor timeout must be 0–30000 ms');
    const deadline = performance.now() + timeout;
    const visible = `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'})()`;
    while (!(await this.evaluate<boolean>(visible))) {
      if (performance.now() >= deadline)
        throw new FrameError('CAPTURE_SCRIPT', `Visible selector not found: ${selector}`);
      await sleep(50);
    }
  }
  private async point(selector: string) {
    await this.waitFor(selector);
    const p = await this.evaluate<{
      x: number;
      y: number;
    } | null>(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const r=e.getBoundingClientRect();const x=Math.max(0,Math.min(innerWidth,r.right)+Math.max(0,r.left))/2,y=Math.max(0,Math.min(innerHeight,r.bottom)+Math.max(0,r.top))/2;const hit=document.elementFromPoint(x,y);return hit&&(hit===e||e.contains(hit))?{x,y}:null})()`,
    );
    if (!p) throw new FrameError('CAPTURE_SCRIPT', `Selector is not clickable: ${selector}`);
    return p;
  }
  async move(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= this.width || y >= this.height)
      throw new FrameError('CAPTURE_SCRIPT', 'Pointer outside viewport');
    await this.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    this.note('move', x, y);
  }
  async click(selector: string) {
    const p = await this.point(selector);
    await this.move(p.x, p.y);
    await this.cdp.call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...p,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await this.cdp.call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...p,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
    this.note('click', p.x, p.y);
  }
  /**
   * Click the target and insert text. With `delay` (ms), insert one character at a time, so a
   * recording shows typing and the page sees an input event per character.
   */
  async type(selector: string, text: string, options: { delay?: number } = {}) {
    const delay = options.delay ?? 0;
    if (!Number.isFinite(delay) || delay < 0 || delay > 1000)
      throw new FrameError('CAPTURE_SCRIPT', 'type delay expects 0–1000 milliseconds');
    await this.click(selector);
    if (!delay) {
      await this.cdp.call('Input.insertText', { text });
      return;
    }
    for (const char of text) {
      await this.cdp.call('Input.insertText', { text: char });
      await sleep(delay);
    }
  }
  async press(
    key:
      | 'Enter'
      | 'Tab'
      | 'Escape'
      | 'Backspace'
      | 'Delete'
      | 'ArrowLeft'
      | 'ArrowRight'
      | 'ArrowUp'
      | 'ArrowDown',
  ) {
    const codes = {
      Enter: 13,
      Tab: 9,
      Escape: 27,
      Backspace: 8,
      Delete: 46,
      ArrowLeft: 37,
      ArrowRight: 39,
      ArrowUp: 38,
      ArrowDown: 40,
    };
    if (!Object.hasOwn(codes, key)) throw new FrameError('CAPTURE_SCRIPT', `Unsupported key: ${key}`);
    const p = { key, code: key, windowsVirtualKeyCode: codes[key] };
    // Enter must carry its character, or Chromium fires keydown without the default action
    // (submitting a form, a newline in a textarea).
    if (key === 'Enter') await this.cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...p });
    else await this.cdp.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...p });
    await this.cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
  }
  async scroll(deltaY: number, deltaX = 0) {
    if (!Number.isFinite(deltaY) || !Number.isFinite(deltaX))
      throw new FrameError('CAPTURE_SCRIPT', 'Scroll deltas must be finite');
    await this.cdp.call('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: this.width / 2,
      y: this.height / 2,
      deltaX,
      deltaY,
    });
  }
  async ready() {
    const deadline = performance.now() + 15000;
    while (performance.now() < deadline) {
      const status = await this.evaluate<{
        state: string;
        url: string;
      }>(`({state:document.readyState,url:location.href})`);
      if (status.url.startsWith('chrome-error:'))
        throw new FrameError(
          'CAPTURE_NAVIGATION',
          'Browser returned an error page; check URL and host policy',
        );
      if (status.state === 'complete') {
        await this.evaluate(
          `(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return true})()`,
        );
        return;
      }
      await sleep(50);
    }
    throw new FrameError('CAPTURE_NAVIGATION', 'Document readiness timed out');
  }
  async screenshot() {
    const shot = await this.cdp.call('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
    });
    return Buffer.from(shot.data, 'base64');
  }
}
