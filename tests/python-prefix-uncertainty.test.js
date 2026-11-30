import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { it, expect } from 'vitest';
import { extractFastAPI } from '../src/ubg/fastapi.js';
import { parseFastAPIProject } from '../src/parser/fastapi.js';

it.each(['prefix=choose()', '**options'])(
  'Python router %s cannot silently become root',
  (options) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-py-prefix-'));
    try {
      fs.writeFileSync(
        path.join(root, 'app.py'),
        `from fastapi import FastAPI, APIRouter\napp = FastAPI()\nrouter = APIRouter(${options})\n@router.get('/x')\ndef read(): return {}\napp.include_router(router)\n`,
      );
      const r = extractFastAPI(root, 'app.py');
      expect(r.routes).toEqual([]);
      expect(
        r.unknownHandlers.some((u) => u.via === 'unreadable-registration-prefix'),
      ).toBe(true);
      expect(r.skipped.some((s) => s.risk === 'high')).toBe(true);
      expect(() => parseFastAPIProject(root, 'app.py')).toThrow(/Unreadable APIRouter/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
it.each(['prefix=choose()', '**options'])(
  'Python mount %s cannot silently become root',
  (options) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-py-prefix-'));
    try {
      fs.writeFileSync(
        path.join(root, 'routes.py'),
        "from fastapi import APIRouter\nrouter = APIRouter()\n@router.get('/x')\ndef read(): return {}\n",
      );
      fs.writeFileSync(
        path.join(root, 'app.py'),
        `from fastapi import FastAPI\nfrom routes import router\napp = FastAPI()\napp.include_router(router, ${options})\n`,
      );
      const r = extractFastAPI(root, 'app.py');
      expect(r.routes).toEqual([]);
      expect(
        r.unknownHandlers.some((u) => u.via === 'unreadable-registration-prefix'),
      ).toBe(true);
      expect(r.skipped.some((s) => s.risk === 'high')).toBe(true);
      expect(() => parseFastAPIProject(root, 'app.py')).toThrow(
        /Unreadable include_router/,
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
