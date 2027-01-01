// IndexedDB storage manager for on-demand downloaded Stockfish WASM binaries.
// Keeps the unpacked extension lightweight (~3 MB) while allowing 100 MB+ NNUE
// engines to be downloaded strictly when chosen and cached locally offline.
import { type EngineSpec, formatBytes, getEngineSpec } from './engineCatalog';

const DB_NAME = 'argus_chess_engines';
const DB_VERSION = 1;
const STORE_NAME = 'wasm_binaries';

interface StoredEngineRecord {
  id: string;
  wasm: ArrayBuffer;
  sizeBytes: number;
  version: string;
  downloadedAt: number;
}

const blobUrlCache = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open engine database.'));
  });
}

export async function getInstalledEngineInfo(): Promise<Record<string, { sizeBytes: number; downloadedAt: number }>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const out: Record<string, { sizeBytes: number; downloadedAt: number }> = {};
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) {
        db.close();
        resolve(out);
        return;
      }
      const val = cursor.value as StoredEngineRecord;
      out[val.id] = { sizeBytes: val.sizeBytes, downloadedAt: val.downloadedAt };
      cursor.continue();
    };
    cursorReq.onerror = () => {
      db.close();
      reject(cursorReq.error);
    };
  });
}

export async function isEngineInstalled(id: string): Promise<boolean> {
  const spec = getEngineSpec(id);
  if (spec.builtin) return true;
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).count(id);
    req.onsuccess = () => {
      db.close();
      resolve((req.result || 0) > 0);
    };
    req.onerror = () => {
      db.close();
      resolve(false);
    };
  });
}

export async function getEngineWasmBlobUrl(id: string): Promise<string | null> {
  const cached = blobUrlCache.get(id);
  if (cached) return cached;

  const db = await openDb();
  const record = await new Promise<StoredEngineRecord | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => {
      db.close();
      resolve(req.result as StoredEngineRecord | undefined);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });

  if (!record?.wasm) return null;
  const blob = new Blob([record.wasm], { type: 'application/wasm' });
  const url = URL.createObjectURL(blob);
  blobUrlCache.set(id, url);
  return url;
}

export interface DownloadProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  speedText: string;
}

export async function downloadEngine(
  spec: EngineSpec,
  opts: {
    signal?: AbortSignal;
    onProgress?: (p: DownloadProgress) => void;
  } = {}
): Promise<void> {
  if (spec.builtin || !spec.wasmUrl) return;

  const res = await fetch(spec.wasmUrl, { signal: opts.signal });
  if (!res.ok) {
    throw new Error(`Download failed (HTTP ${res.status}). Check your connection and try again.`);
  }

  const headerLen = parseInt(res.headers.get('Content-Length') || '0', 10);
  const totalBytes = headerLen > 0 ? headerLen : spec.sizeBytes;

  let buffer: ArrayBuffer;
  if (res.body) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    const startTime = Date.now();
    let lastEmit = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        const now = Date.now();
        if (now - lastEmit >= 60 || loaded >= totalBytes) {
          lastEmit = now;
          const elapsedSec = Math.max(0.1, (now - startTime) / 1000);
          const bps = loaded / elapsedSec;
          opts.onProgress?.({
            loadedBytes: loaded,
            totalBytes: Math.max(totalBytes, loaded),
            percent: Math.min(99, Math.round((loaded / Math.max(totalBytes, 1)) * 100)),
            speedText: `${formatBytes(bps)}/s`,
          });
        }
      }
    }

    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = merged.buffer;
  } else {
    buffer = await res.arrayBuffer();
  }

  // Validate WebAssembly magic bytes (\0asm) before committing to IndexedDB
  const head = new Uint8Array(buffer.slice(0, 4));
  if (head[0] !== 0x00 || head[1] !== 0x61 || head[2] !== 0x73 || head[3] !== 0x6d) {
    throw new Error('Downloaded file is not a valid WebAssembly binary.');
  }

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const record: StoredEngineRecord = {
      id: spec.id,
      wasm: buffer,
      sizeBytes: buffer.byteLength,
      version: spec.version,
      downloadedAt: Date.now(),
    };
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to cache engine binary in IndexedDB.'));
    };
  });

  // Invalidate any stale blob URL so next launch reads the new binary
  const prevUrl = blobUrlCache.get(spec.id);
  if (prevUrl) {
    URL.revokeObjectURL(prevUrl);
    blobUrlCache.delete(spec.id);
  }

  opts.onProgress?.({
    loadedBytes: buffer.byteLength,
    totalBytes: buffer.byteLength,
    percent: 100,
    speedText: 'Saved locally',
  });
}

export async function deleteEngine(id: string): Promise<void> {
  const prevUrl = blobUrlCache.get(id);
  if (prevUrl) {
    URL.revokeObjectURL(prevUrl);
    blobUrlCache.delete(id);
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
