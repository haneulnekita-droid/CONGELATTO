import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Receipt,
  Send,
  ShieldAlert,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { formatLimaDisplayDate, formatSoles, getSafeErrorMessage } from '../../lib/format.ts';
import {
  approveDeletionRequest,
  rejectDeletionRequest,
  submitDeletionRequest,
} from '../../lib/deletionRequests.ts';
import { useToast } from '../common/Toast.tsx';
import type {
  DeletionRequest,
  DeletionRequestStatus,
  DeletionTargetCollection,
} from '../../types/index.ts';

const STATUS_META: Record<
  DeletionRequestStatus,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  pendiente: {
    label: 'Pendiente de BOSS',
    badgeClass: 'bg-[#FFFBEB] text-[#92400E] border-[#D97706]/30',
    icon: Clock,
  },
  aprobada: {
    label: 'Aprobada y anulada',
    badgeClass: 'bg-[#EAF7F5] text-[#1F5650] border-[#55B8AE]/40',
    icon: CheckCircle2,
  },
  rechazada: {
    label: 'Rechazada',
    badgeClass: 'bg-[#FEF2F2] text-[#991B1B] border-[#DC2626]/25',
    icon: XCircle,
  },
};

export const DeletionRequestsView: React.FC = () => {
  const {
    user,
    profile,
    isBoss,
    isLocalMode,
    activeActorId,
    activeActorName,
    activeActorDni,
  } = useAuth();
  const { sales, expenses, deletionRequests } = useData();
  const { showToast } = useToast();

  // Collaborator submission state
  const [targetCollection, setTargetCollection] = useState<DeletionTargetCollection>('sales');
  const [selectedId, setSelectedId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // BOSS review state
  const [tab, setTab] = useState<DeletionRequestStatus>('pendiente');
  const [reviewModal, setReviewModal] = useState<{
    action: 'approve' | 'reject';
    req: DeletionRequest;
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  const pendingTargetIds = useMemo(
    () =>
      new Set(
        deletionRequests
          .filter((r) => r.status === 'pendiente')
          .map((r) => `${r.targetCollection}:${r.targetId}`),
      ),
    [deletionRequests],
  );

  const selectableSales = useMemo(
    () =>
      sales
        .filter((s) => s.status === 'completada' && !pendingTargetIds.has(`sales:${s.id}`))
        .slice(0, 40),
    [sales, pendingTargetIds],
  );

  const selectableExpenses = useMemo(
    () =>
      expenses
        .filter((e) => e.status === 'activo' && !pendingTargetIds.has(`expenses:${e.id}`))
        .slice(0, 40),
    [expenses, pendingTargetIds],
  );

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLocalMode && !user) return;
    if (!selectedId) {
      showToast('Selecciona la venta o gasto que tiene error.', 'error');
      return;
    }
    if (reason.trim().length < 3) {
      showToast('Explica brevemente cuál fue el error (mínimo 3 caracteres).', 'error');
      return;
    }

    setSubmitting(true);
    try {
      if (targetCollection === 'sales') {
        const s = sales.find((x) => x.id === selectedId);
        if (!s) throw new Error('No se encontró la venta seleccionada.');
        await submitDeletionRequest({
          targetCollection: 'sales',
          targetId: s.id,
          targetCode: s.code,
          targetSummary: s.items.map((it) => `${it.quantity}× ${it.name}`).join(', '),
          targetAmount: s.total,
          targetPaymentMethod: s.paymentMethod,
          reason,
          requestedByUid: isLocalMode ? activeActorId : user!.uid,
          requestedByName: activeActorName,
          requestedByDni: activeActorDni,
          userEmail: profile?.email,
          isLocalMode,
        });
      } else {
        const ex = expenses.find((x) => x.id === selectedId);
        if (!ex) throw new Error('No se encontró el gasto seleccionado.');
        await submitDeletionRequest({
          targetCollection: 'expenses',
          targetId: ex.id,
          targetCode: ex.code,
          targetSummary: `${ex.concept} (${ex.category})`,
          targetAmount: ex.amount,
          targetPaymentMethod: ex.paymentMethod,
          reason,
          requestedByUid: isLocalMode ? activeActorId : user!.uid,
          requestedByName: activeActorName,
          requestedByDni: activeActorDni,
          userEmail: profile?.email,
          isLocalMode,
        });
      }

      setSelectedId('');
      setReason('');
      showToast('Solicitud enviada al BOSS para su autorización.', 'success');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo enviar la solicitud.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReview = async () => {
    if (!reviewModal) return;
    if (!isLocalMode && !user) return;
    setProcessingId(reviewModal.req.id);
    try {
      if (reviewModal.action === 'approve') {
        await approveDeletionRequest({
          request: reviewModal.req,
          reviewerUid: isLocalMode ? activeActorId : user!.uid,
          reviewerName: activeActorName,
          reviewerEmail: profile?.email,
          reviewNote,
          isLocalMode,
        });
        showToast(
          `Autorizado: ${reviewModal.req.targetCode} quedó marcado como anulado.`,
          'success',
        );
      } else {
        await rejectDeletionRequest({
          request: reviewModal.req,
          reviewerUid: isLocalMode ? activeActorId : user!.uid,
          reviewerName: activeActorName,
          reviewerEmail: profile?.email,
          reviewNote,
          isLocalMode,
        });
        showToast(`Solicitud ${reviewModal.req.code} rechazada.`, 'info');
      }
      setReviewModal(null);
      setReviewNote('');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo procesar la solicitud.'), 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const filteredRequests = useMemo(
    () => deletionRequests.filter((r) => r.status === tab),
    [deletionRequests, tab],
  );

  const counts = useMemo(
    () => ({
      pendiente: deletionRequests.filter((r) => r.status === 'pendiente').length,
      aprobada: deletionRequests.filter((r) => r.status === 'aprobada').length,
      rechazada: deletionRequests.filter((r) => r.status === 'rechazada').length,
    }),
    [deletionRequests],
  );

  // BOSS Inbox View
  if (isBoss) {
    return (
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#FDEEF2] text-[#C8436B] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-[#3B261C]">
                Solicitudes de eliminación
              </h2>
              <p className="text-xs sm:text-sm text-[#70452E]/75 mt-0.5">
                Los colaboradores no pueden borrar registros por su cuenta. Revisa el motivo y autoriza o rechaza aquí en vivo.
              </p>
            </div>
          </div>
          {counts.pendiente > 0 && (
            <div className="px-4 py-2 rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 text-[#92400E] text-sm font-extrabold whitespace-nowrap self-start sm:self-center">
              {counts.pendiente} por revisar
            </div>
          )}
        </div>

        {/* Status Tabs */}
        <div className="inline-flex flex-wrap gap-1 p-1 bg-white rounded-2xl border border-[#70452E]/10">
          {([
            ['pendiente', `Pendientes (${counts.pendiente})`],
            ['aprobada', `Aprobadas (${counts.aprobada})`],
            ['rechazada', `Rechazadas (${counts.rechazada})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                tab === key
                  ? key === 'pendiente'
                    ? 'bg-[#FFFBEB] text-[#92400E]'
                    : key === 'aprobada'
                      ? 'bg-[#EAF7F5] text-[#1F5650]'
                      : 'bg-[#FEF2F2] text-[#991B1B]'
                  : 'text-[#70452E]/70 hover:text-[#3B261C]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {filteredRequests.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#70452E]/10 p-12 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-[#55B8AE] mx-auto opacity-75" />
            <p className="text-sm font-bold text-[#3B261C]">
              {tab === 'pendiente'
                ? '¡Todo al día! No hay solicitudes pendientes.'
                : 'No hay solicitudes en esta categoría.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredRequests.map((req) => {
              const meta = STATUS_META[req.status];
              const Icon = meta.icon;
              const isSale = req.targetCollection === 'sales';
              return (
                <div
                  key={req.id}
                  className="bg-white rounded-3xl border border-[#70452E]/12 p-5 space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                            isSale ? 'bg-[#FDEEF2] text-[#C8436B]' : 'bg-[#FFF5E9] text-[#70452E]'
                          }`}
                        >
                          {isSale ? <ShoppingBag className="w-5 h-5" /> : <Receipt className="w-5 h-5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#70452E]/70">
                            {isSale ? 'VENTA' : 'GASTO'} · {req.targetCode}
                          </div>
                          <div className="text-lg font-extrabold font-mono tabular-nums text-[#3B261C]">
                            {formatSoles(req.targetAmount)}
                            {req.targetPaymentMethod && (
                              <span className="ml-2 text-xs font-sans font-bold uppercase text-[#70452E]/70">
                                {req.targetPaymentMethod}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold whitespace-nowrap ${meta.badgeClass}`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {meta.label}
                      </span>
                    </div>

                    <div className="bg-[#FFF9F2] rounded-2xl p-3 space-y-1 text-xs">
                      <div className="font-bold text-[#3B261C]">{req.targetSummary}</div>
                      <div className="text-[#70452E]/75">
                        Solicitado por <strong>{req.requestedByName}</strong>
                        {req.requestedByDni ? ` · DNI ${req.requestedByDni}` : ''} ·{' '}
                        {formatLimaDisplayDate(req.dateKey)} {req.timeStr.slice(0, 5)}
                      </div>
                    </div>

                    <div className="text-xs text-[#3B261C] bg-[#FDEEF2]/50 border border-[#F27D9E]/25 rounded-2xl p-3">
                      <div className="font-extrabold text-[#C8436B] mb-0.5">Motivo del error:</div>
                      <p className="leading-relaxed">{req.reason}</p>
                    </div>

                    {req.status !== 'pendiente' && req.reviewNote && (
                      <div className="text-xs text-[#70452E] bg-[#FFF5E9] rounded-2xl p-3">
                        <strong>Nota BOSS ({req.reviewedByName}):</strong> {req.reviewNote}
                      </div>
                    )}
                  </div>

                  {req.status === 'pendiente' && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#70452E]/10">
                      <button
                        type="button"
                        disabled={processingId === req.id}
                        onClick={() => {
                          setReviewModal({ action: 'reject', req });
                          setReviewNote('');
                        }}
                        className="min-h-[46px] px-3 rounded-2xl border border-[#70452E]/20 text-[#70452E] hover:bg-[#FEF2F2] hover:text-[#991B1B] hover:border-[#DC2626]/30 text-xs font-extrabold transition-colors cursor-pointer"
                      >
                        Rechazar
                      </button>
                      <button
                        type="button"
                        disabled={processingId === req.id}
                        onClick={() => {
                          setReviewModal({ action: 'approve', req });
                          setReviewNote('');
                        }}
                        className="min-h-[46px] px-3 rounded-2xl bg-[#379187] hover:bg-[#2B736B] text-white text-xs font-extrabold transition-colors cursor-pointer"
                      >
                        Aprobar y anular
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Confirm Approve / Reject Modal */}
        {reviewModal && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-xl">
              <h3 className="text-lg font-extrabold text-[#3B261C]">
                {reviewModal.action === 'approve'
                  ? `Aprobar y anular ${reviewModal.req.targetCode}`
                  : `Rechazar solicitud ${reviewModal.req.code}`}
              </h3>
              <p className="text-xs sm:text-sm text-[#70452E]/85">
                {reviewModal.action === 'approve'
                  ? `El registro original (${formatSoles(reviewModal.req.targetAmount)}) quedará marcado como ANULADO conservando todo el historial y auditoría.`
                  : 'El registro original se mantendrá activo sin cambios.'}
              </p>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">
                  Nota para el colaborador (opcional)
                </label>
                <textarea
                  rows={2}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder={
                    reviewModal.action === 'approve'
                      ? 'Ej. Verificado, se registró duplicado.'
                      : 'Ej. La venta sí se realizó, revisar monto.'
                  }
                  className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewModal(null)}
                  className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={processingId === reviewModal.req.id}
                  onClick={() => void handleConfirmReview()}
                  className={`min-h-[44px] px-5 rounded-2xl text-white text-sm font-extrabold cursor-pointer ${
                    reviewModal.action === 'approve'
                      ? 'bg-[#379187] hover:bg-[#2B736B]'
                      : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                  }`}
                >
                  {processingId === reviewModal.req.id
                    ? 'Procesando...'
                    : reviewModal.action === 'approve'
                      ? 'Confirmar anulación'
                      : 'Confirmar rechazo'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Collaborator Submission + History View
  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <form
        onSubmit={(e) => void handleCreateRequest(e)}
        className="xl:col-span-5 bg-white rounded-3xl border border-[#70452E]/10 p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FDEEF2] text-[#C8436B] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-[#3B261C]">
              Pedir eliminación por error
            </h2>
            <p className="text-xs text-[#70452E]/75 mt-0.5">
              ¿Te equivocaste al registrar una venta o gasto? Envía la solicitud y el <strong>BOSS</strong> lo autorizará en vivo.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setTargetCollection('sales');
              setSelectedId('');
            }}
            className={`min-h-[46px] rounded-2xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              targetCollection === 'sales'
                ? 'bg-[#FDEEF2] border-[#F27D9E] text-[#C8436B]'
                : 'bg-white border-[#70452E]/15 text-[#70452E]'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            Venta ({selectableSales.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTargetCollection('expenses');
              setSelectedId('');
            }}
            className={`min-h-[46px] rounded-2xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              targetCollection === 'expenses'
                ? 'bg-[#FFF5E9] border-[#70452E]/40 text-[#70452E]'
                : 'bg-white border-[#70452E]/15 text-[#70452E]'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Gasto ({selectableExpenses.length})
          </button>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#70452E] mb-1">
            Selecciona el registro con error *
          </label>
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            required
            className="w-full min-h-[48px] px-3 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm font-medium text-[#3B261C]"
          >
            <option value="">— Elegir {targetCollection === 'sales' ? 'venta' : 'gasto'} —</option>
            {targetCollection === 'sales'
              ? selectableSales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {formatSoles(s.total)} · {s.timeStr.slice(0, 5)} ·{' '}
                    {s.items.map((it) => `${it.quantity}×${it.name}`).join(', ').slice(0, 40)}
                  </option>
                ))
              : selectableExpenses.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.code} · {formatSoles(ex.amount)} · {ex.timeStr.slice(0, 5)} · {ex.concept}
                  </option>
                ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#70452E] mb-1">
            Explica el motivo del error *
          </label>
          <textarea
            rows={3}
            required
            maxLength={400}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ej. Lo registré dos veces por error, o el cliente cambió de sabor antes de pagar..."
            className="w-full p-3.5 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm"
          />
          <div className="text-[11px] text-[#70452E]/60 mt-1 text-right">
            {reason.length}/400
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || !selectedId}
          className="w-full min-h-[50px] rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          {submitting ? 'Enviando solicitud...' : 'Enviar solicitud al BOSS'}
        </button>
      </form>

      <div className="xl:col-span-7 bg-white rounded-3xl border border-[#70452E]/10 p-5 sm:p-6 space-y-4">
        <h3 className="text-base font-extrabold text-[#3B261C]">
          Mis solicitudes ({deletionRequests.length})
        </h3>
        {deletionRequests.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#70452E]/65">
            Aún no has enviado solicitudes de eliminación.
          </p>
        ) : (
          <div className="space-y-3">
            {deletionRequests.map((req) => {
              const meta = STATUS_META[req.status];
              const Icon = meta.icon;
              return (
                <div
                  key={req.id}
                  className="rounded-2xl border border-[#70452E]/10 bg-[#FFF9F2]/60 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-extrabold text-[#3B261C]">
                      {req.targetCode} ·{' '}
                      <span className="font-mono">{formatSoles(req.targetAmount)}</span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold ${meta.badgeClass}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {meta.label}
                    </span>
                  </div>
                  <div className="text-xs text-[#70452E]/80">{req.targetSummary}</div>
                  <div className="text-xs text-[#3B261C]">
                    <strong>Motivo:</strong> {req.reason}
                  </div>
                  {req.reviewNote && (
                    <div className="text-xs text-[#1F5650] bg-[#EAF7F5] rounded-xl px-3 py-2">
                      <strong>Respuesta BOSS:</strong> {req.reviewNote}
                    </div>
                  )}
                  <div className="text-[11px] text-[#70452E]/60">
                    {formatLimaDisplayDate(req.dateKey)} · {req.timeStr.slice(0, 5)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
