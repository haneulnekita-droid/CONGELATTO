import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, uploadEvidencePhoto } from './firebase.ts';
import { readLocalSnapshot, updateLocalSnapshot } from './localStore.ts';

export interface LocalSyncSummary {
  products: number;
  supplies: number;
  recipes: number;
  sales: number;
  expenses: number;
  cashSessions: number;
  attendance: number;
  stockEntries: number;
  movements: number;
  auditLogs: number;
  photos: number;
  transactionalTotal: number;
  totalRecords: number;
}

export interface SyncProgress {
  label: string;
  done: number;
  total: number;
}

export interface SyncResult {
  syncedCount: number;
  skippedCount: number;
  photosUploaded: number;
  errors: string[];
}

function isDataImageUrl(url?: string): url is string {
  return typeof url === 'string' && url.startsWith('data:image/');
}

function isHttpUrl(url?: string): url is string {
  return typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'));
}

function safeFirestoreId(raw: string, prefix: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 110);
  if (cleaned.length >= 1) return cleaned;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function clampStr(val: unknown, max: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  return val.slice(0, max);
}

function countLocalPhotos(): number {
  const snap = readLocalSnapshot();
  let count = 0;
  for (const p of snap.products) if (isDataImageUrl(p.imageUrl)) count++;
  for (const s of snap.sales) if (isDataImageUrl(s.receiptUrl)) count++;
  for (const e of snap.expenses) if (isDataImageUrl(e.receiptUrl)) count++;
  for (const c of snap.cashSessions) if (isDataImageUrl(c.closingPhotoUrl)) count++;
  for (const en of snap.stockEntries) if (isDataImageUrl(en.receiptUrl)) count++;
  for (const a of snap.attendance) {
    if (isDataImageUrl(a.checkInPhotoUrl)) count++;
    if (isDataImageUrl(a.checkOutPhotoUrl)) count++;
  }
  return count;
}

export function getLocalSyncSummary(): LocalSyncSummary {
  const snap = readLocalSnapshot();
  const photos = countLocalPhotos();
  const transactionalTotal =
    snap.sales.length +
    snap.expenses.length +
    snap.cashSessions.length +
    snap.attendance.length +
    snap.stockEntries.length +
    snap.movements.length +
    snap.auditLogs.length;

  return {
    products: snap.products.length,
    supplies: snap.supplies.length,
    recipes: snap.recipes.length,
    sales: snap.sales.length,
    expenses: snap.expenses.length,
    cashSessions: snap.cashSessions.length,
    attendance: snap.attendance.length,
    stockEntries: snap.stockEntries.length,
    movements: snap.movements.length,
    auditLogs: snap.auditLogs.length,
    photos,
    transactionalTotal,
    totalRecords: transactionalTotal + snap.products.length + snap.supplies.length + snap.recipes.length,
  };
}

async function resolvePhotoForCloud(
  rawUrl: string | undefined,
  existingMediaId: string | undefined,
  purpose: 'yape' | 'receipt' | 'attendance' | 'cash' | 'product',
): Promise<{ url?: string; mediaId?: string; uploaded: boolean }> {
  if (isDataImageUrl(rawUrl)) {
    const up = await uploadEvidencePhoto(rawUrl, purpose);
    return {
      url: up.url ? clampStr(up.url, 800) : undefined,
      mediaId: up.mediaId ? clampStr(up.mediaId, 128) : undefined,
      uploaded: true,
    };
  }
  if (isHttpUrl(rawUrl)) {
    return {
      url: clampStr(rawUrl, 800),
      mediaId: existingMediaId ? clampStr(existingMediaId, 128) : undefined,
      uploaded: false,
    };
  }
  if (existingMediaId) {
    return {
      url: undefined,
      mediaId: clampStr(existingMediaId, 128),
      uploaded: false,
    };
  }
  return { url: undefined, mediaId: undefined, uploaded: false };
}

export async function syncLocalToCloud(params: {
  userUid: string;
  userEmail?: string;
  isBoss: boolean;
  canEntries: boolean;
  canExpenses: boolean;
  onProgress?: (p: SyncProgress) => void;
}): Promise<SyncResult> {
  const { userUid, userEmail, isBoss, canEntries, canExpenses, onProgress } = params;
  const snap = readLocalSnapshot();
  const errors: string[] = [];
  let syncedCount = 0;
  let skippedCount = 0;
  let photosUploaded = 0;

  const totalSteps =
    (isBoss ? snap.products.length + snap.supplies.length + snap.recipes.length : 0) +
    snap.cashSessions.length +
    snap.sales.length +
    snap.expenses.length +
    (canEntries ? snap.stockEntries.length : 0) +
    snap.movements.length +
    snap.attendance.length +
    (isBoss ? snap.auditLogs.length : 0);

  let doneSteps = 0;
  const tick = (label: string) => {
    doneSteps++;
    onProgress?.({ label, done: doneSteps, total: Math.max(1, totalSteps) });
  };

  const syncedIds = {
    products: new Set<string>(),
    supplies: new Set<string>(),
    recipes: new Set<string>(),
    cashSessions: new Set<string>(),
    sales: new Set<string>(),
    expenses: new Set<string>(),
    stockEntries: new Set<string>(),
    movements: new Set<string>(),
    attendance: new Set<string>(),
    auditLogs: new Set<string>(),
  };

  const cashIdMap = new Map<string, string>();
  const entryIdMap = new Map<string, string>();
  const prodIdMap = new Map<string, string>();
  const supIdMap = new Map<string, string>();

  // Pre-build ID maps for cross-references
  for (const p of snap.products) prodIdMap.set(p.id, safeFirestoreId(p.id, 'prod'));
  for (const s of snap.supplies) supIdMap.set(s.id, safeFirestoreId(s.id, 'sup'));
  for (const c of snap.cashSessions) cashIdMap.set(c.id, safeFirestoreId(c.id, 'caja'));
  for (const en of snap.stockEntries) entryIdMap.set(en.id, safeFirestoreId(en.id, 'ing'));

  // 1. Products (BOSS only create)
  if (isBoss) {
    for (const p of snap.products) {
      tick(`Sincronizando producto: ${p.name}`);
      const docId = prodIdMap.get(p.id)!;
      try {
        const ref = doc(db, 'products', docId);
        const exists = await getDoc(ref);
        if (exists.exists()) {
          skippedCount++;
          syncedIds.products.add(p.id);
          continue;
        }
        const photo = await resolvePhotoForCloud(p.imageUrl, p.imageMediaId, 'product');
        if (photo.uploaded) photosUploaded++;
        await setDoc(
          ref,
          stripUndefined({
            name: clampStr(p.name, 120) || 'Producto',
            category: p.category,
            presentation: clampStr(p.presentation, 80),
            price: Math.max(0, Math.min(10000, Number(p.price) || 0)),
            internalCode: clampStr(p.internalCode, 40),
            imageUrl: photo.url ? clampStr(photo.url, 600) : undefined,
            imageMediaId: photo.mediaId,
            trackStock: Boolean(p.trackStock),
            stock: Math.max(0, Math.min(1000000, Number(p.stock) || 0)),
            minStock: Math.max(0, Math.min(100000, Number(p.minStock) || 0)),
            unit: clampStr(p.unit, 30) || 'unidad',
            entryDate: clampStr(p.entryDate, 20),
            expiryDate: clampStr(p.expiryDate, 20),
            active: Boolean(p.active),
            createdByUid: userUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
        syncedCount++;
        syncedIds.products.add(p.id);
      } catch (err) {
        errors.push(`Producto ${p.name}: ${err instanceof Error ? err.message : 'Error al subir'}`);
      }
    }

    // 2. Supplies (BOSS only create)
    for (const s of snap.supplies) {
      tick(`Sincronizando insumo: ${s.name}`);
      const docId = supIdMap.get(s.id)!;
      try {
        const ref = doc(db, 'supplies', docId);
        const exists = await getDoc(ref);
        if (exists.exists()) {
          skippedCount++;
          syncedIds.supplies.add(s.id);
          continue;
        }
        await setDoc(
          ref,
          stripUndefined({
            name: clampStr(s.name, 120) || 'Insumo',
            category: clampStr(s.category, 60) || 'Otros',
            stock: Math.max(0, Math.min(10000000, Number(s.stock) || 0)),
            unit: s.unit,
            minStock: Math.max(0, Math.min(1000000, Number(s.minStock) || 0)),
            purchaseCost: Math.max(0, Math.min(100000, Number(s.purchaseCost) || 0)),
            supplier: clampStr(s.supplier, 120),
            entryDate: clampStr(s.entryDate, 20),
            expiryDate: clampStr(s.expiryDate, 20),
            responsibleUid: userUid,
            responsibleName: clampStr(s.responsibleName, 100) || 'Equipo',
            active: Boolean(s.active),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
        syncedCount++;
        syncedIds.supplies.add(s.id);
      } catch (err) {
        errors.push(`Insumo ${s.name}: ${err instanceof Error ? err.message : 'Error al subir'}`);
      }
    }

    // 3. Recipes (BOSS only create)
    for (const r of snap.recipes) {
      tick(`Sincronizando receta: ${r.productName}`);
      const docId = safeFirestoreId(r.id, 'rec');
      const mappedProductId = prodIdMap.get(r.productId) || safeFirestoreId(r.productId, 'prod');
      try {
        const ref = doc(db, 'recipes', docId);
        const exists = await getDoc(ref);
        if (exists.exists()) {
          skippedCount++;
          syncedIds.recipes.add(r.id);
          continue;
        }
        await setDoc(ref, {
          productId: mappedProductId,
          productName: clampStr(r.productName, 120) || 'Producto',
          ingredients: Array.isArray(r.ingredients) ? r.ingredients.slice(0, 25) : [],
          active: Boolean(r.active),
          updatedByUid: userUid,
          updatedAt: serverTimestamp(),
        });
        syncedCount++;
        syncedIds.recipes.add(r.id);
      } catch (err) {
        errors.push(`Receta ${r.productName}: ${err instanceof Error ? err.message : 'Error al subir'}`);
      }
    }
  }

  // 4. Cash Sessions (must create as 'abierta', then updateDoc if closed/reviewed; never include closedByName!)
  for (const c of snap.cashSessions) {
    tick(`Sincronizando caja ${c.code} (${c.collaboratorName})`);
    const docId = cashIdMap.get(c.id)!;
    try {
      const ref = doc(db, 'cash_sessions', docId);
      const exists = await getDoc(ref);
      if (exists.exists()) {
        skippedCount++;
        syncedIds.cashSessions.add(c.id);
        continue;
      }

      const photo = await resolvePhotoForCloud(c.closingPhotoUrl, c.closingMediaId, 'cash');
      if (photo.uploaded) photosUploaded++;

      const basePayload = stripUndefined({
        code: clampStr(c.code, 40) || `CAJA-${c.dateKey.replaceAll('-', '')}`,
        mode: c.mode === 'individual' ? 'individual' : 'shared',
        dateKey: c.dateKey.slice(0, 10),
        collaboratorUid: userUid,
        collaboratorName: clampStr(c.collaboratorName, 100) || 'Colaborador',
        openedByUid: userUid,
        openedByName: clampStr(c.openedByName, 100) || clampStr(c.collaboratorName, 100) || 'Colaborador',
        openedAtStr: clampStr(c.openedAtStr, 12) || '09:00',
        openingAmount: Math.max(0, Number(c.openingAmount) || 0),
        cashSales: Math.max(0, Number(c.cashSales) || 0),
        yapeSales: Math.max(0, Number(c.yapeSales) || 0),
        salesCount: Math.max(0, Number(c.salesCount) || 0),
        cashExpenses: Math.max(0, Number(c.cashExpenses) || 0),
        yapeExpenses: Math.max(0, Number(c.yapeExpenses) || 0),
        withdrawals: Math.max(0, Number(c.withdrawals) || 0),
        cashHandovers: Math.max(0, Number(c.cashHandovers) || 0),
        expectedCash: Number(c.expectedCash) || 0,
        status: 'abierta',
        adjustments: Array.isArray(c.adjustments) && c.adjustments.length > 0 ? c.adjustments.slice(0, 20) : undefined,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(ref, basePayload);

      const needsCloseUpdate = c.status !== 'abierta' || Boolean(photo.url || photo.mediaId) || c.countedCash !== undefined;
      if (needsCloseUpdate) {
        const nextStatus =
          isBoss
            ? c.status
            : c.status === 'abierta'
              ? 'abierta'
              : 'pendiente';
        const patch: Record<string, unknown> = stripUndefined({
          closedAtStr: clampStr(c.closedAtStr, 12),
          countedCash: typeof c.countedCash === 'number' ? c.countedCash : undefined,
          difference: typeof c.difference === 'number' ? c.difference : undefined,
          differenceExplanation: clampStr(c.differenceExplanation, 500),
          closingPhotoUrl: photo.url,
          closingMediaId: photo.mediaId,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        if (isBoss && c.reviewNote) patch.reviewNote = clampStr(c.reviewNote, 400);
        if (isBoss && c.reviewedByName) {
          patch.reviewedByUid = userUid;
          patch.reviewedByName = clampStr(c.reviewedByName, 100);
          patch.reviewedAtStr = clampStr(c.reviewedAtStr, 40);
        }
        await updateDoc(ref, patch);
      }

      syncedCount++;
      syncedIds.cashSessions.add(c.id);
    } catch (err) {
      errors.push(`Caja ${c.code}: ${err instanceof Error ? err.message : 'Error al subir'}`);
    }
  }

  // 5. Sales (create as 'completada' omitting voided*; if voided & isBoss, follow up with updateDoc)
  for (const s of snap.sales) {
    tick(`Sincronizando venta ${s.code} (${s.cashierName})`);
    const docId = safeFirestoreId(s.id, 'sale');
    try {
      const ref = doc(db, 'sales', docId);
      const exists = await getDoc(ref);
      if (exists.exists()) {
        skippedCount++;
        syncedIds.sales.add(s.id);
        continue;
      }

      const photo = await resolvePhotoForCloud(s.receiptUrl, s.receiptMediaId, 'yape');
      if (photo.uploaded) photosUploaded++;

      const validItems = Array.isArray(s.items) ? s.items.slice(0, 40) : [];
      if (validItems.length === 0) {
        errors.push(`Venta ${s.code}: no tiene productos.`);
        continue;
      }

      const safeTotal = Math.max(0.01, Math.min(100000, Number(s.total) || 0.01));
      const safeCashReceived =
        s.paymentMethod === 'efectivo'
          ? Math.max(safeTotal, Number(s.cashReceived) || safeTotal)
          : Math.max(0, Number(s.cashReceived) || 0);

      // Rules require Yape sales to carry either receiptUrl (>=10) or receiptMediaId (>=4)
      if (s.paymentMethod === 'yape' && (!photo.url || photo.url.length < 10) && (!photo.mediaId || photo.mediaId.length < 4)) {
        errors.push(`Venta Yape ${s.code}: falta comprobante para subir a la nube.`);
        continue;
      }

      await setDoc(
        ref,
        stripUndefined({
          code: clampStr(s.code, 40) || `V-${s.dateKey.replaceAll('-', '')}`,
          dateKey: s.dateKey.slice(0, 10),
          timeStr: clampStr(s.timeStr, 12) || '12:00',
          items: validItems,
          itemCount: Math.max(1, Math.min(5000, Number(s.itemCount) || 1)),
          total: safeTotal,
          paymentMethod: s.paymentMethod,
          cashReceived: safeCashReceived,
          changeGiven: Math.max(0, Number(s.changeGiven) || 0),
          receiptUrl: photo.url,
          receiptMediaId: photo.mediaId,
          cashierUid: userUid,
          cashierName: clampStr(s.cashierName, 100) || 'Colaborador',
          cashSessionId: s.cashSessionId ? cashIdMap.get(s.cashSessionId) || safeFirestoreId(s.cashSessionId, 'caja') : undefined,
          status: 'completada',
          createdAt: serverTimestamp(),
        }),
      );

      if (s.status === 'anulada' && isBoss) {
        await updateDoc(ref, {
          status: 'anulada',
          voidReason: clampStr(s.voidReason, 300) || 'Anulada en modo local',
          voidedByUid: userUid,
          voidedByName: clampStr(s.voidedByName, 100) || 'BOSS',
          voidedAt: clampStr(s.voidedAt, 40) || new Date().toISOString(),
        });
      }

      syncedCount++;
      syncedIds.sales.add(s.id);
    } catch (err) {
      errors.push(`Venta ${s.code}: ${err instanceof Error ? err.message : 'Error al subir'}`);
    }
  }

  // 6. Expenses (create as 'activo'; if voided & isBoss, follow up with updateDoc)
  for (const e of snap.expenses) {
    tick(`Sincronizando gasto ${e.code} (${e.responsibleName})`);
    if (!isBoss && !canExpenses && !(e.isInventoryPurchase && canEntries)) {
      errors.push(`Gasto ${e.code}: tu cuenta no tiene permiso para registrar gastos.`);
      continue;
    }
    const docId = safeFirestoreId(e.id, 'exp');
    try {
      const ref = doc(db, 'expenses', docId);
      const exists = await getDoc(ref);
      if (exists.exists()) {
        skippedCount++;
        syncedIds.expenses.add(e.id);
        continue;
      }

      const photo = await resolvePhotoForCloud(e.receiptUrl, e.receiptMediaId, 'receipt');
      if (photo.uploaded) photosUploaded++;

      await setDoc(
        ref,
        stripUndefined({
          code: clampStr(e.code, 40) || `G-${e.dateKey.replaceAll('-', '')}`,
          concept: clampStr(e.concept, 120) || 'Gasto',
          category: e.category,
          description: clampStr(e.description, 400),
          quantity: typeof e.quantity === 'number' ? e.quantity : undefined,
          amount: Math.max(0, Math.min(1000000, Number(e.amount) || 0)),
          dateKey: e.dateKey.slice(0, 10),
          timeStr: clampStr(e.timeStr, 12) || '12:00',
          paymentMethod: e.paymentMethod,
          isInventoryPurchase: Boolean(e.isInventoryPurchase),
          linkedEntryId: e.linkedEntryId ? entryIdMap.get(e.linkedEntryId) || safeFirestoreId(e.linkedEntryId, 'ing') : undefined,
          cashSessionId: e.cashSessionId ? cashIdMap.get(e.cashSessionId) || safeFirestoreId(e.cashSessionId, 'caja') : undefined,
          receiptUrl: photo.url,
          receiptMediaId: photo.mediaId,
          responsibleUid: userUid,
          responsibleName: clampStr(e.responsibleName, 100) || 'Colaborador',
          notes: clampStr(e.notes, 400),
          status: 'activo',
          createdAt: serverTimestamp(),
        }),
      );

      if (e.status === 'anulado' && isBoss) {
        await updateDoc(ref, {
          status: 'anulado',
          voidReason: clampStr(e.voidReason, 300) || 'Anulado en modo local',
          voidedByUid: userUid,
          voidedByName: clampStr(e.voidedByName, 100) || 'BOSS',
          voidedAt: clampStr(e.voidedAt, 40) || new Date().toISOString(),
        });
      }

      syncedCount++;
      syncedIds.expenses.add(e.id);
    } catch (err) {
      errors.push(`Gasto ${e.code}: ${err instanceof Error ? err.message : 'Error al subir'}`);
    }
  }

  // 7. Stock Entries (requires canEntries)
  if (canEntries) {
    for (const en of snap.stockEntries) {
      tick(`Sincronizando ingreso ${en.code} (${en.receivedByName})`);
      const docId = entryIdMap.get(en.id)!;
      try {
        const ref = doc(db, 'stock_entries', docId);
        const exists = await getDoc(ref);
        if (exists.exists()) {
          skippedCount++;
          syncedIds.stockEntries.add(en.id);
          continue;
        }
        const photo = await resolvePhotoForCloud(en.receiptUrl, en.receiptMediaId, 'receipt');
        if (photo.uploaded) photosUploaded++;

        const targetId =
          en.targetType === 'product'
            ? prodIdMap.get(en.targetId) || safeFirestoreId(en.targetId, 'prod')
            : supIdMap.get(en.targetId) || safeFirestoreId(en.targetId, 'sup');

        await setDoc(
          ref,
          stripUndefined({
            code: clampStr(en.code, 40) || `ING-${en.dateKey.replaceAll('-', '')}`,
            targetType: en.targetType,
            targetId,
            targetName: clampStr(en.targetName, 120) || 'Ítem',
            quantity: Math.max(0.01, Math.min(1000000, Number(en.quantity) || 1)),
            unit: clampStr(en.unit, 30) || 'unidades',
            unitCost: Math.max(0, Math.min(100000, Number(en.unitCost) || 0)),
            totalCost: Math.max(0, Math.min(10000000, Number(en.totalCost) || 0)),
            supplier: clampStr(en.supplier, 120),
            purchaseDate: clampStr(en.purchaseDate, 20),
            expiryDate: clampStr(en.expiryDate, 20),
            paymentMethod: en.paymentMethod,
            receiptUrl: photo.url,
            receiptMediaId: photo.mediaId,
            receivedByUid: userUid,
            receivedByName: clampStr(en.receivedByName, 100) || 'Colaborador',
            notes: clampStr(en.notes, 500),
            linkedExpenseId: en.linkedExpenseId ? safeFirestoreId(en.linkedExpenseId, 'exp') : undefined,
            dateKey: en.dateKey.slice(0, 10),
            timeStr: clampStr(en.timeStr, 12) || '12:00',
            createdAt: serverTimestamp(),
          }),
        );
        syncedCount++;
        syncedIds.stockEntries.add(en.id);
      } catch (err) {
        errors.push(`Ingreso ${en.code}: ${err instanceof Error ? err.message : 'Error al subir'}`);
      }
    }
  }

  // 8. Inventory Movements
  for (const m of snap.movements) {
    tick(`Sincronizando movimiento ${m.code}`);
    const docId = safeFirestoreId(m.id, 'mov');
    try {
      const ref = doc(db, 'inventory_movements', docId);
      const exists = await getDoc(ref);
      if (exists.exists()) {
        skippedCount++;
        syncedIds.movements.add(m.id);
        continue;
      }
      const targetId =
        m.targetType === 'product'
          ? prodIdMap.get(m.targetId) || safeFirestoreId(m.targetId, 'prod')
          : supIdMap.get(m.targetId) || safeFirestoreId(m.targetId, 'sup');

      await setDoc(
        ref,
        stripUndefined({
          code: clampStr(m.code, 40) || `MOV-${m.dateKey.replaceAll('-', '')}`,
          targetType: m.targetType,
          targetId,
          targetName: clampStr(m.targetName, 120) || 'Ítem',
          movementType: m.movementType,
          previousStock: Number(m.previousStock) || 0,
          qtyIn: Math.max(0, Number(m.qtyIn) || 0),
          qtyOut: Math.max(0, Number(m.qtyOut) || 0),
          resultingStock: Math.max(0, Number(m.resultingStock) || 0),
          unit: clampStr(m.unit, 30) || 'unidades',
          reason: clampStr(m.reason, 300) || 'Movimiento local',
          dateKey: m.dateKey.slice(0, 10),
          timeStr: clampStr(m.timeStr, 12) || '12:00',
          userUid,
          userName: clampStr(m.userName, 100) || 'Colaborador',
          refId: m.refId ? safeFirestoreId(m.refId, 'ref') : undefined,
          createdAt: serverTimestamp(),
        }),
      );
      syncedCount++;
      syncedIds.movements.add(m.id);
    } catch (err) {
      errors.push(`Movimiento ${m.code}: ${err instanceof Error ? err.message : 'Error al subir'}`);
    }
  }

  // 9. Attendance (create as 'pendiente_salida', then updateDoc if 'asistio' or boss correction)
  for (const a of snap.attendance) {
    tick(`Sincronizando asistencia de ${a.userName}`);
    const docId = safeFirestoreId(a.id, 'att');
    try {
      const ref = doc(db, 'attendance', docId);
      const exists = await getDoc(ref);
      if (exists.exists()) {
        skippedCount++;
        syncedIds.attendance.add(a.id);
        continue;
      }

      const inPhoto = await resolvePhotoForCloud(a.checkInPhotoUrl, a.checkInMediaId, 'attendance');
      if (inPhoto.uploaded) photosUploaded++;
      const outPhoto = await resolvePhotoForCloud(a.checkOutPhotoUrl, a.checkOutMediaId, 'attendance');
      if (outPhoto.uploaded) photosUploaded++;

      await setDoc(
        ref,
        stripUndefined({
          dateKey: a.dateKey.slice(0, 10),
          userUid,
          userName: clampStr(a.userName, 100) || 'Colaborador',
          checkInTime: clampStr(a.checkInTime, 12),
          checkInIso: clampStr(a.checkInIso, 40),
          checkInPhotoUrl: inPhoto.url,
          checkInMediaId: inPhoto.mediaId,
          status: 'pendiente_salida',
          isLate: Boolean(a.isLate),
          lateMinutes: Math.max(0, Math.min(1440, Number(a.lateMinutes) || 0)),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );

      if (a.status === 'asistio' || a.checkOutTime || outPhoto.url || outPhoto.mediaId) {
        const patch: Record<string, unknown> = stripUndefined({
          checkOutTime: clampStr(a.checkOutTime, 12),
          checkOutIso: clampStr(a.checkOutIso, 40),
          checkOutPhotoUrl: outPhoto.url,
          checkOutMediaId: outPhoto.mediaId,
          workedMinutes: typeof a.workedMinutes === 'number' ? a.workedMinutes : undefined,
          status: 'asistio',
          updatedAt: serverTimestamp(),
        });
        await updateDoc(ref, patch);
      }

      syncedCount++;
      syncedIds.attendance.add(a.id);
    } catch (err) {
      errors.push(`Asistencia ${a.userName} (${a.dateKey}): ${err instanceof Error ? err.message : 'Error al subir'}`);
    }
  }

  // 10. Audit Logs (BOSS or active profile can create)
  if (isBoss) {
    for (const l of snap.auditLogs) {
      tick(`Sincronizando historial ${l.code}`);
      const docId = safeFirestoreId(l.id, 'aud');
      try {
        const ref = doc(db, 'audit_logs', docId);
        const exists = await getDoc(ref);
        if (exists.exists()) {
          skippedCount++;
          syncedIds.auditLogs.add(l.id);
          continue;
        }
        await setDoc(
          ref,
          stripUndefined({
            code: clampStr(l.code, 40) || `AUD-${l.dateKey.replaceAll('-', '')}`,
            operationType: clampStr(l.operationType, 40) || 'operacion',
            module: clampStr(l.module, 40) || 'sistema',
            entityId: safeFirestoreId(l.entityId, 'ent'),
            summary: clampStr(l.summary, 300) || 'Registro sincronizado desde este dispositivo',
            reason: clampStr(l.reason, 400),
            userUid,
            userName: clampStr(l.userName, 100) || 'Colaborador',
            userEmail: clampStr(l.userEmail || userEmail, 160),
            dateKey: l.dateKey.slice(0, 10),
            timeStr: clampStr(l.timeStr, 12) || '12:00',
            createdAt: serverTimestamp(),
          }),
        );
        syncedCount++;
        syncedIds.auditLogs.add(l.id);
      } catch (err) {
        errors.push(`Historial ${l.code}: ${err instanceof Error ? err.message : 'Error al subir'}`);
      }
    }
  }

  // Remove only items that were confirmed synced/skipped so failed items remain safely in localStorage
  updateLocalSnapshot((draft) => {
    draft.products = draft.products.filter((x) => !syncedIds.products.has(x.id));
    draft.supplies = draft.supplies.filter((x) => !syncedIds.supplies.has(x.id));
    draft.recipes = draft.recipes.filter((x) => !syncedIds.recipes.has(x.id));
    draft.cashSessions = draft.cashSessions.filter((x) => !syncedIds.cashSessions.has(x.id));
    draft.sales = draft.sales.filter((x) => !syncedIds.sales.has(x.id));
    draft.expenses = draft.expenses.filter((x) => !syncedIds.expenses.has(x.id));
    draft.stockEntries = draft.stockEntries.filter((x) => !syncedIds.stockEntries.has(x.id));
    draft.movements = draft.movements.filter((x) => !syncedIds.movements.has(x.id));
    draft.attendance = draft.attendance.filter((x) => !syncedIds.attendance.has(x.id));
    draft.auditLogs = draft.auditLogs.filter((x) => !syncedIds.auditLogs.has(x.id));
    return draft;
  });

  return { syncedCount, skippedCount, photosUploaded, errors };
}
