// ubg/delta-blindness.js — may a DELTA check say "nothing was lost"?
//
// `gate` and `review` compare two graphs and report what the edit removed or introduced.
// "No difference" is only a pass if the comparison could SEE the things an edit could lose.
// Measured (FastAPI official template, 0.74.0): the compiler read the route but not its
// `dependencies=[Depends(...)]` guard, so baseline and candidate both had zero guards; an
// agent removed the guard, the two graphs stayed identical, and the gate printed
// "✓ GATE CLEAN … proven vs baseline". An absence of difference over a surface that
// carried no visible protection is not evidence that no protection was lost — the same
// rule incorrectness logic states for presence (no witness ≠ safe), applied to the gate.
//
// This function never INVENTS a finding and never hides one: callers consult it only when
// the delta is empty, and it can only turn a would-be pass into NO PROOF. It is pure over
// two canonical graphs plus the candidate's measured coverage.
import { countProvable, COVERAGE_FLOOR } from './apocalypse.js';

const nodesOf = (g) => (g?.nodes?.values ? [...g.nodes.values()] : (g?.nodes ?? []));
const countKind = (g, kind) => nodesOf(g).filter((n) => n.kind === kind).length;

// Returns null when the comparison could see enough to support a pass, else
// { code, reason } naming the first missing ingredient, from the coarsest to the finest.
export function deltaBlindness(baseline, candidate, { coverage = null } = {}) {
  const routes = Math.max(
    countKind(baseline, 'entrypoint'),
    countKind(candidate, 'entrypoint'),
  );
  if (routes === 0)
    return {
      code: 'no-routes',
      reason: '0 routes seen in the baseline or the working tree',
    };
  const writes = Math.max(countProvable(baseline), countProvable(candidate));
  if (writes === 0)
    return {
      code: 'no-state-change',
      reason: `${routes} route(s) seen but no state-changing behavior resolved — there was nothing whose protection the comparison could watch`,
    };
  if (coverage != null && coverage < COVERAGE_FLOOR)
    return {
      code: 'low-coverage',
      reason: `only ${Math.round(coverage * 100)}% of observed behavior resolved (floor ${Math.round(COVERAGE_FLOOR * 100)}%)`,
    };
  const guards = Math.max(countKind(baseline, 'guard'), countKind(candidate, 'guard'));
  if (guards === 0)
    return {
      code: 'no-guards',
      reason: `${writes} state-changing behavior(s) and no guard seen on either side — a removed protection would be invisible here`,
    };
  return null;
}
