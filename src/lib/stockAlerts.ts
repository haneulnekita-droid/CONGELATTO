import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, logAudit } from './firebase.ts';
import { generateCode, getLimaNowParts, safeDocId } from './format.ts';
import { appendLocalAudit, updateLocalSnapshot } from './localStore.ts';
import type {
  StockAlert,
  StockAlertTargetType,
  StockAlertUrgency,
} from '../types/index.ts';

export async function submitStockAlert(input: {
  targetType: StockAlertTargetType;
  targetId?: string;
  targetName: string;
  category?: string;
  urgency: StockAlertUrgency;
  currentStock?: number;
  unit?: string;
  note?: string;
  reportedByUid: string;
  reportedByName: string;
  reportedByDni?: string;
  userEmail?: string;
  isLocalMode: boolean;
}): Promise<StockAlert> {
  const cleanName = input.targetName.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error('Escribe o selecciona el producto o insumo que se está terminando.');
  }
  const cleanNote = (input.note || '').trim().slice(0, 400);
  const { dateKey, timeStr } = getLimaNowParts();
  const id = safeDocId('alt');
  const code = generateCode('ALT');

  const alert: StockAlert = {
    id,
    code,
    targetType: input.targetType,
    ...(input.targetId ? { targetId: input.targetId } : {}),
    targetName: cleanName,
    ...(input.category ? { category: input.category.slice(0, 60) } : {}),
    urgency: input.urgency,
    ...(typeof input.currentStock === 'number' && Number.isFinite(input.currentStock)
      ? { currentStock: input.currentStock }
      : {}),
    ...(input.unit ? { unit: input.unit.slice(0, 30) } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
    status: 'pendiente',
    reportedByUid: input.reportedByUid,
    reportedByName: input.reportedByName.slice(0, 100),
    ...(input.reportedByDni ? { reportedByDni: input.reportedByDni.slice(0, 8) } : {}),
    dateKey,
    timeStr,
  };

  if (input.isLocalMode) {
    updateLocalSnapshot((draft) => {
      draft.stockAlerts = [alert, ...draft.stockAlerts];
      appendLocalAudit(draft, {
        operationType: 'alerta_stock',
        module: 'alertas',
        entityId: id,
        summary: `Alerta ${code}: ${cleanName} (${input.urgency === 'agotado' ? 'AGOTADO' : 'SE TERMINA'}) · ${input.reportedByName}`,
        ...(cleanNote ? { reason: cleanNote } : {}),
        userUid: input.reportedByUid,
        userName: input.reportedByName,
      });
      return draft;
    });
    return alert;
  }

  await setDoc(doc(db, 'stock_alerts', id), {
    code,
    targetType: input.targetType,
    ...(input.targetId ? { targetId: input.targetId } : {}),
    targetName: cleanName,
    ...(input.category ? { category: input.category.slice(0, 60) } : {}),
    urgency: input.urgency,
    ...(typeof input.currentStock === 'number' && Number.isFinite(input.currentStock)
      ? { currentStock: input.currentStock }
      : {}),
    ...(input.unit ? { unit: input.unit.slice(0, 30) } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
    status: 'pendiente',
    reportedByUid: input.reportedByUid,
    reportedByName: input.reportedByName.slice(0, 100),
    ...(input.reportedByDni ? { reportedByDni: input.reportedByDni.slice(0, 8) } : {}),
    dateKey,
    timeStr,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await logAudit({
    operationType: 'alerta_stock',
    module: 'alertas',
    entityId: id,
    summary: `Alerta ${code}: ${cleanName} (${input.urgency === 'agotado' ? 'AGOTADO' : 'SE TERMINA'}) · ${input.reportedByName}`,
    ...(cleanNote ? { reason: cleanNote } : {}),
    userUid: input.reportedByUid,
    userName: input.reportedByName,
    userEmail: input.userEmail,
  });

  return alert;
}

export async function resolveStockAlert(params: {
  alert: StockAlert;
  reviewerUid: string;
  reviewerName: string;
  reviewerEmail?: string;
  isLocalMode: boolean;
}): Promise<void> {
  const { alert, reviewerUid, reviewerName, reviewerEmail, isLocalMode } = params;
  const { dateKey, timeStr } = getLimaNowParts();
  const resolvedAtStr = `${dateKey} ${timeStr.slice(0, 5)}`;

  if (isLocalMode) {
    updateLocalSnapshot((draft) => {
      const idx = draft.stockAlerts.findIndex((a) => a.id === alert.id);
      if (idx >= 0) {
        draft.stockAlerts[idx] = {
          ...draft.stockAlerts[idx],
          status: 'atendida',
          resolvedByUid: reviewerUid,
          resolvedByName: reviewerName,
          resolvedAtStr,
        };
      }
      return draft;
    });
    return;
  }

  await updateDoc(doc(collection(db, 'stock_alerts'), alert.id), {
    status: 'atendida',
    resolvedByUid: reviewerUid,
    resolvedByName: reviewerName.slice(0, 100),
    resolvedAtStr,
    updatedAt: serverTimestamp(),
  });

  await logAudit({
    operationType: 'atender_alerta',
    module: 'alertas',
    entityId: alert.id,
    summary: `Alerta ${alert.code} atendida: ${alert.targetName}.`,
    userUid: reviewerUid,
    userName: reviewerName,
    userEmail: reviewerEmail,
  });
}
