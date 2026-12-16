// Recording script for assets/app.html; the capture command is in README.md.
// This is Node code that drives a real browser; the render uses only the saved recording.
import assert from 'node:assert/strict';
import type { CapturePage } from '@frame/capture';

const TASK = 'Write the release notes';

export async function capture(page: CapturePage) {
  await page.wait(800);
  await page.move(700, 300);
  await page.wait(300);
  await page.type('#new-task', TASK, { delay: 55 });
  await page.wait(400);
  await page.press('Enter');
  await page.waitFor('[data-id="t6"]');
  assert.equal(await page.evaluate(`document.querySelector('[data-id="t6"] .title').textContent`), TASK);
  await page.wait(1200);
  await page.click('[data-id="t6"] .start');
  await page.waitFor('#doing [data-id="t6"]');
  await page.wait(1300);
  await page.click('#doing [data-id="t6"] .finish');
  await page.waitFor('#done [data-id="t6"]');
  assert.equal(await page.evaluate(`document.getElementById('count').textContent`), '3 of 6 done');
  await page.wait(800);
}
