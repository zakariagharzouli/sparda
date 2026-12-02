// review-coverage-delta.test.js — an empty diff moves coverage by exactly 0.
//
// Audit 01-12, defect 9: `review --base HEAD` on an unmodified NodeGoat printed
// "▼ -52% — harder to see". The base was surveyed from its graph alone while the working
// tree carried its compile report (skipped surface, unknown handlers): two denominators.
// Both sides are now surveyed on the same terms.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileUBG } from '../src/ubg/compile.js';
import { canonicalizeGraph } from '../src/ubg/schema.js';
import { reviewGraphs } from '../src/commands/review.js';

const here = path.dirname(fileURLToPath(import.meta.url));

describe('review coverage delta compares like with like', () => {
  // a fixture whose compile report carries declared blind spots (an unreached
  // blueprint), so a graph-only survey and a report survey genuinely differ
  const { graph, report } = compileUBG(
    path.join(here, 'fixtures', 'flask-factory-blueprints'),
    {
      write: false,
    },
  );
  const g = canonicalizeGraph(graph);

  it('the same tree on both sides: delta is exactly 0', () => {
    const r = reviewGraphs(g, JSON.parse(JSON.stringify(g)), report, null, report);
    expect(r.coverage.delta).toBe(0);
  });

  it('the report really changes the measure (the test would catch a graph-only base)', () => {
    const graphOnly = reviewGraphs(g, JSON.parse(JSON.stringify(g)), report, null, null);
    const withReports = reviewGraphs(
      g,
      JSON.parse(JSON.stringify(g)),
      report,
      null,
      report,
    );
    expect(graphOnly.coverage.base).not.toBe(withReports.coverage.base);
  });
});
