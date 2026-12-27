import { collection, doc, getDocs, limit, query, writeBatch } from 'firebase/firestore';
import { db } from './firebase.ts';
import { appendLocalAudit, updateLocalSnapshot } from './localStore.ts';

const RECENT_WORKERS_KEY = 'congelatto_recent_workers';
const DAILY_WORKER_KEY = 'congelatto_daily_worker';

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
  'worker_sessions',
  'audit_logs',
] as const;

async function deleteAllInCollection(
  colName: string,
  collectMediaIds?: Set<string>,
): Promise<number> {
  let totalDeleted = 0;
  // Loop in chunks of 200 to stay safely within Firestore batch limits (500)
  while (true) {
    const snap = await getDocs(query(collection(db, colName), limit(200)));
    if (snap.empty) break;

    const batch = writeBatch(db);
    for (const d of snap.docs) {
      if (collectMediaIds) {
        const data = d.data() as Record<string, unknown>;
        for (const key of ['receiptMediaId', 'closingMediaId', 'checkInMediaId', 'checkOutMediaId']) {
          const val = data[key];
          if (typeof val === 'string' && val.length >= 4) {
            collectMediaIds.add(val);
          }
        }
      }
      batch.delete(d.ref);
    }
    await batch.commit();
    totalDeleted += snap.docs.length;
    if (snap.docs.length < 200) break;
  }
  return totalDeleted;
}

/**
 * Clears all operational & collaborator records (sales, expenses, cash sessions,
 * attendance, stock entries, inventory movements, deletion requests, worker
 * DNI sessions, audit logs, and linked media blobs) from Firestore (BOSS-only)
 * and localStorage. Preserves the BOSS account, shop settings, and product catalog
 * unless wipeCatalog is true.
 */
export async function wipeAllCollaboratorRecords(params: {
  isBoss: boolean;
  isLocalMode: boolean;
  actorUid: string;
  actorName: string;
  wipeCatalog?: boolean;
}): Promise<WipeSummary> {
  let deletedCloudDocs = 0;

  if (!params.isLocalMode && params.isBoss) {
    const mediaIds = new Set<string>();
    for (const colName of OPERATIONAL_COLLECTIONS) {
      deletedCloudDocs += await deleteAllInCollection(colName, mediaIds);
    }
    if (params.wipeCatalog) {
      deletedCloudDocs += await deleteAllInCollection('products');
      deletedCloudDocs += await deleteAllInCollection('supplies');
      deletedCloudDocs += await deleteAllInCollection('recipes');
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

  // Always clear local quick-shift operational records and recent collaborator list
  updateLocalSnapshot((draft) => {
    draft.sales = [];
    draft.expenses = [];
    draft.cashSessions = [];
    draft.attendance = [];
    draft.stockEntries = [];
    draft.movements = [];
    draft.deletionRequests = [];
    draft.auditLogs = [];
    if (params.wipeCatalog) {
      draft.products = [];
      draft.supplies = [];
      draft.recipes = [];
      draft.settings = { ...draft.settings, catalogSeeded: false };
    }
    if (params.isLocalMode) {
      appendLocalAudit(draft, {
        operationType: 'reinicio_registros',
        module: 'configuracion',
        entityId: 'reset',
        summary: 'Se vaciaron todos los registros de colaboradores y movimientos.',
        userUid: params.actorUid,
        userName: params.actorName,
      });
    }
    return draft;
  });

  try {
    window.localStorage.removeItem(RECENT_WORKERS_KEY);
    if (params.isLocalMode) {
      window.localStorage.removeItem(DAILY_WORKER_KEY);
    }
  } catch {
    // ignore storage errors
  }

  return { deletedCloudDocs, clearedLocal: true };
}
