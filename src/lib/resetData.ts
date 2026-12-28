import { collection, doc, getDocs, limit, query, writeBatch } from 'firebase/firestore';
import { db } from './firebase.ts';
import { DEFAULT_LOCAL_SETTINGS, updateLocalSnapshot } from './localStore.ts';

const RECENT_WORKERS_KEY = 'congelatto_recent_workers';
const DAILY_WORKER_KEY = 'congelatto_daily_worker';
const QUICK_MODE_KEY = 'congelatto_quick_mode';
const CONITO_HIDDEN_KEY = 'congelatto_conito_hidden';

export interface WipeSummary {
  deletedCloudDocs: number;
  clearedLocal: boolean;
}

const OPERATIONAL_COLLECTIONS = [
  'sales',
  'expenses',
  'cash_sessions',
  'attendance',
  'stock_entries',
  'inventory_movements',
  'deletion_requests',
  'stock_alerts',
  'worker_sessions',
  'audit_logs',
] as const;

const MEDIA_REF_KEYS = [
  'receiptMediaId',
  'closingMediaId',
  'checkInMediaId',
  'checkOutMediaId',
  'imageMediaId',
] as const;

async function deleteAllInCollection(
  colName: string,
  options?: {
    collectMediaIds?: Set<string>;
    skipDocIds?: Set<string>;
  },
): Promise<number> {
  let totalDeleted = 0;
  // Loop in chunks of 200 to stay safely within Firestore batch limits (500)
  while (true) {
    const snap = await getDocs(query(collection(db, colName), limit(200)));
    if (snap.empty) break;

    const toDelete = snap.docs.filter((d) => !options?.skipDocIds?.has(d.id));
    if (toDelete.length === 0) break;

    const batch = writeBatch(db);
    for (const d of toDelete) {
      if (options?.collectMediaIds) {
        const data = d.data() as Record<string, unknown>;
        for (const key of MEDIA_REF_KEYS) {
          const val = data[key];
          if (typeof val === 'string' && val.length >= 4) {
            options.collectMediaIds.add(val);
          }
        }
      }
      batch.delete(d.ref);
    }
    await batch.commit();
    totalDeleted += toDelete.length;

    // If every doc in the full page was skipped (should not happen with small skipDocIds), exit
    if (snap.docs.length < 200) break;
  }
  return totalDeleted;
}

/**
 * Full reset back to zero: clears ALL operational and collaborator records
 * — including BOSS sales, expenses, cash sessions, attendance, stock entries,
 * inventory movements, deletion requests, DNI worker sessions, non-BOSS user
 * profiles, audit logs, linked media blobs, settings, and (optionally, default ON)
 * catalog (products, supplies, recipes) — in both Firestore (BOSS-only) and
 * browser localStorage.
 *
 * Keeps only the signed-in BOSS Auth account & admin doc so the BOSS can keep using the app.
 */
export async function wipeAllCollaboratorRecords(params: {
  isBoss: boolean;
  isLocalMode: boolean;
  actorUid: string;
  actorName: string;
  wipeCatalog?: boolean;
  wipeUsersAndSettings?: boolean;
}): Promise<WipeSummary> {
  const wipeCatalog = params.wipeCatalog ?? true;
  const wipeUsersAndSettings = params.wipeUsersAndSettings ?? true;
  let deletedCloudDocs = 0;

  if (!params.isLocalMode && params.isBoss) {
    const mediaIds = new Set<string>();
    for (const colName of OPERATIONAL_COLLECTIONS) {
      deletedCloudDocs += await deleteAllInCollection(colName, { collectMediaIds: mediaIds });
    }
    if (wipeCatalog) {
      deletedCloudDocs += await deleteAllInCollection('products', { collectMediaIds: mediaIds });
      deletedCloudDocs += await deleteAllInCollection('supplies', { collectMediaIds: mediaIds });
      deletedCloudDocs += await deleteAllInCollection('recipes', { collectMediaIds: mediaIds });
    }
    if (wipeUsersAndSettings) {
      deletedCloudDocs += await deleteAllInCollection('users', {
        skipDocIds: new Set([params.actorUid]),
      });
      deletedCloudDocs += await deleteAllInCollection('boss_invites');
      deletedCloudDocs += await deleteAllInCollection('settings');
    }

    // Delete referenced media docs in batches of 200 (safe without list permission)
    const mediaArr = Array.from(mediaIds);
    for (let i = 0; i < mediaArr.length; i += 200) {
      const slice = mediaArr.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const mediaId of slice) {
        batch.delete(doc(db, 'media', mediaId));
      }
      try {
        await batch.commit();
        deletedCloudDocs += slice.length;
      } catch {
        // Ignore already-missing media docs
      }
    }
  }

  // Wipe EVERY local operational record (no leftover audit entry)
  updateLocalSnapshot((draft) => {
    draft.sales = [];
    draft.expenses = [];
    draft.cashSessions = [];
    draft.attendance = [];
    draft.stockEntries = [];
    draft.movements = [];
    draft.deletionRequests = [];
    draft.stockAlerts = [];
    draft.auditLogs = [];
    if (wipeCatalog) {
      draft.products = [];
      draft.supplies = [];
      draft.recipes = [];
    }
    if (wipeUsersAndSettings) {
      draft.settings = { ...DEFAULT_LOCAL_SETTINGS };
    } else if (wipeCatalog) {
      draft.settings = { ...draft.settings, catalogSeeded: false };
    }
    return draft;
  });

  try {
    window.localStorage.removeItem(RECENT_WORKERS_KEY);
    window.localStorage.removeItem(DAILY_WORKER_KEY);
    window.localStorage.removeItem(CONITO_HIDDEN_KEY);
    if (params.isLocalMode) {
      window.localStorage.removeItem(QUICK_MODE_KEY);
    }
  } catch {
    // ignore storage errors
  }

  return { deletedCloudDocs, clearedLocal: true };
}
