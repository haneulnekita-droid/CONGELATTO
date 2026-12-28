import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, PackagePlus, Sparkles, Upload, X } from 'lucide-react';
import { doc, runTransaction, serverTimestamp, writeBatch } from 'firebase/firestore';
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
import { PRESET_EXTRA_SUPPLIES } from '../../lib/seedData.ts';
import { resolveStockAlert } from '../../lib/stockAlerts.ts';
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

type QuickRestockGroup =
  | 'todos'
  | 'helado_litro'
  | 'paletas'
  | 'adoquines'
  | 'toppings'
  | 'limpieza'
  | 'otros';

const QUICK_GROUPS: { id: QuickRestockGroup; label: string; targetType: 'supply' | 'product' }[] = [
  { id: 'todos', label: 'Todos', targetType: 'supply' },
  { id: 'helado_litro', label: 'Helado por litro', targetType: 'supply' },
  { id: 'paletas', label: 'Paletas (unid.)', targetType: 'product' },
  { id: 'adoquines', label: 'Adoquines (unid.)', targetType: 'product' },
  { id: 'toppings', label: 'Toppings', targetType: 'supply' },
  { id: 'limpieza', label: 'Limpieza', targetType: 'supply' },
  { id: 'otros', label: 'Otros insumos', targetType: 'supply' },
];

export const StockEntriesView: React.FC<Props> = ({ preselect, onClearPreselect }) => {
  const { user, profile, isBoss, isLocalMode, activeActorId, activeActorName } = useAuth();
  const { products, supplies, stockEntries, stockAlerts, activeCashSession } = useData();
  const { showToast } = useToast();

  const [quickGroup, setQuickGroup] = useState<QuickRestockGroup>('todos');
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
  const [loadingPresets, setLoadingPresets] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (preselect) {
      setQuickGroup('todos');
      setTargetType(preselect.targetType);
      setTargetId(preselect.targetId);
      onClearPreselect?.();
    }
  }, [preselect, onClearPreselect]);

  const missingExtraPresets = useMemo(() => {
    const existingIds = new Set(supplies.map((s) => s.id));
    const existingNames = new Set(supplies.map((s) => s.name.trim().toLowerCase()));
    return PRESET_EXTRA_SUPPLIES.filter(
      (p) => !existingIds.has(p.id) && !existingNames.has(p.name.trim().toLowerCase()),
    );
  }, [supplies]);

  const list = useMemo(() => {
    if (targetType === 'product') {
      if (quickGroup === 'paletas') return products.filter((p) => p.category === 'PALETAS');
      if (quickGroup === 'adoquines') return products.filter((p) => p.category === 'ADOQUINES');
      return products;
    }
    if (quickGroup === 'helado_litro') return supplies.filter((s) => s.category === 'Helados por litro');
    if (quickGroup === 'toppings') return supplies.filter((s) => s.category === 'Toppings');
    if (quickGroup === 'limpieza') return supplies.filter((s) => s.category === 'Limpieza');
    if (quickGroup === 'otros') {
      return supplies.filter(
        (s) => !['Helados por litro', 'Toppings', 'Limpieza'].includes(s.category),
      );
    }
    return supplies;
  }, [targetType, quickGroup, products, supplies]);

  useEffect(() => {
    if (list.length === 0) {
      setTargetId('');
      return;
    }
    const found = list.find((i) => i.id === targetId);
    if (found) {
      setUnit(found.unit);
    } else {
      setTargetId(list[0].id);
      setUnit(list[0].unit);
    }
  }, [list, targetId]);

  if (!isBoss) {
    return (
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center">
        <p className="text-sm font-semibold text-[#70452E]">
          El abastecimiento y ajuste de stock es exclusivo del administrador (BOSS).
          Si algún producto se está terminando, avísale desde <strong>Alertas de stock</strong>.
        </p>
      </div>
    );
  }

  const handleLoadExtraPresets = async () => {
    if (missingExtraPresets.length === 0) return;
    setLoadingPresets(true);
    try {
      const { dateKey } = getLimaNowParts();
      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          for (const s of missingExtraPresets) {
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
              responsibleUid: activeActorId,
              responsibleName: activeActorName,
              active: true,
            });
          }
          draft.supplies.sort((a, b) => a.name.localeCompare(b.name));
          appendLocalAudit(draft, {
            operationType: 'inicializar_insumos_base',
            module: 'ingresos',
            entityId: 'supplies_presets',
            summary: `Agregados ${missingExtraPresets.length} insumos base (helados por litro, toppings y limpieza).`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
      } else if (user && profile) {
        const batch = writeBatch(db);
        for (const s of missingExtraPresets) {
          batch.set(
            doc(db, 'supplies', s.id),
            {
              name: s.name,
              category: s.category,
              stock: s.stock,
              unit: s.unit,
              minStock: s.minStock,
              purchaseCost: s.purchaseCost,
              supplier: s.supplier,
              entryDate: dateKey,
              responsibleUid: user.uid,
              responsibleName: activeActorName,
              active: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
        }
        await batch.commit();
        await logAudit({
          operationType: 'inicializar_insumos_base',
          module: 'ingresos',
          entityId: 'supplies_presets',
          summary: `Agregados ${missingExtraPresets.length} insumos base (helados por litro, toppings y limpieza).`,
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
      }
      showToast(`¡Se cargaron ${missingExtraPresets.length} artículos base (limpieza, litros y toppings)!`, 'success');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudieron cargar los insumos base.'), 'error');
    } finally {
      setLoadingPresets(false);
    }
  };

  const qtyNum = Number.parseFloat(quantity || '0') || 0;
  const costNum = Math.max(0, Number.parseFloat(unitCost || '0') || 0);
  const totalCost = Number((qtyNum * costNum).toFixed(2));
  const selectedItem = list.find((i) => i.id === targetId);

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
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo.', 'error');
      return;
    }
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
              reason: `Abastecimiento ${entryCode}${supplier ? ` (${supplier})` : ''}`,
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
                concept: `Abastecimiento: ${targetItem.name}`,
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
            summary: `Abastecimiento ${entryCode}: +${qtyNum} ${unit} de ${targetItem.name} (${formatSoles(totalCost)}).`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
      } else {
        if (!user || !profile) return;
        const colName = targetType === 'product' ? 'products' : 'supplies';

        await runTransaction(db, async (tx) => {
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

          const updatePayload: Record<string, unknown> = {
            stock: newStock,
            entryDate: purchaseDate || dateKey,
            updatedAt: serverTimestamp(),
          };
          if (expiryDate) updatePayload.expiryDate = expiryDate;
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
            reason: `Abastecimiento ${entryCode}${supplier ? ` (${supplier})` : ''}`,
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
              concept: `Abastecimiento: ${targetItem.name}`,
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
          summary: `Abastecimiento ${entryCode}: +${qtyNum} ${unit} de ${targetItem.name} (${formatSoles(totalCost)}).`,
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
      }

      // Auto-resolve matching pending collaborator alerts
      const matchingAlerts = stockAlerts.filter(
        (a) => a.status === 'pendiente' && a.targetId === targetId,
      );
      for (const ma of matchingAlerts) {
        await resolveStockAlert({
          alert: ma,
          reviewerUid: isLocalMode ? activeActorId : user?.uid || activeActorId,
          reviewerName: activeActorName,
          reviewerEmail: profile?.email,
          isLocalMode,
        }).catch(() => {
          // non-fatal alert auto-resolve
        });
      }

      showToast(
        matchingAlerts.length > 0
          ? `¡Stock actualizado (+${qtyNum} ${unit}) y ${matchingAlerts.length} alerta(s) marcada(s) atendida!`
          : `¡Abastecimiento ${entryCode} registrado (+${qtyNum} ${unit})!`,
        'success',
      );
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
    <div className="space-y-5">
      {/* 1-Tap Loader for Cleaning, Liters & Toppings */}
      {missingExtraPresets.length > 0 && (
        <div className="bg-[#FFF5E9] rounded-3xl border border-[#F27D9E]/35 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-[#3B261C]">
              Cargar limpieza, helados por litro y toppings base
            </h3>
            <p className="text-xs text-[#70452E]/80 mt-0.5">
              Faltan <strong>{missingExtraPresets.length}</strong> artículos (Detergente, Poet, Limpiavidrios, Lejía, helados por litro, toppings y más).
            </p>
          </div>
          <button
            type="button"
            disabled={loadingPresets}
            onClick={() => void handleLoadExtraPresets()}
            className="min-h-[44px] px-4 rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {loadingPresets ? 'Cargando...' : 'Cargar ahora'}
          </button>
        </div>
      )}

      {/* Quick Category Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_GROUPS.map((g) => {
          const active = quickGroup === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                setQuickGroup(g.id);
                setTargetType(g.targetType);
                setTargetId('');
              }}
              className={`min-h-[38px] px-4 rounded-full text-xs font-extrabold border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#379187] border-[#379187] text-white'
                  : 'bg-white border-[#70452E]/15 text-[#70452E] hover:bg-[#EAF7F5]'
              }`}
            >
              {g.label}
            </button>
          );
        })}
      </div>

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
              <h2 className="text-base font-extrabold text-[#3B261C]">REGISTRAR ABASTECIMIENTO</h2>
              <p className="text-xs text-[#70452E]/70">Por litro, unidad de paleta/adoquín, toppings o limpieza</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setTargetType('supply');
                if (quickGroup === 'paletas' || quickGroup === 'adoquines') setQuickGroup('todos');
                setTargetId('');
              }}
              className={`min-h-[42px] rounded-2xl text-xs sm:text-sm font-bold border cursor-pointer ${
                targetType === 'supply'
                  ? 'bg-[#EAF7F5] border-[#55B8AE] text-[#1F5650]'
                  : 'bg-white border-[#70452E]/15 text-[#70452E]'
              }`}
            >
              Insumos / Litros / Limpieza
            </button>
            <button
              type="button"
              onClick={() => {
                setTargetType('product');
                if (!['todos', 'paletas', 'adoquines'].includes(quickGroup)) setQuickGroup('todos');
                setTargetId('');
              }}
              className={`min-h-[42px] rounded-2xl text-xs sm:text-sm font-bold border cursor-pointer ${
                targetType === 'product'
                  ? 'bg-[#FDEEF2] border-[#F27D9E] text-[#C8436B]'
                  : 'bg-white border-[#70452E]/15 text-[#70452E]'
              }`}
            >
              Productos (Paletas / Adoq.)
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">
              {targetType === 'supply' ? 'Seleccionar insumo / material' : 'Seleccionar producto'}
            </label>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full min-h-[46px] px-3.5 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm font-semibold"
            >
              {list.length === 0 ? (
                <option value="">Sin artículos en esta categoría</option>
              ) : (
                list.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} (actual: {it.stock} {it.unit})
                  </option>
                ))
              )}
            </select>
            {selectedItem && (
              <div className="mt-1.5 text-[11px] font-semibold text-[#1F5650]">
                Stock actual: <strong className="font-mono">{selectedItem.stock} {selectedItem.unit}</strong>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">
                Cantidad ({unit}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="Ej. 10"
                className="w-full min-h-[46px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono font-bold"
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
              <label className="block text-xs font-bold text-[#70452E] mb-1">
                Precio unitario (opcional S/)
              </label>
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
            <span className="text-xs font-bold text-[#70452E]">COSTO TOTAL</span>
            <span className="text-xl font-extrabold font-mono tabular-nums text-[#3B261C]">
              {formatSoles(totalCost)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[#70452E] mb-1">Proveedor</label>
              <input
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Ej. Distribuidora local"
                className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Fecha compra</label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Vencimiento</label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">Foto de boleta (opcional)</label>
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
            <label className="block text-xs font-bold text-[#70452E] mb-1">Observaciones</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Opcional"
              className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || list.length === 0}
            className="w-full min-h-[50px] rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="w-5 h-5" />
            {submitting ? 'Guardando abastecimiento...' : 'Confirmar abastecimiento'}
          </button>
        </form>

        {/* Entries History */}
        <div className="xl:col-span-7 bg-white rounded-3xl border border-[#70452E]/10 p-5 overflow-x-auto">
          <h3 className="text-base font-bold text-[#3B261C] mb-4">
            Historial de abastecimiento ({stockEntries.length})
          </h3>
          {stockEntries.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#70452E]/65">Aún no se han registrado abastecimientos.</p>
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
                  <th className="py-2.5">Registró</th>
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
