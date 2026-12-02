// init-compiler-floor.test.js — `init` and `prove` no longer disagree on how many routes exist.
//
// Audit 01-12, defect 5: on NodeGoat (`module.exports = function (app) { app.get(...) }`),
// init's v0 parser found 0 routes and declared nothing — init refused to run — while prove
// found 19. The UBG compiler is now init's floor: what it sees and the v0 parser missed is
// added (partial, path params only) and named in `skipped`; nothing is duplicated, and a
// compiler failure never becomes a new way for init to fail.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseExpressProject } from '../src/parser/express.js';
import { withCompilerRoutes } from '../src/commands/init.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures', 'express-routes-function');

describe('init takes the compiler as its floor', () => {
  it('the v0 parser alone misses this shape entirely (the reproduced defect)', () => {
    const v0 = parseExpressProject(FIXTURE, 'server.js');
    expect(v0.routes).toEqual([]);
  });

  it('united, init sees every route prove sees, marked partial and declared', () => {
    const v0 = parseExpressProject(FIXTURE, 'server.js');
    const { routes, skipped } = withCompilerRoutes(FIXTURE, v0.routes, v0.skipped);
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      'get /items/:id',
      'post /items',
    ]);
    const item = routes.find((r) => r.path === '/items/:id');
    expect(item.confidence).toBe('partial');
    expect(item.params).toEqual([
      { name: 'id', in: 'path', type: 'string', required: true },
    ]);
    expect(item.description).toBe('GET /items/:id');
    expect(skipped.filter((s) => /found by the compiler/.test(s.reason))).toHaveLength(2);
  });

  it('a route the v0 parser already has is not duplicated', () => {
    const known = [{ method: 'get', path: '/items/:id', params: [], confidence: 'high' }];
    const { routes } = withCompilerRoutes(FIXTURE, known, []);
    expect(routes.filter((r) => r.path === '/items/:id')).toHaveLength(1);
    expect(routes).toHaveLength(2);
  });

  it('a compiler failure leaves init exactly as it was', () => {
    const boom = () => {
      throw new Error('compile failed');
    };
    const known = [{ method: 'get', path: '/x', params: [] }];
    expect(withCompilerRoutes(FIXTURE, known, [], boom)).toEqual({
      routes: known,
      skipped: [],
    });
  });
});
