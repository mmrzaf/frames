import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Cdp } from '../../src/browser/cdp.ts';

class FakeSocket extends EventTarget {
  readyState: number = WebSocket.OPEN;
  sent: { id: number; method: string }[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  reply(value: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) }));
  }
  close() {
    this.readyState = WebSocket.CLOSED;
    this.dispatchEvent(new Event('close'));
  }
}

test('CDP replies are correlated; protocol errors and disconnects reject at once', async () => {
  const socket = new FakeSocket();
  const cdp = new Cdp(socket as unknown as WebSocket);
  const events: string[] = [];
  const off = cdp.on(method => events.push(method));
  const first = cdp.call('first');
  const second = cdp.call('second');
  socket.reply({ id: socket.sent[1]!.id, result: { value: 2 } });
  socket.reply({ method: 'Page.loadEventFired', params: {} });
  socket.reply({ id: socket.sent[0]!.id, result: { value: 1 } });
  assert.deepEqual(await first, { value: 1 });
  assert.deepEqual(await second, { value: 2 });
  off();
  socket.reply({ method: 'Ignored.afterUnsubscribe', params: {} });
  assert.deepEqual(events, ['Page.loadEventFired']);
  const failed = cdp.call('failed');
  socket.reply({ id: socket.sent.at(-1)!.id, error: { message: 'protocol error' } });
  await assert.rejects(failed, /protocol error/);
  const pending = cdp.call('waiting');
  socket.close();
  await assert.rejects(pending, /closed/);
  await assert.rejects(cdp.call('after close'), /closed/);
});

test('CDP timeouts and malformed messages leave nothing outstanding', async () => {
  const socket = new FakeSocket();
  const cdp = new Cdp(socket as unknown as WebSocket);
  await assert.rejects(cdp.call('slow', {}, 5), /timed out/);
  socket.reply({ id: socket.sent[0]!.id, result: {} });
  const pending = cdp.call('next');
  socket.dispatchEvent(new MessageEvent('message', { data: 'invalid JSON' }));
  await assert.rejects(pending);
  await assert.rejects(cdp.call('later'));
  assert.equal(socket.readyState, WebSocket.CLOSED);
});

test('waiting for an event resolves on it, and rejects on timeout or a lost connection', async () => {
  const socket = new FakeSocket();
  const cdp = new Cdp(socket as unknown as WebSocket);
  const loaded = cdp.waitFor('Page.loadEventFired');
  socket.reply({ method: 'Page.frameNavigated', params: {} });
  socket.reply({ method: 'Page.loadEventFired', params: { timestamp: 1 } });
  assert.deepEqual(await loaded, { timestamp: 1 });
  await assert.rejects(cdp.waitFor('Never.fired', 5), /within 5 ms/);
  const lost = cdp.waitFor('Page.loadEventFired');
  socket.close();
  await assert.rejects(lost, /closed/);
  await assert.rejects(cdp.waitFor('Page.loadEventFired'), /closed/);
});

test('a failing event listener fails the session instead of the process', async () => {
  const socket = new FakeSocket();
  const cdp = new Cdp(socket as unknown as WebSocket);
  cdp.on(() => {
    throw Error('listener bug');
  });
  const pending = cdp.call('waiting');
  socket.reply({ method: 'Runtime.consoleAPICalled', params: {} });
  await assert.rejects(pending, /listener bug/);
  assert.equal(socket.readyState, WebSocket.CLOSED);
  assert.match((await cdp.closed).message, /listener bug/);
});
