// O8 — owner-scope asymmetry (ubg/scope-asymmetry.js).
//
// One route cannot tell "this app never scopes this table" from "this app always
// scopes it, and this route forgot". Several routes can: when N routes filter a
// table by the session identity, the app has declared the table owner-scoped, and a
// route that selects a row of it by a client-chosen id with no owner scope on its
// path deviates from the app's OWN convention (Engler et al., SOSP 2001, applied to
// BOLA/IDOR).
//
// The contract pinned here is mostly about what the rule must NOT do, because an
// authorization advisory that cries on healthy routes is switched off within a week:
// it stays advisory, it needs a real convention, and it never fires where the
// per-route obligation (O7) would not.
import { describe, expect, it } from 'vitest';
import {
  scopeAsymmetryFindings,
  MIN_SCOPED_PEERS,
  MIN_CONFIDENCE,
} from '../src/ubg/scope-asymmetry.js';
import { checkGraph } from '../src/ubg/apocalypse.js';

let line = 0;
const effect = (table, meta = {}) => ({
  id: `effect:db_read:svc.ts:${++line}:0`,
  kind: 'effect',
  loc: { file: 'svc.ts', line },
  meta: { effectType: 'db_read', op: 'select', table, ...meta },
});
const scoped = (table, key = 'userId') =>
  effect(table, {
    ownerScoped: true,
    idScoped: true,
    filterOrigins: [{ name: key, origin: 'session' }],
  });
const byClientId = (table) =>
  effect(table, { idScoped: true, filterOrigins: [{ name: 'id', origin: 'params' }] });
const route = (label, effects, over = {}) => ({
  ep: { id: `entrypoint:${label}`, label },
  guarded: true,
  adminish: false,
  ownerAsserted: false,
  effects,
  ...over,
});

const peers = (n, table = 'order') =>
  Array.from({ length: n }, (_, i) => route(`GET /orders/own-${i}`, [scoped(table)]));

describe('a route that deviates from the app’s own owner scope', () => {
  const findings = scopeAsymmetryFindings([
    ...peers(3),
    route('GET /orders/:id/export', [byClientId('order')]),
  ]);

  it('is reported once, against the table and the convention it breaks', () => {
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f.rule).toBe('OWNER_SCOPE_ASYMMETRY');
    expect(f.entrypoint).toBe('entrypoint:GET /orders/:id/export');
    expect(f.table).toBe('order');
    expect(f.scopedPeers).toBe(3);
    expect(f.deviantRoutes).toBe(1);
    expect(f.confidence).toBe(0.75);
    expect(f.scopeKeys).toEqual(['userId']);
  });

  it('names the comparison point — the routes that DO scope', () => {
    expect(findings[0].peers).toEqual([
      'entrypoint:GET /orders/own-0',
      'entrypoint:GET /orders/own-1',
      'entrypoint:GET /orders/own-2',
    ]);
    expect(findings[0].evidence).toHaveLength(1);
  });

  it('is ADVISORY — it can never gate a verdict', () => {
    expect(findings[0].advisory).toBe(true);
    expect(findings[0].severity).toBe('info');
  });
});

describe('it needs a real convention', () => {
  it(`fewer than ${MIN_SCOPED_PEERS} scoped routes is a coincidence, not a rule`, () => {
    expect(
      scopeAsymmetryFindings([
        ...peers(1),
        route('GET /orders/:id', [byClientId('order')]),
      ]),
    ).toEqual([]);
  });

  it(`a "rule" most routes break (confidence < ${MIN_CONFIDENCE}) is not the rule`, () => {
    // 2 scoped, 3 unscoped: the honest reading is that `order` is not owner-scoped here
    const out = scopeAsymmetryFindings([
      ...peers(2),
      route('GET /a/:id', [byClientId('order')]),
      route('GET /b/:id', [byClientId('order')]),
      route('GET /c/:id', [byClientId('order')]),
    ]);
    expect(out).toEqual([]);
  });

  it('the convention is per TABLE — scoping `order` says nothing about `tag`', () => {
    expect(
      scopeAsymmetryFindings([
        ...peers(3, 'order'),
        route('GET /tags/:id', [byClientId('tag')]),
      ]),
    ).toEqual([]);
  });
});

describe('it never fires where the per-route obligation would not', () => {
  const base = peers(3);
  const deviant = (over, effects = [byClientId('order')]) =>
    scopeAsymmetryFindings([...base, route('GET /orders/:id/x', effects, over)]);

  it('an unauthenticated route is O1’s business, not this rule’s', () => {
    expect(deviant({ guarded: false })).toEqual([]);
  });

  it('an admin / system surface is exempt', () => {
    expect(deviant({ adminish: true })).toEqual([]);
  });

  it('a call-site ownership assertion clears it (G1)', () => {
    expect(deviant({ ownerAsserted: true })).toEqual([]);
  });

  it('an owner scope on ANOTHER table of the same path may be the transitive proof', () => {
    // load the caller's account by session, then read its orders by account id
    expect(deviant({}, [scoped('account'), byClientId('order')])).toEqual([]);
  });

  it('a route that reads the table WITHOUT selecting by a client id is not deviant', () => {
    // a list with no filter is a different question (and a different rule)
    expect(deviant({}, [effect('order')])).toEqual([]);
  });

  it('a route that scopes the table itself is a peer, even if it also selects by id', () => {
    const out = scopeAsymmetryFindings([
      ...base,
      route('GET /orders/:id', [scoped('order'), byClientId('order')]),
    ]);
    expect(out).toEqual([]);
  });
});

describe('determinism and wiring', () => {
  it('the result does not depend on the order the routes arrive in', () => {
    const rs = [
      ...peers(3),
      route('GET /orders/:id/a', [byClientId('order')]),
      route('GET /orders/:id/b', [byClientId('order')]),
    ];
    const a = scopeAsymmetryFindings(rs);
    const b = scopeAsymmetryFindings([...rs].reverse());
    const strip = (fs) => fs.map(({ evidence: _evidence, ...f }) => f);
    expect(strip(b)).toEqual(strip(a));
    expect(a.map((f) => f.entrypoint)).toEqual([
      'entrypoint:GET /orders/:id/a',
      'entrypoint:GET /orders/:id/b',
    ]);
  });

  it('checkGraph runs it and counts it as an obligation, on an empty graph too', () => {
    const { findings, obligations } = checkGraph({ nodes: [], edges: [] });
    expect(findings).toEqual([]);
    expect(obligations).toBe(1); // O8 is the only obligation that is not per-route
  });
});
