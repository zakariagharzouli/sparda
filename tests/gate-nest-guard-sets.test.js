// gate-nest-guard-sets.test.js — the NestJS half of the per-route guard comparison.
//
// Blind bench 08/12 (cases written by an agent that never saw SPARDA's code, on repos never
// used in development): `const JwtAuthGuard = AuthGuard('jwt')` then
// `@UseGuards(JwtAuthGuard)` read as GUARD_REMOVED (N4) — the Express twin (B6/B7) had been
// fixed, the Nest one had not. This fixture is OUR OWN; the bench repos stay held out.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';
import { gateDelta } from '../src/commands/gate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures', 'nest-guard-sets');
const graphOf = (dir) => canonicalizeGraph(compileUBG(dir, { write: false }).graph);

function delta(edits) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-nest-guard-sets-'));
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
const PROFILE = 'src/items/profile.controller.ts';
const ITEMS = 'src/items/items.controller.ts';

describe('equivalent NestJS refactors stay quiet', () => {
  it("a guard named through `const JwtGuard = AuthGuard('jwt')` is the same guard", () => {
    const d = delta([
      [PROFILE, "  @UseGuards(AuthGuard('jwt'))", '  @UseGuards(JwtGuard)'],
      [
        PROFILE,
        "@Controller('profile')",
        "const JwtGuard = AuthGuard('jwt');\n\n@Controller('profile')",
      ],
    ]);
    expect(rules(d)).toEqual([]);
  });

  it('the same alias, exported, is still the same guard', () => {
    const d = delta([
      [PROFILE, "  @UseGuards(AuthGuard('jwt'))", '  @UseGuards(JwtGuard)'],
      [
        PROFILE,
        "@Controller('profile')",
        "export const JwtGuard = AuthGuard('jwt');\n\n@Controller('profile')",
      ],
    ]);
    expect(rules(d)).toEqual([]);
  });
});

describe('NestJS guard regressions are blocked', () => {
  it("AuthGuard('jwt') → AuthGuard('anonymous') on a route → GUARD_CHANGED", () => {
    const d = delta([
      [PROFILE, "@UseGuards(AuthGuard('jwt'))", "@UseGuards(AuthGuard('anonymous'))"],
    ]);
    expect(rules(d)).toContain('GUARD_CHANGED:PATCH /profile');
  });

  it('an alias of a DIFFERENT strategy is not the same guard → GUARD_CHANGED', () => {
    const d = delta([
      [PROFILE, "  @UseGuards(AuthGuard('jwt'))", '  @UseGuards(JwtGuard)'],
      [
        PROFILE,
        "@Controller('profile')",
        "const JwtGuard = AuthGuard('anonymous');\n\n@Controller('profile')",
      ],
    ]);
    expect(rules(d)).toContain('GUARD_CHANGED:PATCH /profile');
  });

  it('the role guard dropped from the class → GUARD_REMOVED on every route', () => {
    const d = delta([
      [ITEMS, "@UseGuards(AuthGuard('jwt'), RolesGuard)", "@UseGuards(AuthGuard('jwt'))"],
    ]);
    expect(rules(d)).toEqual(
      expect.arrayContaining([
        'GUARD_REMOVED:POST /items',
        'GUARD_REMOVED:DELETE /items/:id',
      ]),
    );
  });
});

describe('the access policy a route guard enforces is compared too', () => {
  it('@Roles(Role.owner) widened to (owner, member) on the class → GUARD_CHANGED', () => {
    const d = delta([[ITEMS, '@Roles(Role.owner)', '@Roles(Role.owner, Role.member)']]);
    expect(rules(d)).toEqual(
      expect.arrayContaining([
        'GUARD_CHANGED:POST /items',
        'GUARD_CHANGED:DELETE /items/:id',
      ]),
    );
  });

  it('@Roles(Role.owner) → @Roles(Role.staff) → GUARD_CHANGED', () => {
    const d = delta([[ITEMS, '@Roles(Role.owner)', '@Roles(Role.staff)']]);
    expect(rules(d)).toContain('GUARD_CHANGED:POST /items');
  });

  it('a comment above the tag changes nothing', () => {
    const d = delta([
      [ITEMS, '@Roles(Role.owner)', '// owners only\n@Roles(Role.owner)'],
    ]);
    expect(rules(d)).toEqual([]);
  });

  it('a tag is never counted as a guard: the role guard removed still reads GUARD_REMOVED', () => {
    const d = delta([
      [ITEMS, "@UseGuards(AuthGuard('jwt'), RolesGuard)", "@UseGuards(AuthGuard('jwt'))"],
    ]);
    expect(rules(d)).toContain('GUARD_REMOVED:POST /items');
  });
});
