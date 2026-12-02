// typeorm-querybuilder.test.js — building a query is not a write; a write builder still is.
//
// Audit 01-12, defect 4: NestJS RealWorld's GET /articles (a read-only TypeORM QueryBuilder:
// createQueryBuilder → leftJoinAndSelect → where → orderBy → getCount / getMany) was an
// UNGUARDED_MUTATION, critical. Every builder call fell through to the opaque-write fallback
// (ADR-068). Construction methods are now non-effects and the builder's terminal reads are
// known reads; the write verbs of a builder were deliberately left out of both lists.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';
import { checkGraph } from '../src/ubg/apocalypse.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const { graph } = compileUBG(path.join(here, 'fixtures', 'typeorm-querybuilder'), {
  write: false,
});
const g = canonicalizeGraph(graph);
const findings = checkGraph(g).findings;

describe('TypeORM QueryBuilder: reads are reads, writes stay writes', () => {
  it('a read-only builder raises no mutation obligation (no false critical)', () => {
    expect(findings.some((f) => f.entrypoint === 'entrypoint:GET /articles')).toBe(false);
  });

  it('a builder ending in a terminal read (getCount) is a read, not a write', () => {
    expect(findings.some((f) => f.entrypoint === 'entrypoint:GET /articles/count')).toBe(
      false,
    );
  });

  it('a delete builder is still an unguarded mutation, critical', () => {
    const f = findings.find((x) => x.entrypoint === 'entrypoint:DELETE /articles');
    expect(f?.rule).toBe('UNGUARDED_MUTATION');
    expect(f?.severity).toBe('critical');
  });
});
