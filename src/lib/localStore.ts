import { INITIAL_PRODUCTS, INITIAL_SUPPLIES } from './seedData.ts';
import { getLimaNowParts } from './format.ts';
import type {
  AttendanceRecord,
  AuditLog,
  CashSession,
  DeletionRequest,
  Expense,
  InventoryMovement,
  Product,
  Recipe,
  Sale,
  ShopSettings,
  StockAlert,
  StockEntry,
  Supply,
} from '../types/index.ts';

export interface LocalSnapshot {
  settings: ShopSettings;
  products: Product[];
  supplies: Supply[];
  recipes: Recipe[];
  sales: Sale[];
  stockEntries: StockEntry[];
  movements: InventoryMovement[];
  expenses: Expense[];
  cashSessions: CashSession[];
  attendance: AttendanceRecord[];
  auditLogs: AuditLog[];
  deletionRequests: DeletionRequest[];
  stockAlerts: StockAlert[];
}

const STORAGE_KEY = 'congelatto_local_db_v1';
const listeners = new Set<() => void>();

export const DEFAULT_LOCAL_SETTINGS: ShopSettings = {
  shopName: 'CONGELATTO',
  cashMode: 'shared',
  defaultShiftStart: '09:00',
  defaultShiftEnd: '21:00',
  lateGraceMinutes: 5,
  yapeNumber: '',
  address: '',
  phone: '',
  catalogSeeded: false,
  updatedByUid: 'local',
};

function createEmptySnapshot(): LocalSnapshot {
  return {
    settings: { ...DEFAULT_LOCAL_SETTINGS },
    products: [],
    supplies: [],
    recipes: [],
    sales: [],
    stockEntries: [],
    movements: [],
    expenses: [],
    cashSessions: [],
    attendance: [],
    auditLogs: [],
    deletionRequests: [],
    stockAlerts: [],
  };
}

export function readLocalSnapshot(): LocalSnapshot {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptySnapshot();
    const parsed = JSON.parse(raw) as Partial<LocalSnapshot>;
    return {
      settings: { ...DEFAULT_LOCAL_SETTINGS, ...(parsed.settings ?? {}) },
      products: Array.isArray(parsed.products) ? parsed.products : [],
      supplies: Array.isArray(parsed.supplies) ? parsed.supplies : [],
      recipes: Array.isArray(parsed.recipes) ? parsed.recipes : [],
      sales: Array.isArray(parsed.sales) ? parsed.sales : [],
      stockEntries: Array.isArray(parsed.stockEntries) ? parsed.stockEntries : [],
      movements: Array.isArray(parsed.movements) ? parsed.movements : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      cashSessions: Array.isArray(parsed.cashSessions) ? parsed.cashSessions : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      deletionRequests: Array.isArray(parsed.deletionRequests) ? parsed.deletionRequests : [],
      stockAlerts: Array.isArray(parsed.stockAlerts) ? parsed.stockAlerts : [],
    };
  } catch {
    return createEmptySnapshot();
  }
}

function writeLocalSnapshot(next: LocalSnapshot): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('No se pudo guardar en almacenamiento local (cuota excedida).', err);
    throw new Error(
      'El almacenamiento de este navegador está lleno. Conecta tu cuenta de Google para guardar en la nube o usa fotos más pequeñas.',
    );
  }
  listeners.forEach((fn) => fn());
}

export function updateLocalSnapshot(updater: (draft: LocalSnapshot) => LocalSnapshot): LocalSnapshot {
  const current = readLocalSnapshot();
  const next = updater({
    ...current,
    settings: { ...current.settings },
    products: [...current.products],
    supplies: [...current.supplies],
    recipes: [...current.recipes],
    sales: [...current.sales],
    stockEntries: [...current.stockEntries],
    movements: [...current.movements],
    expenses: [...current.expenses],
    cashSessions: [...current.cashSessions],
    attendance: [...current.attendance],
    auditLogs: [...current.auditLogs],
    deletionRequests: [...current.deletionRequests],
    stockAlerts: [...current.stockAlerts],
  });
  writeLocalSnapshot(next);
  return next;
}

export function subscribeLocalStore(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export function appendLocalAudit(
  draft: LocalSnapshot,
  entry: Omit<AuditLog, 'id' | 'code' | 'dateKey' | 'timeStr'>,
): void {
  const { dateKey, timeStr } = getLimaNowParts();
  const code = `AUD-${dateKey.replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const log: AuditLog = {
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    code,
    dateKey,
    timeStr,
    ...entry,
  };
  draft.auditLogs = [log, ...draft.auditLogs].slice(0, 200);
}

/**
 * Loads the official CONGELATTO menu and base supplies into local Quick Shift storage.
 * Does NOT insert fake sales or fake expenses.
 */
export function seedOfficialCatalogLocal(actorUid: string, actorName: string): void {
  const { dateKey } = getLimaNowParts();
  updateLocalSnapshot((draft) => {
    const existingProdIds = new Set(draft.products.map((p) => p.id));
    for (const p of INITIAL_PRODUCTS) {
      if (existingProdIds.has(p.id)) continue;
      draft.products.push({
        id: p.id,
        name: p.name,
        category: p.category,
        presentation: p.presentation,
        price: p.price,
        internalCode: p.internalCode,
        trackStock: p.trackStock,
        stock: p.stock,
        minStock: p.minStock,
        unit: p.unit,
        entryDate: dateKey,
        active: true,
        createdByUid: actorUid,
      });
    }
    draft.products.sort((a, b) => a.category.localeCompare(b.category) || a.price - b.price);

    const existingSupIds = new Set(draft.supplies.map((s) => s.id));
    for (const s of INITIAL_SUPPLIES) {
      if (existingSupIds.has(s.id)) continue;
      draft.supplies.push({
        id: s.id,
        name: s.name,
        category: s.category,
        stock: s.stock,
        unit: s.unit,
        minStock: s.minStock,
        purchaseCost: s.purchaseCost,
        supplier: s.supplier,
        entryDate: dateKey,
        responsibleUid: actorUid,
        responsibleName: actorName,
        active: true,
      });
    }
    draft.supplies.sort((a, b) => a.name.localeCompare(b.name));

    draft.settings = {
      ...draft.settings,
      catalogSeeded: true,
      updatedByUid: actorUid,
    };

    appendLocalAudit(draft, {
      operationType: 'inicializar_catalogo',
      module: 'configuracion',
      entityId: 'shop_config',
      summary: `Catálogo oficial CONGELATTO cargado (${INITIAL_PRODUCTS.length} productos, ${INITIAL_SUPPLIES.length} insumos).`,
      userUid: actorUid,
      userName: actorName,
    });
    return draft;
  });
}

export function clearLocalDemoCatalogOnlyIfNeeded(): void {
  // No-op safeguard: never wipe user data automatically
}
