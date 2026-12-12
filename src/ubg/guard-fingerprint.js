// ubg/guard-fingerprint.js — what a guard IS, so the gate can see it change.
//
// The 02/12 audit (11 unseen projects): adding `return next();` as the first line of
// `isAuthenticated` (hackathon-starter) or of the `auth` factory (node-express-boilerplate)
// switched authentication off for the whole app, and `gate` printed "GATE CLEAN … proven".
// The gate compared WHERE guards sit, never WHAT they do. A guard node now carries:
//   - `fingerprint`: a hash of its code's syntax tree, comments, positions and formatting
//     removed, so a comment or a moved line is not a change, and any change to the logic is;
//   - `args`: the literal arguments of a guard factory call (`auth('manageUsers')` →
//     ["manageUsers"]), so `auth()` replacing it is a visible weakening.
// Neither field ever proves anything; they only let the gate notice a difference.
import crypto from 'node:crypto';

const SKIP = new Set([
  'loc',
  'start',
  'end',
  'range',
  'leadingComments',
  'trailingComments',
  'innerComments',
  'comments',
  'tokens',
  'extra',
]);
const BUDGET = 50000;

// null when there is no body to fingerprint (an opaque guard) or the tree is too large —
// the caller then has nothing to compare, which is reported as such, never as "unchanged".
export function astFingerprint(node) {
  if (!node || typeof node !== 'object') return null;
  const seen = new WeakSet();
  let visited = 0;
  const norm = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (seen.has(v)) return '[cycle]';
    seen.add(v);
    if (++visited > BUDGET) throw new Error('fingerprint budget');
    if (Array.isArray(v)) return v.map(norm);
    const out = {};
    for (const key of Object.keys(v).sort()) {
      if (SKIP.has(key) || key.startsWith('_')) continue;
      const value = v[key];
      if (typeof value === 'function' || value === undefined) continue;
      out[key] = norm(value);
    }
    return out;
  };
  try {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify(norm(node)))
      .digest('hex')
      .slice(0, 16);
  } catch {
    return null;
  }
}

// The literal arguments of a guard factory call, as strings. A non-literal argument is
// kept as "?" so that `auth(role)` and `auth()` still differ, without guessing its value.
export function literalArgs(args) {
  return (args ?? []).map((a) => {
    if (
      a?.type === 'StringLiteral' ||
      a?.type === 'NumericLiteral' ||
      a?.type === 'BooleanLiteral'
    )
      return String(a.value);
    if (a?.type === 'TemplateLiteral' && a.expressions.length === 0)
      return a.quasis.map((q) => q.value.cooked).join('');
    // `Role.admin`, `RoleEnum.user`: a named constant is as exact as a literal — without
    // this, `@Roles(RoleEnum.admin)` → `@Roles(RoleEnum.admin, RoleEnum.user)` read '?' vs
    // '?','?' and only the count could move (blind bench 08/12, N1). Dotted names only.
    const dotted = dottedName(a);
    if (dotted) return dotted;
    return '?';
  });
}

function dottedName(node, depth = 0) {
  if (depth > 6) return null;
  if (
    node?.type === 'MemberExpression' &&
    !node.computed &&
    node.property?.type === 'Identifier'
  ) {
    const head =
      node.object?.type === 'Identifier'
        ? node.object.name
        : dottedName(node.object, depth + 1);
    return head ? `${head}.${node.property.name}` : null;
  }
  return null;
}
