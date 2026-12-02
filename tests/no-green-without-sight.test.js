// no-green-without-sight.test.js — no command may print a pass over what it could not see.
//
// Reproduced on 0.74.0 (FastAPI official template shape): `gate --arm`, remove the route's
// only guard (`dependencies=[Depends(...)]`, which the compiler did not read), `gate` →
// "✓ GATE CLEAN … proven vs baseline", exit 0. Both graphs had zero guards, so the diff was
// empty, and an empty diff was read as a pass. The rule this file locks, for every surface
// that can print a positive word (gate CLEAN, review PROVEN, prove/apocalypse/badge PROVEN):
// an absence of difference — or of findings — over a surface with no visible protection,
// no state-changing behavior, or coverage under the floor is NO PROOF, never a pass.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';
import { checkGraph, verdictOf, verdictState } from '../src/ubg/apocalypse.js';
import { surveyBlindspots } from '../src/ubg/blindspots.js';
import { deltaBlindness } from '../src/ubg/delta-blindness.js';
import { gateDelta, runGate, NO_PROOF_EXIT } from '../src/commands/gate.js';
import { reviewGraphs } from '../src/commands/review.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => path.join(here, 'fixtures', name);
const compiled = (dir) => compileUBG(dir, { write: false });
const graphOf = (dir) => canonicalizeGraph(compiled(dir).graph);
const clone = (g) => JSON.parse(JSON.stringify(g));
const POSITIVE = new Set(['PROVEN', 'PARTIAL']);

afterEach(() => {
  process.exitCode = undefined;
});

describe('deltaBlindness — the four ways a comparison can be blind', () => {
  const healthy = graphOf(fixture('ubg-semantics'));

  it('a graph with routes, writes and guards can support a pass', () => {
    expect(deltaBlindness(healthy, clone(healthy), { coverage: 0.9 })).toBe(null);
  });

  it('no routes on either side → no-routes', () => {
    const empty = { nodes: [], edges: [] };
    expect(deltaBlindness(empty, empty)?.code).toBe('no-routes');
  });

  it('routes but no state-changing behavior → no-state-change', () => {
    const readOnly = clone(healthy);
    readOnly.nodes = readOnly.nodes.filter((n) => n.kind !== 'effect');
    expect(deltaBlindness(readOnly, clone(readOnly))?.code).toBe('no-state-change');
  });

  it('coverage under the floor → low-coverage', () => {
    expect(deltaBlindness(healthy, clone(healthy), { coverage: 0.01 })?.code).toBe(
      'low-coverage',
    );
  });

  it('writes but no guard on either side → no-guards', () => {
    const unguarded = clone(healthy);
    unguarded.nodes = unguarded.nodes.filter((n) => n.kind !== 'guard');
    expect(deltaBlindness(unguarded, clone(unguarded))?.code).toBe('no-guards');
  });

  it('a guard present on ONE side is enough sight: the diff itself reports its loss', () => {
    const noGuards = clone(healthy);
    const guardIds = new Set(
      noGuards.nodes.filter((n) => n.kind === 'guard').map((n) => n.id),
    );
    noGuards.nodes = noGuards.nodes.filter((n) => !guardIds.has(n.id));
    noGuards.edges = noGuards.edges.filter(
      (e) => !guardIds.has(e.from) && !guardIds.has(e.to),
    );
    expect(deltaBlindness(healthy, noGuards, { coverage: 0.9 })).toBe(null);
    expect(
      gateDelta(healthy, noGuards).blocking.some((f) => f.rule === 'GUARD_REMOVED'),
    ).toBe(true);
  });
});

describe('the reproduced false green: FastAPI guard the compiler cannot see', () => {
  const copy = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-unseen-guard-'));
    fs.cpSync(fixture('fastapi-unseen-guard'), dir, { recursive: true });
    return dir;
  };
  const stripGuard = (dir) => {
    const main = path.join(dir, 'app', 'main.py');
    const src = fs.readFileSync(main, 'utf8');
    const stripped = src.replace(
      ', dependencies=[Depends(get_current_active_superuser)]',
      '',
    );
    expect(stripped).not.toBe(src);
    fs.writeFileSync(main, stripped);
  };
  const quietly = async (fn) => {
    const log = console.log;
    const lines = [];
    console.log = (s) => lines.push(String(s));
    try {
      return { result: await fn(), out: lines.join('\n') };
    } finally {
      console.log = log;
    }
  };

  it('gate: removing the unseen guard is NO PROOF (exit 3, ok:null), never CLEAN', async () => {
    const dir = copy();
    try {
      const armed = await quietly(() => runGate({ cwd: dir, arm: true }));
      expect(armed.out).toMatch(/BLIND/);
      stripGuard(dir);
      const human = await quietly(() => runGate({ cwd: dir }));
      expect(human.out).not.toMatch(/GATE CLEAN/);
      expect(human.out).toMatch(/NO PROOF/);
      expect(process.exitCode).toBe(NO_PROOF_EXIT);
      process.exitCode = undefined;
      const json = await quietly(() => runGate({ cwd: dir, json: true }));
      const parsed = JSON.parse(json.out);
      expect(parsed.ok).toBe(null);
      expect(parsed.noProof?.code).toBeTruthy();
      expect(process.exitCode).toBe(NO_PROOF_EXIT);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('review: the same diff is NO PROOF, never PROVEN', () => {
    const dir = copy();
    try {
      const base = graphOf(dir);
      stripGuard(dir);
      const c = compiled(dir);
      const review = reviewGraphs(base, canonicalizeGraph(c.graph), c.report, null);
      expect(review.findings).toEqual([]);
      expect(review.noProof).not.toBe(null);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prove / apocalypse / badge: the whole-app verdict is never PROVEN or PARTIAL', () => {
    const c = compiled(fixture('fastapi-unseen-guard'));
    const g = canonicalizeGraph(c.graph);
    const blind = surveyBlindspots(g, c.report);
    const verdict = verdictOf(checkGraph(g).findings, g, {
      coverage: blind.coverage.ratio,
      blindHigh: blind.byRisk.critical + blind.byRisk.high,
    });
    expect(POSITIVE.has(verdictState(verdict))).toBe(false);
  });
});
