// verdict-partial.test.js — the PROVEN-COMPLETE vs PARTIAL line (honest packaging).
// A clean whole-app proof is PROVEN only when it resolved enough of its surface; between
// the coverage floor and the completeness bar it is PARTIAL — proved what was seen, the
// rest UNPROVEN. This is a LABEL refinement: it never masks a finding, never changes the
// CI gate (`safe`), and only ever downgrades a would-be-PROVEN app. Pins that a low-
// coverage clean app can no longer read a bare "PROVEN" (the cal.com 23% overclaim).
import { describe, it, expect } from 'vitest';
import { verdictOf } from '../src/ubg/apocalypse.js';

// minimal clean whole-app graph: one entrypoint, one guard, one provable (db_write) effect,
// no findings. The guard matters since the blind-to-guards rung: a clean app on which
// SPARDA saw no guard at all, with high-risk blind spots left, is SURFACE (see below).
const cleanGraph = {
  nodes: [
    { id: 'entrypoint:GET /x', kind: 'entrypoint', label: 'GET /x', meta: {} },
    { id: 'guard:auth', kind: 'guard', label: 'auth', meta: { verified: true } },
    {
      id: 'effect:1',
      kind: 'effect',
      meta: { effectType: 'db_write', table: 't', op: 'update' },
    },
  ],
  edges: [],
};
const noGuardGraph = {
  ...cleanGraph,
  nodes: cleanGraph.nodes.filter((n) => n.kind !== 'guard'),
};

describe('verdict — blind-to-guards rung (FastAPI template, Python 3.12)', () => {
  it('writes, no guard seen, high-risk blind spots → SURFACE, never PROVEN or PARTIAL', () => {
    const v = verdictOf([], noGuardGraph, { coverage: 0.24, blindHigh: 23 });
    expect(v.surfaceOnly).toBe(true);
  });

  it('writes, no guard, but the whole surface was read → judged by its findings as before', () => {
    const v = verdictOf([], noGuardGraph, { coverage: 0.9, blindHigh: 0 });
    expect(v.surfaceOnly).toBe(false);
    expect(v.complete).toBe(true);
  });

  it('a finding is never masked: no guard + blind spots + a real violation stays NOT clean', () => {
    const v = verdictOf(
      [
        {
          rule: 'UNGUARDED_MUTATION',
          severity: 'critical',
          entrypoint: 'entrypoint:GET /x',
        },
      ],
      noGuardGraph,
      { coverage: 0.9, blindHigh: 5 },
    );
    expect(v.surfaceOnly).toBe(false);
    expect(v.clean).toBe(false);
  });
});

describe('verdict — PROVEN-COMPLETE vs PARTIAL', () => {
  it('high coverage → complete PROVEN', () => {
    const v = verdictOf([], cleanGraph, { coverage: 0.9 });
    expect(v.clean).toBe(true);
    expect(v.partial).toBe(false);
    expect(v.complete).toBe(true);
  });

  it('mid coverage (below the completeness bar) → PARTIAL, still clean & safe', () => {
    const v = verdictOf([], cleanGraph, { coverage: 0.23 });
    expect(v.clean).toBe(true); // still a proof of what was resolved
    expect(v.partial).toBe(true); // but honestly qualified
    expect(v.complete).toBe(false);
    expect(v.safe).toBe(true); // the CI gate is unchanged — a label refinement only
  });

  it('below the coverage floor → SURFACE, not clean (unchanged)', () => {
    const v = verdictOf([], cleanGraph, { coverage: 0.03 });
    expect(v.surfaceOnly).toBe(true);
    expect(v.clean).toBe(false);
    expect(v.partial).toBe(false);
  });

  it('coverage unknown (partial-app run) is never labelled partial', () => {
    const v = verdictOf([], cleanGraph, {});
    expect(v.clean).toBe(true);
    expect(v.partial).toBe(false);
    expect(v.complete).toBe(true);
  });

  it('a hard finding is never hidden behind PARTIAL — it stays NOT clean', () => {
    const v = verdictOf(
      [{ rule: 'UNGUARDED_MUTATION', severity: 'critical' }],
      cleanGraph,
      { coverage: 0.23 },
    );
    expect(v.clean).toBe(false);
    expect(v.partial).toBe(false);
  });
});

// E-047 — the blind-spot rung (from the cal.com giant test). Coverage is a RATIO; on a huge
// app it can clear the completeness bar while the ABSOLUTE count of high-risk blind spots is
// large (cal.com/api/v2: 71% coverage, yet 46 guarded mutations whose writes never resolved).
// A bare PROVEN over those over-claims — so any high blind spot pulls a clean app to PARTIAL,
// independent of the ratio. Sound: only ever softens PROVEN→PARTIAL, never masks a finding,
// never touches the CI gate.
describe('verdict — E-047 blind-spot rung', () => {
  it('high coverage but high-risk blind spots present → PARTIAL, not a bare PROVEN', () => {
    const v = verdictOf([], cleanGraph, { coverage: 0.71, blindHigh: 46 });
    expect(v.clean).toBe(true);
    expect(v.partial).toBe(true); // the cal.com/api/v2 case: no longer a bare PROVEN
    expect(v.complete).toBe(false);
    expect(v.safe).toBe(true); // CI gate unchanged — still a clean, shippable app
  });

  it('high coverage AND zero high-risk blind spots → complete PROVEN', () => {
    const v = verdictOf([], cleanGraph, { coverage: 0.9, blindHigh: 0 });
    expect(v.partial).toBe(false);
    expect(v.complete).toBe(true);
  });

  it('blindHigh defaults to 0 — a caller that did not survey blind spots is unaffected', () => {
    const v = verdictOf([], cleanGraph, { coverage: 0.9 });
    expect(v.complete).toBe(true);
  });

  it('a single high blind spot is enough to qualify the claim', () => {
    const v = verdictOf([], cleanGraph, { coverage: 0.95, blindHigh: 1 });
    expect(v.partial).toBe(true);
  });
});
