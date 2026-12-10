export interface RecentTemplateRecord {
  id: string;
  filename: string;
  format: 'xlsx' | 'docx' | 'csv';
  base64: string;
  sizeBytes: number;
  lastUsedAt: number;
}

const DB_NAME = 'kkiri_templates_v1';
const STORE_NAME = 'recent_templates';
const MAX_ITEMS = 8;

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
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function listRecentTemplates(): Promise<RecentTemplateRecord[]> {
  try {
    const db = await openDb();
    return await new Promise<RecentTemplateRecord[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as RecentTemplateRecord[];
        rows.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
        resolve(rows.slice(0, MAX_ITEMS));
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveRecentTemplate(item: {
  filename: string;
  base64: string;
}): Promise<RecentTemplateRecord[]> {
  const low = item.filename.toLowerCase();
  const format: 'xlsx' | 'docx' | 'csv' = low.endsWith('.docx')
    ? 'docx'
    : low.endsWith('.csv')
      ? 'csv'
      : 'xlsx';
  const rec: RecentTemplateRecord = {
    id: item.filename.trim(),
    filename: item.filename.trim(),
    format,
    base64: item.base64,
    sizeBytes: Math.round((item.base64.length * 3) / 4),
    lastUsedAt: Date.now(),
  };

  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(rec);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = ((getAllReq.result || []) as RecentTemplateRecord[]).sort(
          (a, b) => b.lastUsedAt - a.lastUsedAt
        );
        for (const old of all.slice(MAX_ITEMS)) {
          store.delete(old.id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore IndexedDB errors
  }
  return listRecentTemplates();
}

export async function deleteRecentTemplate(id: string): Promise<RecentTemplateRecord[]> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
  return listRecentTemplates();
}
