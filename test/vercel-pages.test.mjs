import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { arrangePages } from '../scripts/vercel-pages.mjs';

const output = (t, files) => {
  const dir = mkdtempSync(join(tmpdir(), 'vivace-pages-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
};

test('a landing vira a inicial e o aplicativo vira entrar.html', t => {
  const dir = output(t, { 'index.html': 'app', 'landing.html': 'landing' });
  arrangePages(dir);
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'landing');
  assert.equal(readFileSync(join(dir, 'entrar.html'), 'utf8'), 'app');
  assert.equal(existsSync(join(dir, 'landing.html')), false);
});

test('sem landing.html falha e não mexe no aplicativo', t => {
  const dir = output(t, { 'index.html': 'app' });
  assert.throws(() => arrangePages(dir), /landing\.html/);
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'app');
});

test('vercel.json reescreve /entrar e redireciona /landing.html', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
  // A Vercel compara a origem de forma estrita: /entrar não casa com /entrar/.
  assert.deepEqual(config.rewrites, [
    { source: '/entrar', destination: '/entrar.html' },
    { source: '/entrar/', destination: '/entrar.html' }
  ]);
  assert.deepEqual(config.redirects, [{ source: '/landing.html', destination: '/', permanent: false }]);
});

test('o aplicativo resolve os arquivos a partir da raiz', () => {
  assert.match(readFileSync('index.html', 'utf8'), /<base href="\/"/);
});

test('a landing leva ao login pelo topo, pelo meio e pelo rodapé', () => {
  const html = readFileSync('public/landing.html', 'utf8');
  assert.equal(html.match(/href="\/entrar"/g)?.length, 3);
  assert.doesNotMatch(html, /href="\/"/);
});

test('o login tem um link de volta para a landing', () => {
  const html = readFileSync('src/app/auth.component.html', 'utf8');
  assert.match(html, /<a href="\/"[^>]*>Voltar para o site<\/a>/);
});
