import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { daysUntil, getLimaNowParts } from '../lib/format.ts';
import {
  DEFAULT_LOCAL_SETTINGS,
  readLocalSnapshot,
  subscribeLocalStore,
} from '../lib/localStore.ts';
import { useAuth } from './AuthContext.tsx';
import type {
  AlertItem,
  AttendanceRecord,
  AuditLog,
  BossInvite,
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
  UserProfile,
  WorkerSession,
} from '../types/index.ts';

interface DataContextValue {
  settings: ShopSettings | null;
  products: Product[];
  supplies: Supply[];
  recipes: Recipe[];
  sales: Sale[];
  stockEntries: StockEntry[];
  movements: InventoryMovement[];
  expenses: Expense[];
  cashSessions: CashSession[];
  attendance: AttendanceRecord[];
  team: UserProfile[];
  workerSessions: WorkerSession[];
  bossInvites: BossInvite[];
  deletionRequests: DeletionRequest[];
  pendingDeletionsCount: number;
  stockAlerts: StockAlert[];
  pendingStockAlertsCount: number;
  auditLogs: AuditLog[];
  alerts: AlertItem[];
  activeCashSession: CashSession | null;
  todayAttendance: AttendanceRecord | null;
  loadingData: boolean;
  isLocalMode: boolean;
  refreshLocalData: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

const DEFAULT_SETTINGS: ShopSettings = DEFAULT_LOCAL_SETTINGS;

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    authReady,
    user,
    profile,
    isBoss,
    isWorkerSession,
    isLocalMode,
    isCloudConnected,
    needsEmailVerification,
    activeActorId,
    activeActorName,
  } = useAuth();
  const uid = user?.uid ?? '';
  const profileActive = !!profile?.active;

  const [settings, setSettings] = useState<ShopSettings | null>(DEFAULT_SETTINGS);
  const [products, setProducts] = useState<Product[]>([]);
  const [supplies, setSupplies] = useState<Supply[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [stockEntries, setStockEntries] = useState<StockEntry[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [cashSessions, setCashSessions] = useState<CashSession[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [team, setTeam] = useState<UserProfile[]>([]);
  const [workerSessions, setWorkerSessions] = useState<WorkerSession[]>([]);
  const [bossInvites, setBossInvites] = useState<BossInvite[]>([]);
  const [deletionRequests, setDeletionRequests] = useState<DeletionRequest[]>([]);
  const [stockAlerts, setStockAlerts] = useState<StockAlert[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const loadFromLocal = useCallback(() => {
    const snap = readLocalSnapshot();
    setSettings(snap.settings);
    setProducts(snap.products);
    setSupplies(snap.supplies);
    setRecipes(snap.recipes);
    setSales(snap.sales);
    setStockEntries(snap.stockEntries);
    setMovements(snap.movements);
    setExpenses(snap.expenses);
    setCashSessions(snap.cashSessions);
    setAttendance(snap.attendance);
    setTeam([]);
    setWorkerSessions([]);
    setBossInvites([]);
    setDeletionRequests(snap.deletionRequests);
    setStockAlerts(snap.stockAlerts);
    setAuditLogs(snap.auditLogs);
    setLoadingData(false);
  }, []);

  useEffect(() => {
    if (!authReady) return;

    // Quick Shift Mode (Name-only local persistence)
    if (isLocalMode) {
      loadFromLocal();
      const unsubLocal = subscribeLocalStore(loadFromLocal);
      return unsubLocal;
    }

    if (!isCloudConnected || !uid || needsEmailVerification || (!isBoss && !profileActive && !isWorkerSession)) {
      setProducts([]);
      setSupplies([]);
      setRecipes([]);
      setSales([]);
      setStockEntries([]);
      setMovements([]);
      setExpenses([]);
      setCashSessions([]);
      setAttendance([]);
      setTeam([]);
      setWorkerSessions([]);
      setDeletionRequests([]);
      setStockAlerts([]);
      setAuditLogs([]);
      setLoadingData(false);
      return;
    }

    setLoadingData(true);
    const unsubs: (() => void)[] = [];

    // 1. Settings
    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'shop_config'),
        (snap) => {
          setSettings(snap.exists() ? (snap.data() as ShopSettings) : DEFAULT_SETTINGS);
        },
        (err) => {
          console.warn('Settings listener:', err.message);
        },
      ),
    );

    // 2. Products (live catalog & stock sync across phones)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'products'), limit(150)),
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) }));
          rows.sort((a, b) => a.category.localeCompare(b.category) || a.price - b.price);
          setProducts(rows);
          setLoadingData(false);
        },
        (err) => {
          setLoadingData(false);
          handleFirestoreError(err, OperationType.LIST, 'products');
        },
      ),
    );

    // 3. Supplies
    unsubs.push(
      onSnapshot(
        query(collection(db, 'supplies'), limit(150)),
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supply, 'id'>) }));
          rows.sort((a, b) => a.name.localeCompare(b.name));
          setSupplies(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'supplies'),
      ),
    );

    // 4. Recipes
    unsubs.push(
      onSnapshot(
        query(collection(db, 'recipes'), limit(100)),
        (snap) => {
          setRecipes(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Recipe, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'recipes'),
      ),
    );

    // 5. Sales (BOSS sees all bounded, Collaborator sees strictly own; sorted client-side to avoid missing composite index errors)
    const salesQuery = isBoss
      ? query(collection(db, 'sales'), limit(250))
      : query(collection(db, 'sales'), where('cashierUid', '==', uid), limit(100));
    unsubs.push(
      onSnapshot(
        salesQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Sale, 'id'>) }));
          rows.sort((a, b) => `${b.dateKey} ${b.timeStr}`.localeCompare(`${a.dateKey} ${a.timeStr}`));
          setSales(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'sales'),
      ),
    );

    // 6. Stock entries
    const entriesQuery = isBoss
      ? query(collection(db, 'stock_entries'), limit(150))
      : query(collection(db, 'stock_entries'), where('receivedByUid', '==', uid), limit(60));
    unsubs.push(
      onSnapshot(
        entriesQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockEntry, 'id'>) }));
          rows.sort((a, b) => `${b.dateKey} ${b.timeStr}`.localeCompare(`${a.dateKey} ${a.timeStr}`));
          setStockEntries(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'stock_entries'),
      ),
    );

    // 7. Inventory movements
    const movQuery = isBoss
      ? query(collection(db, 'inventory_movements'), limit(200))
      : query(collection(db, 'inventory_movements'), where('userUid', '==', uid), limit(60));
    unsubs.push(
      onSnapshot(
        movQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryMovement, 'id'>) }));
          rows.sort((a, b) => `${b.dateKey} ${b.timeStr}`.localeCompare(`${a.dateKey} ${a.timeStr}`));
          setMovements(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'inventory_movements'),
      ),
    );

    // 8. Expenses
    const expQuery = isBoss
      ? query(collection(db, 'expenses'), limit(200))
      : query(collection(db, 'expenses'), where('responsibleUid', '==', uid), limit(80));
    unsubs.push(
      onSnapshot(
        expQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Expense, 'id'>) }));
          rows.sort((a, b) => `${b.dateKey} ${b.timeStr}`.localeCompare(`${a.dateKey} ${a.timeStr}`));
          setExpenses(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'expenses'),
      ),
    );

    // 9. Cash sessions handled in dedicated effect below to react to cashMode without resetting other listeners

    // 10. Attendance
    const attQuery = isBoss
      ? query(collection(db, 'attendance'), limit(150))
      : query(collection(db, 'attendance'), where('userUid', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        attQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceRecord, 'id'>) }));
          rows.sort((a, b) => `${b.dateKey} ${b.checkInTime || ''}`.localeCompare(`${a.dateKey} ${a.checkInTime || ''}`));
          setAttendance(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'attendance'),
      ),
    );

    // 11. Deletion requests (BOSS sees all; collaborator/worker sees strictly own)
    const delReqQuery = isBoss
      ? query(collection(db, 'deletion_requests'), limit(150))
      : query(collection(db, 'deletion_requests'), where('requestedByUid', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        delReqQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<DeletionRequest, 'id'>),
          }));
          rows.sort((a, b) => `${b.dateKey} ${b.timeStr}`.localeCompare(`${a.dateKey} ${a.timeStr}`));
          setDeletionRequests(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'deletion_requests'),
      ),
    );

    // 11b. Low-stock alerts reported by collaborators (BOSS sees all; collaborator sees own)
    const stockAlertQuery = isBoss
      ? query(collection(db, 'stock_alerts'), limit(150))
      : query(collection(db, 'stock_alerts'), where('reportedByUid', '==', uid), limit(60));
    unsubs.push(
      onSnapshot(
        stockAlertQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StockAlert, 'id'>),
          }));
          rows.sort((a, b) => `${b.dateKey} ${b.timeStr}`.localeCompare(`${a.dateKey} ${a.timeStr}`));
          setStockAlerts(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'stock_alerts'),
      ),
    );

    // 12. BOSS-only collections (team, worker_sessions & audit logs)
    if (isBoss) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(100)),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) }));
            rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
            setTeam(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'users'),
        ),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'worker_sessions'), limit(100)),
          (snap) => {
            const rows = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<WorkerSession, 'id'>),
            }));
            rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
            setWorkerSessions(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'worker_sessions'),
        ),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'boss_invites'), limit(100)),
          (snap) => {
            const rows = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<BossInvite, 'id'>),
            }));
            rows.sort((a, b) => a.email.localeCompare(b.email));
            setBossInvites(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'boss_invites'),
        ),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'audit_logs'), limit(200)),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
            rows.sort((a, b) => `${b.dateKey} ${b.timeStr}`.localeCompare(`${a.dateKey} ${a.timeStr}`));
            setAuditLogs(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'audit_logs'),
        ),
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, uid, isBoss, isWorkerSession, isLocalMode, isCloudConnected, loadFromLocal, profileActive, needsEmailVerification]);

  // Dedicated cash_sessions listener supporting shared mode for collaborators
  const cashMode = settings?.cashMode ?? 'individual';
  useEffect(() => {
    if (!authReady || isLocalMode) return;
    if (!isCloudConnected || !uid || needsEmailVerification || (!isBoss && !profileActive && !isWorkerSession)) {
      return;
    }
    const cashQuery = isBoss
      ? query(collection(db, 'cash_sessions'), limit(120))
      : cashMode === 'shared'
        ? query(collection(db, 'cash_sessions'), where('mode', '==', 'shared'), limit(40))
        : query(collection(db, 'cash_sessions'), where('collaboratorUid', '==', uid), limit(40));
    return onSnapshot(
      cashQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CashSession, 'id'>) }));
        rows.sort((a, b) => `${b.dateKey} ${b.openedAtStr}`.localeCompare(`${a.dateKey} ${a.openedAtStr}`));
        setCashSessions(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'cash_sessions'),
    );
  }, [authReady, uid, isBoss, isWorkerSession, isLocalMode, isCloudConnected, profileActive, needsEmailVerification, cashMode]);

  // Real-time calculated stock & expiry alerts
  const alerts = useMemo<AlertItem[]>(() => {
    const list: AlertItem[] = [];
    for (const p of products) {
      if (!p.active) continue;
      if (p.trackStock) {
        if (p.stock <= 0) {
          list.push({
            id: `p_out_${p.id}`,
            targetType: 'product',
            targetId: p.id,
            name: p.name,
            category: p.category,
            currentStock: p.stock,
            minStock: p.minStock,
            unit: p.unit,
            severity: 'rojo',
            kind: 'agotado',
            detail: 'Producto agotado. Registrar nuevo ingreso.',
            expiryDate: p.expiryDate,
          });
        } else if (p.stock <= p.minStock) {
          list.push({
            id: `p_low_${p.id}`,
            targetType: 'product',
            targetId: p.id,
            name: p.name,
            category: p.category,
            currentStock: p.stock,
            minStock: p.minStock,
            unit: p.unit,
            severity: 'rojo',
            kind: 'bajo',
            detail: `Stock bajo (${p.stock} de mínimo ${p.minStock} ${p.unit}).`,
            expiryDate: p.expiryDate,
          });
        } else if (p.stock <= Math.ceil(p.minStock * 1.35)) {
          list.push({
            id: `p_near_${p.id}`,
            targetType: 'product',
            targetId: p.id,
            name: p.name,
            category: p.category,
            currentStock: p.stock,
            minStock: p.minStock,
            unit: p.unit,
            severity: 'amarillo',
            kind: 'proximo_minimo',
            detail: `Próximo al mínimo (${p.stock} / mín. ${p.minStock} ${p.unit}).`,
            expiryDate: p.expiryDate,
          });
        }
      }
      const days = daysUntil(p.expiryDate);
      if (days !== null) {
        if (days < 0) {
          list.push({
            id: `p_exp_${p.id}`,
            targetType: 'product',
            targetId: p.id,
            name: p.name,
            category: p.category,
            currentStock: p.stock,
            minStock: p.minStock,
            unit: p.unit,
            severity: 'rojo',
            kind: 'vencido',
            detail: `Vencido hace ${Math.abs(days)} día(s) (${p.expiryDate}).`,
            expiryDate: p.expiryDate,
          });
        } else if (days <= 7) {
          list.push({
            id: `p_soon_${p.id}`,
            targetType: 'product',
            targetId: p.id,
            name: p.name,
            category: p.category,
            currentStock: p.stock,
            minStock: p.minStock,
            unit: p.unit,
            severity: 'amarillo',
            kind: 'por_vencer',
            detail: days === 0 ? 'Vence hoy.' : `Vence en ${days} día(s) (${p.expiryDate}).`,
            expiryDate: p.expiryDate,
          });
        }
      }
    }

    for (const s of supplies) {
      if (!s.active) continue;
      if (s.stock <= 0) {
        list.push({
          id: `s_out_${s.id}`,
          targetType: 'supply',
          targetId: s.id,
          name: s.name,
          category: s.category,
          currentStock: s.stock,
          minStock: s.minStock,
          unit: s.unit,
          severity: 'rojo',
          kind: 'agotado',
          detail: 'Insumo agotado.',
          expiryDate: s.expiryDate,
        });
      } else if (s.stock <= s.minStock) {
        list.push({
          id: `s_low_${s.id}`,
          targetType: 'supply',
          targetId: s.id,
          name: s.name,
          category: s.category,
          currentStock: s.stock,
          minStock: s.minStock,
          unit: s.unit,
          severity: 'rojo',
          kind: 'bajo',
          detail: `Stock bajo (${s.stock} de mínimo ${s.minStock} ${s.unit}).`,
          expiryDate: s.expiryDate,
        });
      } else if (s.stock <= Math.ceil(s.minStock * 1.35)) {
        list.push({
          id: `s_near_${s.id}`,
          targetType: 'supply',
          targetId: s.id,
          name: s.name,
          category: s.category,
          currentStock: s.stock,
          minStock: s.minStock,
          unit: s.unit,
          severity: 'amarillo',
          kind: 'proximo_minimo',
          detail: `Próximo al mínimo (${s.stock} / mín. ${s.minStock} ${s.unit}).`,
          expiryDate: s.expiryDate,
        });
      }
      const days = daysUntil(s.expiryDate);
      if (days !== null) {
        if (days < 0) {
          list.push({
            id: `s_exp_${s.id}`,
            targetType: 'supply',
            targetId: s.id,
            name: s.name,
            category: s.category,
            currentStock: s.stock,
            minStock: s.minStock,
            unit: s.unit,
            severity: 'rojo',
            kind: 'vencido',
            detail: `Insumo vencido hace ${Math.abs(days)} día(s) (${s.expiryDate}).`,
            expiryDate: s.expiryDate,
          });
        } else if (days <= 7) {
          list.push({
            id: `s_soon_${s.id}`,
            targetType: 'supply',
            targetId: s.id,
            name: s.name,
            category: s.category,
            currentStock: s.stock,
            minStock: s.minStock,
            unit: s.unit,
            severity: 'amarillo',
            kind: 'por_vencer',
            detail: days === 0 ? 'Vence hoy.' : `Vence en ${days} día(s) (${s.expiryDate}).`,
            expiryDate: s.expiryDate,
          });
        }
      }
    }

    list.sort((a, b) => (a.severity === b.severity ? a.name.localeCompare(b.name) : a.severity === 'rojo' ? -1 : 1));
    return list;
  }, [products, supplies]);

  const activeCashSession = useMemo(() => {
    const mine = cashSessions.find(
      (c) =>
        c.status === 'abierta' &&
        (c.collaboratorUid === activeActorId || c.collaboratorName.toLowerCase() === activeActorName.toLowerCase()),
    );
    if (mine) return mine;
    if (settings?.cashMode === 'shared' || isLocalMode) {
      return cashSessions.find((c) => c.status === 'abierta') ?? null;
    }
    return null;
  }, [cashSessions, activeActorId, activeActorName, settings?.cashMode, isLocalMode]);

  const todayAttendance = useMemo(() => {
    const today = getLimaNowParts().dateKey;
    const norm = activeActorName.trim().toLowerCase();
    return (
      attendance.find(
        (a) =>
          a.dateKey === today &&
          (a.userName.trim().toLowerCase() === norm || (!isLocalMode && a.userUid === uid && a.userName.trim().toLowerCase() === norm)),
      ) ?? null
    );
  }, [attendance, activeActorName, isLocalMode, uid]);

  const pendingDeletionsCount = useMemo(
    () => deletionRequests.filter((r) => r.status === 'pendiente').length,
    [deletionRequests],
  );

  const pendingStockAlertsCount = useMemo(
    () => stockAlerts.filter((a) => a.status === 'pendiente').length,
    [stockAlerts],
  );

  return (
    <DataContext.Provider
      value={{
        settings,
        products,
        supplies,
        recipes,
        sales,
        stockEntries,
        movements,
        expenses,
        cashSessions,
        attendance,
        team,
        workerSessions,
        bossInvites,
        deletionRequests,
        pendingDeletionsCount,
        stockAlerts,
        pendingStockAlertsCount,
        auditLogs,
        alerts,
        activeCashSession,
        todayAttendance,
        loadingData,
        isLocalMode,
        refreshLocalData: loadFromLocal,
      }}
    >
      {children}
    </DataContext.Provider>
  );
};

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData debe usarse dentro de DataProvider.');
  return ctx;
}
