// A Nest controller's prefix was read as "a string literal, else ''". The "else"
// was silent: no unknown handler, no skip. Measured on engine 576aacd against six
// real repositories (measured 2026-09-11): 56 of 303 controllers and 317
// of 1 493 decorated methods sat under a non-literal `@Controller(...)` — an enum
// member (Immich), an options object (Cal.com, Novu), an array (Twenty). On Immich
// 42 of the 254 operations of the official OpenAPI contract were absent at their
// declared path, and `getAssetInfo` + `getUser` were ONE entrypoint, `GET /:id`,
// carrying the guards of both controllers.
//
// This file pins the two halves of the repair:
//   1. a prefix the build forces is READ — by the same closed grammar a method
//      path already had, plus enum members and the options object;
//   2. a prefix the grammar cannot force is DECLARED, never erased in silence.
//
// Like the method-path grammar, this improves ONE thing: which URL a handler
// already found is served at. It may not credit a guard, an effect or a verdict.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const { graph, report } = compileUBG(
  path.join(here, 'fixtures', 'nest-controller-prefix'),
  { write: false },
);
const g = canonicalizeGraph(graph);
const routes = g.nodes
  .filter((n) => n.kind === 'entrypoint')
  .map((n) => n.id)
  .sort();
const skips = report.skipped ?? [];
const declaredFor = (controller) =>
  skips.filter((s) =>
    s.reason.startsWith(`unreadable controller prefix on ${controller}.`),
  );

describe('a controller prefix the build forces is read', () => {
  it('an imported enum member — and the collision it caused is gone', () => {
    expect(routes).toContain('entrypoint:GET /assets/:id');
    expect(routes).toContain('entrypoint:GET /users/:id');
    // the merged entrypoint both handlers used to share
    expect(routes).not.toContain('entrypoint:GET /:id');
  });

  it('an ALIASED enum import reads the exported name, not the local one', () => {
    // `import { RouteKey as Keys }` then `@Controller(Keys.User)`
    expect(routes).toContain('entrypoint:GET /users/:id');
    expect(declaredFor('UserController')).toEqual([]);
  });

  it('an options object: its `path` is the prefix, `version` moves nothing', () => {
    expect(routes).toContain('entrypoint:GET /v2/me');
    expect(routes).toContain('entrypoint:PATCH /v2/me');
  });

  it('an array of prefixes serves every method under EACH prefix', () => {
    expect(routes).toContain('entrypoint:GET /api-keys');
    expect(routes).toContain('entrypoint:GET /apiKeys');
  });

  it('several prefixes multiply with several method paths — no route is dropped', () => {
    // `@Controller(['api-keys','apiKeys'])` x `@Post(['rotate','revoke'])`
    for (const r of [
      'entrypoint:POST /api-keys/rotate',
      'entrypoint:POST /api-keys/revoke',
      'entrypoint:POST /apiKeys/rotate',
      'entrypoint:POST /apiKeys/revoke',
    ])
      expect(routes).toContain(r);
  });

  it('an imported const, and a LOCAL enum member inside an options object', () => {
    expect(routes).toContain('entrypoint:GET /teams/list');
    expect(routes).toContain('entrypoint:GET /local-root/ping');
  });

  it('an options object with no `path` is the root, and is NOT a doubt', () => {
    expect(routes).toContain('entrypoint:GET /host-only');
    expect(declaredFor('HostController')).toEqual([]);
  });

  it('a resolved prefix leaves NO declared boundary behind', () => {
    for (const c of [
      'AssetController',
      'UserController',
      'MeController',
      'AliasController',
      'TeamsController',
      'LocalController',
    ])
      expect(declaredFor(c), c).toEqual([]);
  });
});

describe('a prefix outside the grammar stays unknown — and is now DECLARED', () => {
  const negatives = [
    ['a call expression', 'BuiltController', 'built'],
    ['a property read on an object literal', 'ObjectMemberController', 'object'],
    ['an options object with a spread', 'SpreadController', 'spread'],
    ['a numeric enum member', 'NumericController', 'numeric'],
    ['a member the enum does not define', 'MissingController', 'missing'],
    ['an enum the other module does not export', 'HiddenController', 'hidden'],
    ['an options object whose `path` is a call', 'OptionCallController', 'option'],
  ];

  for (const [title, controller, leaf] of negatives) {
    it(`${title} — declared at high risk, once per handler`, () => {
      const declared = declaredFor(controller);
      expect(declared, controller).toHaveLength(1);
      expect(declared[0].risk).toBe('high');
    });

    it(`${title} — no URL is invented for it, not even the root`, () => {
      // merged with #71: a handler whose prefix cannot be read is DECLARED (unknown
      // handler, high risk) and gets no entrypoint — mounting it at the root let two
      // controllers' `GET :id` merge and borrow each other's guards.
      expect(routes).not.toContain(`entrypoint:GET /${leaf}-leaf`);
    });
  }

  it('every declared prefix is also an unknown handler the ledger can count', () => {
    const vias = (report.unknownHandlers ?? []).filter((u) =>
      u.via.startsWith('unresolved-controller-prefix:'),
    );
    expect(vias.map((u) => u.target).sort()).toEqual(
      negatives.map(([, c]) => `${c}.leaf`).sort(),
    );
  });

  it('no rejected form invents a URL', () => {
    for (const invented of [
      'entrypoint:GET /built/built-leaf',
      'entrypoint:GET /reports/object-leaf',
      'entrypoint:GET /spread/spread-leaf',
      'entrypoint:GET /1/numeric-leaf',
      'entrypoint:GET /undefined/missing-leaf',
      'entrypoint:GET /secret/hidden-leaf',
      'entrypoint:GET /built/option-leaf',
    ])
      expect(routes).not.toContain(invented);
  });
});

describe('prefix precision improves visibility and nothing else', () => {
  it('credits no guard', () => {
    expect(g.nodes.filter((n) => n.kind === 'guard')).toEqual([]);
  });

  it('creates no effect', () => {
    expect(g.nodes.filter((n) => n.kind === 'effect')).toEqual([]);
  });

  it('the route table is exactly the thirteen routes whose URL is known', () => {
    // 20 handlers in the fixture; the 7 under an unreadable prefix are declared, not routed (#71)
    expect(routes).toHaveLength(13);
  });
});

// --- the oracle's half ---------------------------------------------------------
// The boot-free oracle is a SECOND reader, deliberately not sharing the extractor's
// grammar. It reads the purely syntactic prefixes (literal, array, options object)
// and must now CARRY the ones it cannot read instead of dropping them — otherwise a
// premise checked against a fraction of the surface is announced as 'measured'.
import { staticOracle } from '../src/ubg/oracle-static.js';
import { verifyPremise, basisFrom } from '../src/ubg/premise.js';

const dir = path.join(here, 'fixtures', 'nest-controller-prefix');

describe('the convention oracle carries its own blind spot', () => {
  const oracle = staticOracle(dir, { framework: 'nestjs', entryFile: 'src' });
  const urls = oracle.routes.map((r) => `${r.method} ${r.path}`).sort();

  it('reads an options-object prefix and an array of prefixes with its own eyes', () => {
    expect(urls).toContain('GET /v2/me');
    expect(urls).toContain('PATCH /v2/me');
    expect(urls).toContain('GET /api-keys');
    expect(urls).toContain('GET /apiKeys');
    expect(urls).toContain('GET /host-only');
  });

  it('does NOT follow a binding — an enum prefix is unread by the oracle, by design', () => {
    // the extractor resolves `RouteKey.Asset`; if the oracle followed the same
    // grammar, the two would agree by construction and the diff would prove nothing
    expect(urls).not.toContain('GET /assets/:id');
    expect(urls).not.toContain('GET /:id');
  });

  it('every controller it declined is counted, with its handlers', () => {
    const names = oracle.unread.map((u) => u.controller).sort();
    expect(names).toEqual(
      [
        'AssetController',
        'UserController',
        'TeamsController',
        'LocalController',
        'BuiltController',
        'ObjectMemberController',
        'SpreadController',
        'NumericController',
        'MissingController',
        'HiddenController',
        'OptionCallController',
      ].sort(),
    );
    for (const u of oracle.unread) expect(u.handlers).toBe(1);
  });

  it('a partly-read surface is NOT a measured premise', async () => {
    const premise = await verifyPremise(g, {
      framework: 'nestjs',
      entryFile: 'src',
      cwd: dir,
      unknownHandlers: report.unknownHandlers,
    });
    expect(premise.available).toBe(true);
    expect(premise.partial).toBe(true);
    expect(premise.unread).toBe(11);
    expect(premise.gaps).toEqual([]); // what it DID read agrees with the graph
    expect(basisFrom(premise)).toBe('unmeasured');
  });

  it('a fully-read surface is still measured — the new state costs a healthy app nothing', () => {
    expect(basisFrom({ available: true, gaps: [] })).toBe('measured');
    expect(
      basisFrom({ available: true, gaps: [], partial: true, basis: 'unmeasured' }),
    ).toBe('unmeasured');
  });
});
