// ubg/guard-delta.js — compare each route's GUARDS, not just whether it still has one.
//
// The 02/12 audit (11 projects SPARDA had never seen): 7 of 9 real regressions passed the
// gate as "GATE CLEAN … proven". diffGraphs fires GUARD_REMOVED only when a route had at
// least one guard and now has NONE, so:
//   - removing `isAuthenticated` while app-wide `session` middleware remains, or `JwtGuard`
//     while the `@GetUser()` parameter decorator remains, was invisible (H1, N1);
//   - `auth('manageUsers')` → `auth()` kept "a guard" (B2);
//   - `return next();` added inside the guard changed nothing the gate looked at (H2, B3).
// This compares, route by route, the MULTISET of guards (keyed by file + name, never by
// line, so a moved line or a comment is not a change), their literal arguments, and the
// fingerprint of their code (guard-fingerprint.js). Pure over two canonical graphs.
// It can only ADD findings to an edit; it never removes one and never proves anything.

const nodesOf = (g) => (g?.nodes?.values ? [...g.nodes.values()] : (g?.nodes ?? []));
const keyOf = (n) => `${n.loc?.file ?? '?'}#${n.label}`;
const MUTATING_VERBS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const PUBLIC_BY_DESIGN =
  /(^|[:/\- ])(log-?in|sign-?in|sign-?up|register|log-?out|sign-?out|forgot-?password|reset-?password|verify-?email|confirm-?email|magic-?link|oauth\d?|callback|webhooks?|health(z|check)?|metrics|well-known)([/:\- ]|$)/i;

// entrypoint id → [guard node, …] reached on the route's OWN chain (route-tagged edges)
export function routeGuards(graph) {
  const nodes = nodesOf(graph);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map();
  const edgesFrom = new Map();
  for (const e of graph.edges ?? []) {
    if (!edgesFrom.has(e.from)) edgesFrom.set(e.from, []);
    edgesFrom.get(e.from).push(e);
  }
  for (const ep of nodes.filter((n) => n.kind === 'entrypoint')) {
    const seen = new Set([ep.id]);
    const queue = [ep.id];
    const guards = [];
    while (queue.length) {
      const at = queue.shift();
      for (const e of edgesFrom.get(at) ?? []) {
        if (e.meta?.route && e.meta.route !== ep.id) continue;
        if (seen.has(e.to)) continue;
        seen.add(e.to);
        queue.push(e.to);
        const n = byId.get(e.to);
        if (n?.kind === 'guard') guards.push(n);
      }
    }
    out.set(ep.id, guards);
  }
  return out;
}

// the access-policy tags (Nest `@Roles(...)` and kin, ADR: metadata is not a guard) recorded
// on a route's entrypoint, sorted so order is never a change
const policyMap = (graph) =>
  new Map(
    nodesOf(graph)
      .filter((n) => n.kind === 'entrypoint')
      .map((n) => [n.id, n.meta?.policyTags ?? []]),
  );

const tally = (list) => {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
const argsSig = (n) => JSON.stringify(n.meta?.args ?? null);
const subsetOf = (small, big) => small.every((a) => big.includes(a));

export function guardDelta(baseline, candidate) {
  const before = routeGuards(baseline);
  const after = routeGuards(candidate);
  const beforePolicy = policyMap(baseline);
  const afterPolicy = policyMap(candidate);
  const findings = [];
  const changedCode = new Map(); // guard key → { routes, file }

  for (const [ep, oldGuards] of before) {
    const newGuards = after.get(ep);
    if (!newGuards) continue; // a removed route is ENTRYPOINT_REMOVED's business
    if (oldGuards.length && !newGuards.length) continue; // diffGraphs' GUARD_REMOVED says it
    const label = ep.replace(/^entrypoint:/, '');

    // 1. a guard that is gone from this route, whatever else remains
    const oldKeys = tally(oldGuards.map(keyOf));
    const newKeys = tally(newGuards.map(keyOf));
    for (const [key, count] of oldKeys) {
      const left = newKeys.get(key) ?? 0;
      if (left >= count) continue;
      findings.push({
        rule: 'GUARD_REMOVED',
        severity: 'critical',
        entrypoint: ep,
        guardFile: key.split('#')[0],
        message: `${label} lost the guard ${key.split('#')[1]} (${key.split('#')[0]}) — other guards remain on the route, but they are not this one`,
      });
    }

    // 2. same guard, different arguments: fewer is a weakening; anything else, a change
    for (const key of oldKeys.keys()) {
      if (!newKeys.has(key)) continue;
      const oldSigs = oldGuards.filter((n) => keyOf(n) === key).map(argsSig);
      const newSigs = newGuards.filter((n) => keyOf(n) === key).map(argsSig);
      const gone = oldSigs.filter((s) => !newSigs.includes(s));
      if (!gone.length) continue;
      const added = newSigs.filter((s) => !oldSigs.includes(s));
      const name = key.split('#')[1];
      for (const sig of gone) {
        const oldArgs = JSON.parse(sig) ?? [];
        const weaker = added.some((s) => {
          const newArgs = JSON.parse(s) ?? [];
          return newArgs.length < oldArgs.length && subsetOf(newArgs, oldArgs);
        });
        findings.push({
          rule: weaker ? 'GUARD_WEAKENED' : 'GUARD_CHANGED',
          severity: weaker ? 'critical' : 'high',
          entrypoint: ep,
          message: weaker
            ? `${label}: ${name}(${oldArgs.join(', ')}) became ${name}(${added.map((s) => (JSON.parse(s) ?? []).join(', ')).join(' | ')}) — fewer requirements on the same guard`
            : `${label}: the arguments of ${name} changed (${oldArgs.join(', ')} → ${added.map((s) => (JSON.parse(s) ?? []).join(', ')).join(' | ') || 'none'}); SPARDA cannot tell whether that is stricter`,
        });
      }
    }

    // 2b. same route, different ACCESS POLICY TAG. `@Roles(Role.admin)` is SetMetadata — it
    // gates nothing by itself and is never a guard — but it is what the route's RolesGuard
    // enforces. Widened to `@Roles(Role.admin, Role.user)` the guards are untouched and the
    // gate read CLEAN (blind bench 08/12, N1). Only while the route still has a guard: with
    // none, there is nothing left to read the tag, and GUARD_REMOVED already speaks.
    const oldTags = beforePolicy.get(ep) ?? [];
    const newTags = afterPolicy.get(ep) ?? [];
    if (newGuards.length && oldTags.join('|') !== newTags.join('|') && oldTags.length) {
      findings.push({
        rule: 'GUARD_CHANGED',
        severity: 'high',
        entrypoint: ep,
        message: `${label}: its access policy changed (${oldTags.join(', ')} → ${newTags.join(', ') || 'none'}) — the guard that enforces it is unchanged; SPARDA cannot tell whether the route is now open to more people`,
      });
    }

    // 3. same guard, different CODE — collected per guard, reported once below
    for (const key of oldKeys.keys()) {
      const oldPrints = new Set(
        oldGuards
          .filter((n) => keyOf(n) === key && n.meta?.fingerprint)
          .map((n) => n.meta.fingerprint),
      );
      const newPrints = new Set(
        newGuards
          .filter((n) => keyOf(n) === key && n.meta?.fingerprint)
          .map((n) => n.meta.fingerprint),
      );
      if (!oldPrints.size || !newPrints.size) continue;
      if ([...oldPrints].every((p) => newPrints.has(p))) continue;
      if (!changedCode.has(key)) changedCode.set(key, []);
      changedCode.get(key).push(ep);
    }
  }

  // 4. a NEW state-changing route with no guard at all, in an app that guards others.
  // Audit 02/12 (B5): `router.route('/admin/wipe/:userId').delete(userController.deleteUser)`
  // added with no guard read CLEAN — its write (a Mongoose `remove()`) was not modelled, so
  // UNGUARDED_MUTATION had no effect to fire on, and the gate looked no further. The verb is
  // the evidence here, not the effect; a public-by-design path is an advisory, not a block.
  //
  // A guard sitting on EVERY baseline route (app-wide `session`, a global no-op guard) is
  // not evidence that a route is protected — unless SPARDA verified that it refuses. So a
  // new route counts as guarded only by a route-specific guard, or by a VERIFIED app-wide
  // one (a global JwtAuthGuard that denies). Without this, app.use(session()) made every
  // new route look protected (the audit's D1, again).
  const baselineRoutes = [...before.values()];
  const everywhere = new Set(
    baselineRoutes.length
      ? [...new Set(baselineRoutes.flat().map(keyOf))].filter((k) =>
          baselineRoutes.every((g) => g.some((n) => keyOf(n) === k)),
        )
      : [],
  );
  const protects = (n) => !everywhere.has(keyOf(n)) || Boolean(n.meta?.verified);
  const guardedBefore = baselineRoutes.some((g) => g.some(protects));
  if (guardedBefore) {
    for (const [ep, guards] of after) {
      if (before.has(ep) || guards.some(protects)) continue;
      const label = ep.replace(/^entrypoint:/, '');
      const verb = label.split(' ')[0];
      if (!MUTATING_VERBS.has(verb)) continue;
      const looksPublic = PUBLIC_BY_DESIGN.test(label);
      findings.push({
        rule: 'NEW_UNGUARDED_ROUTE',
        severity: looksPublic ? 'info' : 'high',
        ...(looksPublic ? { advisory: true } : {}),
        entrypoint: ep,
        message: looksPublic
          ? `${label} is a new route with no guard; its path looks public by design — confirm it is meant to be unauthenticated`
          : `${label} is a new ${verb} route with no guard, in an app whose other routes are guarded — add the guard, or re-arm if it is meant to be public`,
      });
    }
  }

  for (const [key, routes] of [...changedCode].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const [file, name] = key.split('#');
    findings.push({
      rule: 'GUARD_CHANGED',
      severity: 'high',
      entrypoint: routes.sort()[0],
      guardFile: file,
      message: `the code of the guard ${name} (${file}) changed since the baseline, on ${routes.length} route(s) — SPARDA cannot prove the new code refuses everything the old code refused; review it, then re-arm if intended`,
    });
  }
  return findings;
}
