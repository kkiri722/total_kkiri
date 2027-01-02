import type { CanonicalRelease } from '../types/release';

export interface VaultTemplateArtifact {
  templateFilename: string;
  fileFormat: 'xlsx' | 'docx' | 'csv';
  compiledBase64?: string | null;
  templateBase64?: string | null;
  presetId?: string | null;
  cellOverrides?: Record<string, string>;
  updatedAt: number;
}

export interface VaultReleaseRecord {
  id: string;
  albumTitle: string;
  artistName: string;
  trackCount: number;
  templateFilename: string;
  fileFormat: 'xlsx' | 'docx' | 'csv';
  compiledBase64?: string | null;
  templateBase64?: string | null;
  presetId?: string | null;
  documents?: VaultTemplateArtifact[];
  cellOverrides?: Record<string, string>;
  cellOverridesByTemplate?: Record<string, Record<string, string>>;
  coverThumbDataUrl?: string | null;
  fixedCoverSummary?: string | null;
  fixedAudioCount?: number;
  release: CanonicalRelease;
  rawMemo: string;
  updatedAt: number;
}

const DB_NAME = 'kkiri_vault_v1';
const STORE_NAME = 'compiled_releases';
const MAX_ITEMS = 20;

export function getVaultDocuments(rec: VaultReleaseRecord): VaultTemplateArtifact[] {
  if (rec.documents && rec.documents.length > 0) {
    return rec.documents;
  }
  return [
    {
      templateFilename: rec.templateFilename,
      fileFormat: rec.fileFormat,
      compiledBase64: rec.compiledBase64 ?? null,
      templateBase64: rec.templateBase64 ?? null,
      presetId: rec.presetId ?? null,
      cellOverrides: rec.cellOverrides ? { ...rec.cellOverrides } : undefined,
      updatedAt: rec.updatedAt,
    },
  ];
}

function makeSetMergeKey(rec: VaultReleaseRecord): string {
  const alb = (rec.albumTitle || '').trim().toLowerCase();
  const art = (rec.artistName || '').trim().toLowerCase();
  return `${alb}::${art}`;
}

function mergeRecordIntoTarget(
  target: VaultReleaseRecord,
  incoming: VaultReleaseRecord
): VaultReleaseRecord {
  const byName = new Map<string, VaultTemplateArtifact>();
  for (const d of getVaultDocuments(target)) {
    byName.set(d.templateFilename, d);
  }
  for (const d of getVaultDocuments(incoming)) {
    const prev = byName.get(d.templateFilename);
    if (!prev || d.updatedAt >= prev.updatedAt) {
      byName.set(d.templateFilename, d);
    }
  }
  const mergedDocs = Array.from(byName.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt
  );
  const older = incoming.updatedAt >= target.updatedAt ? target : incoming;
  const newest = incoming.updatedAt >= target.updatedAt ? incoming : target;
  const mergedCellOverridesByTemplate: Record<string, Record<string, string>> = {};
  for (const [k, v] of Object.entries(older.cellOverridesByTemplate || {})) {
    mergedCellOverridesByTemplate[k] = { ...v };
  }
  for (const [k, v] of Object.entries(newest.cellOverridesByTemplate || {})) {
    mergedCellOverridesByTemplate[k] = { ...v };
  }
  const primaryDoc = mergedDocs[0];
  return {
    ...newest,
    id: target.id,
    templateFilename: primaryDoc?.templateFilename || newest.templateFilename,
    fileFormat: primaryDoc?.fileFormat || newest.fileFormat,
    compiledBase64: primaryDoc?.compiledBase64 ?? newest.compiledBase64,
    templateBase64: primaryDoc?.templateBase64 ?? newest.templateBase64,
    presetId: primaryDoc?.presetId ?? newest.presetId,
    cellOverrides: primaryDoc?.cellOverrides ?? newest.cellOverrides,
    cellOverridesByTemplate:
      Object.keys(mergedCellOverridesByTemplate).length > 0
        ? mergedCellOverridesByTemplate
        : undefined,
    documents: mergedDocs,
    updatedAt: Math.max(target.updatedAt, incoming.updatedAt),
  };
}

function mergeDuplicateSets(rows: VaultReleaseRecord[]): VaultReleaseRecord[] {
  const sorted = [...rows].sort((a, b) => b.updatedAt - a.updatedAt);
  const bySet = new Map<string, VaultReleaseRecord>();
  for (const row of sorted) {
    const key = makeSetMergeKey(row);
    const existing = bySet.get(key);
    if (!existing) {
      bySet.set(key, {
        ...row,
        documents: getVaultDocuments(row),
      });
    } else {
      bySet.set(key, mergeRecordIntoTarget(existing, row));
    }
  }
  return Array.from(bySet.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open vault DB'));
  });
}

export async function listVaultItems(): Promise<VaultReleaseRecord[]> {
  try {
    const db = await openDb();
    return await new Promise<VaultReleaseRecord[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as VaultReleaseRecord[];
        resolve(mergeDuplicateSets(rows).slice(0, MAX_ITEMS));
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveVaultItem(item: VaultReleaseRecord): Promise<VaultReleaseRecord[]> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result || []) as VaultReleaseRecord[];
        const targetKey = makeSetMergeKey(item);
        const matching = all.filter(
          (r) => r.id === item.id || makeSetMergeKey(r) === targetKey
        );

        let merged: VaultReleaseRecord = {
          ...item,
          documents: getVaultDocuments(item),
        };
        for (const m of matching) {
          merged = mergeRecordIntoTarget(merged, m);
          if (m.id !== merged.id) {
            store.delete(m.id);
          }
        }
        store.put(merged);

        const remaining = all
          .filter((r) => r.id !== merged.id && !matching.some((m) => m.id === r.id))
          .concat(merged)
          .sort((a, b) => b.updatedAt - a.updatedAt);
        for (const old of remaining.slice(MAX_ITEMS)) {
          store.delete(old.id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore IndexedDB quota or private-mode errors
  }
  return listVaultItems();
}

export async function deleteVaultItem(id: string): Promise<VaultReleaseRecord[]> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result || []) as VaultReleaseRecord[];
        const target = all.find((r) => r.id === id);
        store.delete(id);
        if (target) {
          const k = makeSetMergeKey(target);
          for (const other of all) {
            if (makeSetMergeKey(other) === k) {
              store.delete(other.id);
            }
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
  return listVaultItems();
}

export async function createSmallCoverThumb(file: File | null): Promise<string | null> {
  if (!file) return null;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bmp.close();
      return null;
    }
    const minSide = Math.min(bmp.width, bmp.height);
    const sx = Math.floor((bmp.width - minSide) / 2);
    const sy = Math.floor((bmp.height - minSide) / 2);
    ctx.drawImage(bmp, sx, sy, minSide, minSide, 0, 0, size, size);
    bmp.close();
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}
