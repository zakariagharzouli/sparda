import { describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ payload: {} }));
vi.mock('node:child_process', async (original) => ({
  ...(await original()),
  spawnSync: () => ({ status: 0, stdout: JSON.stringify(state.payload), stderr: '' }),
}));
import { extractFastAPI } from '../src/ubg/fastapi.js';
import { parseFastAPIProject } from '../src/parser/fastapi.js';

describe('extractor protocol distinguishes absent data from an empty result', () => {
  it('unread global dependencies are high-risk declared, never quietly absent', () => {
    state.payload = {
      routes: [],
      helpers: [],
      skipped: [],
      unknownHandlers: [],
      scannedFiles: [],
      globalMiddlewares: [{ target: 'gate' }],
    };
    const r = extractFastAPI('.', 'app.py');
    expect(r.unknownHandlers.some((u) => u.via === 'unresolved-global-dependency')).toBe(
      true,
    );
    expect(r.skipped.some((s) => s.risk === 'high')).toBe(true);
  });
  it('the UBG bridge refuses unread inventories but admits an explicit empty one', () => {
    const empty = Object.fromEntries(
      [
        'routes',
        'helpers',
        'globalMiddlewares',
        'skipped',
        'unknownHandlers',
        'scannedFiles',
      ].map((k) => [k, []]),
    );
    for (const key of Object.keys(empty)) {
      state.payload = { ...empty };
      delete state.payload[key];
      expect(() => extractFastAPI('.', 'app.py')).toThrow('incomplete inventory');
    }
    state.payload = empty;
    expect(extractFastAPI('.', 'app.py').routes).toEqual([]);
  });
  it('the MCP parser bridge also refuses a missing inventory', () => {
    const empty = { routes: [], skipped: [], entryAppVars: [] };
    for (const key of Object.keys(empty)) {
      state.payload = { ...empty };
      delete state.payload[key];
      expect(() => parseFastAPIProject('.', 'app.py')).toThrow('incomplete inventory');
    }
    state.payload = empty;
    expect(parseFastAPIProject('.', 'app.py').routes).toEqual([]);
  });
});
