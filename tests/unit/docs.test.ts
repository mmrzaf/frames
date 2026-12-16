import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../../src/project.ts';

const documents = () => {
  const files = ['AGENTS.md', 'README.md', 'CHANGELOG.md', 'examples/README.md'];
  for (const name of readdirSync(join(ROOT, 'docs'))) if (name.endsWith('.md')) files.push(`docs/${name}`);
  for (const name of readdirSync(join(ROOT, 'examples'), { withFileTypes: true }))
    if (name.isDirectory() && existsSync(join(ROOT, 'examples', name.name, 'README.md')))
      files.push(`examples/${name.name}/README.md`);
  return files;
};

test('the agent entry stays small, is what Claude Code loads, and names the loop', () => {
  const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8');
  assert.ok(
    Buffer.byteLength(agents) <= 2400,
    `AGENTS.md is ${Buffer.byteLength(agents)} bytes; keep details in docs/`,
  );
  assert.equal(readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8').trim(), '@AGENTS.md');
  for (const command of ['new', 'still', 'preview', 'inspect', 'render', 'verify'])
    assert.match(agents, new RegExp(`frame ${command}\\b`), command);
});

test('every relative link in the docs resolves', () => {
  for (const file of documents()) {
    const text = readFileSync(join(ROOT, file), 'utf8');
    for (const [, target] of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/gu)) {
      if (/^[a-z]+:/u.test(target!)) continue;
      assert.ok(existsSync(join(ROOT, dirname(file), target!)), `${file} links to missing ${target}`);
    }
  }
});

test('docs name only commands the CLI has', () => {
  const cli = readFileSync(join(ROOT, 'src', 'cli.ts'), 'utf8');
  for (const file of documents()) {
    if (file === 'CHANGELOG.md') continue;
    const text = readFileSync(join(ROOT, file), 'utf8');
    for (const [, command] of text.matchAll(/(?:bin\/frame|`frame) ([a-z]+)\b/gu))
      assert.ok(
        command === 'help' || new RegExp(`^  ${command}: \\{`, 'mu').test(cli),
        `${file}: unknown command "${command}"`,
      );
  }
});
