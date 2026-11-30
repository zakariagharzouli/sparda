// The session identity, followed from a Nest controller into the provider that
// builds the query.
//
// Measured on the hand-labelled grey zone (2026-11-15, 20 routes on Ghostfolio and
// Cal.com that select an object by a client id and were cleared only by an owner
// signal on ANOTHER table or by a route-wide assertion): 9 of the 20 were safe
// because the controller hands `request.user.id` to a service that filters on it —
// and the engine lost that identity at the call. Two of the reasons are lifted here:
//
//   1. the controller → provider binding was only proved for a module that also
//      registers entities with `forFeature`, which a Prisma application never does;
//   2. a DESTRUCTURED parameter (`remove({ id, userId })`) was never seeded —
//      "Identifier params only".
//
// Measured effect: 2 of those 9 routes are cleared. The other 7 are NOT, and the
// last block of this file pins why — a custom parameter decorator and a parameter
// taken whole are still unread.
//
// Both changes only carry an ORIGIN: which request surface a
// value came from. A session origin makes a filter owner-scoped; a CLIENT origin
// crossing the same seam must stay client — that half is the one that matters,
// because an ownership-named key fed by a client value is the IDOR itself.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';
import { indexGraph } from '../src/ubg/apocalypse.js';
import { reachFrom } from '../src/ubg/reach.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const { graph } = compileUBG(path.join(here, 'fixtures', 'nest-session-seed'), {
  write: false,
});
const g = indexGraph(canonicalizeGraph(graph));
const queryOf = (route) => {
  const id = `entrypoint:GET /items/${route}`;
  expect(g.nodes.has(id), id).toBe(true);
  const effects = [...reachFrom(id, g.cfOut, id)]
    .map((n) => g.nodes.get(n))
    .filter((n) => n?.kind === 'effect' && n.meta.table);
  expect(effects, route).toHaveLength(1);
  return effects[0].meta;
};
const SESSION = [{ name: 'id', origin: 'session' }];
const CLIENT = [{ name: 'id', origin: 'params' }];

describe('a session identity crosses the controller → provider seam', () => {
  const crossing = [
    ['a positional argument', 'positional-session'],
    ['a destructured parameter fed by an object literal', 'object-session'],
    ['positional, read off the INJECTED request', 'positional-injected'],
    ['destructured, read off the INJECTED request', 'object-injected'],
    ['a pattern that renames the key and defaults it', 'object-renamed'],
  ];
  for (const [title, route] of crossing)
    it(`${title} — the filter is owner-scoped, by origin`, () => {
      const meta = queryOf(route);
      expect(meta.filterOrigins).toEqual(SESSION);
      expect(meta.ownerScoped).toBe(true);
    });
});

describe('a CLIENT value crossing the same seam stays a client value', () => {
  it('positional: the id the caller chose is named as such', () => {
    const meta = queryOf('positional-client/:id');
    expect(meta.filterOrigins).toEqual(CLIENT);
    expect(meta.ownerScoped).toBeUndefined();
  });

  it('destructured under an OWNERSHIP-NAMED key: still client, never a scope', () => {
    // `{ userId: <@Param id> }` → `where: { id: userId }`. The key is called
    // `userId`; the value is the attacker's. Origin beats name.
    const meta = queryOf('object-client/:id');
    expect(meta.filterOrigins).toEqual(CLIENT);
    expect(meta.ownerScoped).toBeUndefined();
  });

  it('the key the pattern READS decides — a session value under another key proves nothing', () => {
    // `{ actorId: session, userId: <client> }` read as `{ userId }`
    const meta = queryOf('object-other-key/:id');
    expect(meta.filterOrigins).toEqual(CLIENT);
    expect(meta.ownerScoped).toBeUndefined();
  });
});

describe('what is not forced does not cross', () => {
  const refused = [
    ['a parameter taken whole (`args.userId`)', 'whole-object'],
    ['an object literal with a spread', 'object-spread'],
    ['a local the callee rebinds before use', 'object-rebound'],
    ['a custom parameter decorator (not read yet)', 'custom-decorator'],
  ];
  for (const [title, route] of refused)
    it(`${title} — no origin, no owner scope`, () => {
      const meta = queryOf(route);
      expect(meta.filterOrigins ?? []).toEqual([]);
      expect(meta.ownerScoped).toBeUndefined();
    });
});
