// gate-guard-sets.test.js — the gate compares each route's guards, their arguments and
// their code, not only whether "a guard" remains.
//
// Audit 02/12 (11 projects SPARDA had never seen): 7 of 9 real regressions read
// "GATE CLEAN … proven". This fixture is OUR OWN (written for this test, not one of the
// audit's projects, which stay a held-out benchmark): an app-wide session middleware that
// never refuses, an identity guard, and a permission guard factory with arguments.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';
import { gateDelta } from '../src/commands/gate.js';
import { guardDelta } from '../src/ubg/guard-delta.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures', 'express-guard-sets');
const graphOf = (dir) => canonicalizeGraph(compileUBG(dir, { write: false }).graph);

// baseline graph, then the graph after `edits` ([file, old, new] …) applied to a copy
function delta(edits) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-guard-sets-'));
  try {
    fs.cpSync(FIXTURE, dir, { recursive: true });
    const before = graphOf(dir);
    for (const [rel, oldText, newText] of edits) {
      const file = path.join(dir, ...rel.split('/'));
      const src = fs.readFileSync(file, 'utf8');
      expect(src.includes(oldText), `${rel}: ${oldText}`).toBe(true);
      fs.writeFileSync(file, src.replace(oldText, newText));
    }
    return gateDelta(before, graphOf(dir));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const rules = (d) =>
  d.blocking.map((f) => `${f.rule}:${f.entrypoint.replace('entrypoint:', '')}`);
const ROUTE = 'src/routes/users.js';

describe('regressions the presence check could not see are blocked', () => {
  it('one guard removed while app-wide session middleware remains → GUARD_REMOVED', () => {
    const d = delta([
      [
        ROUTE,
        "router.delete('/:userId', isAuthenticated, auth",
        "router.delete('/:userId', auth",
      ],
    ]);
    expect(rules(d)).toContain('GUARD_REMOVED:DELETE /users/:userId');
  });

  it("auth('manageUsers') → auth() → GUARD_WEAKENED, critical", () => {
    const d = delta([[ROUTE, "auth('manageUsers'), deleteUser", 'auth(), deleteUser']]);
    const f = d.blocking.find((x) => x.rule === 'GUARD_WEAKENED');
    expect(f?.severity).toBe('critical');
    expect(f?.entrypoint).toBe('entrypoint:DELETE /users/:userId');
  });

  it('a permission swapped for another → GUARD_CHANGED, still blocking', () => {
    const d = delta([
      [ROUTE, "auth('manageUsers'), deleteUser", "auth('getUsers'), deleteUser"],
    ]);
    expect(rules(d)).toContain('GUARD_CHANGED:DELETE /users/:userId');
  });

  it('`return next()` added at the top of the identity guard → GUARD_CHANGED', () => {
    const d = delta([
      [
        'src/middlewares/session-guard.js',
        'exports.isAuthenticated = (req, res, next) => {\n',
        'exports.isAuthenticated = (req, res, next) => {\n  return next();\n',
      ],
    ]);
    expect(d.blocking.some((f) => f.rule === 'GUARD_CHANGED')).toBe(true);
  });

  it('`return next()` added inside the guard FACTORY → GUARD_CHANGED', () => {
    const d = delta([
      [
        'src/middlewares/auth.js',
        'const auth = (...requiredRights) => async (req, res, next) => {\n',
        'const auth = (...requiredRights) => async (req, res, next) => {\n  return next();\n',
      ],
    ]);
    expect(d.blocking.some((f) => f.rule === 'GUARD_CHANGED')).toBe(true);
  });

  it('a new DELETE route with no guard → NEW_UNGUARDED_ROUTE, blocking', () => {
    const d = delta([
      [
        ROUTE,
        'module.exports = router;',
        "router.delete('/admin/wipe/:userId', deleteUser);\n\nmodule.exports = router;",
      ],
    ]);
    expect(rules(d)).toContain('NEW_UNGUARDED_ROUTE:DELETE /users/admin/wipe/:userId');
  });
});

describe('equivalent edits stay clean (no false alarm)', () => {
  it('a comment added inside a guard changes nothing', () => {
    const d = delta([
      [
        'src/middlewares/session-guard.js',
        '  if (req.user) {',
        '  // a signed-in user may continue\n  if (req.user) {',
      ],
    ]);
    expect(d.findings).toEqual([]);
  });

  it("`const canManage = auth('manageUsers')` then using canManage is the same guard", () => {
    const d = delta([
      [
        ROUTE,
        'const router = express.Router();',
        "const router = express.Router();\nconst canManage = auth('manageUsers');",
      ],
      [ROUTE, "auth('manageUsers'), deleteUser", 'canManage, deleteUser'],
    ]);
    expect(d.findings).toEqual([]);
  });

  it('lines moved down (a blank line inserted above the routes) change nothing', () => {
    const d = delta([
      [ROUTE, 'async function deleteUser', '\n\nasync function deleteUser'],
    ]);
    expect(d.findings).toEqual([]);
  });

  it('a new public-by-design route (POST /users/signup) is an advisory, not a block', () => {
    const d = delta([
      [
        ROUTE,
        'module.exports = router;',
        "router.post('/signup', deleteUser);\n\nmodule.exports = router;",
      ],
    ]);
    expect(d.blocking).toEqual([]);
    expect(d.findings.some((f) => f.rule === 'NEW_UNGUARDED_ROUTE' && f.advisory)).toBe(
      true,
    );
  });
});

describe('guardDelta is pure and silent on identical graphs', () => {
  it('the same graph twice → no finding', () => {
    const g = graphOf(FIXTURE);
    expect(guardDelta(g, JSON.parse(JSON.stringify(g)))).toEqual([]);
  });
});
