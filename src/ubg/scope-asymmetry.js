// ubg/scope-asymmetry.js — the app's OWN convention, used as the specification.
//
// O7 (`OBJECT_SCOPE_UNPROVEN`) asks one route at a time: "you select an object by a
// request-supplied id — is any query on your path scoped to the caller?" Its weakness
// is stated in its own comment: the ABSENCE of a visible scope is false-positive
// prone, because the scope may live somewhere the lowering does not read (a scoped
// client, RLS, a helper). One route alone cannot tell "this app never scopes this
// table" from "this app always scopes it, and this route forgot".
//
// Several routes can. If N routes filter table T by a value the framework attached
// (session identity — `ownerScoped`), the application has itself declared that T is
// owner-scoped; nobody had to write that rule down. A route that then selects a row
// of T by a client-chosen id, with no owner scope anywhere on its path, is not
// "unproven" in the abstract any more — it is DEVIANT against a rule the codebase
// follows everywhere else. This is the classic observation of Engler et al.,
// "Bugs as Deviant Behavior" (SOSP 2001), applied to object-level authorization
// (BOLA / IDOR, OWASP API #1): the bug class that survives on authenticated apps
// precisely because no single route looks unprotected.
//
// WHAT THIS IS NOT. It proves nothing. A deviant route can be legitimate (a public
// share link, an admin view the name heuristic missed, a scope enforced one call
// deeper than the lowering resolved). So the finding is ADVISORY, exactly like O7:
// it never gates a verdict and can never produce or remove a PROVEN. What it adds is
// RANK — a human told "9 routes scope `order` by the session user, this one does
// not" has one precise thing to check, which a bare "verify authorization" on 10% of
// the routes never gave them.
//
// Pure, bounded, deterministic: a function of the per-route summaries `checkGraph`
// already computed. No file is read, no graph edge is created.
import { cmp } from './schema.js';

// A filter value the CLIENT chooses selects an object the caller named.
const CLIENT_CHOSEN = new Set(['params', 'query', 'body']);

// The convention must be a convention. Two scoped routes is the smallest number that
// is a pattern rather than a coincidence, and the scoped routes must be at least as
// many as the deviant ones — otherwise the "rule" is the minority and the honest
// reading is that this table is simply not owner-scoped here (O7 already says so).
export const MIN_SCOPED_PEERS = 2;
export const MIN_CONFIDENCE = 0.5;

const isClientSelected = (n) =>
  n.meta.idScoped === true ||
  (n.meta.filterOrigins ?? []).some((o) => CLIENT_CHOSEN.has(o.origin));

const sessionKeys = (n) =>
  (n.meta.filterOrigins ?? []).filter((o) => o.origin === 'session').map((o) => o.name);

const locOf = (n) => (n.loc ? `${n.loc.file}:${n.loc.line}` : n.id);

/**
 * @param {Array<{ep:object, guarded:boolean, adminish:boolean, ownerAsserted:boolean,
 *   effects:object[]}>} routes — one summary per entrypoint, in entrypoint order
 * @returns advisory `OWNER_SCOPE_ASYMMETRY` findings, one per deviant (route, table)
 */
export function scopeAsymmetryFindings(routes) {
  // table → { scoped: Map<epId, keys>, deviant: Map<epId, {ep, effects}> }
  const byTable = new Map();
  const slot = (t) => {
    if (!byTable.has(t)) byTable.set(t, { scoped: new Map(), deviant: new Map() });
    return byTable.get(t);
  };

  for (const r of routes) {
    const tabled = r.effects.filter((n) => n.meta?.table);
    // an owner scope ANYWHERE on the route may be the transitive proof (load the
    // caller's account, then read its orders by account id) — such a route is never
    // called deviant, the same under-approximation O7 makes
    const scopedAnywhere = tabled.some((n) => n.meta.ownerScoped) || r.ownerAsserted;
    const tables = new Map();
    for (const n of tabled) {
      if (!tables.has(n.meta.table)) tables.set(n.meta.table, []);
      tables.get(n.meta.table).push(n);
    }
    for (const [table, nodes] of tables) {
      const scoped = nodes.filter((n) => n.meta.ownerScoped);
      if (scoped.length) {
        // a peer: THIS route scopes THIS table to the caller
        slot(table).scoped.set(r.ep.id, scoped.flatMap(sessionKeys));
        continue;
      }
      const selected = nodes.filter(isClientSelected);
      // Deviant only under the conditions O7 already demands — authenticated, not an
      // admin/system surface, no scope anywhere on the path — so this rule can never
      // fire where O7 would not: it ranks O7's candidates, it does not widen them.
      if (selected.length && !scopedAnywhere && r.guarded && !r.adminish)
        slot(table).deviant.set(r.ep.id, { ep: r.ep, effects: selected });
    }
  }

  const findings = [];
  for (const [table, { scoped, deviant }] of [...byTable].sort((a, b) =>
    cmp(a[0], b[0]),
  )) {
    if (!deviant.size || scoped.size < MIN_SCOPED_PEERS) continue;
    const confidence = scoped.size / (scoped.size + deviant.size);
    if (confidence < MIN_CONFIDENCE) continue;
    const peers = [...scoped.keys()].sort(cmp);
    const keys = [...new Set([...scoped.values()].flat())].sort(cmp);
    for (const [epId, { ep, effects }] of [...deviant].sort((a, b) => cmp(a[0], b[0]))) {
      findings.push({
        rule: 'OWNER_SCOPE_ASYMMETRY',
        severity: 'info',
        advisory: true,
        entrypoint: epId,
        table,
        // the two numbers a reader ranks on: how established the convention is, and
        // how lonely this route is against it
        scopedPeers: scoped.size,
        deviantRoutes: deviant.size,
        confidence: Math.round(confidence * 1000) / 1000,
        ...(keys.length ? { scopeKeys: keys } : {}),
        message:
          `${ep.label} selects "${table}" by a request-supplied id with no owner scope on its path, ` +
          `while ${scoped.size} other route(s) scope "${table}" to the caller` +
          (keys.length ? ` (by ${keys.join(', ')})` : '') +
          ` — ${deviant.size} of ${scoped.size + deviant.size} routes deviate from the app's own convention; ` +
          `verify object-level authorization here first (BOLA/IDOR)`,
        evidence: effects.map((n) => `${n.id} (${locOf(n)})`).sort(cmp),
        // a bounded sample of the routes that DO scope: the reader's comparison point
        peers: peers.slice(0, 5),
      });
    }
  }
  return findings;
}
