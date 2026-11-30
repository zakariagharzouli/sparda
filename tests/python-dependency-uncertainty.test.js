import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it, expect } from 'vitest';
import { extractFastAPI } from '../src/ubg/fastapi.js';
it.each([
  "app = FastAPI(dependencies=choose())\n@app.get('/x')\ndef read(): return {}",
  "app = FastAPI()\n@app.get('/x', dependencies=choose())\ndef read(): return {}",
  "app = FastAPI()\nrouter = APIRouter(dependencies=[Depends(lambda: None)])\n@router.get('/x')\ndef read(): return {}\napp.include_router(router)",
  "app = FastAPI()\n@app.get('/x')\ndef read(user=Depends()): return {}",
  "app = FastAPI()\n@app.get('/x')\ndef read(user=Depends(unknown)): return {}",
])(
  'unread dependencies remain declared on the real Python extraction path: %s',
  (source) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sparda-dep-'));
    try {
      fs.writeFileSync(
        path.join(root, 'app.py'),
        'from fastapi import FastAPI, APIRouter, Depends\n' + source + '\n',
      );
      const result = extractFastAPI(root, 'app.py');
      expect(result.unknownHandlers.some((u) => u.via === 'unresolved-dependency')).toBe(
        true,
      );
      expect(result.skipped.some((s) => s.risk === 'high')).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
