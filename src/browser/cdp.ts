import { withDeadline } from '../errors.ts';

/**
 * A minimal Chrome DevTools Protocol client over one WebSocket. CDP payloads are external JSON;
 * callers check the fields they use.
 */
// biome-ignore lint/suspicious/noExplicitAny: protocol messages are untyped JSON, read field by field.
export type Payload = Record<string, any>;

interface Pending {
  resolve: (value: Payload) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class Cdp {
  private next = 0;
  private readonly pending = new Map<number, Pending>();
  private failure: Error | undefined;
  private failed: (error: Error) => void = () => {};
  /** Settles with the reason once the connection has failed or closed; never rejects. */
  readonly closed = new Promise<Error>(resolve => {
    this.failed = resolve;
  });
  private readonly listeners = new Set<(method: string, params: Payload) => void>();
  private readonly ws: WebSocket;

  /** Wrap an open socket; `connect` opens one. Public so the protocol logic is testable. */
  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', event => {
      let message: Payload;
      try {
        message = JSON.parse(String(event.data));
      } catch (error) {
        this.fail(error instanceof Error ? error : Error(String(error)));
        ws.close();
        return;
      }
      if (typeof message.id === 'number') {
        const pending = this.pending.get(message.id);
        if (!pending) return; // A late reply to a call that already timed out.
        clearTimeout(pending.timer);
        this.pending.delete(message.id);
        if (message.error) pending.reject(Error(String(message.error.message)));
        else pending.resolve(message.result ?? {});
      } else if (typeof message.method === 'string') {
        try {
          for (const listener of this.listeners) listener(message.method, message.params ?? {});
        } catch (error) {
          // A failing listener is a bug in Frame; it fails the session instead of the process.
          this.fail(error instanceof Error ? error : Error(String(error)));
          ws.close();
        }
      }
    });
    ws.addEventListener('error', () => this.fail(Error('Chromium connection failed')));
    ws.addEventListener('close', () => this.fail(Error('Chromium connection closed')));
  }

  static async connect(url: string, timeoutMs = 10_000): Promise<Cdp> {
    const ws = new WebSocket(url);
    let timer: NodeJS.Timeout | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        timer = setTimeout(() => reject(Error('Chromium connection timed out')), timeoutMs);
        ws.addEventListener('open', () => resolve(), { once: true });
        ws.addEventListener('error', () => reject(Error('Chromium connection failed')), { once: true });
        ws.addEventListener('close', () => reject(Error('Chromium connection closed')), { once: true });
      });
      return new Cdp(ws);
    } catch (error) {
      ws.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Subscribe to protocol events; returns the unsubscribe function. */
  on(listener: (method: string, params: Payload) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The parameters of the next `method` event; rejects on timeout or a lost connection. */
  waitFor(method: string, timeoutMs = 30_000): Promise<Payload> {
    let off = () => {};
    return withDeadline(
      Promise.race([
        new Promise<Payload>(resolve => {
          off = this.on((name, params) => {
            if (name === method) resolve(params);
          });
        }),
        this.closed.then(error => Promise.reject(error)),
      ]),
      timeoutMs,
      () => Error(`No ${method} within ${timeoutMs} ms`),
    ).finally(() => off());
  }

  call(method: string, params: Payload = {}, timeoutMs = 30_000): Promise<Payload> {
    if (this.failure || this.ws.readyState !== WebSocket.OPEN)
      return Promise.reject(this.failure ?? Error('Chromium connection is not open'));
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  /** Evaluate an expression in the page, awaiting promises; page exceptions become errors. */
  async evaluate<T = unknown>(expression: string, timeoutMs = 30_000): Promise<T> {
    const r = await this.call(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      timeoutMs,
    );
    if (r.exceptionDetails)
      throw Error(
        String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 2000),
      );
    return r.result?.value as T;
  }

  close(): void {
    this.fail(Error('Chromium connection closed'));
    this.ws.close();
  }

  private fail(error: Error): void {
    this.failure ??= error;
    this.failed(this.failure);
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(this.failure);
    }
    this.pending.clear();
  }
}
