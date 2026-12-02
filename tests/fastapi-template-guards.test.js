// fastapi-template-guards.test.js — the official FastAPI template's two blind spots, closed.
//
// On 0.74.0 this shape compiled to ZERO routes (`prefix=settings.API_V1_STR` was unreadable,
// so the whole API vanished) and, once mounted, the `/users/me` routes carried no guard
// (`current_user: CurrentUser`, an Annotated alias of Depends(get_current_user), was not
// read). Both are now read through closed grammars that never execute the target:
//   - settings_attribute: `var = C()` once, `attr: str = "lit"` once in class C, nothing
//     else stores to attr. A based class (pydantic BaseSettings) makes the value a DEFAULT,
//     and that assumption is declared on the ledger at medium risk.
//   - annotated_dependency: `Annotated[T, Depends(fn)]` directly or through a Name bound
//     exactly once at module level, fn resolved in the module that wrote the alias.
// Everything outside those grammars stays declared, exactly as before.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';
import { gateDelta } from '../src/commands/gate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures', 'fastapi-template-guards');

function copy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-fastapi-template-'));
  fs.cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
function edit(dir, rel, from, to) {
  const file = path.join(dir, ...rel.split('/'));
  const src = fs.readFileSync(file, 'utf8');
  const out = src.replace(from, to);
  expect(out).not.toBe(src);
  fs.writeFileSync(file, out);
}
function compile(dir) {
  const { graph, report } = compileUBG(dir, { write: false });
  return { graph: canonicalizeGraph(graph), report };
}
// guards on a route's OWN chain: edges carry the route they belong to, so a step shared
// by several routes (get_db) never lends one route's guard to another
function guardsOf(graph, entrypoint) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const seen = new Set([entrypoint]);
  const queue = [entrypoint];
  const guards = [];
  while (queue.length) {
    const at = queue.shift();
    for (const e of graph.edges) {
      if (e.from !== at || (e.meta?.route && e.meta.route !== entrypoint)) continue;
      if (seen.has(e.to)) continue;
      seen.add(e.to);
      queue.push(e.to);
      const n = byId.get(e.to);
      if (n?.kind === 'guard') guards.push(`${n.label}${n.meta?.verified ? '+' : ''}`);
    }
  }
  return guards.sort();
}

describe('FastAPI template: the API is mounted and every route carries its own guard', () => {
  const { graph, report } = compile(FIXTURE);
  const routes = graph.nodes
    .filter((n) => n.kind === 'entrypoint')
    .map((n) => n.id)
    .sort();

  it('the settings prefix is read: four routes under /api/v1, none lost', () => {
    expect(routes).toEqual([
      'entrypoint:DELETE /api/v1/users/me',
      'entrypoint:DELETE /api/v1/users/{user_id}',
      'entrypoint:GET /api/v1/users/',
      'entrypoint:PATCH /api/v1/users/me',
    ]);
  });

  it('the BaseSettings default is declared as an assumption, not taken as a fact', () => {
    const note = (report.skipped ?? []).find((s) =>
      /default of settings\.API_V1_STR/.test(s.reason),
    );
    expect(note?.risk).toBe('medium');
  });

  it('decorator dependencies and Annotated aliases both become verified guards', () => {
    expect(guardsOf(graph, 'entrypoint:GET /api/v1/users/')).toEqual([
      'get_current_active_superuser+',
    ]);
    expect(guardsOf(graph, 'entrypoint:DELETE /api/v1/users/{user_id}')).toEqual([
      'get_current_active_superuser+',
    ]);
    expect(guardsOf(graph, 'entrypoint:DELETE /api/v1/users/me')).toEqual([
      'get_current_user+',
    ]);
    expect(guardsOf(graph, 'entrypoint:PATCH /api/v1/users/me')).toEqual([
      'get_current_user+',
    ]);
  });
});

describe('the gate now sees the edits the audit made', () => {
  const removal = (rel, from, to) => {
    const dir = copy();
    try {
      const before = compile(dir).graph;
      edit(dir, rel, from, to);
      return gateDelta(before, compile(dir).graph).blocking;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it('removing the decorator-level superuser dependency is GUARD_REMOVED', () => {
    const blocking = removal(
      'app/api/routes/users.py',
      '@router.get("/", dependencies=[Depends(get_current_active_superuser)])',
      '@router.get("/")',
    );
    expect(
      blocking.some(
        (f) =>
          f.rule === 'GUARD_REMOVED' && f.entrypoint === 'entrypoint:GET /api/v1/users/',
      ),
    ).toBe(true);
  });

  it('removing the CurrentUser annotation is GUARD_REMOVED', () => {
    const blocking = removal(
      'app/api/routes/users.py',
      'def delete_user_me(session: SessionDep, current_user: CurrentUser):',
      'def delete_user_me(session: SessionDep, current_user):',
    );
    expect(
      blocking.some(
        (f) =>
          f.rule === 'GUARD_REMOVED' &&
          f.entrypoint === 'entrypoint:DELETE /api/v1/users/me',
      ),
    ).toBe(true);
  });
});

describe('outside the closed grammars nothing is guessed', () => {
  const routesAfter = (rel, from, to) => {
    const dir = copy();
    try {
      edit(dir, rel, from, to);
      const { graph, report } = compile(dir);
      return {
        routes: graph.nodes.filter((n) => n.kind === 'entrypoint').length,
        graph,
        report,
      };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it('a settings attribute that is a property stays unreadable (0 routes, declared)', () => {
    const { routes, report } = routesAfter(
      'app/core/config.py',
      '    API_V1_STR: str = "/api/v1"\n',
      '    @property\n    def API_V1_STR(self):\n        return "/api/v1"\n',
    );
    expect(routes).toBe(0);
    expect(
      report.unknownHandlers.some((u) => u.via === 'unreadable-registration-prefix'),
    ).toBe(true);
  });

  it('a settings object rebound later stays unreadable', () => {
    const { routes } = routesAfter(
      'app/core/config.py',
      'settings = Settings()\n',
      'settings = Settings()\nsettings = Settings()\n',
    );
    expect(routes).toBe(0);
  });

  it('an alias rebound twice carries no guard and is not trusted', () => {
    const { graph } = routesAfter(
      'app/api/deps.py',
      'CurrentUser = Annotated[object, Depends(get_current_user)]\n',
      'CurrentUser = Annotated[object, Depends(get_current_user)]\nCurrentUser = object\n',
    );
    expect(guardsOf(graph, 'entrypoint:DELETE /api/v1/users/me')).toEqual([]);
  });

  it('a 403 held in a variable is not read as a denial', () => {
    const { graph } = routesAfter(
      'app/api/deps.py',
      'raise HTTPException(status_code=403, detail="The user doesn\'t have enough privileges")',
      'code = 403\n        raise HTTPException(status_code=code, detail="no")',
    );
    expect(guardsOf(graph, 'entrypoint:GET /api/v1/users/')).toEqual([]);
  });
});

describe('the result does not depend on the host Python (PEP 758, R3)', () => {
  it('`except A, B:` (Python 3.14) is read on an older host, and the rewrite is declared', () => {
    const dir = copy();
    try {
      edit(
        dir,
        'app/api/deps.py',
        '    user = session.get_user_by_token(token)\n',
        '    try:\n        user = session.get_user_by_token(token)\n    except LookupError, KeyError:\n        user = None\n',
      );
      const { graph, report } = compile(dir);
      expect(guardsOf(graph, 'entrypoint:DELETE /api/v1/users/me')).toEqual([
        'get_current_user+',
      ]);
      expect(
        (report.skipped ?? []).some(
          (s) => /PEP 758/.test(s.reason) && s.file === 'app/api/deps.py',
        ),
      ).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a dependency module no Python can read is a HIGH blind spot naming the host version', () => {
    const dir = copy();
    try {
      edit(dir, 'app/api/deps.py', 'def get_db():', 'def get_db(:');
      const { graph, report } = compile(dir);
      expect(guardsOf(graph, 'entrypoint:DELETE /api/v1/users/me')).toEqual([]);
      const failures = (report.skipped ?? []).filter(
        (s) =>
          /parse error \(host Python \d+\.\d+\)/.test(s.reason) &&
          s.file === 'app/api/deps.py',
      );
      expect(failures).toHaveLength(1);
      expect(failures[0].risk).toBe('high');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
