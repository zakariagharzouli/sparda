// account-creation.test.js — POST /users that only creates a user is sign-up, not a critical.
//
// Audit 01-12 defect 6: NestJS RealWorld's `POST /users` (the RealWorld spec's Registration)
// and microblog's `POST /api/users` were UNGUARDED_MUTATION, critical. They now get the same
// advisory as `/register` — but only on evidence: POST on a user COLLECTION, every write an
// INSERT into a user table, outside an authenticated area. Anything else stays critical.
import { describe, it, expect } from 'vitest';
import { checkGraph } from '../src/ubg/apocalypse.js';

function graph(label, writes) {
  const ep = `entrypoint:${label}`;
  const nodes = [{ id: ep, kind: 'entrypoint', label, meta: {} }];
  const edges = [];
  writes.forEach(([op, table], i) => {
    const eff = `effect:db_write:w${i}`;
    const st = `state:inferred:${table}`;
    nodes.push({ id: eff, kind: 'effect', meta: { effectType: 'db_write', op, table } });
    if (!nodes.some((n) => n.id === st))
      nodes.push({ id: st, kind: 'state', meta: { table } });
    edges.push({
      from: ep,
      to: eff,
      kind: 'control_flow',
      meta: { route: ep, order: i },
    });
    edges.push({ from: eff, to: st, kind: 'mutation', meta: {} });
  });
  return { nodes, edges };
}
const finding = (label, writes) =>
  checkGraph(graph(label, writes)).findings.find(
    (f) => f.rule === 'UNGUARDED_MUTATION' && f.entrypoint === `entrypoint:${label}`,
  );

describe('account creation is sign-up-shaped, on evidence only', () => {
  it('POST /users inserting into the user table → advisory, named, still visible', () => {
    const f = finding('POST /users', [['insert', 'userentity']]);
    expect(f.severity).toBe('info');
    expect(f.advisory).toBe(true);
    expect(f.accountCreation).toBe(true);
    expect(f.message).toMatch(/privileged fields/);
  });

  it('POST /api/users into `user` → advisory (microblog)', () => {
    expect(finding('POST /api/users', [['insert', 'user']]).severity).toBe('info');
  });

  it('an id in the path stays critical (POST /users/:id is not a sign-up)', () => {
    expect(finding('POST /users/:id', [['insert', 'users']]).severity).toBe('critical');
  });

  it('an update on the users collection stays critical', () => {
    expect(finding('POST /users', [['update', 'users']]).severity).toBe('critical');
  });

  it('a second, non-user table stays critical', () => {
    expect(
      finding('POST /users', [
        ['insert', 'users'],
        ['insert', 'audit_log'],
      ]).severity,
    ).toBe('critical');
  });

  it('a user collection inside an authenticated area stays critical', () => {
    expect(finding('POST /admin/users', [['insert', 'users']]).severity).toBe('critical');
  });

  it('PUT /users stays critical (only POST creates)', () => {
    expect(finding('PUT /users', [['insert', 'users']]).severity).toBe('critical');
  });
});
