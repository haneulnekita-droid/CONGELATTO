import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, PackagePlus, Upload, X } from 'lucide-react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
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
import {
  SUPPLY_UNITS,
  type PaymentMethod,
  type SupplyUnit,
} from '../../types/index.ts';

interface Props {
  preselect?: { targetType: 'product' | 'supply'; targetId: string } | null;
  onClearPreselect?: () => void;
}

export const StockEntriesView: React.FC<Props> = ({ preselect, onClearPreselect }) => {
  const { user, profile, isBoss, isLocalMode, activeActorId, activeActorName, canRegisterEntries } = useAuth();
  const { products, supplies, stockEntries, activeCashSession } = useData();
  const { showToast } = useToast();

  const [targetType, setTargetType] = useState<'product' | 'supply'>('supply');
  const [targetId, setTargetId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<string>('litros');
  const [unitCost, setUnitCost] = useState('');
  const [supplier, setSupplier] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(getLimaNowParts().dateKey);
  const [expiryDate, setExpiryDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo');
  const [notes, setNotes] = useState('');
  const [photoInput, setPhotoInput] = useState<string | File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (preselect) {
      setTargetType(preselect.targetType);
      setTargetId(preselect.targetId);
      onClearPreselect?.();
    }
  }, [preselect, onClearPreselect]);

  const list = targetType === 'product' ? products : supplies;

  useEffect(() => {
    if (!targetId && list.length > 0) {
      setTargetId(list[0].id);
      setUnit(list[0].unit);
    } else if (targetId) {
      const found = list.find((i) => i.id === targetId);
      if (found) setUnit(found.unit);
      else if (list.length > 0) {
        setTargetId(list[0].id);
        setUnit(list[0].unit);
      }
    }
  }, [targetType, list, targetId]);

  if (!isBoss && !canRegisterEntries) {
    return (
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center">
        <p className="text-sm font-semibold text-[#70452E]">
          No tienes autorización para registrar ingresos. Solicita permiso al administrador (BOSS).
        </p>
      </div>
    );
  }

  const qtyNum = Number.parseFloat(quantity || '0') || 0;
  const costNum = Number.parseFloat(unitCost || '0') || 0;
  const totalCost = Number((qtyNum * costNum).toFixed(2));

  const handlePhoto = (input: string | File) => {
    setPhotoInput(input);
    if (typeof input === 'string') {
      setPhotoPreview(input);
    } else {
      const r = new FileReader();
      r.onload = () => setPhotoPreview(String(r.result));
      r.readAsDataURL(input);
    }
    setShowCamera(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLocalMode && (!user || !profile)) return;
    if (!targetId) {
      showToast('Selecciona un producto o insumo.', 'error');
      return;
    }
    if (qtyNum <= 0) {
      showToast('Ingresa una cantidad mayor a 0.', 'error');
      return;
    }
    const targetItem = list.find((i) => i.id === targetId);
    if (!targetItem) return;

    setSubmitting(true);
    try {
      let receiptUrl = '';
      let receiptMediaId = '';
      if (photoInput) {
        if (isLocalMode) {
          const compressed = await compressImageToBlobAndDataUrl(photoInput, 560, 0.58);
          receiptUrl = compressed.dataUrl;
        } else {
          const up = await uploadEvidencePhoto(photoInput, 'receipt');
          receiptUrl = up.url;
          receiptMediaId = up.mediaId;
        }
      }

      const { dateKey, timeStr } = getLimaNowParts();
      const entryId = safeDocId('ing');
      const entryCode = generateCode('ING');
      const expenseId = totalCost > 0 ? safeDocId('gas') : '';

      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const arr = targetType === 'product' ? draft.products : draft.supplies;
          const idx = arr.findIndex((item) => item.id === targetId);
          if (idx < 0) throw new Error('El producto o insumo ya no existe.');
          const prevStock = Number(arr[idx].stock ?? 0);
          const newStock = Number((prevStock + qtyNum).toFixed(4));
          arr[idx] = {
            ...arr[idx],
            stock: newStock,
            entryDate: purchaseDate || dateKey,
            ...(expiryDate ? { expiryDate } : {}),
          } as typeof arr[number];

          draft.stockEntries = [
            {
              id: entryId,
              code: entryCode,
              targetType,
              targetId,
              targetName: targetItem.name,
              quantity: qtyNum,
              unit,
              unitCost: costNum,
              totalCost,
              supplier: supplier.trim().slice(0, 120),
              purchaseDate: purchaseDate || dateKey,
              expiryDate,
              paymentMethod,
              receiptUrl,
              receiptMediaId,
              receivedByUid: activeActorId,
              receivedByName: activeActorName,
              notes: notes.trim().slice(0, 500),
              linkedExpenseId: expenseId,
              dateKey,
              timeStr,
            },
            ...draft.stockEntries,
          ];

          draft.movements = [
            {
              id: safeDocId('mov'),
              code: generateCode('MOV'),
              targetType,
              targetId,
              targetName: targetItem.name,
              movementType: 'entrada',
              previousStock: prevStock,
              qtyIn: qtyNum,
              qtyOut: 0,
              resultingStock: newStock,
              unit,
              reason: `Ingreso ${entryCode}${supplier ? ` (${supplier})` : ''}`,
              dateKey,
              timeStr,
              userUid: activeActorId,
              userName: activeActorName,
              refId: entryId,
            },
            ...draft.movements,
          ];

          if (expenseId && totalCost > 0) {
            const cashIdx = activeCashSession
              ? draft.cashSessions.findIndex((c) => c.id === activeCashSession.id && c.status === 'abierta')
              : -1;
            draft.expenses = [
              {
                id: expenseId,
                code: generateCode('CMP'),
                concept: `Compra: ${targetItem.name}`,
                category: 'Compra de insumos',
                description: `${qtyNum} ${unit} × ${formatSoles(costNum)}${supplier ? ` · ${supplier}` : ''}`,
                quantity: qtyNum,
                amount: totalCost,
                dateKey,
                timeStr,
                paymentMethod,
                isInventoryPurchase: true,
                linkedEntryId: entryId,
                cashSessionId: cashIdx >= 0 ? draft.cashSessions[cashIdx].id : '',
                receiptUrl,
                receiptMediaId,
                responsibleUid: activeActorId,
                responsibleName: activeActorName,
                notes: notes.trim().slice(0, 400),
                status: 'activo',
              },
              ...draft.expenses,
            ];

            if (cashIdx >= 0) {
              const cash = draft.cashSessions[cashIdx];
              const nextCashExp =
                paymentMethod === 'efectivo'
                  ? Number((cash.cashExpenses + totalCost).toFixed(2))
                  : cash.cashExpenses;
              const nextYapeExp =
                paymentMethod === 'yape'
                  ? Number((cash.yapeExpenses + totalCost).toFixed(2))
                  : cash.yapeExpenses;
              draft.cashSessions[cashIdx] = {
                ...cash,
                cashExpenses: nextCashExp,
                yapeExpenses: nextYapeExp,
                expectedCash: Number(
                  (cash.openingAmount + cash.cashSales - nextCashExp - cash.withdrawals).toFixed(2),
                ),
              };
            }
          }

          appendLocalAudit(draft, {
            operationType: 'ingreso_stock',
            module: 'ingresos',
            entityId: entryId,
            summary: `Ingreso ${entryCode}: +${qtyNum} ${unit} de ${targetItem.name} (${formatSoles(totalCost)}).`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });

        showToast(`¡Ingreso ${entryCode} registrado! Stock actualizado.`);
        setQuantity('');
        setUnitCost('');
        setSupplier('');
        setExpiryDate('');
        setNotes('');
        setPhotoInput(null);
        setPhotoPreview(null);
        return;
      }

      if (!user || !profile) return;
      const colName = targetType === 'product' ? 'products' : 'supplies';

      await runTransaction(db, async (tx) => {
        // ALL READS FIRST
        const tRef = doc(db, colName, targetId);
        const tSnap = await tx.get(tRef);
        if (!tSnap.exists()) throw new Error('El producto o insumo ya no existe.');
        const prevStock = Number(tSnap.data().stock ?? 0);
        const newStock = Number((prevStock + qtyNum).toFixed(4));

        let cashSnapData: Record<string, unknown> | null = null;
        if (expenseId && totalCost > 0 && activeCashSession) {
          const cRef = doc(db, 'cash_sessions', activeCashSession.id);
          const cSnap = await tx.get(cRef);
          if (cSnap.exists() && cSnap.data().status === 'abierta') {
            cashSnapData = cSnap.data() as Record<string, unknown>;
          }
        }

        // ALL WRITES AFTER READS
        const updatePayload: Record<string, unknown> = {
          stock: newStock,
          entryDate: purchaseDate || dateKey,
          updatedAt: serverTimestamp(),
        };
        if (expiryDate && targetType === 'supply') updatePayload.expiryDate = expiryDate;
        if (isBoss && expiryDate && targetType === 'product') updatePayload.expiryDate = expiryDate;
        tx.update(tRef, updatePayload);

        tx.set(doc(db, 'stock_entries', entryId), {
          code: entryCode,
          targetType,
          targetId,
          targetName: targetItem.name,
          quantity: qtyNum,
          unit,
          unitCost: costNum,
          totalCost,
          supplier: supplier.trim().slice(0, 120),
          purchaseDate: purchaseDate || dateKey,
          expiryDate,
          paymentMethod,
          receiptUrl,
          receiptMediaId,
          receivedByUid: user.uid,
          receivedByName: activeActorName,
          notes: notes.trim().slice(0, 500),
          linkedExpenseId: expenseId,
          dateKey,
          timeStr,
          createdAt: serverTimestamp(),
        });

        tx.set(doc(db, 'inventory_movements', safeDocId('mov')), {
          code: generateCode('MOV'),
          targetType,
          targetId,
          targetName: targetItem.name,
          movementType: 'entrada',
          previousStock: prevStock,
          qtyIn: qtyNum,
          qtyOut: 0,
          resultingStock: newStock,
          unit,
          reason: `Ingreso ${entryCode}${supplier ? ` (${supplier})` : ''}`,
          dateKey,
          timeStr,
          userUid: user.uid,
          userName: activeActorName,
          refId: entryId,
          createdAt: serverTimestamp(),
        });

        if (expenseId && totalCost > 0) {
          tx.set(doc(db, 'expenses', expenseId), {
            code: generateCode('CMP'),
            concept: `Compra: ${targetItem.name}`,
            category: 'Compra de insumos',
            description: `${qtyNum} ${unit} × ${formatSoles(costNum)}${supplier ? ` · ${supplier}` : ''}`,
            quantity: qtyNum,
            amount: totalCost,
            dateKey,
            timeStr,
            paymentMethod,
            isInventoryPurchase: true,
            linkedEntryId: entryId,
            cashSessionId: cashSnapData && activeCashSession ? activeCashSession.id : '',
            receiptUrl,
            receiptMediaId,
            responsibleUid: user.uid,
            responsibleName: activeActorName,
            notes: notes.trim().slice(0, 400),
            status: 'activo',
            createdAt: serverTimestamp(),
          });

          if (cashSnapData && activeCashSession) {
            const nextCashExp =
              paymentMethod === 'efectivo'
                ? Number((Number(cashSnapData.cashExpenses || 0) + totalCost).toFixed(2))
                : Number(cashSnapData.cashExpenses || 0);
            const nextYapeExp =
              paymentMethod === 'yape'
                ? Number((Number(cashSnapData.yapeExpenses || 0) + totalCost).toFixed(2))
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
        }
      });

      await logAudit({
        operationType: 'ingreso_stock',
        module: 'ingresos',
        entityId: entryId,
        summary: `Ingreso ${entryCode}: +${qtyNum} ${unit} de ${targetItem.name} (${formatSoles(totalCost)}).`,
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });

      showToast(`¡Ingreso ${entryCode} registrado! Stock actualizado.`);
      setQuantity('');
      setUnitCost('');
      setSupplier('');
      setExpiryDate('');
      setNotes('');
      setPhotoInput(null);
      setPhotoPreview(null);
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="xl:col-span-5 bg-white rounded-3xl border border-[#70452E]/10 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#EAF7F5] text-[#379187] flex items-center justify-center">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#3B261C]">REGISTRAR INGRESO</h2>
              <p className="text-xs text-[#70452E]/70">Aumenta stock y conserva el historial de compras</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setTargetType('supply');
                setTargetId('');
              }}
              className={`min-h-[44px] rounded-2xl text-sm font-bold border cursor-pointer ${
                targetType === 'supply'
                  ? 'bg-[#EAF7F5] border-[#55B8AE] text-[#1F5650]'
                  : 'bg-white border-[#70452E]/15 text-[#70452E]'
              }`}
            >
              Insumos
            </button>
            <button
              type="button"
              onClick={() => {
                setTargetType('product');
                setTargetId('');
              }}
              className={`min-h-[44px] rounded-2xl text-sm font-bold border cursor-pointer ${
                targetType === 'product'
                  ? 'bg-[#FDEEF2] border-[#F27D9E] text-[#C8436B]'
                  : 'bg-white border-[#70452E]/15 text-[#70452E]'
              }`}
            >
              Productos terminados
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">
              {targetType === 'supply' ? 'Seleccionar insumo' : 'Seleccionar producto'}
            </label>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full min-h-[46px] px-3.5 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm"
            >
              {list.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} (actual: {it.stock} {it.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Cantidad *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="Ej. 10"
                className="w-full min-h-[46px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Unidad</label>
              {targetType === 'supply' ? (
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as SupplyUnit)}
                  className="w-full min-h-[46px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white"
                >
                  {SUPPLY_UNITS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              ) : (
                <input
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full min-h-[46px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm"
                />
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Precio unitario (S/)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                placeholder="0.00"
                className="w-full min-h-[46px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Pago</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full min-h-[46px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white"
              >
                <option value="efectivo">Efectivo</option>
                <option value="yape">Yape</option>
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#FFF5E9] flex items-center justify-between">
            <span className="text-xs font-bold text-[#70452E]">COSTO TOTAL CALCULADO</span>
            <span className="text-xl font-extrabold font-mono tabular-nums text-[#3B261C]">
              {formatSoles(totalCost)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[#70452E] mb-1">Proveedor</label>
              <input value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Ej. Distribuidora local" className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Fecha compra</label>
              <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Vencimiento</label>
              <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">Foto de boleta o comprobante</label>
            {photoPreview ? (
              <div className="relative rounded-2xl overflow-hidden border border-[#70452E]/15 bg-[#FFF9F2]">
                <img src={photoPreview} alt="Comprobante" className="w-full max-h-40 object-contain" />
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
                  className="min-h-[44px] rounded-2xl bg-[#FFF5E9] border border-[#70452E]/15 text-xs font-semibold text-[#70452E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Tomar foto
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="min-h-[44px] rounded-2xl bg-white border border-[#70452E]/15 text-xs font-semibold text-[#70452E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Subir imagen
                </button>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhoto(f); }} />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">Observaciones</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm" />
          </div>

          <button
            type="submit"
            disabled={submitting || list.length === 0}
            className="w-full min-h-[50px] rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="w-5 h-5" />
            {submitting ? 'Guardando ingreso...' : 'Confirmar ingreso'}
          </button>
        </form>

        {/* Entries History */}
        <div className="xl:col-span-7 bg-white rounded-3xl border border-[#70452E]/10 p-5 overflow-x-auto">
          <h3 className="text-base font-bold text-[#3B261C] mb-4">
            Historial de ingresos ({stockEntries.length})
          </h3>
          {stockEntries.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#70452E]/65">Aún no se han registrado ingresos.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                  <th className="py-2.5 pr-3">Código / Fecha</th>
                  <th className="py-2.5 pr-3">Artículo</th>
                  <th className="py-2.5 pr-3 text-right">Cantidad</th>
                  <th className="py-2.5 pr-3 text-right">Total</th>
                  <th className="py-2.5 pr-3">Proveedor</th>
                  <th className="py-2.5 pr-3">Boleta</th>
                  <th className="py-2.5">Recibió</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#70452E]/8">
                {stockEntries.map((en) => (
                  <tr key={en.id} className="hover:bg-[#FFF9F2]">
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold">{en.code}</div>
                      <div className="text-[11px] font-mono text-[#70452E]/65">
                        {formatLimaDisplayDate(en.dateKey)} · {en.timeStr.slice(0, 5)}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-bold text-xs text-[#3B261C]">{en.targetName}</div>
                      <div className="text-[11px] text-[#70452E]/65">
                        {en.targetType === 'product' ? 'Producto' : 'Insumo'}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap">
                      +{en.quantity} {en.unit}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs font-bold whitespace-nowrap">
                      {formatSoles(en.totalCost)}
                    </td>
                    <td className="py-3 pr-3 text-xs text-[#70452E]/80">{en.supplier || '—'}</td>
                    <td className="py-3 pr-3">
                      <EvidencePhotoButton url={en.receiptUrl} mediaId={en.receiptMediaId} label="Ver boleta" />
                    </td>
                    <td className="py-3 text-xs text-[#70452E] whitespace-nowrap">{en.receivedByName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {showCamera && (
        <CameraCaptureModal
          title="Fotografía de boleta / comprobante"
          facingMode="environment"
          onCapture={handlePhoto}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  );
};
