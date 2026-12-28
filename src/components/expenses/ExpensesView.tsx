import React, { useMemo, useRef, useState } from 'react';
import { Ban, Camera, Flag, Receipt, Upload, X } from 'lucide-react';
import { doc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, logAudit, uploadEvidencePhoto } from '../../lib/firebase.ts';
import { submitDeletionRequest } from '../../lib/deletionRequests.ts';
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
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type PaymentMethod,
} from '../../types/index.ts';

const QUICK_EXPENSES: { label: string; concept: string; category: ExpenseCategory }[] = [
  { label: 'Hielo', concept: 'Compra de hielo', category: 'Compra de insumos' },
  { label: 'Azúcar', concept: 'Azúcar blanca', category: 'Compra de insumos' },
  { label: 'Leche', concept: 'Leche fresca', category: 'Compra de insumos' },
  { label: 'Frutas', concept: 'Frutas / pulpa', category: 'Compra de insumos' },
  { label: 'Vasos / Conos', concept: 'Vasos y conos descartables', category: 'Materiales' },
  { label: 'Limpieza', concept: 'Útiles de limpieza', category: 'Limpieza' },
  { label: 'Pasaje', concept: 'Movilidad / pasaje', category: 'Transporte' },
];

export const ExpensesView: React.FC = () => {
  const {
    user,
    profile,
    isBoss,
    isLocalMode,
    canRegisterExpenses,
    activeActorId,
    activeActorName,
    activeActorDni,
  } = useAuth();
  const { expenses, supplies, activeCashSession, deletionRequests } = useData();
  const { showToast } = useToast();

  const [concept, setConcept] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Compra de insumos');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo');
  const [linkToSupply, setLinkToSupply] = useState(false);
  const [selectedSupplyId, setSelectedSupplyId] = useState('');
  const [notes, setNotes] = useState('');
  const [photoInput, setPhotoInput] = useState<string | File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [period, setPeriod] = useState<'dia' | 'semana' | 'mes' | 'todos'>('dia');
  const [voidTarget, setVoidTarget] = useState<Expense | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [requestTarget, setRequestTarget] = useState<Expense | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const canAddStock = isBoss && supplies.length > 0;
  const shouldLinkStock = category === 'Compra de insumos' && linkToSupply && canAddStock;

  const filtered = useMemo(() => {
    const today = getLimaNowParts().dateKey;
    const month = today.slice(0, 7);
    const todayTime = new Date(`${today}T00:00:00Z`).getTime();
    return expenses.filter((e) => {
      if (period === 'dia') return e.dateKey === today;
      if (period === 'mes') return e.dateKey.startsWith(month);
      if (period === 'semana') {
        const t = new Date(`${e.dateKey}T00:00:00Z`).getTime();
        return todayTime - t <= 6 * 86400000 && todayTime - t >= 0;
      }
      return true;
    });
  }, [expenses, period]);

  const activeOperational = useMemo(
    () =>
      filtered
        .filter((e) => e.status === 'activo' && !e.isInventoryPurchase)
        .reduce((acc, e) => acc + e.amount, 0),
    [filtered],
  );
  const activePurchases = useMemo(
    () =>
      filtered
        .filter((e) => e.status === 'activo' && e.isInventoryPurchase)
        .reduce((acc, e) => acc + e.amount, 0),
    [filtered],
  );

  if (!isLocalMode && !isBoss && !canRegisterExpenses) {
    return (
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center">
        <p className="text-sm font-semibold text-[#70452E]">
          No tienes autorización para registrar gastos. Solicita permiso al administrador (BOSS).
        </p>
      </div>
    );
  }

  const handlePhoto = (input: string | File) => {
    setPhotoInput(input);
    if (typeof input === 'string') setPhotoPreview(input);
    else {
      const r = new FileReader();
      r.onload = () => setPhotoPreview(String(r.result));
      r.readAsDataURL(input);
    }
    setShowCamera(false);
  };

  const handleQuickPreset = (preset: { concept: string; category: ExpenseCategory }) => {
    setConcept(preset.concept);
    setCategory(preset.category);
    if (preset.category === 'Compra de insumos' && supplies.length > 0 && !selectedSupplyId) {
      const lower = preset.concept.toLowerCase();
      const matched = supplies.find(
        (s) =>
          s.name.toLowerCase().includes(lower.split(' ')[0]) ||
          lower.includes(s.name.toLowerCase().split(' ')[0]),
      );
      if (matched) setSelectedSupplyId(matched.id);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo o vuelve a ingresar con tu nombre y DNI.', 'error');
      return;
    }
    const amt = Number.parseFloat(amount || '0');
    if (!concept.trim() || !Number.isFinite(amt) || amt <= 0) {
      showToast('Completa qué compraste o gastaste y un monto mayor a S/ 0.00.', 'error');
      return;
    }
    const qtyNum = Number.parseFloat(quantity || '0');
    if (shouldLinkStock) {
      if (!selectedSupplyId) {
        showToast('Selecciona el insumo al que deseas sumar stock.', 'error');
        return;
      }
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        showToast('Ingresa la cantidad comprada para sumar al inventario.', 'error');
        return;
      }
    }

    setSubmitting(true);
    try {
      const { dateKey, timeStr } = getLimaNowParts();
      const expId = safeDocId('gas');
      const expCode = generateCode(category === 'Compra de insumos' ? 'CMP' : 'GAS');
      const isInvPurchase = shouldLinkStock || category === 'Compra de insumos';
      const targetSupply = shouldLinkStock ? supplies.find((s) => s.id === selectedSupplyId) : null;
      const entryId = targetSupply ? safeDocId('ing') : '';

      if (isLocalMode) {
        let receiptUrl = '';
        if (photoInput) {
          const compressed = await compressImageToBlobAndDataUrl(photoInput, 560, 0.58);
          receiptUrl = compressed.dataUrl;
        }

        updateLocalSnapshot((draft) => {
          const openCash = draft.cashSessions.find((c) => c.status === 'abierta');

          draft.expenses = [
            {
              id: expId,
              code: expCode,
              concept: concept.trim().slice(0, 120),
              category,
              description: description.trim().slice(0, 400),
              ...(Number.isFinite(qtyNum) && qtyNum > 0 ? { quantity: qtyNum } : {}),
              amount: Number(amt.toFixed(2)),
              dateKey,
              timeStr,
              paymentMethod,
              isInventoryPurchase: isInvPurchase,
              ...(entryId ? { linkedEntryId: entryId } : {}),
              cashSessionId: openCash?.id ?? '',
              receiptUrl,
              receiptMediaId: '',
              responsibleUid: activeActorId,
              responsibleName: activeActorName,
              notes: notes.trim().slice(0, 400),
              status: 'activo',
            },
            ...draft.expenses,
          ];

          if (targetSupply && qtyNum > 0) {
            const idx = draft.supplies.findIndex((s) => s.id === targetSupply.id);
            if (idx !== -1) {
              const prevStock = Number(draft.supplies[idx].stock ?? 0);
              const newStock = Number((prevStock + qtyNum).toFixed(4));
              draft.supplies[idx] = { ...draft.supplies[idx], stock: newStock, entryDate: dateKey };
              const entryCode = generateCode('ING');
              draft.stockEntries = [
                {
                  id: entryId,
                  code: entryCode,
                  targetType: 'supply',
                  targetId: targetSupply.id,
                  targetName: targetSupply.name,
                  quantity: qtyNum,
                  unit: targetSupply.unit,
                  unitCost: Number((amt / qtyNum).toFixed(2)),
                  totalCost: Number(amt.toFixed(2)),
                  purchaseDate: dateKey,
                  paymentMethod,
                  receiptUrl,
                  receiptMediaId: '',
                  receivedByUid: activeActorId,
                  receivedByName: activeActorName,
                  notes: notes.trim().slice(0, 400),
                  linkedExpenseId: expId,
                  dateKey,
                  timeStr,
                },
                ...draft.stockEntries,
              ];
              draft.movements = [
                {
                  id: safeDocId('mov'),
                  code: generateCode('MOV'),
                  targetType: 'supply',
                  targetId: targetSupply.id,
                  targetName: targetSupply.name,
                  movementType: 'entrada',
                  previousStock: prevStock,
                  qtyIn: qtyNum,
                  qtyOut: 0,
                  resultingStock: newStock,
                  unit: targetSupply.unit,
                  reason: `Compra rápida desde Gastos (${expCode})`,
                  dateKey,
                  timeStr,
                  userUid: activeActorId,
                  userName: activeActorName,
                  refId: entryId,
                },
                ...draft.movements,
              ];
            }
          }

          if (openCash) {
            const idx = draft.cashSessions.findIndex((c) => c.id === openCash.id);
            if (idx !== -1) {
              const nextCashExp =
                paymentMethod === 'efectivo'
                  ? Number((openCash.cashExpenses + amt).toFixed(2))
                  : openCash.cashExpenses;
              const nextYapeExp =
                paymentMethod === 'yape'
                  ? Number((openCash.yapeExpenses + amt).toFixed(2))
                  : openCash.yapeExpenses;
              draft.cashSessions[idx] = {
                ...openCash,
                cashExpenses: nextCashExp,
                yapeExpenses: nextYapeExp,
                expectedCash: Number(
                  (
                    openCash.openingAmount +
                    openCash.cashSales -
                    nextCashExp -
                    openCash.withdrawals
                  ).toFixed(2),
                ),
              };
            }
          }

          appendLocalAudit(draft, {
            operationType: 'gasto',
            module: 'gastos',
            entityId: expId,
            summary: `Gasto ${expCode}: ${concept.trim()} (${formatSoles(amt)}, ${paymentMethod}) · ${activeActorName}`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
      } else {
        // Cloud Mode (Firestore)
        let receiptUrl = '';
        let receiptMediaId = '';
        if (photoInput) {
          const up = await uploadEvidencePhoto(photoInput, 'receipt');
          receiptUrl = up.url;
          receiptMediaId = up.mediaId;
        }

        await runTransaction(db, async (tx) => {
          // ALL READS FIRST
          let cashSnapData: Record<string, unknown> | null = null;
          if (activeCashSession) {
            const cRef = doc(db, 'cash_sessions', activeCashSession.id);
            const cSnap = await tx.get(cRef);
            if (cSnap.exists() && cSnap.data().status === 'abierta') {
              cashSnapData = cSnap.data() as Record<string, unknown>;
            }
          }
          let prevSupStock = 0;
          let canUpdateSupply = false;
          if (targetSupply && qtyNum > 0) {
            const sRef = doc(db, 'supplies', targetSupply.id);
            const sSnap = await tx.get(sRef);
            if (sSnap.exists()) {
              prevSupStock = Number(sSnap.data().stock ?? 0);
              canUpdateSupply = true;
            }
          }

          // ALL WRITES AFTER READS
          tx.set(doc(db, 'expenses', expId), {
            code: expCode,
            concept: concept.trim().slice(0, 120),
            category,
            description: description.trim().slice(0, 400),
            ...(Number.isFinite(qtyNum) && qtyNum > 0 ? { quantity: qtyNum } : {}),
            amount: Number(amt.toFixed(2)),
            dateKey,
            timeStr,
            paymentMethod,
            isInventoryPurchase: isInvPurchase,
            ...(canUpdateSupply && entryId ? { linkedEntryId: entryId } : {}),
            cashSessionId: cashSnapData && activeCashSession ? activeCashSession.id : '',
            receiptUrl,
            receiptMediaId,
            responsibleUid: user!.uid,
            responsibleName: activeActorName,
            notes: notes.trim().slice(0, 400),
            status: 'activo',
            createdAt: serverTimestamp(),
          });

          if (targetSupply && canUpdateSupply && qtyNum > 0) {
            const newStock = Number((prevSupStock + qtyNum).toFixed(4));
            tx.update(doc(db, 'supplies', targetSupply.id), {
              stock: newStock,
              entryDate: dateKey,
              updatedAt: serverTimestamp(),
            });
            tx.set(doc(db, 'stock_entries', entryId), {
              code: generateCode('ING'),
              targetType: 'supply',
              targetId: targetSupply.id,
              targetName: targetSupply.name,
              quantity: qtyNum,
              unit: targetSupply.unit,
              unitCost: Number((amt / qtyNum).toFixed(2)),
              totalCost: Number(amt.toFixed(2)),
              purchaseDate: dateKey,
              paymentMethod,
              receiptUrl,
              receiptMediaId,
              receivedByUid: user!.uid,
              receivedByName: activeActorName,
              notes: notes.trim().slice(0, 400),
              linkedExpenseId: expId,
              dateKey,
              timeStr,
              createdAt: serverTimestamp(),
            });
            tx.set(doc(db, 'inventory_movements', safeDocId('mov')), {
              code: generateCode('MOV'),
              targetType: 'supply',
              targetId: targetSupply.id,
              targetName: targetSupply.name,
              movementType: 'entrada',
              previousStock: prevSupStock,
              qtyIn: qtyNum,
              qtyOut: 0,
              resultingStock: newStock,
              unit: targetSupply.unit,
              reason: `Compra rápida desde Gastos (${expCode})`,
              dateKey,
              timeStr,
              userUid: user!.uid,
              userName: activeActorName,
              refId: entryId,
              createdAt: serverTimestamp(),
            });
          }

          if (cashSnapData && activeCashSession) {
            const nextCashExp =
              paymentMethod === 'efectivo'
                ? Number((Number(cashSnapData.cashExpenses || 0) + amt).toFixed(2))
                : Number(cashSnapData.cashExpenses || 0);
            const nextYapeExp =
              paymentMethod === 'yape'
                ? Number((Number(cashSnapData.yapeExpenses || 0) + amt).toFixed(2))
                : Number(cashSnapData.yapeExpenses || 0);
            tx.update(doc(db, 'cash_sessions', activeCashSession.id), {
              cashExpenses: nextCashExp,
              yapeExpenses: nextYapeExp,
              expectedCash: Number(
                (
                  Number(cashSnapData.openingAmount || 0) +
                  Number(cashSnapData.cashSales || 0) -
                  nextCashExp -
                  Number(cashSnapData.withdrawals || 0)
                ).toFixed(2),
              ),
              updatedAt: serverTimestamp(),
            });
          }
        });

        await logAudit({
          operationType: 'gasto',
          module: 'gastos',
          entityId: expId,
          summary: `Gasto ${expCode}: ${concept.trim()} (${formatSoles(amt)}, ${paymentMethod}) · ${activeActorName}.`,
          userUid: user!.uid,
          userName: activeActorName,
          userEmail: profile?.email,
        });
      }

      showToast(
        targetSupply
          ? `¡Gasto registrado y +${qtyNum} ${targetSupply.unit} sumados a ${targetSupply.name}!`
          : '¡Gasto del día registrado correctamente!',
        'success',
      );
      setConcept('');
      setDescription('');
      setQuantity('');
      setAmount('');
      setNotes('');
      setLinkToSupply(false);
      setPhotoInput(null);
      setPhotoPreview(null);
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoid = async () => {
    if (!voidTarget || !isBoss || !voidReason.trim()) return;
    try {
      const { dateKey, timeStr } = getLimaNowParts();
      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.expenses.findIndex((ex) => ex.id === voidTarget.id);
          if (idx !== -1) {
            draft.expenses[idx] = {
              ...draft.expenses[idx],
              status: 'anulado',
              voidReason: voidReason.trim().slice(0, 300),
              voidedByUid: activeActorId,
              voidedByName: activeActorName,
              voidedAt: `${dateKey} ${timeStr}`,
            };
          }
          appendLocalAudit(draft, {
            operationType: 'anulacion_gasto',
            module: 'gastos',
            entityId: voidTarget.id,
            summary: `Gasto ${voidTarget.code} anulado (${formatSoles(voidTarget.amount)}).`,
            reason: voidReason.trim(),
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
      } else {
        if (!user || !profile) return;
        await updateDoc(doc(db, 'expenses', voidTarget.id), {
          status: 'anulado',
          voidReason: voidReason.trim().slice(0, 300),
          voidedByUid: user.uid,
          voidedByName: activeActorName,
          voidedAt: `${dateKey} ${timeStr}`,
        });
        await logAudit({
          operationType: 'anulacion_gasto',
          module: 'gastos',
          entityId: voidTarget.id,
          summary: `Gasto ${voidTarget.code} anulado (${formatSoles(voidTarget.amount)}).`,
          reason: voidReason.trim(),
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
      }
      showToast('Gasto anulado conservando historial.');
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    }
  };

  const pendingExpenseRequestIds = useMemo(
    () =>
      new Set(
        deletionRequests
          .filter((r) => r.targetCollection === 'expenses' && r.status === 'pendiente')
          .map((r) => r.targetId),
      ),
    [deletionRequests],
  );

  const handleRequestDeletion = async () => {
    if (!requestTarget) return;
    if (requestReason.trim().length < 3) {
      showToast('Explica el motivo del error (mínimo 3 caracteres).', 'error');
      return;
    }
    setRequestSubmitting(true);
    try {
      await submitDeletionRequest({
        targetCollection: 'expenses',
        targetId: requestTarget.id,
        targetCode: requestTarget.code,
        targetSummary: `${requestTarget.concept} (${requestTarget.category})`,
        targetAmount: requestTarget.amount,
        targetPaymentMethod: requestTarget.paymentMethod,
        reason: requestReason,
        requestedByUid: isLocalMode ? activeActorId : user!.uid,
        requestedByName: activeActorName,
        requestedByDni: activeActorDni,
        userEmail: profile?.email,
        isLocalMode,
      });
      showToast(`Solicitud enviada al BOSS para ${requestTarget.code}.`, 'success');
      setRequestTarget(null);
      setRequestReason('');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setRequestSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Totals Strip separating Supplies Purchases vs Operational Expenses */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-3xl border border-[#55B8AE]/30 p-5">
          <div className="text-xs font-bold text-[#235F59]">Compras de insumos del período</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">
            {formatSoles(activePurchases)}
          </div>
          <div className="text-xs text-[#70452E]/65 mt-1">Hielo, leche, azúcar, frutas y más</div>
        </div>
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5">
          <div className="text-xs font-bold text-[#70452E]/70">Otros gastos operativos</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">
            {formatSoles(activeOperational)}
          </div>
          <div className="text-xs text-[#70452E]/65 mt-1">Transporte, limpieza, materiales, servicios</div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="xl:col-span-5 bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#FDEEF2] text-[#D95980] flex items-center justify-center shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#3B261C]">Registrar gasto o compra del día</h2>
              <p className="text-xs text-[#70452E]/70">
                Registrado por <strong>{activeActorName}</strong>
              </p>
            </div>
          </div>

          {/* Quick-tap chips for daily purchases */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-[#70452E]/70">
              Accesos rápidos (toca para rellenar):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_EXPENSES.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => handleQuickPreset(q)}
                  className={`min-h-[34px] px-3 rounded-full border text-xs font-bold transition-colors cursor-pointer ${
                    concept === q.concept
                      ? 'bg-[#FDEEF2] border-[#F27D9E] text-[#C8436B]'
                      : 'bg-[#FFF9F2] border-[#70452E]/15 text-[#70452E] hover:bg-[#FFF5E9]'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">
              ¿Qué compraste o en qué se gastó? *
            </label>
            <input
              required
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              placeholder="Ej. Bolsa de hielo, leche, vasos, pasaje..."
              className="w-full min-h-[46px] px-3.5 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#F27D9E]/35"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">Categoría</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="w-full min-h-[46px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">
                ¿Cuánto costó? (S/) *
              </label>
              <input
                type="number"
                step="0.10"
                min="0.10"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full min-h-[48px] px-3.5 rounded-2xl border border-[#70452E]/20 text-lg font-extrabold font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">¿Cómo se pagó?</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full min-h-[48px] px-3 rounded-2xl border border-[#70452E]/20 text-sm font-semibold bg-white"
              >
                <option value="efectivo">Efectivo (caja)</option>
                <option value="yape">Yape</option>
              </select>
            </div>
          </div>

          {/* Optional direct stock linking for supply purchases */}
          {category === 'Compra de insumos' && canAddStock && (
            <div className="p-3.5 rounded-2xl bg-[#EAF7F5]/70 border border-[#55B8AE]/35 space-y-3">
              <label className="flex items-center gap-2.5 text-xs font-bold text-[#1F5650] cursor-pointer">
                <input
                  type="checkbox"
                  checked={linkToSupply}
                  onChange={(e) => {
                    setLinkToSupply(e.target.checked);
                    if (e.target.checked && !selectedSupplyId && supplies[0]) {
                      setSelectedSupplyId(supplies[0].id);
                    }
                  }}
                  className="w-4 h-4 accent-[#55B8AE]"
                />
                <span>También sumar al stock de mi inventario</span>
              </label>
              {linkToSupply && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={selectedSupplyId}
                    onChange={(e) => setSelectedSupplyId(e.target.value)}
                    className="sm:col-span-2 min-h-[42px] px-3 rounded-xl border border-[#55B8AE]/40 text-xs bg-white font-semibold"
                  >
                    {supplies.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.stock} {s.unit})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    placeholder="Cant."
                    className="min-h-[42px] px-3 rounded-xl border border-[#55B8AE]/40 text-xs font-mono bg-white"
                  />
                </div>
              )}
            </div>
          )}

          {!shouldLinkStock && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Cantidad (opc.)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="Ej. 2"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Detalle (opc.)</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ej. 2 bolsas"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">
              Foto de boleta o Yape (opcional)
            </label>
            {photoPreview ? (
              <div className="relative rounded-2xl overflow-hidden border border-[#70452E]/15 bg-[#FFF9F2]">
                <img src={photoPreview} alt="Comprobante gasto" className="w-full max-h-36 object-contain" />
                <button
                  type="button"
                  onClick={() => {
                    setPhotoInput(null);
                    setPhotoPreview(null);
                  }}
                  className="absolute top-2 right-2 w-8 h-8 rounded-xl bg-black/65 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowCamera(true)}
                  className="min-h-[42px] rounded-2xl bg-[#FFF5E9] border border-[#70452E]/15 text-xs font-semibold text-[#70452E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Cámara
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="min-h-[42px] rounded-2xl bg-white border border-[#70452E]/15 text-xs font-semibold text-[#70452E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Subir
                </button>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handlePhoto(f);
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">Observaciones (opc.)</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Comprado en bodega de la esquina"
              className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm"
            />
          </div>

          {activeCashSession && paymentMethod === 'efectivo' && (
            <p className="text-[11px] text-[#1F5650] bg-[#EAF7F5] rounded-xl px-3 py-2">
              Este gasto en efectivo se descontará automáticamente de tu caja abierta ({activeCashSession.code}).
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[50px] rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white font-extrabold text-sm disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? 'Guardando...'
              : `Registrar gasto${amount && Number(amount) > 0 ? ` · ${formatSoles(Number(amount))}` : ''}`}
          </button>
        </form>

        <div className="xl:col-span-7 bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold text-[#3B261C]">
              Gastos registrados ({filtered.length})
            </h3>
            <div className="flex gap-1 p-1 bg-[#FFF5E9] rounded-2xl">
              {([['dia', 'Hoy'], ['semana', '7 días'], ['mes', 'Mes'], ['todos', 'Todos']] as const).map(
                ([k, lbl]) => (
                  <button
                    key={k}
                    onClick={() => setPeriod(k)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-bold cursor-pointer ${
                      period === k ? 'bg-white text-[#3B261C] shadow-xs' : 'text-[#70452E]/70'
                    }`}
                  >
                    {lbl}
                  </button>
                ),
              )}
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#70452E]/65">
              No hay gastos registrados en este período.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                  <th className="py-2.5 pr-3">Fecha / Hora</th>
                  <th className="py-2.5 pr-3">Concepto / Registró</th>
                  <th className="py-2.5 pr-3">Categoría</th>
                  <th className="py-2.5 pr-3">Pago</th>
                  <th className="py-2.5 pr-3">Foto</th>
                  <th className="py-2.5 pr-3 text-right">Importe</th>
                  <th className="py-2.5 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#70452E]/8">
                {filtered.map((ex) => (
                  <tr
                    key={ex.id}
                    className={`hover:bg-[#FFF9F2] ${ex.status === 'anulado' ? 'opacity-55' : ''}`}
                  >
                    <td className="py-3 pr-3 font-mono text-xs whitespace-nowrap text-[#70452E]/80">
                      {formatLimaDisplayDate(ex.dateKey)} · {ex.timeStr.slice(0, 5)}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-bold text-xs text-[#3B261C]">{ex.concept}</div>
                      <div className="text-[11px] text-[#70452E]/65">
                        Registrado por <strong>{ex.responsibleName}</strong>
                        {ex.linkedEntryId ? ' · Sumado a stock' : ''}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-xs text-[#70452E] whitespace-nowrap">
                      {ex.category}
                    </td>
                    <td className="py-3 pr-3 text-xs font-semibold capitalize whitespace-nowrap">
                      {ex.paymentMethod}
                    </td>
                    <td className="py-3 pr-3">
                      <EvidencePhotoButton url={ex.receiptUrl} mediaId={ex.receiptMediaId} label="Ver" />
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums font-bold text-xs whitespace-nowrap">
                      {formatSoles(ex.amount)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {ex.status === 'anulado' ? (
                        <span className="text-xs font-bold text-[#DC2626]">Anulado</span>
                      ) : isBoss ? (
                        <button
                          onClick={() => {
                            setVoidTarget(ex);
                            setVoidReason('');
                          }}
                          title="Anular gasto"
                          className="p-1.5 rounded-lg text-[#991B1B]/70 hover:bg-[#FEF2F2] cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      ) : pendingExpenseRequestIds.has(ex.id) ? (
                        <span className="text-[11px] font-bold text-[#92400E] bg-[#FFFBEB] border border-[#D97706]/25 px-2 py-0.5 rounded-full">
                          Revisión BOSS
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setRequestTarget(ex);
                            setRequestReason('');
                          }}
                          title="Solicitar eliminación por error"
                          className="px-2 py-1 rounded-lg bg-[#FFF5E9] hover:bg-[#FDEEF2] text-[#C8436B] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Flag className="w-3 h-3" />
                          Error
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {showCamera && (
        <CameraCaptureModal
          title="Comprobante de gasto"
          facingMode="environment"
          onCapture={handlePhoto}
          onClose={() => setShowCamera(false)}
        />
      )}

      {voidTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-[#3B261C]">Anular {voidTarget.code}</h3>
            <textarea
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Motivo obligatorio..."
              className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setVoidTarget(null)}
                className="min-h-[42px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={() => void handleVoid()}
                className="min-h-[42px] px-5 rounded-2xl bg-[#DC2626] text-white text-sm font-bold cursor-pointer"
              >
                Anular
              </button>
            </div>
          </div>
        </div>
      )}
      {requestTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-[#3B261C]">
              Pedir eliminación de {requestTarget.code}
            </h3>
            <p className="text-sm text-[#70452E]/80">
              Se enviará al <strong>BOSS</strong> para autorizar la anulación de{' '}
              <strong>{formatSoles(requestTarget.amount)}</strong> ({requestTarget.concept}).
            </p>
            <textarea
              rows={3}
              maxLength={400}
              value={requestReason}
              onChange={(e) => setRequestReason(e.target.value)}
              placeholder="Ej. Monto equivocado o gasto duplicado..."
              className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="min-h-[42px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={requestSubmitting}
                onClick={() => void handleRequestDeletion()}
                className="min-h-[42px] px-5 rounded-2xl bg-[#F27D9E] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
              >
                {requestSubmitting ? 'Enviando...' : 'Enviar al BOSS'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
