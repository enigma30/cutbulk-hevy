import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { ensureServerEnvLoaded } from "./envLoader";

export type PersistenceBackend = "firestore" | "server_file";

const ALLOWED_COLLECTIONS = new Set<string>(Object.values(CUTBULK_NAMESPACE.collections));

function assertIsolatedCollection(collection: string): void {
  if (!collection.startsWith("cb_") || !ALLOWED_COLLECTIONS.has(collection)) {
    throw new Error(`Forbidden collection '${collection}': CutBulk AI only accesses isolated cb_* collections.`);
  }
}

export function sanitizeDocId(raw: string, fallback: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._@-]/g, "_")
    .slice(0, 80);
  return clean || fallback;
}

// ---------------------------------------------------------------------------
// 1. Per-User Daily Write Limiter (Protects Firestore 20k/day Free Write Quota)
// ---------------------------------------------------------------------------

const dailyWriteCounts = new Map<string, { dateKey: string; count: number }>();

export function checkFirestoreWriteBudget(userId: string, now = new Date()): {
  allowed: boolean;
  usedToday: number;
  limit: number;
} {
  const dateKey = now.toISOString().slice(0, 10);
  const limit = CUTBULK_NAMESPACE.quotaGuardrails.maxDailyStateWritesPerUser;
  const key = sanitizeDocId(userId, "anon");
  const cur = dailyWriteCounts.get(key);

  if (!cur || cur.dateKey !== dateKey) {
    dailyWriteCounts.set(key, { dateKey, count: 1 });
    return { allowed: true, usedToday: 1, limit };
  }
  if (cur.count >= limit) {
    return { allowed: false, usedToday: cur.count, limit };
  }
  cur.count += 1;
  return { allowed: true, usedToday: cur.count, limit };
}

// ---------------------------------------------------------------------------
// 2. Cloud Run Metadata ADC Firestore REST Client
// ---------------------------------------------------------------------------

async function getCloudRunMetadataToken(): Promise<{
  token: string;
  projectId: string;
} | null> {
  ensureServerEnvLoaded();
  const explicitProject =
    process.env.FIRESTORE_PROJECT_ID?.trim() ||
    process.env.GCP_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim();

  if (!process.env.K_SERVICE && !process.env.FIRESTORE_PROJECT_ID) {
    return null;
  }

  try {
    const [tokenRes, projRes] = await Promise.all([
      fetch(
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(1500) }
      ),
      explicitProject
        ? Promise.resolve(null)
        : fetch("http://metadata.google.internal/computeMetadata/v1/project/project-id", {
            headers: { "Metadata-Flavor": "Google" },
            signal: AbortSignal.timeout(1500),
          }),
    ]);

    if (!tokenRes.ok) return null;
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const projectId =
      explicitProject || (projRes && projRes.ok ? (await projRes.text()).trim() : "");
    if (!tokenJson.access_token || !projectId) return null;
    return { token: tokenJson.access_token, projectId };
  } catch {
    return null;
  }
}

async function firestoreGetDoc<T>(
  projectId: string,
  token: string,
  collection: string,
  docId: string
): Promise<T | null> {
  assertIsolatedCollection(collection);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(4000),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Firestore GET ${collection}/${docId} failed (${res.status})`);
  }
  const doc = (await res.json()) as { fields?: { jsonPayload?: { stringValue?: string } } };
  const raw = doc.fields?.jsonPayload?.stringValue;
  return raw ? (JSON.parse(raw) as T) : null;
}

async function firestorePutDoc(
  projectId: string,
  token: string,
  collection: string,
  docId: string,
  payload: unknown
): Promise<void> {
  assertIsolatedCollection(collection);
  const serialized = JSON.stringify(payload);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      fields: {
        updatedAt: { timestampValue: new Date().toISOString() },
        jsonPayload: { stringValue: serialized },
      },
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`Firestore PATCH ${collection}/${docId} failed (${res.status})`);
  }
}

async function firestoreDeleteDoc(
  projectId: string,
  token: string,
  collection: string,
  docId: string
): Promise<void> {
  assertIsolatedCollection(collection);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  await fetch(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(4000),
  });
}

// ---------------------------------------------------------------------------
// 3. Local File Fallback (`.cutbulk-data`)
// ---------------------------------------------------------------------------

function dataRoot(): string {
  ensureServerEnvLoaded();
  return (
    process.env.CB_STATE_DATA_DIR?.trim() ||
    path.join(process.cwd(), CUTBULK_NAMESPACE.localDataDir)
  );
}

async function fileGetDoc<T>(collection: string, docId: string): Promise<T | null> {
  assertIsolatedCollection(collection);
  const filePath = path.join(dataRoot(), collection, `${sanitizeDocId(docId, "doc")}.json`);
  try {
    const raw = await readFile(filePath, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function filePutDoc(collection: string, docId: string, payload: unknown): Promise<void> {
  assertIsolatedCollection(collection);
  const dir = path.join(dataRoot(), collection);
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, `${sanitizeDocId(docId, "doc")}.json`),
    JSON.stringify(payload, null, 2),
    "utf-8"
  );
}

async function fileDeleteDoc(collection: string, docId: string): Promise<void> {
  assertIsolatedCollection(collection);
  const filePath = path.join(dataRoot(), collection, `${sanitizeDocId(docId, "doc")}.json`);
  await rm(filePath, { force: true });
}

// ---------------------------------------------------------------------------
// 4. Unified Isolated Read / Write / Delete Helpers
// ---------------------------------------------------------------------------

export async function cbStoreGetDoc<T>(
  collection: string,
  docId: string
): Promise<{ data: T | null; backend: PersistenceBackend }> {
  assertIsolatedCollection(collection);
  const cleanId = sanitizeDocId(docId, "default");
  const meta = await getCloudRunMetadataToken();
  if (meta) {
    try {
      const data = await firestoreGetDoc<T>(meta.projectId, meta.token, collection, cleanId);
      return { data, backend: "firestore" };
    } catch {
      // Graceful fallback
    }
  }
  const data = await fileGetDoc<T>(collection, cleanId);
  return { data, backend: "server_file" };
}

export async function cbStorePutDoc(
  collection: string,
  docId: string,
  payload: unknown
): Promise<PersistenceBackend> {
  assertIsolatedCollection(collection);
  const cleanId = sanitizeDocId(docId, "default");
  const meta = await getCloudRunMetadataToken();
  if (meta) {
    try {
      await firestorePutDoc(meta.projectId, meta.token, collection, cleanId, payload);
      return "firestore";
    } catch {
      // Graceful fallback
    }
  }
  await filePutDoc(collection, cleanId, payload);
  return "server_file";
}

export async function cbStoreDeleteDoc(collection: string, docId: string): Promise<void> {
  assertIsolatedCollection(collection);
  const cleanId = sanitizeDocId(docId, "default");
  const meta = await getCloudRunMetadataToken();
  if (meta) {
    try {
      await firestoreDeleteDoc(meta.projectId, meta.token, collection, cleanId);
    } catch {
      // Ignore
    }
  }
  await fileDeleteDoc(collection, cleanId);
}
