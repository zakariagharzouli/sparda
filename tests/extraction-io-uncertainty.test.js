import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { compileUBG } from '../src/ubg/compile.js';
import { extractNest } from '../src/ubg/nestjs.js';
import { extractNext } from '../src/ubg/nextjs.js';
import { extractMedusa } from '../src/ubg/medusa.js';
import { extractStrapi } from '../src/ubg/strapi.js';
const roots = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
function project(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-io-'));
  roots.push(root);
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  return root;
}
const spec = JSON.stringify({
  openapi: '3.0.0',
  paths: { '/x': { get: { responses: { 200: { description: 'ok' } } } } },
});
function denyRead(method, target) {
  const read = fs[method];
  vi.spyOn(fs, method).mockImplementation((file, ...args) => {
    if (path.resolve(String(file)) === path.resolve(target))
      throw Object.assign(Error('injected unreadable source'), { code: 'EACCES' });
    return read(file, ...args);
  });
}
it.each(['schema.sql', 'schema.prisma'])(
  'an observed unread schema %s reaches the compiler report as high risk',
  (name) => {
    const root = project({
      'api.json': spec,
      [name]: name.endsWith('sql')
        ? 'CREATE TABLE x (id INT);'
        : 'model X { id Int @id }',
    });
    denyRead('readFileSync', path.join(root, name));
    const { report } = compileUBG(root, { write: false, openapi: 'api.json' });
    expect(
      report.skipped.some(
        (s) => /unreadable.*schema/i.test(s.reason) && s.risk === 'high',
      ),
    ).toBe(true);
  },
);
it('SQL file budget is declared through compileUBG', () => {
  const files = { 'api.json': spec };
  for (let i = 0; i < 51; i++)
    files[`schemas/${String(i).padStart(2, '0')}.sql`] = `CREATE TABLE t${i}(id INT);`;
  const { report } = compileUBG(project(files), { write: false, openapi: 'api.json' });
  expect(
    report.skipped.some(
      (s) => s.reason.includes('SQL file budget exhausted') && s.risk === 'high',
    ),
  ).toBe(true);
});
it('SQL depth budget is declared through compileUBG', () => {
  const root = project({
    'api.json': spec,
    'a/b/c/d/e/f/g/schema.sql': 'CREATE TABLE hidden(id INT);',
  });
  const { report } = compileUBG(root, { write: false, openapi: 'api.json' });
  expect(
    report.skipped.some(
      (s) => s.reason.includes('SQL discovery budget exhausted') && s.risk === 'high',
    ),
  ).toBe(true);
});
it('an unreadable CREATE TABLE body is not a low-risk omission', () => {
  const { report } = compileUBG(
    project({ 'api.json': spec, 'schema.sql': 'CREATE TABLE hidden(id INT' }),
    { write: false, openapi: 'api.json' },
  );
  expect(
    report.skipped.some(
      (s) => s.reason.includes('unbalanced parens') && s.risk === 'high',
    ),
  ).toBe(true);
});
it.each([
  ['Nest', extractNest, 'src'],
  ['Next', extractNext, 'app'],
  ['Medusa', extractMedusa, 'src/api'],
  ['Strapi', extractStrapi, 'src/api'],
])('%s declares an unreadable source directory', (_name, extract, entry) => {
  const root = project({ [entry + '/placeholder.ts']: '' });
  denyRead('readdirSync', path.join(root, entry));
  const result = extract(root, entry);
  expect(result.unknownHandlers.length).toBeGreaterThan(0);
  expect(result.skipped.some((s) => s.risk === 'high')).toBe(true);
});
it('Next declares an unparseable server action source', () => {
  const root = project({
    'app/action.ts': "'use server'; export async function action(",
  });
  const r = extractNext(root, 'app');
  expect(r.unknownHandlers.length).toBeGreaterThan(0);
  expect(r.skipped.some((s) => s.risk === 'high')).toBe(true);
});
