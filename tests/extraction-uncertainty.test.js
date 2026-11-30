import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as compiler from '../src/ubg/compile.js';
import { compileUBG } from '../src/ubg/compile.js';
import { premiseFor } from '../src/ubg/premise.js';
import { admitRegistrations, registrationIntegrity } from '../src/ubg/conservation.js';
import { verifyProject } from '../src/ubg/verify.js';

const dirs = [];
it.each([
  "const PREFIX=['before']; PREFIX[0]='after'; @Controller(PREFIX) class A { @Get('x') read() {} }",
  "const PREFIX='outer'; function f(){const PREFIX='inner'; @Controller(PREFIX) class A { @Get('x') read() {} }}",
  "const PREFIX='outer'; function f(){const PREFIX='inner'; @Controller('a') class A { @Get(PREFIX) read() {} }}",
])(
  'named mutable paths and shadowed bindings cannot borrow a program initializer: %s',
  (source) => {
    const c = compileUBG(nest(source), { write: false });
    expect([...c.graph.nodes.values()].filter((n) => n.kind === 'entrypoint')).toEqual(
      [],
    );
    expect(c.report.unknownHandlers.length).toBeGreaterThan(0);
    expect(c.report.skipped.some((s) => s.risk === 'high')).toBe(true);
  },
);
it('an imported array is not immutable merely because its binding is const', () => {
  const root = project({
    'package.json': '{"dependencies":{"@nestjs/core":"10.0.0"}}',
    'src/paths.ts': "export const PREFIX=['before'];",
    'src/a.controller.ts':
      "import {PREFIX} from './paths'; PREFIX[0]='after'; @Controller(PREFIX) class A { @Get('x') read() {} }",
  });
  const c = compileUBG(root, { write: false });
  expect([...c.graph.nodes.values()].filter((n) => n.kind === 'entrypoint')).toEqual([]);
  expect(c.report.unknownHandlers.length).toBeGreaterThan(0);
});
it.each(['computed', '{...options}', '{matcher:"/a", matcher:"/b"}'])(
  'unread Next middleware configuration %s receives no global guard credit',
  (config) => {
    const root = project({
      'package.json': '{"dependencies":{"next":"15.0.0"}}',
      'app/api/x/route.ts': 'export function GET() { return Response.json({ok:true}); }',
      'middleware.ts': `export const config = ${config}; export function middleware(req) { if (!req.user) throw new Error("Unauthorized"); }`,
    });
    const c = compileUBG(root, { write: false });
    expect(
      c.report.unknownHandlers.some((u) => u.via === 'unreadable-middleware-matcher'),
    ).toBe(true);
    expect(c.report.skipped.some((s) => s.risk === 'high')).toBe(true);
    expect([...c.graph.nodes.values()].filter((n) => n.kind === 'guard')).toEqual([]);
  },
);
it.each([
  [
    'src/api/x/route.ts',
    "export { AUTHENTICATE } from './config'; export function GET() {}",
  ],
  [
    'src/api/x/route.ts',
    'const off=false; export { off as AUTHENTICATE }; export function GET() {}',
  ],
  ['src/api/x/route.ts', "export * from './handlers'; export function GET() {}"],
  [
    'src/api/x/route.ts',
    'export const AUTHENTICATE = choose(); export function GET() {}',
  ],
  ['src/api/[...rest]/route.ts', 'export function GET() {}'],
])('Medusa unread registration %s is declared', (file, source) => {
  const c = compileUBG(
    project({
      'package.json': '{"dependencies":{"@medusajs/medusa":"2.0.0"}}',
      [file]: source,
    }),
    { write: false },
  );
  expect([...c.graph.nodes.values()].filter((n) => n.kind === 'entrypoint')).toEqual([]);
  expect(
    c.report.unknownHandlers.some((u) => u.via === 'unreadable-route-configuration'),
  ).toBe(true);
  expect(c.report.skipped.some((s) => s.risk === 'high')).toBe(true);
});
it('Medusa re-exported HTTP handlers are declared instead of silently omitted', () => {
  const c = compileUBG(
    project({
      'package.json': '{"dependencies":{"@medusajs/medusa":"2.0.0"}}',
      'src/api/x/route.ts': "export { POST } from './handlers'; export function GET() {}",
    }),
    { write: false },
  );
  expect(
    c.report.unknownHandlers.some((u) => u.via === 'unresolved-route-export:post'),
  ).toBe(true);
  expect(c.report.skipped.some((s) => s.risk === 'high')).toBe(true);
});
it('verify refuses an incompatible registration emitted by a faulty lowering', () => {
  const realCompile = compiler.compileUBG;
  const spy = vi.spyOn(compiler, 'compileUBG').mockImplementation((...args) => {
    const c = realCompile(...args);
    const edge = c.graph.edges.find((e) => e.kind === 'control_flow' && e.meta?.route);
    c.graph.edges.push({ ...edge, to: edge.from });
    return c;
  });
  try {
    const result = verifyProject(
      nest('@Controller("a") class A { @Get("x") read() {} }'),
    );
    expect(
      result.checks.find(
        (c) => c.name === 'registration chains have unambiguous provenance',
      )?.pass,
    ).toBe(false);
  } finally {
    spy.mockRestore();
  }
});
it.each([
  'app.setGlobalPrefix("api")',
  'app.enableVersioning({type:1})',
  '@Resolver() class B { @Query() read() {} }',
])('uncovered global or GraphQL domain remains partial: %s', async (extra) => {
  const root = nest('@Controller("a") class A { @Get("x") read() {} }\n' + extra);
  const c = compileUBG(root, { write: false });
  const p = await premiseFor(JSON.parse(c.json), c.report, { cwd: root });
  expect(p.basis).toBe('unmeasured');
  expect(p.declined.length).toBeGreaterThan(0);
});
it('unread Nest source is a high-risk declaration on the real compiler path', () => {
  const c = compileUBG(nest('@Controller("x") class A { @Get('), { write: false });
  expect(c.report.unknownHandlers.some((u) => u.via === 'unreadable-source')).toBe(true);
  expect(c.report.skipped.some((s) => s.risk === 'high')).toBe(true);
});
it.each(['{name: field()}', '{...options}', '{name: "a", name: "b"}', 'options'])(
  'unread GraphQL field %s never becomes the method name',
  (options) => {
    const c = compileUBG(
      nest(`@Resolver() class A { @Query(() => String, ${options}) read() {} }`),
      { write: false },
    );
    expect([...c.graph.nodes.values()].filter((n) => n.kind === 'entrypoint')).toEqual(
      [],
    );
    expect(c.report.unknownHandlers).toHaveLength(1);
    expect(c.report.skipped.some((s) => s.risk === 'high')).toBe(true);
  },
);
it.each([
  'handler: choose()',
  'handler:"a.read", config: options',
  'handler:"a.read", config:{auth:choose()}',
  'handler:"a.read", config:{policies:rules}',
  'handler:"a.read", ...options',
])('unread Strapi options %s are declared', (row) => {
  const c = compileUBG(
    project({
      'package.json': '{"dependencies":{"@strapi/strapi":"5.0.0"}}',
      'src/api/a/routes/a.js': `module.exports = { routes: [{method:"GET",path:"/x", ${row}}] };`,
    }),
    { write: false },
  );
  expect([...c.graph.nodes.values()].filter((n) => n.kind === 'entrypoint')).toEqual([]);
  expect(c.report.unknownHandlers.length).toBeGreaterThan(0);
  expect(c.report.skipped.some((s) => s.risk === 'high')).toBe(true);
});
function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-unread-'));
  dirs.push(root);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}
const nest = (source) =>
  project({
    'package.json': JSON.stringify({ dependencies: { '@nestjs/core': '11.0.0' } }),
    'src/main.ts':
      'import { NestFactory } from "@nestjs/core"; NestFactory.create(AppModule);',
    'src/a.controller.ts':
      'import {Controller,Get,Post} from "@nestjs/common";\n' + source,
  });
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// E-106 at the INPUT: each row takes the real compiler path, not just an object
// literal capable of representing UNKNOWN. New rejection families belong here.
const rejected = [
  [
    'duplicate controller path',
    '@Controller({path:"a",path:"b"}) class A { @Get("x") read() {} }',
  ],
  ['controller call', '@Controller(prefix()) class A { @Get("x") read() {} }'],
  ['controller member', '@Controller(Keys.Users) class A { @Get("x") read() {} }'],
  [
    'controller options spread',
    '@Controller({...options,path:"known"}) class A { @Get("x") read() {} }',
  ],
  [
    'controller partial array',
    '@Controller(["known",process.env.ROOT]) class A { @Get("x") read() {} }',
  ],
  ['method call', '@Controller("known") class A { @Get(route()) read() {} }'],
  [
    'method partial array',
    '@Controller("known") class A { @Post(["x",route()]) write() {} }',
  ],
  ['method sparse array', '@Controller("known") class A { @Get(["x",,"y"]) read() {} }'],
];
describe('unread registration states are reached, not merely expressible', () => {
  it('an unread Next route file keeps a nonempty oracle partial', async () => {
    const root = project({
      'package.json': '{"dependencies":{"next":"15.0.0"}}',
      'app/good/route.ts': 'export function GET() { return Response.json({ok:true}); }',
      'app/bad/route.ts': 'export function GET(',
    });
    const c = compileUBG(root, { write: false });
    const premise = await premiseFor(JSON.parse(c.json), c.report, { cwd: root });
    expect(premise.probed).toBe(1);
    expect(premise.basis).toBe('unmeasured');
    expect(premise.declined.some((d) => d.reason === 'unreadable source')).toBe(true);
  });
  for (const [name, source] of [
    [
      'dynamic Strapi path',
      'module.exports={routes:[{method:"GET",path:route(),handler:"x.read"}]};',
    ],
    ['dynamic Strapi export', 'module.exports=makeRoutes();'],
    ['unread Strapi export binding', 'const routes = makeRoutes();'],
    ['missing Strapi plural', 'module.exports=createCoreRouter("api::person.person");'],
  ])
    it(name, () => {
      const root = project({
        'package.json': '{"dependencies":{"@strapi/strapi":"5.0.0"}}',
        'src/api/person/routes/person.js': source,
      });
      const c = compileUBG(root, { write: false });
      expect(c.report.unknownHandlers.length).toBeGreaterThan(0);
      expect(c.report.skipped.some((s) => s.risk === 'high')).toBe(true);
      expect([...c.graph.nodes.values()].filter((n) => n.kind === 'entrypoint')).toEqual(
        [],
      );
    });
  for (const [name, source] of rejected)
    it(name, async () => {
      const root = nest(source),
        result = compileUBG(root, { write: false });
      expect(
        [...result.graph.nodes.values()].filter((n) => n.kind === 'entrypoint'),
      ).toEqual([]);
      expect(result.report.unknownHandlers).toHaveLength(1);
      expect(result.report.skipped.some((s) => s.risk === 'high')).toBe(true);
      const premise = await premiseFor(JSON.parse(result.json), result.report, {
        cwd: root,
      });
      expect(premise.basis).toBe('unmeasured');
      expect(premise.declined.length).toBeGreaterThan(0);
    });
  it('absence still means root, and literal options and aliases preserve every path', () => {
    const root = nest(
      '@Controller() class Root { @Get("root") read() {} }\n@Controller({path:["a","b"]}) class A { @Get("x") read() {} }',
    );
    const { graph } = compileUBG(root, { write: false });
    expect(
      [...graph.nodes.values()]
        .filter((n) => n.kind === 'entrypoint')
        .map((n) => n.meta.path)
        .sort(),
    ).toEqual(['/a/x', '/b/x', '/root']);
  });
  it('a readable sibling does not make a partially declined oracle complete', async () => {
    const root = nest(
      '@Controller("known") class A { @Get("x") read() {} }\n@Controller(prefix()) class B { @Get("y") read() {} }',
    );
    const compiled = compileUBG(root, { write: false });
    const premise = await premiseFor(JSON.parse(compiled.json), compiled.report, {
      cwd: root,
    });
    expect(premise.probed).toBe(1);
    // the oracle ran (its gaps keep withholding) but declined part of its domain
    expect(premise.partial).toBe(true);
    expect(premise.basis).toBe('unmeasured');
  });
  it('distinct registrations at one address stay declared and do not borrow guards', () => {
    const root = nest(
      '@Controller("same") class A { @Post() first() {} }\n@Controller("same") class B { @Post() second() {} }',
    );
    const { graph, report } = compileUBG(root, { write: false });
    expect([...graph.nodes.values()].filter((n) => n.kind === 'entrypoint')).toEqual([]);
    expect(
      report.unknownHandlers.filter((u) => u.via === 'registration-contract'),
    ).toHaveLength(2);
  });
  for (const [name, paths] of [
    ['unresolved OpenAPI path ref', { '/x': { $ref: './external.json' } }],
    ['malformed OpenAPI path', { '/x': null }],
    ['malformed OpenAPI operation', { '/x': { get: false } }],
  ])
    it(name, () => {
      const root = project({ 'api.json': JSON.stringify({ openapi: '3.1.0', paths }) });
      const { graph, report } = compileUBG(root, { write: false, openapi: 'api.json' });
      expect([...graph.nodes.values()].filter((n) => n.kind === 'entrypoint')).toEqual(
        [],
      );
      expect(report.unknownHandlers).toHaveLength(1);
      expect(report.skipped.some((s) => s.risk === 'high')).toBe(true);
    });
});

describe('the cross-lowering boundary and graph law', () => {
  it('declares a missing inventory instead of treating it as an empty app', () => {
    expect(admitRegistrations({}).unknownHandlers).toHaveLength(1);
    expect(admitRegistrations({ routes: [] }).unknownHandlers).toHaveLength(0);
  });
  it('rejects unread provenance and method, while identical expansions are idempotent', () => {
    const route = {
      method: 'get',
      path: '/a',
      sourceFile: 'a.ts',
      sourceLine: 1,
      chain: [{ name: 'a', sourceFile: 'a.ts', sourceLine: 1, role: 'handler' }],
    };
    for (const bad of [
      { ...route, method: null },
      { ...route, path: null },
      { ...route, sourceFile: null },
      { ...route, sourceLine: null },
      { ...route, chain: null },
      { ...route, chain: [] },
    ])
      expect(admitRegistrations({ routes: [bad] }).unknownHandlers).toHaveLength(1);
    expect(admitRegistrations({ routes: [route, route] }).routes).toHaveLength(1);
  });
  it('detects divergent registration chains without mistaking shared middleware for a collision', () => {
    const nodes = ['a', 'b'].map((id) => ({
      id,
      kind: 'entrypoint',
      loc: { file: 'a.ts', line: 1 },
    }));
    const edge = (route, to) => ({
      kind: 'control_flow',
      from: route,
      to,
      meta: { route, order: 0 },
    });
    expect(
      registrationIntegrity({ nodes, edges: [edge('a', 'shared'), edge('b', 'shared')] })
        .ok,
    ).toBe(true);
    expect(
      registrationIntegrity({ nodes, edges: [edge('a', 'first'), edge('a', 'second')] })
        .ok,
    ).toBe(false);
    expect(registrationIntegrity({ nodes, edges: [edge('missing', 'shared')] }).ok).toBe(
      false,
    );
    expect(
      registrationIntegrity({ nodes: [{ id: 'a', kind: 'entrypoint' }], edges: [] }).ok,
    ).toBe(false);
  });
  it('the actual verify call includes the new registration law', () => {
    const root = nest('@Controller("a") class A { @Get() read() { return {}; } }');
    const result = verifyProject(root);
    expect(
      result.checks.some(
        (c) => c.name === 'registration chains have unambiguous provenance' && c.pass,
      ),
    ).toBe(true);
  });
  it('all lowerings pass through admission before translation', () => {
    const source = fs.readFileSync(
      new URL('../src/ubg/compile.js', import.meta.url),
      'utf8',
    );
    expect(source).toContain(
      'const extracted = admitRegistrations(extractors[stack.framework]());',
    );
  });
});
