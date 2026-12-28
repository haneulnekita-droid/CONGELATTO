import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Edit3,
  MinusCircle,
  PackagePlus,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, logAudit } from '../../lib/firebase.ts';
import {
  formatSoles,
  generateCode,
  getLimaNowParts,
  getSafeErrorMessage,
  safeDocId,
} from '../../lib/format.ts';
import { appendLocalAudit, updateLocalSnapshot } from '../../lib/localStore.ts';
import { PRESET_EXTRA_SUPPLIES } from '../../lib/seedData.ts';
import { submitStockAlert } from '../../lib/stockAlerts.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { useToast } from '../common/Toast.tsx';
import { SUPPLY_UNITS, type Supply, type SupplyUnit } from '../../types/index.ts';

interface Props {
  onRegisterEntry: (targetType: 'product' | 'supply', targetId: string) => void;
}

const CLEANING_PRESETS = PRESET_EXTRA_SUPPLIES.filter((s) => s.category === 'Limpieza');

function cleaningStatus(stock: number, minStock: number) {
  if (stock <= 0) {
    return {
      label: 'Agotado',
      badge: 'bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/25',
      card: 'border-[#DC2626]/35',
    };
  }
  if (stock <= minStock) {
    return {
      label: 'Se termina',
      badge: 'bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/25',
      card: 'border-[#DC2626]/30',
    };
  }
  if (stock <= Math.ceil(minStock * 1.35)) {
    return {
      label: 'Por bajar',
      badge: 'bg-[#FFFBEB] text-[#B45309] border-[#D97706]/30',
      card: 'border-[#D97706]/30',
    };
  }
  return {
    label: 'Suficiente',
    badge: 'bg-[#EAF7F5] text-[#1F5650] border-[#55B8AE]/30',
    card: 'border-[#70452E]/10',
  };
}

export const CleaningView: React.FC<Props> = ({ onRegisterEntry }) => {
  const { user, profile, isBoss, isLocalMode, activeActorId, activeActorName, activeActorDni } = useAuth();
  const { supplies, stockAlerts } = useData();
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [alertingId, setAlertingId] = useState<string | null>(null);
  const [loadingPresets, setLoadingPresets] = useState(false);

  // Collaborator custom alert form
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUrgency, setCustomUrgency] = useState<'bajo' | 'agotado'>('bajo');
  const [customNote, setCustomNote] = useState('');
  const [sendingCustom, setSendingCustom] = useState(false);

  // BOSS create/edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supply | null>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<SupplyUnit>('litros');
  const [stock, setStock] = useState('1');
  const [minStock, setMinStock] = useState('0.5');
  const [purchaseCost, setPurchaseCost] = useState('0');
  const [supplier, setSupplier] = useState('');
  const [saving, setSaving] = useState(false);

  // BOSS deduct/use modal
  const [useTarget, setUseTarget] = useState<Supply | null>(null);
  const [useQty, setUseQty] = useState('');
  const [useReason, setUseReason] = useState('Uso diario de limpieza');
  const [deducting, setDeducting] = useState(false);

  // BOSS delete confirm
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const cleaningItems = useMemo(
    () =>
      supplies
        .filter((s) => s.active && s.category === 'Limpieza')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [supplies],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cleaningItems;
    return cleaningItems.filter(
      (s) => s.name.toLowerCase().includes(q) || (s.supplier || '').toLowerCase().includes(q),
    );
  }, [cleaningItems, search]);

  const missingPresets = useMemo(() => {
    const existingIds = new Set(supplies.map((s) => s.id));
    const existingNames = new Set(supplies.map((s) => s.name.trim().toLowerCase()));
    return CLEANING_PRESETS.filter(
      (p) => !existingIds.has(p.id) && !existingNames.has(p.name.trim().toLowerCase()),
    );
  }, [supplies]);

  const pendingTargetIds = useMemo(() => {
    const set = new Set<string>();
    for (const a of stockAlerts) {
      if (a.status === 'pendiente' && a.targetId) set.add(a.targetId);
    }
    return set;
  }, [stockAlerts]);

  const lowCount = cleaningItems.filter((s) => s.stock <= Math.ceil(s.minStock * 1.35)).length;
  const healthyCount = cleaningItems.length - lowCount;

  const handleLoadPresets = async () => {
    if (!isBoss || missingPresets.length === 0) return;
    setLoadingPresets(true);
    try {
      const { dateKey } = getLimaNowParts();
      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          for (const s of missingPresets) {
            draft.supplies.push({
              id: s.id,
              name: s.name,
              category: 'Limpieza',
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
            operationType: 'inicializar_limpieza',
            module: 'limpieza',
            entityId: 'cleaning_presets',
            summary: `Cargados ${missingPresets.length} productos base de limpieza.`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
      } else if (user && profile) {
        const batch = writeBatch(db);
        for (const s of missingPresets) {
          batch.set(
            doc(db, 'supplies', s.id),
            {
              name: s.name,
              category: 'Limpieza',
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
          operationType: 'inicializar_limpieza',
          module: 'limpieza',
          entityId: 'cleaning_presets',
          summary: `Cargados ${missingPresets.length} productos base de limpieza.`,
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
      }
      showToast(`¡Se cargaron ${missingPresets.length} productos de limpieza!`, 'success');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo cargar la lista base de limpieza.'), 'error');
    } finally {
      setLoadingPresets(false);
    }
  };

  const handleQuickAlert = async (item: Supply) => {
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo.', 'error');
      return;
    }
    setAlertingId(item.id);
    try {
      await submitStockAlert({
        targetType: 'supply',
        targetId: item.id,
        targetName: item.name,
        category: 'Limpieza',
        urgency: item.stock <= 0 ? 'agotado' : 'bajo',
        currentStock: item.stock,
        unit: item.unit,
        reportedByUid: isLocalMode ? activeActorId : user?.uid || activeActorId,
        reportedByName: activeActorName,
        reportedByDni: activeActorDni || undefined,
        userEmail: profile?.email,
        isLocalMode,
      });
      showToast(`¡Avisaste al BOSS sobre ${item.name}!`, 'success');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo enviar la alerta.'), 'error');
    } finally {
      setAlertingId(null);
    }
  };

  const handleCustomAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo.', 'error');
      return;
    }
    if (customName.trim().length < 2) {
      showToast('Escribe qué producto de limpieza se está terminando.', 'error');
      return;
    }
    setSendingCustom(true);
    try {
      await submitStockAlert({
        targetType: 'otro',
        targetName: customName.trim(),
        category: 'Limpieza',
        urgency: customUrgency,
        note: customNote,
        reportedByUid: isLocalMode ? activeActorId : user?.uid || activeActorId,
        reportedByName: activeActorName,
        reportedByDni: activeActorDni || undefined,
        userEmail: profile?.email,
        isLocalMode,
      });
      showToast(`¡Alerta enviada al BOSS: ${customName.trim()}!`, 'success');
      setCustomName('');
      setCustomNote('');
      setCustomUrgency('bajo');
      setCustomOpen(false);
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo enviar la alerta.'), 'error');
    } finally {
      setSendingCustom(false);
    }
  };

  const openModal = (item: Supply | null) => {
    setEditing(item);
    setName(item?.name ?? '');
    setUnit(item?.unit ?? 'litros');
    setStock(item ? String(item.stock) : '1');
    setMinStock(item ? String(item.minStock) : '0.5');
    setPurchaseCost(item ? String(item.purchaseCost) : '0');
    setSupplier(item?.supplier ?? '');
    setModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBoss) return;
    if (!name.trim()) {
      showToast('Escribe el nombre del producto de limpieza.', 'error');
      return;
    }
    setSaving(true);
    try {
      const { dateKey } = getLimaNowParts();
      const id = editing?.id ?? safeDocId('lim');
      const payload = {
        name: name.trim().slice(0, 120),
        category: 'Limpieza',
        stock: Math.max(0, Number.parseFloat(stock || '0') || 0),
        unit,
        minStock: Math.max(0, Number.parseFloat(minStock || '0') || 0),
        purchaseCost: Math.max(0, Number.parseFloat(purchaseCost || '0') || 0),
        supplier: supplier.trim().slice(0, 120),
        entryDate: editing?.entryDate ?? dateKey,
        responsibleUid: editing?.responsibleUid ?? (user?.uid || activeActorId),
        responsibleName: editing?.responsibleName ?? activeActorName,
        active: true,
      };
      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.supplies.findIndex((s) => s.id === id);
          if (idx >= 0) draft.supplies[idx] = { id, ...payload };
          else draft.supplies.push({ id, ...payload });
          draft.supplies.sort((a, b) => a.name.localeCompare(b.name));
          return draft;
        });
      } else if (user && profile) {
        if (editing) {
          await updateDoc(doc(db, 'supplies', id), { ...payload, updatedAt: serverTimestamp() });
        } else {
          await setDoc(doc(db, 'supplies', id), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await logAudit({
          operationType: editing ? 'editar_limpieza' : 'crear_limpieza',
          module: 'limpieza',
          entityId: id,
          summary: `${editing ? 'Editado' : 'Agregado'} producto de limpieza: ${payload.name}.`,
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
      }
      showToast(editing ? 'Producto de limpieza actualizado.' : 'Producto de limpieza agregado.', 'success');
      setModalOpen(false);
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo guardar el producto.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeductUse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBoss || !useTarget) return;
    const qtyNum = Number.parseFloat(useQty || '0');
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      showToast('Ingresa una cantidad mayor a 0.', 'error');
      return;
    }
    setDeducting(true);
    try {
      const { dateKey, timeStr } = getLimaNowParts();
      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.supplies.findIndex((s) => s.id === useTarget.id);
          if (idx < 0) return draft;
          const prev = Number(draft.supplies[idx].stock ?? 0);
          const next = Math.max(0, Number((prev - qtyNum).toFixed(4)));
          draft.supplies[idx] = { ...draft.supplies[idx], stock: next };
          draft.movements = [
            {
              id: safeDocId('mov'),
              code: generateCode('MOV'),
              targetType: 'supply',
              targetId: useTarget.id,
              targetName: useTarget.name,
              movementType: 'consumo',
              previousStock: prev,
              qtyIn: 0,
              qtyOut: qtyNum,
              resultingStock: next,
              unit: useTarget.unit,
              reason: useReason.trim() || 'Uso de limpieza',
              dateKey,
              timeStr,
              userUid: activeActorId,
              userName: activeActorName,
            },
            ...draft.movements,
          ];
          return draft;
        });
      } else if (user && profile) {
        await runTransaction(db, async (tx) => {
          const ref = doc(db, 'supplies', useTarget.id);
          const snap = await tx.get(ref);
          if (!snap.exists()) throw new Error('El producto ya no existe.');
          const prev = Number(snap.data().stock ?? 0);
          const next = Math.max(0, Number((prev - qtyNum).toFixed(4)));
          tx.update(ref, { stock: next, updatedAt: serverTimestamp() });
          tx.set(doc(db, 'inventory_movements', safeDocId('mov')), {
            code: generateCode('MOV'),
            targetType: 'supply',
            targetId: useTarget.id,
            targetName: useTarget.name,
            movementType: 'consumo',
            previousStock: prev,
            qtyIn: 0,
            qtyOut: qtyNum,
            resultingStock: next,
            unit: useTarget.unit,
            reason: (useReason.trim() || 'Uso de limpieza').slice(0, 200),
            dateKey,
            timeStr,
            userUid: user.uid,
            userName: activeActorName,
            createdAt: serverTimestamp(),
          });
        });
        await logAudit({
          operationType: 'consumo_limpieza',
          module: 'limpieza',
          entityId: useTarget.id,
          summary: `Consumo de limpieza: -${qtyNum} ${useTarget.unit} de ${useTarget.name}.`,
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
      }
      showToast(`Consumo registrado: -${qtyNum} ${useTarget.unit} de ${useTarget.name}.`, 'success');
      setUseTarget(null);
      setUseQty('');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo descontar el consumo.'), 'error');
    } finally {
      setDeducting(false);
    }
  };

  const handleDelete = async (item: Supply) => {
    if (!isBoss) return;
    try {
      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          draft.supplies = draft.supplies.filter((s) => s.id !== item.id);
          return draft;
        });
      } else if (user && profile) {
        await deleteDoc(doc(db, 'supplies', item.id));
        await logAudit({
          operationType: 'eliminar_limpieza',
          module: 'limpieza',
          entityId: item.id,
          summary: `Eliminado producto de limpieza: ${item.name}.`,
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
      }
      showToast(`Eliminado: ${item.name}.`, 'success');
      setConfirmDeleteId(null);
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo eliminar.'), 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-[#EAF7F5] via-white to-[#FFF5E9] rounded-3xl border border-[#55B8AE]/35 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#379187] text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-[#3B261C]">Productos de limpieza</h2>
            <p className="text-xs sm:text-sm text-[#70452E]/80 mt-0.5">
              Detergente, Poet, limpiavidrios, lejía, paños y más — separado del stock de helados.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isBoss ? (
            <button
              type="button"
              onClick={() => openModal(null)}
              className="min-h-[44px] px-4 rounded-2xl bg-[#379187] hover:bg-[#2B736B] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nuevo producto
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCustomOpen((v) => !v)}
              className="min-h-[44px] px-4 rounded-2xl bg-[#D95980] hover:bg-[#B83E63] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              Avisar otro faltante
            </button>
          )}
        </div>
      </div>

      {/* 1-Tap Preset Loader (BOSS only) */}
      {isBoss && missingPresets.length > 0 && (
        <div className="bg-[#FFF5E9] rounded-3xl border border-[#F27D9E]/35 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-[#3B261C]">
              Cargar lista base de limpieza ({missingPresets.length} artículos)
            </h3>
            <p className="text-xs text-[#70452E]/80 mt-0.5">
              Agrega Detergente, Poet, Limpiavidrios, Lejía, Lavavajillas, Paños, Guantes y Papel toalla en un toque.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingPresets}
            onClick={() => void handleLoadPresets()}
            className="min-h-[42px] px-4 rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {loadingPresets ? 'Cargando...' : 'Cargar ahora'}
          </button>
        </div>
      )}

      {/* Collaborator Custom Cleaning Alert Form */}
      {!isBoss && customOpen && (
        <form
          onSubmit={(e) => void handleCustomAlert(e)}
          className="bg-[#FDEEF2]/70 rounded-3xl border-2 border-[#F27D9E]/35 p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm sm:text-base font-extrabold text-[#3B261C]">
              Avisar al BOSS sobre otro artículo de limpieza
            </h3>
            <button type="button" onClick={() => setCustomOpen(false)} className="p-1.5 rounded-xl hover:bg-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Ej. Bolsas de basura, Escoba, Alcohol..."
              className="min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 bg-white text-sm font-semibold"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCustomUrgency('bajo')}
                className={`min-h-[44px] rounded-2xl border-2 text-xs font-extrabold cursor-pointer ${
                  customUrgency === 'bajo'
                    ? 'bg-[#FFFBEB] border-[#D97706] text-[#92400E]'
                    : 'bg-white border-[#70452E]/15 text-[#70452E]'
                }`}
              >
                Se termina
              </button>
              <button
                type="button"
                onClick={() => setCustomUrgency('agotado')}
                className={`min-h-[44px] rounded-2xl border-2 text-xs font-extrabold cursor-pointer ${
                  customUrgency === 'agotado'
                    ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
                    : 'bg-white border-[#70452E]/15 text-[#70452E]'
                }`}
              >
                Agotado
              </button>
            </div>
          </div>
          <input
            type="text"
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            placeholder="Nota opcional (ej. Queda poco en el almacén)"
            className="w-full min-h-[42px] px-3.5 rounded-2xl border border-[#70452E]/20 bg-white text-sm"
          />
          <button
            type="submit"
            disabled={sendingCustom}
            className="min-h-[44px] px-5 rounded-2xl bg-[#D95980] hover:bg-[#B83E63] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {sendingCustom ? 'Enviando...' : 'Enviar alerta al BOSS'}
          </button>
        </form>
      )}

      {/* Summary Cards + Search */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl border border-[#70452E]/10 p-4">
          <div className="text-[11px] font-bold text-[#70452E]/70">Total artículos</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">
            {cleaningItems.length}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#DC2626]/20 p-4">
          <div className="text-[11px] font-bold text-[#DC2626]">Por reponer</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#DC2626] mt-1">
            {lowCount}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#55B8AE]/30 p-4">
          <div className="text-[11px] font-bold text-[#1F5650]">Suficiente</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#1F5650] mt-1">
            {healthyCount}
          </div>
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#70452E]/50" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar detergente, Poet, lejía..."
          className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border border-[#70452E]/15 text-sm focus:outline-none focus:ring-2 focus:ring-[#55B8AE]/40"
        />
      </div>

      {/* Cleaning Cards Grid */}
      {filteredItems.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center space-y-2">
          <AlertTriangle className="w-8 h-8 text-[#70452E]/40 mx-auto" />
          <p className="text-sm font-semibold text-[#70452E]/80">
            {cleaningItems.length === 0
              ? 'Aún no hay productos de limpieza registrados.'
              : 'No se encontraron productos con esa búsqueda.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filteredItems.map((item) => {
            const st = cleaningStatus(item.stock, item.minStock);
            const alreadySent = pendingTargetIds.has(item.id);
            const isLow = item.stock <= item.minStock;
            return (
              <div
                key={item.id}
                className={`bg-white rounded-3xl border-2 p-5 flex flex-col justify-between gap-4 ${st.card}`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-extrabold text-base text-[#3B261C] leading-snug">
                      {item.name}
                    </h3>
                    <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full border shrink-0 ${st.badge}`}>
                      {st.label}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold font-mono tabular-nums text-[#3B261C]">
                      {item.stock}
                    </span>
                    <span className="text-xs font-bold text-[#70452E]/75">{item.unit}</span>
                    <span className="text-[11px] text-[#70452E]/55 ml-auto font-mono">
                      mín. {item.minStock}
                    </span>
                  </div>
                  {isBoss && (item.supplier || item.purchaseCost > 0) && (
                    <p className="text-[11px] text-[#70452E]/65">
                      {item.purchaseCost > 0 ? `Ref. ${formatSoles(item.purchaseCost)}` : ''}
                      {item.purchaseCost > 0 && item.supplier ? ' · ' : ''}
                      {item.supplier || ''}
                    </p>
                  )}
                </div>

                {isBoss ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#70452E]/8">
                    <button
                      type="button"
                      onClick={() => onRegisterEntry('supply', item.id)}
                      className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#55B8AE] hover:bg-[#379187] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <PackagePlus className="w-3.5 h-3.5" />
                      Abastecer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUseTarget(item);
                        setUseQty('');
                        setUseReason('Uso diario de limpieza');
                      }}
                      title="Descontar uso"
                      className="min-h-[38px] px-2.5 rounded-xl bg-[#FFF5E9] hover:bg-[#FDEEF2] text-[#70452E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MinusCircle className="w-3.5 h-3.5" />
                      Uso
                    </button>
                    <button
                      type="button"
                      onClick={() => openModal(item)}
                      title="Editar"
                      className="min-h-[38px] w-[38px] rounded-xl bg-[#EAF7F5] text-[#379187] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteId === item.id ? (
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="min-h-[38px] px-2.5 rounded-xl bg-[#DC2626] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Confirmar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        title="Eliminar"
                        className="min-h-[38px] w-[38px] rounded-xl bg-[#FEF2F2] text-[#DC2626] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={alreadySent || alertingId === item.id}
                    onClick={() => void handleQuickAlert(item)}
                    className={`w-full min-h-[42px] rounded-2xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-65 ${
                      alreadySent
                        ? 'bg-[#EAF7F5] text-[#1F5650]'
                        : isLow
                          ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                          : 'bg-[#FFF5E9] hover:bg-[#FDEEF2] text-[#C8436B]'
                    }`}
                  >
                    {alreadySent ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        Ya avisaste al BOSS
                      </>
                    ) : (
                      <>
                        <Bell className="w-4 h-4" />
                        {alertingId === item.id ? 'Avisando...' : 'Avisar que se está terminando'}
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* BOSS Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={(e) => void handleSaveItem(e)}
            className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-xl border border-[#70452E]/10"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#3B261C]">
                {editing ? 'Editar producto de limpieza' : 'Nuevo producto de limpieza'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-2 rounded-xl hover:bg-[#FFF5E9] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Nombre *</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="Ej. Poet lavanda, Detergente, Escoba..."
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#70452E] mb-1">Unidad</label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as SupplyUnit)}
                    className="w-full min-h-[44px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white"
                  >
                    {SUPPLY_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#70452E] mb-1">Stock actual</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#70452E] mb-1">Stock mínimo</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={minStock}
                    onChange={(e) => setMinStock(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#70452E] mb-1">Costo ref. (S/)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={purchaseCost}
                    onChange={(e) => setPurchaseCost(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Proveedor (opcional)</label>
                <input
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  placeholder="Ej. Mercado central"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-2xl bg-[#379187] hover:bg-[#2B736B] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BOSS Deduct Usage Modal */}
      {useTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={(e) => void handleDeductUse(e)}
            className="w-full max-w-sm bg-white rounded-3xl p-6 space-y-4 shadow-xl border border-[#70452E]/10"
          >
            <h3 className="text-lg font-extrabold text-[#3B261C]">Descontar uso</h3>
            <p className="text-xs text-[#70452E]/80">
              {useTarget.name} · Disponible: <strong className="font-mono">{useTarget.stock} {useTarget.unit}</strong>
            </p>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">
                Cantidad usada ({useTarget.unit})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={useQty}
                onChange={(e) => setUseQty(e.target.value)}
                placeholder="Ej. 0.5"
                className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Motivo</label>
              <input
                value={useReason}
                onChange={(e) => setUseReason(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUseTarget(null)}
                className="min-h-[42px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={deducting}
                className="min-h-[42px] px-5 rounded-2xl bg-[#70452E] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
              >
                {deducting ? 'Guardando...' : 'Descontar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
