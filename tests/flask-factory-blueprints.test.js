// flask-factory-blueprints.test.js — the canonical Flask shape is read, and what is not
// read is declared, never lost.
//
// Measured on miguelgrinberg/microblog (a975ef6) with 0.74.0: 0 routes AND 0 blind spots —
// a silent loss (rule: what is not read is declared). The app and its blueprint
// registrations live inside create_app(); each blueprint is defined in a package
// __init__ and its routes in sibling modules that import it. Now: the factory's
// top-level statements are read, sibling route modules are walked under the
// blueprint's mount, and any route decorator in a file no mount reached is declared.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures', 'flask-factory-blueprints');

function compile(dir) {
  const { graph, report } = compileUBG(dir, { write: false });
  return { graph: canonicalizeGraph(graph), report };
}
const routesOf = (graph) =>
  graph.nodes
    .filter((n) => n.kind === 'entrypoint')
    .map((n) => n.id)
    .sort();
function guardsOf(graph, entrypoint) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const seen = new Set([entrypoint]);
  const queue = [entrypoint];
  const out = [];
  while (queue.length) {
    const at = queue.shift();
    for (const e of graph.edges) {
      if (e.from !== at || (e.meta?.route && e.meta.route !== entrypoint)) continue;
      if (seen.has(e.to)) continue;
      seen.add(e.to);
      queue.push(e.to);
      if (byId.get(e.to)?.kind === 'guard') out.push(byId.get(e.to).label);
    }
  }
  return out;
}

describe('Flask application factory with split blueprints', () => {
  const { graph, report } = compile(FIXTURE);

  it('routes registered inside create_app() and declared in sibling modules are read', () => {
    expect(routesOf(graph)).toEqual([
      'entrypoint:DELETE /api/users/<int:id>',
      'entrypoint:POST /auth/login',
    ]);
  });

  it('a route module keeps its own guard', () => {
    expect(guardsOf(graph, 'entrypoint:DELETE /api/users/<int:id>')).toEqual([
      'login_required',
    ]);
  });

  it('a blueprint registered under a condition is DECLARED, never silently dropped', () => {
    const unreached = (report.unknownHandlers ?? []).filter(
      (u) => u.via === 'unreached-route-registration',
    );
    expect(unreached.map((u) => `${u.file}#${u.target}`)).toEqual([
      'app/admin/routes.py#purge',
    ]);
    expect(
      (report.skipped ?? []).some(
        (s) =>
          s.risk === 'high' &&
          /route \/purge in a file no app or mount reaches/.test(s.reason),
      ),
    ).toBe(true);
  });
});

describe('the backstop declares, and never invents', () => {
  const copy = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-flask-factory-'));
    fs.cpSync(FIXTURE, dir, { recursive: true });
    return dir;
  };

  it('a stray route file nobody imports is declared, and adds no entrypoint', () => {
    const dir = copy();
    try {
      fs.writeFileSync(
        path.join(dir, 'app', 'stray.py'),
        "from app.api import bp\n\n\n@bp.route('/stray', methods=['POST'])\ndef stray():\n    return {}\n",
      );
      const { graph, report } = compile(dir);
      expect(routesOf(graph)).not.toContain('entrypoint:POST /api/stray');
      expect(
        report.unknownHandlers.some(
          (u) => u.via === 'unreached-route-registration' && u.target === 'stray',
        ),
      ).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('files under tests/ are not taken for served routes', () => {
    const dir = copy();
    try {
      fs.mkdirSync(path.join(dir, 'tests'));
      fs.writeFileSync(
        path.join(dir, 'tests', 'test_x.py'),
        "from app.api import bp\n\n\n@bp.route('/fake', methods=['POST'])\ndef fake():\n    return {}\n",
      );
      const { report } = compile(dir);
      expect(report.unknownHandlers.some((u) => u.target === 'fake')).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('apocalypse and prove print the same word (R5)', () => {
  it('a clean but partial tree reads PROVEN (PARTIAL) in apocalypse too, never a bare PROVEN', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-flask-apoc-'));
    try {
      fs.cpSync(FIXTURE, dir, { recursive: true });
      const out = spawnSync(
        process.execPath,
        [path.join(here, '..', 'src', 'index.js'), 'apocalypse'],
        { cwd: dir, encoding: 'utf8' },
      ).stdout;
      expect(out).toMatch(/PROVEN \(PARTIAL\)/);
      expect(out).not.toMatch(/✓ PROVEN/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
