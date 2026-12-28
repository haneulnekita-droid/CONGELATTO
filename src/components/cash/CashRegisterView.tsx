import React, { useRef, useState } from 'react';
import {
  ArrowDownRight,
  Calculator,
  Camera,
  CheckCircle2,
  Lock,
  Upload,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, logAudit, uploadEvidencePhoto } from '../../lib/firebase.ts';
import {
  compressImageToBlobAndDataUrl,
  formatLimaDisplayDate,
  formatSoles,
  generateCode,
  getLimaNowParts,
  getSafeErrorMessage,
  safeDocId,
} from '../../lib/format.ts';
import { appendLocalAudit, updateLocalSnapshot } from '../../lib/localStore.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { useToast } from '../common/Toast.tsx';
import { CameraCaptureModal, EvidencePhotoButton } from '../common/EvidenceComponents.tsx';
import type { CashSession, CashStatus } from '../../types/index.ts';

const STATUS_LABELS: Record<CashStatus, { label: string; cls: string }> = {
  abierta: { label: 'Abierta', cls: 'text-[#379187] font-bold' },
  pendiente: { label: 'Pendiente revisión', cls: 'text-[#B45309] font-bold' },
  aprobado: { label: 'Aprobado', cls: 'text-[#15803D] font-bold' },
  observado: { label: 'Observado', cls: 'text-[#DC2626] font-bold' },
  requiere_aclaracion: { label: 'Requiere aclaración', cls: 'text-[#B45309] font-bold' },
};

export const CashRegisterView: React.FC = () => {
  const {
    user,
    profile,
    isBoss,
    isLocalMode,
    activeActorId,
    activeActorName,
    canOpenCloseCash,
  } = useAuth();
  const { cashSessions, activeCashSession, settings, todayAttendance } = useData();
  const { showToast } = useToast();

  // Open shift
  const [openingAmount, setOpeningAmount] = useState('50.00');
  // Withdrawal
  const [withdrawalAmt, setWithdrawalAmt] = useState('');
  // Close shift
  const [countedCashStr, setCountedCashStr] = useState('');
  const [diffExplanation, setDiffExplanation] = useState('');
  const [closePhoto, setClosePhoto] = useState<string | File | null>(null);
  const [closePreview, setClosePreview] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  // Review (BOSS or Local Mode)
  const [reviewTarget, setReviewTarget] = useState<CashSession | null>(null);
  const [reviewStatus, setReviewStatus] = useState<CashStatus>('aprobado');
  const [reviewNote, setReviewNote] = useState('');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const canReviewCash = isBoss;

  const handleOpenCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo o vuelve a ingresar con tu nombre y DNI.', 'error');
      return;
    }
    const amt = Number.parseFloat(openingAmount || '0');
    if (!Number.isFinite(amt) || amt < 0) {
      showToast('Ingresa un monto inicial válido.', 'error');
      return;
    }
    setSaving(true);
    try {
      const { dateKey, timeStr } = getLimaNowParts();
      const id = safeDocId('caj');
      const code = generateCode('CAJ');
      const mode = settings?.cashMode ?? 'shared';

      if (isLocalMode) {
        const session: CashSession = {
          id,
          code,
          mode,
          dateKey,
          collaboratorUid: activeActorId,
          collaboratorName: activeActorName,
          openedByUid: activeActorId,
          openedByName: activeActorName,
          openedAtStr: timeStr.slice(0, 5),
          openingAmount: Number(amt.toFixed(2)),
          cashSales: 0,
          yapeSales: 0,
          salesCount: 0,
          cashExpenses: 0,
          yapeExpenses: 0,
          withdrawals: 0,
          cashHandovers: 0,
          expectedCash: Number(amt.toFixed(2)),
          status: 'abierta',
        };
        updateLocalSnapshot((draft) => {
          draft.cashSessions = [session, ...draft.cashSessions];
          appendLocalAudit(draft, {
            operationType: 'apertura_caja',
            module: 'caja',
            entityId: id,
            summary: `Apertura de caja ${code} por ${activeActorName} con ${formatSoles(amt)}.`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        showToast(`Caja ${code} abierta correctamente.`);
        return;
      }

      if (!user || !profile) return;
      await setDoc(doc(db, 'cash_sessions', id), {
        code,
        mode,
        dateKey,
        collaboratorUid: user.uid,
        collaboratorName: activeActorName,
        openedByUid: user.uid,
        openedByName: activeActorName,
        openedAtStr: timeStr.slice(0, 5),
        openingAmount: Number(amt.toFixed(2)),
        cashSales: 0,
        yapeSales: 0,
        salesCount: 0,
        cashExpenses: 0,
        yapeExpenses: 0,
        withdrawals: 0,
        cashHandovers: 0,
        expectedCash: Number(amt.toFixed(2)),
        status: 'abierta',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        operationType: 'apertura_caja',
        module: 'caja',
        entityId: id,
        summary: `Apertura de caja ${code} con ${formatSoles(amt)} (${mode}).`,
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });
      showToast(`Caja ${code} abierta correctamente.`);
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRegisterWithdrawal = async () => {
    if (!activeCashSession) return;
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo o vuelve a ingresar con tu nombre y DNI.', 'error');
      return;
    }
    const amt = Number.parseFloat(withdrawalAmt || '0');
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('Ingresa un monto válido para retiro.', 'error');
      return;
    }
    setSaving(true);
    try {
      const nextW = Number((activeCashSession.withdrawals + amt).toFixed(2));
      const nextExpected = Number(
        (
          activeCashSession.openingAmount +
          activeCashSession.cashSales -
          activeCashSession.cashExpenses -
          nextW
        ).toFixed(2),
      );

      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.cashSessions.findIndex((c) => c.id === activeCashSession.id);
          if (idx >= 0) {
            draft.cashSessions[idx] = {
              ...draft.cashSessions[idx],
              withdrawals: nextW,
              expectedCash: nextExpected,
            };
          }
          appendLocalAudit(draft, {
            operationType: 'retiro_caja',
            module: 'caja',
            entityId: activeCashSession.id,
            summary: `Retiro de efectivo en ${activeCashSession.code}: ${formatSoles(amt)}.`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        setWithdrawalAmt('');
        showToast('Retiro de efectivo registrado.');
        return;
      }

      if (!user || !profile) return;
      await updateDoc(doc(db, 'cash_sessions', activeCashSession.id), {
        withdrawals: nextW,
        expectedCash: nextExpected,
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        operationType: 'retiro_caja',
        module: 'caja',
        entityId: activeCashSession.id,
        summary: `Retiro de efectivo en ${activeCashSession.code}: ${formatSoles(amt)}.`,
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });
      setWithdrawalAmt('');
      showToast('Retiro de efectivo registrado.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const expectedNow = activeCashSession
    ? Number(
        (
          activeCashSession.openingAmount +
          activeCashSession.cashSales -
          activeCashSession.cashExpenses -
          activeCashSession.withdrawals
        ).toFixed(2),
      )
    : 0;
  const countedNum = Number.parseFloat(countedCashStr || '0');
  const hasCounted = countedCashStr.trim() !== '' && Number.isFinite(countedNum);
  const diffNum = hasCounted ? Number((countedNum - expectedNow).toFixed(2)) : 0;

  const handleCloseCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCashSession) return;
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo o vuelve a ingresar con tu nombre y DNI.', 'error');
      return;
    }
    if (!hasCounted || countedNum < 0) {
      showToast('Ingresa cuánto dinero tienes físicamente en caja.', 'error');
      return;
    }
    if (diffNum !== 0 && !diffExplanation.trim()) {
      showToast('Existe una diferencia de dinero. Escribe una explicación obligatoria.', 'error');
      return;
    }
    setSaving(true);
    try {
      let closingPhotoUrl = '';
      let closingMediaId = '';
      if (closePhoto) {
        if (isLocalMode) {
          const compressed = await compressImageToBlobAndDataUrl(closePhoto, 560, 0.58);
          closingPhotoUrl = compressed.dataUrl;
        } else {
          const up = await uploadEvidencePhoto(closePhoto, 'cash');
          closingPhotoUrl = up.url;
          closingMediaId = up.mediaId;
        }
      }
      const { timeStr } = getLimaNowParts();

      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.cashSessions.findIndex((c) => c.id === activeCashSession.id);
          if (idx >= 0) {
            draft.cashSessions[idx] = {
              ...draft.cashSessions[idx],
              closedAtStr: timeStr.slice(0, 5),
              expectedCash: expectedNow,
              countedCash: Number(countedNum.toFixed(2)),
              difference: diffNum,
              differenceExplanation: diffExplanation.trim().slice(0, 500),
              closingPhotoUrl,
              closingMediaId,
              status: 'pendiente',
            };
          }
          appendLocalAudit(draft, {
            operationType: 'cierre_caja',
            module: 'caja',
            entityId: activeCashSession.id,
            summary: `Cierre de caja ${activeCashSession.code}: esperado ${formatSoles(expectedNow)}, contado ${formatSoles(countedNum)}, dif. ${formatSoles(diffNum)}.`,
            reason: diffExplanation.trim() || undefined,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        showToast(
          todayAttendance?.status === 'pendiente_salida'
            ? 'Cierre guardado. ¡No olvides marcar tu salida en Asistencia!'
            : 'Cierre de caja guardado correctamente.',
        );
        setCountedCashStr('');
        setDiffExplanation('');
        setClosePhoto(null);
        setClosePreview(null);
        return;
      }

      if (!user || !profile) return;
      await updateDoc(doc(db, 'cash_sessions', activeCashSession.id), {
        closedAtStr: timeStr.slice(0, 5),
        expectedCash: expectedNow,
        countedCash: Number(countedNum.toFixed(2)),
        difference: diffNum,
        differenceExplanation: diffExplanation.trim().slice(0, 500),
        closingPhotoUrl,
        closingMediaId,
        status: 'pendiente',
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        operationType: 'cierre_caja',
        module: 'caja',
        entityId: activeCashSession.id,
        summary: `Cierre de caja ${activeCashSession.code}: esperado ${formatSoles(expectedNow)}, contado ${formatSoles(countedNum)}, dif. ${formatSoles(diffNum)}.`,
        reason: diffExplanation.trim() || undefined,
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });
      showToast(
        todayAttendance?.status === 'pendiente_salida'
          ? 'Cierre enviado para revisión. ¡No olvides marcar tu salida en Asistencia!'
          : 'Cierre enviado para revisión y aprobación del BOSS.',
      );
      setCountedCashStr('');
      setDiffExplanation('');
      setClosePhoto(null);
      setClosePreview(null);
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget || !canReviewCash) return;
    if (!isLocalMode && (!user || !profile)) return;
    setSaving(true);
    try {
      const { dateKey, timeStr } = getLimaNowParts();

      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.cashSessions.findIndex((c) => c.id === reviewTarget.id);
          if (idx >= 0) {
            draft.cashSessions[idx] = {
              ...draft.cashSessions[idx],
              status: reviewStatus,
              reviewNote: reviewNote.trim().slice(0, 400),
              reviewedByUid: activeActorId,
              reviewedByName: activeActorName,
              reviewedAtStr: `${dateKey} ${timeStr.slice(0, 5)}`,
            };
          }
          appendLocalAudit(draft, {
            operationType: 'aprobacion_caja',
            module: 'caja',
            entityId: reviewTarget.id,
            summary: `Caja ${reviewTarget.code} marcada como ${STATUS_LABELS[reviewStatus].label}.`,
            reason: reviewNote.trim() || undefined,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        showToast('Estado de cierre actualizado.');
        setReviewTarget(null);
        setReviewNote('');
        return;
      }

      if (!user || !profile) return;
      await updateDoc(doc(db, 'cash_sessions', reviewTarget.id), {
        status: reviewStatus,
        reviewNote: reviewNote.trim().slice(0, 400),
        reviewedByUid: user.uid,
        reviewedByName: activeActorName,
        reviewedAtStr: `${dateKey} ${timeStr.slice(0, 5)}`,
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        operationType: 'aprobacion_caja',
        module: 'caja',
        entityId: reviewTarget.id,
        summary: `Caja ${reviewTarget.code} marcada como ${STATUS_LABELS[reviewStatus].label}.`,
        reason: reviewNote.trim() || undefined,
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });
      showToast('Estado de cierre actualizado.');
      setReviewTarget(null);
      setReviewNote('');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePhoto = (input: string | File) => {
    setClosePhoto(input);
    if (typeof input === 'string') setClosePreview(input);
    else {
      const r = new FileReader();
      r.onload = () => setClosePreview(String(r.result));
      r.readAsDataURL(input);
    }
    setShowCamera(false);
  };

  return (
    <div className="space-y-6">
      {/* Active Shift Card or Open Form */}
      {!activeCashSession ? (
        canOpenCloseCash ? (
          <form
            onSubmit={(e) => void handleOpenCash(e)}
            className="max-w-lg bg-white rounded-3xl border border-[#70452E]/10 p-6 space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#EAF7F5] text-[#379187] flex items-center justify-center">
                <Calculator className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#3B261C]">Apertura de caja</h2>
                <p className="text-xs text-[#70452E]/70">
                  Modalidad: {settings?.cashMode === 'shared' ? 'Caja compartida por turno' : 'Caja individual por colaborador'}
                </p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">
                Monto inicial de efectivo en caja (S/)
              </label>
              <input
                type="number"
                step="0.10"
                min="0"
                required
                value={openingAmount}
                onChange={(e) => setOpeningAmount(e.target.value)}
                className="w-full min-h-[52px] px-4 rounded-2xl border border-[#70452E]/20 text-2xl font-extrabold font-mono tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[50px] rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white font-bold text-sm cursor-pointer"
            >
              {saving ? 'Abriendo...' : 'Abrir caja del turno'}
            </button>
          </form>
        ) : (
          <div className="bg-white rounded-3xl border border-[#70452E]/10 p-8 text-sm text-[#70452E]">
            No tienes permiso para abrir o cerrar caja.
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Live Shift Summary */}
          <div className="xl:col-span-7 bg-white rounded-3xl border border-[#55B8AE]/35 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#3B261C]">
                  Caja activa · {activeCashSession.code}
                </h2>
                <p className="text-xs text-[#70452E]/70">
                  {activeCashSession.collaboratorName} · Apertura: {activeCashSession.openedAtStr} ({formatLimaDisplayDate(activeCashSession.dateKey)})
                </p>
              </div>
              <span className="text-xs font-bold text-[#379187]">ABIERTA</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-2xl bg-[#FFF9F2] border border-[#70452E]/8">
                <div className="text-[11px] text-[#70452E]/70 font-semibold">Monto inicial</div>
                <div className="text-lg font-bold font-mono tabular-nums mt-0.5">{formatSoles(activeCashSession.openingAmount)}</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#EAF7F5]/70 border border-[#55B8AE]/25">
                <div className="text-[11px] text-[#235F59] font-semibold">Ventas efectivo</div>
                <div className="text-lg font-bold font-mono tabular-nums mt-0.5 text-[#1F5650]">{formatSoles(activeCashSession.cashSales)}</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#F5EFF7] border border-[#A77AB4]/25">
                <div className="text-[11px] text-[#5C3D67] font-semibold">Ventas Yape (aparte)</div>
                <div className="text-lg font-bold font-mono tabular-nums mt-0.5 text-[#5C3D67]">{formatSoles(activeCashSession.yapeSales)}</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#FFF9F2] border border-[#70452E]/8">
                <div className="text-[11px] text-[#70452E]/70 font-semibold">Gastos efectivo</div>
                <div className="text-lg font-bold font-mono tabular-nums mt-0.5 text-[#991B1B]">-{formatSoles(activeCashSession.cashExpenses)}</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#FFF9F2] border border-[#70452E]/8">
                <div className="text-[11px] text-[#70452E]/70 font-semibold">Retiros de caja</div>
                <div className="text-lg font-bold font-mono tabular-nums mt-0.5 text-[#991B1B]">-{formatSoles(activeCashSession.withdrawals)}</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#FFF9F2] border border-[#70452E]/8">
                <div className="text-[11px] text-[#70452E]/70 font-semibold">N° de ventas</div>
                <div className="text-lg font-bold font-mono tabular-nums mt-0.5">{activeCashSession.salesCount}</div>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-[#FFF5E9] border border-[#70452E]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#70452E]">EFECTIVO ESPERADO EN CAJA</div>
                <div className="text-[11px] text-[#70452E]/70">
                  Inicial + Ventas efectivo − Gastos efectivo − Retiros (Yape separado)
                </div>
              </div>
              <div className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C]">
                {formatSoles(expectedNow)}
              </div>
            </div>

            {/* Withdrawal box */}
            <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-[#70452E]/10">
              <div className="flex-1 min-w-[160px]">
                <label className="block text-xs font-bold text-[#70452E] mb-1">Registrar retiro / entrega de efectivo (S/)</label>
                <input
                  type="number"
                  step="0.10"
                  min="0.10"
                  value={withdrawalAmt}
                  onChange={(e) => setWithdrawalAmt(e.target.value)}
                  placeholder="0.00"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono"
                />
              </div>
              <button
                type="button"
                disabled={saving || !withdrawalAmt}
                onClick={() => void handleRegisterWithdrawal()}
                className="min-h-[44px] px-4 rounded-2xl bg-[#70452E] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <ArrowDownRight className="w-4 h-4" />
                Registrar retiro
              </button>
            </div>
          </div>

          {/* Closing Form */}
          <form
            onSubmit={(e) => void handleCloseCash(e)}
            className="xl:col-span-5 bg-white rounded-3xl border border-[#70452E]/10 p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-[#F27D9E]" />
              <h3 className="text-base font-bold text-[#3B261C]">Registro de cierre</h3>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">
                ¿Cuánto dinero tienes físicamente en caja? (S/)
              </label>
              <input
                type="number"
                step="0.10"
                min="0"
                required
                value={countedCashStr}
                onChange={(e) => setCountedCashStr(e.target.value)}
                placeholder="0.00"
                className="w-full min-h-[52px] px-4 rounded-2xl border border-[#70452E]/20 text-2xl font-extrabold font-mono tabular-nums"
              />
            </div>

            {hasCounted && (
              <div
                className={`p-4 rounded-2xl border text-center ${
                  diffNum === 0
                    ? 'bg-[#EAF7F5] border-[#55B8AE]/40 text-[#1F5650]'
                    : diffNum > 0
                      ? 'bg-[#FFFBEB] border-[#D97706]/35 text-[#92400E]'
                      : 'bg-[#FEF2F2] border-[#DC2626]/35 text-[#991B1B]'
                }`}
              >
                <div className="text-xs font-bold">
                  {diffNum === 0 ? 'CUADRE EXACTO' : diffNum > 0 ? 'SOBRANTE' : 'FALTANTE'}
                </div>
                <div className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">
                  {diffNum === 0 ? 'S/ 0.00' : `${diffNum > 0 ? '+' : ''}${formatSoles(diffNum)}`}
                </div>
              </div>
            )}

            {hasCounted && diffNum !== 0 && (
              <div>
                <label className="block text-xs font-bold text-[#991B1B] mb-1">
                  Explicación obligatoria de la diferencia *
                </label>
                <textarea
                  rows={3}
                  required
                  value={diffExplanation}
                  onChange={(e) => setDiffExplanation(e.target.value)}
                  placeholder="Explica el motivo del sobrante o faltante..."
                  className="w-full p-3 rounded-2xl border border-[#DC2626]/30 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">
                Foto del dinero contado / cierre (opcional)
              </label>
              {closePreview ? (
                <div className="relative rounded-2xl overflow-hidden border border-[#70452E]/15">
                  <img src={closePreview} alt="Cierre caja" className="w-full max-h-36 object-contain bg-[#FFF9F2]" />
                  <button type="button" onClick={() => { setClosePhoto(null); setClosePreview(null); }} className="absolute top-2 right-2 w-8 h-8 rounded-xl bg-black/65 text-white flex items-center justify-center cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setShowCamera(true)} className="min-h-[42px] rounded-2xl bg-[#FFF5E9] border border-[#70452E]/15 text-xs font-semibold text-[#70452E] inline-flex items-center justify-center gap-1.5 cursor-pointer">
                    <Camera className="w-4 h-4" />
                    Cámara
                  </button>
                  <button type="button" onClick={() => fileRef.current?.click()} className="min-h-[42px] rounded-2xl bg-white border border-[#70452E]/15 text-xs font-semibold text-[#70452E] inline-flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-4 h-4" />
                    Subir
                  </button>
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhoto(f); }} />
            </div>

            <button
              type="submit"
              disabled={saving || !hasCounted}
              className="w-full min-h-[50px] rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
            >
              <CheckCircle2 className="w-5 h-5" />
              Enviar cierre de caja
            </button>
          </form>
        </div>
      )}

      {/* History & BOSS Approvals */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 overflow-x-auto">
        <h3 className="text-base font-bold text-[#3B261C] mb-4">
          {canReviewCash ? 'Todos los cuadres de caja' : 'Mis cierres de caja'} ({cashSessions.length})
        </h3>
        {cashSessions.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#70452E]/65">No hay jornadas registradas.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                <th className="py-2.5 pr-3">Fecha / Código</th>
                <th className="py-2.5 pr-3">Colaborador</th>
                <th className="py-2.5 pr-3 text-right">Inicial</th>
                <th className="py-2.5 pr-3 text-right">Efec. ventas</th>
                <th className="py-2.5 pr-3 text-right">Yape</th>
                <th className="py-2.5 pr-3 text-right">Esperado</th>
                <th className="py-2.5 pr-3 text-right">Contado</th>
                <th className="py-2.5 pr-3 text-right">Diferencia</th>
                <th className="py-2.5 pr-3">Foto</th>
                <th className="py-2.5 text-right">Estado / Revisión</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {cashSessions.map((c) => {
                const st = STATUS_LABELS[c.status];
                return (
                  <tr key={c.id} className="hover:bg-[#FFF9F2]">
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold">{c.code}</div>
                      <div className="text-[11px] font-mono text-[#70452E]/65">
                        {formatLimaDisplayDate(c.dateKey)} · {c.openedAtStr}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-xs font-semibold text-[#3B261C] whitespace-nowrap">{c.collaboratorName}</td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs">{formatSoles(c.openingAmount)}</td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs">{formatSoles(c.cashSales)}</td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs text-[#5C3D67]">{formatSoles(c.yapeSales)}</td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs font-semibold">{formatSoles(c.expectedCash)}</td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs">
                      {c.countedCash !== undefined ? formatSoles(c.countedCash) : '—'}
                    </td>
                    <td className={`py-3 pr-3 text-right font-mono tabular-nums text-xs font-bold ${
                      !c.difference ? 'text-[#15803D]' : c.difference < 0 ? 'text-[#DC2626]' : 'text-[#B45309]'
                    }`}>
                      {c.difference !== undefined ? formatSoles(c.difference) : '—'}
                    </td>
                    <td className="py-3 pr-3">
                      <EvidencePhotoButton url={c.closingPhotoUrl} mediaId={c.closingMediaId} label="Ver" />
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex flex-col items-end gap-1">
                        <span className={`text-xs ${st.cls}`}>{st.label}</span>
                        {canReviewCash && c.status !== 'abierta' && (
                          <button
                            onClick={() => {
                              setReviewTarget(c);
                              setReviewStatus(c.status === 'pendiente' ? 'aprobado' : c.status);
                              setReviewNote(c.reviewNote ?? '');
                            }}
                            className="text-[11px] font-bold text-[#379187] hover:underline cursor-pointer"
                          >
                            Revisar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {showCamera && (
        <CameraCaptureModal
          title="Foto del dinero contado / cierre"
          facingMode="environment"
          onCapture={handlePhoto}
          onClose={() => setShowCamera(false)}
        />
      )}

      {reviewTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={(e) => void handleReviewSubmit(e)} className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-[#3B261C]">Revisar cierre {reviewTarget.code}</h3>
            <p className="text-xs text-[#70452E]">
              {reviewTarget.collaboratorName} · Esperado: <strong>{formatSoles(reviewTarget.expectedCash)}</strong> · Contado: <strong>{formatSoles(reviewTarget.countedCash ?? 0)}</strong> · Diferencia: <strong>{formatSoles(reviewTarget.difference ?? 0)}</strong>
            </p>
            {reviewTarget.differenceExplanation && (
              <div className="p-3 rounded-2xl bg-[#FFF5E9] text-xs text-[#70452E]">
                <strong>Explicación del colaborador:</strong> {reviewTarget.differenceExplanation}
              </div>
            )}
            <select value={reviewStatus} onChange={(e) => setReviewStatus(e.target.value as CashStatus)} className="w-full min-h-[44px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white">
              <option value="aprobado">Aprobado</option>
              <option value="observado">Observado</option>
              <option value="requiere_aclaracion">Requiere aclaración</option>
            </select>
            <textarea rows={3} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Observaciones del BOSS..." className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewTarget(null)} className="min-h-[42px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] cursor-pointer">Cancelar</button>
              <button type="submit" disabled={saving} className="min-h-[42px] px-5 rounded-2xl bg-[#55B8AE] text-white text-sm font-bold cursor-pointer">Guardar revisión</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
