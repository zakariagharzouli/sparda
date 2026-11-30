// ubg/conservation.js — Fabric F1: every compiler boundary accounts for its facts.
//
// A pass is allowed to add facts, merge identities, or deliberately discard an
// unreachable fact.  It is never allowed to make one disappear without saying
// which of those happened and, for a loss, why.  This is translation validation
// for the UBG pipeline: the certificate is data that downstream tooling and
// tests can check, not a convention hidden in a comment.
import { cmp, stableStringify } from './schema.js';

const sorted = (values) => [...values].sort(cmp);

function uniqueIds(values, label) {
  const ids = values.map((value) => (typeof value === 'string' ? value : value.id));
  if (ids.some((id) => typeof id !== 'string' || id.length === 0))
    throw new Error(`Fabric conservation: ${label} contains an invalid fact id`);
  if (new Set(ids).size !== ids.length)
    throw new Error(`Fabric conservation: ${label} contains a duplicate fact id`);
  return sorted(ids);
}

function records(values, label) {
  const normalized = values.map((value) =>
    typeof value === 'string' ? { id: value } : { ...value },
  );
  uniqueIds(normalized, label);
  return normalized.sort((a, b) => cmp(a.id, b.id));
}

function edgeId(edge) {
  return `edge:${edge.kind}:${edge.from}->${edge.to}:${stableStringify(edge.meta ?? {})}`;
}

// A graph inventory uses immutable identities only. Metadata annotations may be
// enriched by a pass, but enrichment is not a disappearance of the behavior the
// node/edge already represented.
export function graphFactInventory(graph) {
  const nodes = [...graph.nodes.values()]
    .map((node) => ({ id: `node:${node.id}`, kind: 'node', nodeIds: [node.id] }))
    .sort((a, b) => cmp(a.id, b.id));
  const duplicateOrdinal = new Map();
  const edges = [...graph.edges]
    .map((edge) => ({ key: edgeId(edge), edge }))
    .sort((a, b) => cmp(a.key, b.key))
    .map(({ key, edge }) => {
      const ordinal = duplicateOrdinal.get(key) ?? 0;
      duplicateOrdinal.set(key, ordinal + 1);
      return {
        id: `${key}#${ordinal}`,
        kind: 'edge',
        nodeIds: [edge.from, edge.to],
      };
    });
  return [...nodes, ...edges];
}

// The equation is deliberately explicit:
//
//   before + introduced = after + merged + lost
//
// `merged` counts a consumed input identity; `lost` counts an input identity
// with a named reason.  Set equality, rather than only counts, catches the
// dangerous case where one fact vanishes while another coincidentally appears.
export function certifyConservation({
  pass,
  factsBefore,
  factsAfter,
  nodesIntroduced = [],
  nodesMerged = [],
  informationLost = [],
  invariantsPreserved = [],
}) {
  if (!pass) throw new Error('Fabric conservation: a pass name is required');
  const before = uniqueIds(factsBefore, `${pass}.factsBefore`);
  const after = uniqueIds(factsAfter, `${pass}.factsAfter`);
  const introduced = records(nodesIntroduced, `${pass}.nodesIntroduced`);
  const merged = records(nodesMerged, `${pass}.nodesMerged`);
  const lost = records(informationLost, `${pass}.informationLost`);

  for (const record of lost) {
    if (!record.reason)
      throw new Error(`Fabric conservation: ${pass} lost ${record.id} without a reason`);
  }

  const left = uniqueIds([...before, ...introduced], `${pass}.left`);
  const right = uniqueIds([...after, ...merged, ...lost], `${pass}.right`);
  const missingOnRight = left.filter((id) => !right.includes(id));
  const inventedOnRight = right.filter((id) => !left.includes(id));
  if (missingOnRight.length || inventedOnRight.length) {
    const details = [
      missingOnRight.length ? `unaccounted: ${missingOnRight.join(', ')}` : null,
      inventedOnRight.length ? `unexplained: ${inventedOnRight.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('; ');
    throw new Error(`Fabric conservation violation in ${pass}: ${details}`);
  }

  return {
    v: 'sparda-conservation/v1',
    pass,
    factsBefore: before,
    factsAfter: after,
    invariantsPreserved: sorted([
      'all-facts-accounted',
      'every-loss-has-a-reason',
      'deterministic-fact-order',
      ...invariantsPreserved,
    ]),
    nodesIntroduced: introduced,
    nodesMerged: merged,
    informationLost: lost,
    lossReasons: Object.fromEntries(lost.map((record) => [record.id, record.reason])),
    balance: {
      before: before.length,
      introduced: introduced.length,
      after: after.length,
      merged: merged.length,
      lost: lost.length,
      balanced: true,
    },
  };
}

function recordsForPass(before, after, result) {
  const mergedNodes = new Map(
    (result.details ?? [])
      .filter((detail) => detail.absorbed && detail.into)
      .map((detail) => [detail.absorbed, detail.into]),
  );
  const lostNodes = new Map(
    (result.details ?? [])
      .filter((detail) => detail.id && detail.reason)
      .map((detail) => [detail.id, detail.reason]),
  );
  const beforeById = new Map(before.map((fact) => [fact.id, fact]));
  const afterIds = new Set(after.map((fact) => fact.id));
  const introduced = after.filter((fact) => !beforeById.has(fact.id));
  const merged = [];
  const lost = [];

  for (const fact of before) {
    if (afterIds.has(fact.id)) continue;
    const related = fact.nodeIds ?? [];
    const mergedInto = related.map((id) => mergedNodes.get(id)).find(Boolean);
    const loss = related.map((id) => lostNodes.get(id)).find(Boolean);
    if (mergedInto) {
      merged.push({
        id: fact.id,
        into: `node:${mergedInto}`,
        reason: 'identity absorbed by declared graph merge',
      });
      continue;
    }
    if (loss) {
      lost.push({
        id: fact.id,
        reason: `declared pass loss: ${loss}`,
      });
      continue;
    }
    // This is the load-bearing F1 failure: a pass deleted a graph fact but did
    // not classify it as a merge or a named loss.  Do not let a later verdict
    // consume an unbalanced graph.
    throw new Error(
      `Fabric conservation violation in ${result.name ?? 'pipeline pass'}: ${fact.id} disappeared without classification`,
    );
  }

  return { introduced, merged, lost };
}

export function certifyGraphPass(pass, beforeGraph, afterGraph, result = {}) {
  const before = graphFactInventory(beforeGraph);
  const after = graphFactInventory(afterGraph);
  const { introduced, merged, lost } = recordsForPass(before, after, {
    ...result,
    name: pass,
  });
  return certifyConservation({
    pass,
    factsBefore: before,
    factsAfter: after,
    nodesIntroduced: introduced,
    nodesMerged: merged,
    informationLost: lost,
    invariantsPreserved: ['graph-valid-after-pass'],
  });
}

// The lowering boundary: an unread registration has a declaration, never a
// guessed identity. Ambiguous registrations cannot share guards by merging.
export function admitRegistrations(extracted) {
  const unknownHandlers = [...(extracted.unknownHandlers ?? [])];
  const skipped = [...(extracted.skipped ?? [])];
  const reject = (route, reason) => {
    const file = route?.sourceFile ?? null;
    const line = route?.sourceLine ?? null;
    unknownHandlers.push({
      kind: 'UnknownHandler',
      via: 'registration-contract',
      target: route?.chain?.at(-1)?.name ?? null,
      file,
      line,
      reason,
    });
    skipped.push({ file, line, reason, risk: 'high' });
  };
  if (!Array.isArray(extracted.routes)) {
    reject(null, 'lowering returned no readable registration inventory');
    return { ...extracted, routes: [], unknownHandlers, skipped };
  }
  const groups = new Map();
  for (const route of extracted.routes) {
    if (
      typeof route?.path !== 'string' ||
      !(route.path.startsWith('/') || route.path.startsWith('(action) ')) ||
      typeof route.method !== 'string' ||
      !/^(get|post|put|patch|delete|options|head|trace|connect)$/i.test(route.method) ||
      typeof route.sourceFile !== 'string' ||
      !route.sourceFile ||
      !Number.isInteger(route.sourceLine) ||
      route.sourceLine < 0 ||
      !Array.isArray(route.chain) ||
      route.chain.length === 0
    ) {
      reject(
        route,
        'unmeasured structural route: registration identity, provenance or handler chain is unreadable',
      );
      continue;
    }
    const id = `${route.method.toUpperCase()} ${route.path}`;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(route);
  }
  const routes = [];
  for (const [id, group] of groups) {
    // Identical expansion of the SAME source registration is idempotent.
    // Distinct source chains at one address need ordering/version constraints
    // the current IR does not represent; their semantics remain UNKNOWN.
    const identities = new Set(
      group.map((r) =>
        JSON.stringify([
          r.sourceFile,
          r.sourceLine,
          r.chain.map((s) => [s.sourceFile, s.sourceLine, s.name, s.role]),
        ]),
      ),
    );
    if (identities.size > 1) {
      for (const route of group)
        reject(
          route,
          `ambiguous registrations for ${id} — source chains cannot be merged`,
        );
      continue;
    }
    routes.push(group[0]);
  }
  return { ...extracted, routes, unknownHandlers, skipped };
}

// A law about the IR, not a vulnerability in the application. Shared middleware
// across DIFFERENT route tags is valid. Diverging steps at one order within a
// single route tag cannot encode the translator's linear registration chain.
export function registrationIntegrity(graph) {
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [...graph.nodes.values()];
  const entries = new Set(nodes.filter((n) => n.kind === 'entrypoint').map((n) => n.id));
  const orders = new Map();
  const issues = [];
  for (const edge of graph.edges) {
    if (edge.kind !== 'control_flow' || !edge.meta?.route) continue;
    if (!entries.has(edge.meta.route)) {
      issues.push({ reason: 'unknown registration tag', route: edge.meta.route });
      continue;
    }
    const key = JSON.stringify([edge.meta.route, edge.meta.order]);
    if (!orders.has(key)) orders.set(key, new Set());
    orders.get(key).add(JSON.stringify([edge.from, edge.to]));
  }
  for (const [key, pairs] of orders)
    if (pairs.size > 1) {
      const [route, order] = JSON.parse(key);
      issues.push({
        reason: 'incompatible registration chains',
        route,
        order,
        edges: [...pairs].sort().map((pair) => JSON.parse(pair)),
      });
    }
  for (const node of nodes)
    if (
      node.kind === 'entrypoint' &&
      (typeof node.loc?.file !== 'string' ||
        !node.loc.file ||
        !Number.isInteger(node.loc.line) ||
        node.loc.line < 0)
    )
      issues.push({ reason: 'unresolved entrypoint provenance', route: node.id });
  return { ok: issues.length === 0, issues };
}
