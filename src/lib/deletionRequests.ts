import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db, logAudit } from './firebase.ts';
import { formatSoles, generateCode, getLimaNowParts, safeDocId } from './format.ts';
import { appendLocalAudit, updateLocalSnapshot } from './localStore.ts';
import type {
  DeletionRequest,
  DeletionTargetCollection,
  PaymentMethod,
} from '../types/index.ts';

export interface SubmitDeletionInput {
  targetCollection: DeletionTargetCollection;
  targetId: string;
  targetCode: string;
  targetSummary: string;
  targetAmount: number;
  targetPaymentMethod?: PaymentMethod;
  reason: string;
  requestedByUid: string;
  requestedByName: string;
  requestedByDni?: string;
  userEmail?: string;
  isLocalMode: boolean;
}

export async function submitDeletionRequest(input: SubmitDeletionInput): Promise<DeletionRequest> {
  const cleanReason = input.reason.trim().slice(0, 400);
  if (cleanReason.length < 3) {
    throw new Error('Escribe el motivo del error (mínimo 3 caracteres).');
  }

  const { dateKey, timeStr } = getLimaNowParts();
  const reqId = safeDocId('sol');
  const code = generateCode('SOL');
  const cleanDni = (input.requestedByDni || '').replace(/\D/g, '').slice(0, 8);
  const amount = Math.max(0, Number(Number(input.targetAmount || 0).toFixed(2)));
  const summary = input.targetSummary.trim().slice(0, 300) || input.targetCode;
  const requesterName = input.requestedByName.trim().slice(0, 100) || 'Colaborador';

  const baseRecord: DeletionRequest = {
    id: reqId,
    code,
    targetCollection: input.targetCollection,
    targetId: input.targetId,
    targetCode: input.targetCode.slice(0, 40),
    targetSummary: summary,
    targetAmount: amount,
    ...(input.targetPaymentMethod ? { targetPaymentMethod: input.targetPaymentMethod } : {}),
    reason: cleanReason,
    requestedByUid: input.requestedByUid,
    requestedByName: requesterName,
    ...(cleanDni ? { requestedByDni: cleanDni } : {}),
    status: 'pendiente',
    dateKey,
    timeStr,
  };

  if (input.isLocalMode) {
    updateLocalSnapshot((draft) => {
      draft.deletionRequests = [baseRecord, ...draft.deletionRequests];
      appendLocalAudit(draft, {
        operationType: 'solicitud_eliminacion',
        module: 'solicitudes',
        entityId: reqId,
        summary: `Solicitud ${code} para anular ${input.targetCode} (${formatSoles(amount)}) · ${requesterName}`,
        reason: cleanReason,
        userUid: input.requestedByUid,
        userName: requesterName,
      });
      return draft;
    });
    return baseRecord;
  }

  await setDoc(doc(db, 'deletion_requests', reqId), {
    code,
    targetCollection: baseRecord.targetCollection,
    targetId: baseRecord.targetId,
    targetCode: baseRecord.targetCode,
    targetSummary: baseRecord.targetSummary,
    targetAmount: baseRecord.targetAmount,
    ...(baseRecord.targetPaymentMethod ? { targetPaymentMethod: baseRecord.targetPaymentMethod } : {}),
    reason: baseRecord.reason,
    requestedByUid: baseRecord.requestedByUid,
    requestedByName: baseRecord.requestedByName,
    ...(baseRecord.requestedByDni ? { requestedByDni: baseRecord.requestedByDni } : {}),
    status: 'pendiente',
    dateKey,
    timeStr,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await logAudit({
    operationType: 'solicitud_eliminacion',
    module: 'solicitudes',
    entityId: reqId,
    summary: `Solicitud ${code} para anular ${input.targetCode} (${formatSoles(amount)}) · ${requesterName}`,
    reason: cleanReason,
    userUid: input.requestedByUid,
    userName: requesterName,
    userEmail: input.userEmail,
  });

  return baseRecord;
}

export async function approveDeletionRequest(params: {
  request: DeletionRequest;
  reviewerUid: string;
  reviewerName: string;
  reviewerEmail?: string;
  reviewNote?: string;
  isLocalMode: boolean;
}): Promise<void> {
  const { request, reviewerUid, reviewerName, reviewerEmail, isLocalMode } = params;
  const { dateKey, timeStr } = getLimaNowParts();
  const reviewedAtStr = `${dateKey} ${timeStr}`;
  const note = (params.reviewNote || 'Autorizado por BOSS').trim().slice(0, 400);
  const voidReason = `Aprobado por solicitud ${request.code}: ${request.reason}`.slice(0, 300);

  if (isLocalMode) {
    updateLocalSnapshot((draft) => {
      if (request.targetCollection === 'sales') {
        const idx = draft.sales.findIndex((s) => s.id === request.targetId);
        if (idx !== -1 && draft.sales[idx].status === 'completada') {
          draft.sales[idx] = {
            ...draft.sales[idx],
            status: 'anulada',
            voidReason,
            voidedByUid: reviewerUid,
            voidedByName: reviewerName,
            voidedAt: reviewedAtStr,
          };
        }
      } else {
        const idx = draft.expenses.findIndex((e) => e.id === request.targetId);
        if (idx !== -1 && draft.expenses[idx].status === 'activo') {
          draft.expenses[idx] = {
            ...draft.expenses[idx],
            status: 'anulado',
            voidReason,
            voidedByUid: reviewerUid,
            voidedByName: reviewerName,
            voidedAt: reviewedAtStr,
          };
        }
      }

      const rIdx = draft.deletionRequests.findIndex((r) => r.id === request.id);
      if (rIdx !== -1) {
        draft.deletionRequests[rIdx] = {
          ...draft.deletionRequests[rIdx],
          status: 'aprobada',
          reviewedByUid: reviewerUid,
          reviewedByName: reviewerName,
          reviewNote: note,
          reviewedAtStr,
        };
      }

      appendLocalAudit(draft, {
        operationType: 'aprobar_eliminacion',
        module: 'solicitudes',
        entityId: request.id,
        summary: `Aprobada solicitud ${request.code}: se anuló ${request.targetCode} (${formatSoles(request.targetAmount)}).`,
        reason: note,
        userUid: reviewerUid,
        userName: reviewerName,
      });
      return draft;
    });
    return;
  }

  const batch = writeBatch(db);
  const targetRef = doc(db, request.targetCollection, request.targetId);
  batch.update(targetRef, {
    status: request.targetCollection === 'sales' ? 'anulada' : 'anulado',
    voidReason,
    voidedByUid: reviewerUid,
    voidedByName: reviewerName.slice(0, 100),
    voidedAt: reviewedAtStr,
  });

  const reqRef = doc(db, 'deletion_requests', request.id);
  batch.update(reqRef, {
    status: 'aprobada',
    reviewedByUid: reviewerUid,
    reviewedByName: reviewerName.slice(0, 100),
    reviewNote: note,
    reviewedAtStr,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  await logAudit({
    operationType: 'aprobar_eliminacion',
    module: 'solicitudes',
    entityId: request.id,
    summary: `Aprobada solicitud ${request.code}: se anuló ${request.targetCode} (${formatSoles(request.targetAmount)}).`,
    reason: note,
    userUid: reviewerUid,
    userName: reviewerName,
    userEmail: reviewerEmail,
  });
}

export async function rejectDeletionRequest(params: {
  request: DeletionRequest;
  reviewerUid: string;
  reviewerName: string;
  reviewerEmail?: string;
  reviewNote?: string;
  isLocalMode: boolean;
}): Promise<void> {
  const { request, reviewerUid, reviewerName, reviewerEmail, isLocalMode } = params;
  const { dateKey, timeStr } = getLimaNowParts();
  const reviewedAtStr = `${dateKey} ${timeStr}`;
  const note = (params.reviewNote || 'Solicitud rechazada por BOSS').trim().slice(0, 400);

  if (isLocalMode) {
    updateLocalSnapshot((draft) => {
      const rIdx = draft.deletionRequests.findIndex((r) => r.id === request.id);
      if (rIdx !== -1) {
        draft.deletionRequests[rIdx] = {
          ...draft.deletionRequests[rIdx],
          status: 'rechazada',
          reviewedByUid: reviewerUid,
          reviewedByName: reviewerName,
          reviewNote: note,
          reviewedAtStr,
        };
      }
      appendLocalAudit(draft, {
        operationType: 'rechazar_eliminacion',
        module: 'solicitudes',
        entityId: request.id,
        summary: `Rechazada solicitud ${request.code} para ${request.targetCode}.`,
        reason: note,
        userUid: reviewerUid,
        userName: reviewerName,
      });
      return draft;
    });
    return;
  }

  await updateDoc(doc(db, 'deletion_requests', request.id), {
    status: 'rechazada',
    reviewedByUid: reviewerUid,
    reviewedByName: reviewerName.slice(0, 100),
    reviewNote: note,
    reviewedAtStr,
    updatedAt: serverTimestamp(),
  });

  await logAudit({
    operationType: 'rechazar_eliminacion',
    module: 'solicitudes',
    entityId: request.id,
    summary: `Rechazada solicitud ${request.code} para ${request.targetCode}.`,
    reason: note,
    userUid: reviewerUid,
    userName: reviewerName,
    userEmail: reviewerEmail,
  });
}
