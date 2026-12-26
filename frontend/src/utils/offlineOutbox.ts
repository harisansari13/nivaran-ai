const DB_NAME = "nivaran_ai_outbox";
const STORE_NAME = "pending_grievances";
const DB_VERSION = 1;

export interface OfflineGrievanceItem {
  idempotencyKey: string;
  payload: Record<string, unknown>;
  createdAt: string;
  summaryPreview?: string;
}

function openOutboxDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "idempotencyKey" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Failed to open IndexedDB"));
  });
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `offline-${crypto.randomUUID()}`;
  }
  return `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueueOfflineSubmission(
  payload: Record<string, unknown>,
  idempotencyKey?: string,
  summaryPreview?: string
): Promise<OfflineGrievanceItem> {
  const key = idempotencyKey || generateIdempotencyKey();
  const item: OfflineGrievanceItem = {
    idempotencyKey: key,
    payload: {
      ...payload,
      idempotency_key: (payload.idempotency_key as string) || key,
    },
    createdAt: new Date().toISOString(),
    summaryPreview,
  };
  const db = await openOutboxDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put(item);
    tx.oncomplete = () => {
      db.close();
      resolve(item);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Failed to enqueue offline submission"));
    };
  });
}

export async function listOfflineSubmissions(): Promise<OfflineGrievanceItem[]> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openOutboxDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      db.close();
      const items = (req.result || []) as OfflineGrievanceItem[];
      items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      resolve(items);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error("Failed to list offline outbox"));
    };
  });
}

export async function removeOfflineSubmission(idempotencyKey: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openOutboxDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(idempotencyKey);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Failed to remove offline item"));
    };
  });
}

export async function drainOfflineOutbox(
  submitFn: (payload: Record<string, unknown>, idempotencyKey: string) => Promise<any>
): Promise<{ synced: Array<{ idempotencyKey: string; result: any }>; remaining: number }> {
  const items = await listOfflineSubmissions();
  const synced: Array<{ idempotencyKey: string; result: any }> = [];

  for (const item of items) {
    try {
      const result = await submitFn(item.payload, item.idempotencyKey);
      await removeOfflineSubmission(item.idempotencyKey);
      synced.push({ idempotencyKey: item.idempotencyKey, result });
    } catch (err: any) {
      // Stop draining if network is still offline or server 5xx/unreachable
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        break;
      }
      const msg = String(err?.message || "");
      if (/failed to fetch|networkerror|load failed|timeout|502|503|504/i.test(msg)) {
        break;
      }
      // For validation/4xx errors, keep it from looping infinitely or leave remaining
      break;
    }
  }

  const left = await listOfflineSubmissions();
  return { synced, remaining: left.length };
}
