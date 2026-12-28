import React, { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  Bell,
  Edit3,
  Package,
  Plus,
  Search,
  Trash2,
  Utensils,
  Wheat,
  History,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, logAudit } from '../../lib/firebase.ts';
import {
  formatLimaDisplayDate,
  formatSoles,
  generateCode,
  getLimaNowParts,
  getSafeErrorMessage,
  safeDocId,
} from '../../lib/format.ts';
import { appendLocalAudit, updateLocalSnapshot } from '../../lib/localStore.ts';
import { submitStockAlert } from '../../lib/stockAlerts.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { useToast } from '../common/Toast.tsx';
import {
  PRODUCT_CATEGORIES,
  SUPPLY_CATEGORIES,
  SUPPLY_UNITS,
  type MovementType,
  type Product,
  type ProductCategory,
  type RecipeIngredient,
  type Supply,
  type SupplyUnit,
} from '../../types/index.ts';

function stockBadge(stock: number, minStock: number, track = true) {
  if (!track) return { label: 'Sin control', cls: 'text-[#70452E]/60' };
  if (stock <= 0) return { label: 'Agotado (Rojo)', cls: 'text-[#DC2626] font-bold' };
  if (stock <= minStock) return { label: 'Stock bajo (Rojo)', cls: 'text-[#DC2626] font-bold' };
  if (stock <= Math.ceil(minStock * 1.35)) return { label: 'Próximo al mínimo (Amarillo)', cls: 'text-[#B45309] font-semibold' };
  return { label: 'Suficiente (Verde)', cls: 'text-[#15803D] font-semibold' };
}

interface InventoryViewProps {
  onOpenCleaning?: () => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({ onOpenCleaning }) => {
  const { user, profile, isBoss, isLocalMode, activeActorId, activeActorName, activeActorDni, canAdjustInventory } = useAuth();
  const { products, supplies, recipes, movements } = useData();
  const { showToast } = useToast();
  const canManageCatalog = isBoss;

  const [tab, setTab] = useState<'productos' | 'insumos' | 'recetas' | 'movimientos'>('productos');
  const [search, setSearch] = useState('');
  const [supplyCatFilter, setSupplyCatFilter] = useState<string>('Todos');
  const [alertingId, setAlertingId] = useState<string | null>(null);

  // Product modal
  const [prodModal, setProdModal] = useState<{ open: boolean; editing: Product | null }>({ open: false, editing: null });
  const [pName, setPName] = useState('');
  const [pCat, setPCat] = useState<ProductCategory>('PALETAS');
  const [pPres, setPPres] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pCode, setPCode] = useState('');
  const [pTrack, setPTrack] = useState(true);
  const [pStock, setPStock] = useState('0');
  const [pMin, setPMin] = useState('10');
  const [pUnit, setPUnit] = useState('unidades');
  const [pExpiry, setPExpiry] = useState('');
  const [pActive, setPActive] = useState(true);

  // Supply modal
  const [supModal, setSupModal] = useState<{ open: boolean; editing: Supply | null }>({ open: false, editing: null });
  const [sName, setSName] = useState('');
  const [sCat, setSCat] = useState(SUPPLY_CATEGORIES[0]);
  const [sStock, setSStock] = useState('0');
  const [sUnit, setSUnit] = useState<SupplyUnit>('litros');
  const [sMin, setSMin] = useState('5');
  const [sCost, setSCost] = useState('0');
  const [sSupplier, setSSupplier] = useState('');
  const [sExpiry, setSExpiry] = useState('');
  const [sActive, setSActive] = useState(true);

  // Movement / manual exit modal
  const [movModal, setMovModal] = useState<{
    open: boolean;
    targetType: 'product' | 'supply';
    targetId: string;
    targetName: string;
    currentStock: number;
    unit: string;
  } | null>(null);
  const [mType, setMType] = useState<MovementType>('consumo');
  const [mQty, setMQty] = useState('');
  const [mReason, setMReason] = useState('');

  // Recipe modal
  const [recProductId, setRecProductId] = useState('');
  const [recIngredients, setRecIngredients] = useState<RecipeIngredient[]>([]);
  const [showRecModal, setShowRecModal] = useState(false);

  const [saving, setSaving] = useState(false);

  const openProductModal = (p: Product | null) => {
    setProdModal({ open: true, editing: p });
    setPName(p?.name ?? '');
    setPCat(p?.category ?? 'PALETAS');
    setPPres(p?.presentation ?? '');
    setPPrice(p ? String(p.price) : '');
    setPCode(p?.internalCode ?? '');
    setPTrack(p ? p.trackStock : true);
    setPStock(p ? String(p.stock) : '0');
    setPMin(p ? String(p.minStock) : '10');
    setPUnit(p?.unit ?? 'unidades');
    setPExpiry(p?.expiryDate ?? '');
    setPActive(p ? p.active : true);
  };

  const openSupplyModal = (s: Supply | null) => {
    setSupModal({ open: true, editing: s });
    setSName(s?.name ?? '');
    setSCat(s?.category ?? SUPPLY_CATEGORIES[0]);
    setSStock(s ? String(s.stock) : '0');
    setSUnit(s?.unit ?? 'litros');
    setSMin(s ? String(s.minStock) : '5');
    setSCost(s ? String(s.purchaseCost) : '0');
    setSSupplier(s?.supplier ?? '');
    setSExpiry(s?.expiryDate ?? '');
    setSActive(s ? s.active : true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCatalog) return;
    if (!isLocalMode && (!user || !profile)) return;
    if (!pName.trim()) {
      showToast('Ingresa el nombre del producto.', 'error');
      return;
    }
    const priceNum = Number.parseFloat(pPrice);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      showToast('Ingresa un precio válido.', 'error');
      return;
    }
    setSaving(true);
    try {
      const { dateKey } = getLimaNowParts();
      const id = prodModal.editing?.id ?? safeDocId('prod');
      const baseData = {
        name: pName.trim().slice(0, 120),
        category: pCat,
        presentation: pPres.trim().slice(0, 80),
        price: Number(priceNum.toFixed(2)),
        internalCode: pCode.trim().slice(0, 40),
        trackStock: pTrack,
        stock: Math.max(0, Number.parseFloat(pStock || '0') || 0),
        minStock: Math.max(0, Number.parseFloat(pMin || '0') || 0),
        unit: pUnit.trim().slice(0, 30) || 'unidades',
        entryDate: prodModal.editing?.entryDate ?? dateKey,
        expiryDate: pExpiry,
        active: pActive,
        createdByUid: prodModal.editing?.createdByUid ?? activeActorId,
      };

      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.products.findIndex((item) => item.id === id);
          if (idx >= 0) draft.products[idx] = { id, ...baseData };
          else draft.products.push({ id, ...baseData });
          draft.products.sort((a, b) => a.category.localeCompare(b.category) || a.price - b.price);
          appendLocalAudit(draft, {
            operationType: prodModal.editing ? 'editar_producto' : 'crear_producto',
            module: 'inventario',
            entityId: id,
            summary: `Producto ${prodModal.editing ? 'actualizado' : 'creado'}: ${baseData.name} (${formatSoles(baseData.price)}).`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        showToast(prodModal.editing ? 'Producto actualizado.' : 'Producto creado correctamente.');
        setProdModal({ open: false, editing: null });
        return;
      }

      if (!user || !profile) return;
      const payload = { ...baseData, createdByUid: prodModal.editing?.createdByUid ?? user.uid, updatedAt: serverTimestamp() };
      if (prodModal.editing) {
        await updateDoc(doc(db, 'products', id), payload);
        await logAudit({
          operationType: 'editar_producto',
          module: 'inventario',
          entityId: id,
          summary: `Producto actualizado: ${payload.name} (${formatSoles(payload.price)}).`,
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
        showToast('Producto actualizado.');
      } else {
        await setDoc(doc(db, 'products', id), { ...payload, createdAt: serverTimestamp() });
        await logAudit({
          operationType: 'crear_producto',
          module: 'inventario',
          entityId: id,
          summary: `Producto creado: ${payload.name} (${formatSoles(payload.price)}).`,
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
        showToast('Producto creado correctamente.');
      }
      setProdModal({ open: false, editing: null });
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSupply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCatalog) return;
    if (!isLocalMode && (!user || !profile)) return;
    if (!sName.trim()) {
      showToast('Ingresa el nombre del insumo.', 'error');
      return;
    }
    setSaving(true);
    try {
      const { dateKey } = getLimaNowParts();
      const id = supModal.editing?.id ?? safeDocId('sup');
      const baseData = {
        name: sName.trim().slice(0, 120),
        category: sCat,
        stock: Math.max(0, Number.parseFloat(sStock || '0') || 0),
        unit: sUnit,
        minStock: Math.max(0, Number.parseFloat(sMin || '0') || 0),
        purchaseCost: Math.max(0, Number.parseFloat(sCost || '0') || 0),
        supplier: sSupplier.trim().slice(0, 120),
        entryDate: supModal.editing?.entryDate ?? dateKey,
        expiryDate: sExpiry,
        responsibleUid: supModal.editing?.responsibleUid ?? activeActorId,
        responsibleName: supModal.editing?.responsibleName ?? activeActorName,
        active: sActive,
      };

      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.supplies.findIndex((item) => item.id === id);
          if (idx >= 0) draft.supplies[idx] = { id, ...baseData };
          else draft.supplies.push({ id, ...baseData });
          draft.supplies.sort((a, b) => a.name.localeCompare(b.name));
          appendLocalAudit(draft, {
            operationType: supModal.editing ? 'editar_insumo' : 'crear_insumo',
            module: 'inventario',
            entityId: id,
            summary: `Insumo ${supModal.editing ? 'actualizado' : 'creado'}: ${baseData.name} (${baseData.stock} ${baseData.unit}).`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        showToast(supModal.editing ? 'Insumo actualizado.' : 'Insumo creado correctamente.');
        setSupModal({ open: false, editing: null });
        return;
      }

      if (!user || !profile) return;
      const payload = { ...baseData, responsibleUid: supModal.editing?.responsibleUid ?? user.uid, updatedAt: serverTimestamp() };
      if (supModal.editing) {
        await updateDoc(doc(db, 'supplies', id), payload);
        showToast('Insumo actualizado.');
      } else {
        await setDoc(doc(db, 'supplies', id), { ...payload, createdAt: serverTimestamp() });
        showToast('Insumo creado correctamente.');
      }
      await logAudit({
        operationType: supModal.editing ? 'editar_insumo' : 'crear_insumo',
        module: 'inventario',
        entityId: id,
        summary: `Insumo ${supModal.editing ? 'actualizado' : 'creado'}: ${payload.name} (${payload.stock} ${payload.unit}).`,
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });
      setSupModal({ open: false, editing: null });
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movModal) return;
    if (!isLocalMode && (!user || !profile)) return;
    const qty = Number.parseFloat(mQty || '0');
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('Ingresa una cantidad válida mayor a 0.', 'error');
      return;
    }
    if (!mReason.trim()) {
      showToast('Escribe el motivo del movimiento.', 'error');
      return;
    }
    setSaving(true);
    try {
      const { dateKey, timeStr } = getLimaNowParts();
      const isIn = mType === 'devolucion' || mType === 'entrada';

      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const arr = movModal.targetType === 'product' ? draft.products : draft.supplies;
          const idx = arr.findIndex((item) => item.id === movModal.targetId);
          if (idx < 0) throw new Error('Registro no encontrado.');
          const prev = Number(arr[idx].stock ?? 0);
          const next = isIn ? prev + qty : prev - qty;
          if (next < 0) {
            throw new Error(`No se permite stock negativo. Disponible: ${prev} ${movModal.unit}.`);
          }
          const roundedNext = Number(next.toFixed(4));
          arr[idx] = { ...arr[idx], stock: roundedNext } as typeof arr[number];
          draft.movements = [
            {
              id: safeDocId('mov'),
              code: generateCode('MOV'),
              targetType: movModal.targetType,
              targetId: movModal.targetId,
              targetName: movModal.targetName,
              movementType: mType,
              previousStock: prev,
              qtyIn: isIn ? qty : 0,
              qtyOut: isIn ? 0 : qty,
              resultingStock: roundedNext,
              unit: movModal.unit,
              reason: mReason.trim().slice(0, 300),
              dateKey,
              timeStr,
              userUid: activeActorId,
              userName: activeActorName,
            },
            ...draft.movements,
          ];
          appendLocalAudit(draft, {
            operationType: mType,
            module: 'inventario',
            entityId: movModal.targetId,
            summary: `Movimiento ${mType} de ${qty} ${movModal.unit} en ${movModal.targetName}.`,
            reason: mReason.trim(),
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        showToast('Movimiento registrado correctamente.');
        setMovModal(null);
        setMQty('');
        setMReason('');
        return;
      }

      if (!user || !profile) return;
      const colName = movModal.targetType === 'product' ? 'products' : 'supplies';

      await runTransaction(db, async (tx) => {
        const ref = doc(db, colName, movModal.targetId);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('Registro no encontrado.');
        const prev = Number(snap.data().stock ?? 0);
        const next = isIn ? prev + qty : prev - qty;
        if (next < 0) {
          throw new Error(`No se permite stock negativo. Disponible: ${prev} ${movModal.unit}.`);
        }
        const roundedNext = Number(next.toFixed(4));
        tx.update(ref, { stock: roundedNext, updatedAt: serverTimestamp() });
        tx.set(doc(db, 'inventory_movements', safeDocId('mov')), {
          code: generateCode('MOV'),
          targetType: movModal.targetType,
          targetId: movModal.targetId,
          targetName: movModal.targetName,
          movementType: mType,
          previousStock: prev,
          qtyIn: isIn ? qty : 0,
          qtyOut: isIn ? 0 : qty,
          resultingStock: roundedNext,
          unit: movModal.unit,
          reason: mReason.trim().slice(0, 300),
          dateKey,
          timeStr,
          userUid: user.uid,
          userName: activeActorName,
          createdAt: serverTimestamp(),
        });
      });

      await logAudit({
        operationType: mType,
        module: 'inventario',
        entityId: movModal.targetId,
        summary: `Movimiento ${mType} de ${qty} ${movModal.unit} en ${movModal.targetName}.`,
        reason: mReason.trim(),
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });

      showToast('Movimiento registrado correctamente.');
      setMovModal(null);
      setMQty('');
      setMReason('');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCatalog) return;
    if (!isLocalMode && (!user || !profile)) return;
    const prod = products.find((p) => p.id === recProductId);
    if (!prod) {
      showToast('Selecciona un producto.', 'error');
      return;
    }
    const clean = recIngredients.filter((i) => i.supplyId && i.quantity > 0);
    if (clean.length === 0) {
      showToast('Agrega al menos un insumo con cantidad mayor a 0.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const rec = {
            id: prod.id,
            productId: prod.id,
            productName: prod.name,
            ingredients: clean,
            active: true,
            updatedByUid: activeActorId,
          };
          const idx = draft.recipes.findIndex((r) => r.id === prod.id);
          if (idx >= 0) draft.recipes[idx] = rec;
          else draft.recipes.push(rec);
          appendLocalAudit(draft, {
            operationType: 'guardar_receta',
            module: 'inventario',
            entityId: prod.id,
            summary: `Receta configurada para ${prod.name} (${clean.length} insumos).`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        showToast('Receta de producción guardada.');
        setShowRecModal(false);
        return;
      }

      if (!user || !profile) return;
      await setDoc(doc(db, 'recipes', prod.id), {
        productId: prod.id,
        productName: prod.name,
        ingredients: clean,
        active: true,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        operationType: 'guardar_receta',
        module: 'inventario',
        entityId: prod.id,
        summary: `Receta configurada para ${prod.name} (${clean.length} insumos).`,
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });
      showToast('Receta de producción guardada.');
      setShowRecModal(false);
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.internalCode || '').toLowerCase().includes(q),
    );
  }, [products, search]);

  const handleQuickAlert = async (params: {
    targetType: 'product' | 'supply';
    targetId: string;
    targetName: string;
    category: string;
    stock: number;
    unit: string;
  }) => {
    setAlertingId(params.targetId);
    try {
      await submitStockAlert({
        targetType: params.targetType,
        targetId: params.targetId,
        targetName: params.targetName,
        category: params.category,
        urgency: params.stock <= 0 ? 'agotado' : 'bajo',
        currentStock: params.stock,
        unit: params.unit,
        reportedByUid: isLocalMode ? activeActorId : user?.uid || activeActorId,
        reportedByName: activeActorName,
        reportedByDni: activeActorDni || undefined,
        userEmail: profile?.email,
        isLocalMode,
      });
      showToast(`¡Alerta enviada al BOSS: ${params.targetName}!`, 'success');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo enviar la alerta.'), 'error');
    } finally {
      setAlertingId(null);
    }
  };

  const nonCleaningSupplies = useMemo(
    () => supplies.filter((s) => s.category !== 'Limpieza'),
    [supplies],
  );

  const supplyFilterChips = useMemo(() => {
    const base = ['Todos', 'Helados por litro', 'Toppings', 'Envases y Descartables'];
    const extras = Array.from(new Set(nonCleaningSupplies.map((s) => s.category))).filter(
      (c) => !base.includes(c),
    );
    return [...base, ...extras];
  }, [nonCleaningSupplies]);

  const filteredSupplies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return nonCleaningSupplies.filter((s) => {
      if (supplyCatFilter !== 'Todos' && s.category !== supplyCatFilter) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q);
    });
  }, [nonCleaningSupplies, search, supplyCatFilter]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return movements;
    return movements.filter(
      (m) =>
        m.targetName.toLowerCase().includes(q) ||
        m.movementType.toLowerCase().includes(q) ||
        m.reason.toLowerCase().includes(q),
    );
  }, [movements, search]);

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 p-1 bg-white rounded-2xl border border-[#70452E]/10">
          {[
            { id: 'productos', label: `Productos (${products.length})`, icon: Package },
            { id: 'insumos', label: `Insumos (${nonCleaningSupplies.length})`, icon: Wheat },
            { id: 'recetas', label: `Recetas (${recipes.length})`, icon: Utensils },
            { id: 'movimientos', label: 'Movimientos', icon: History },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as typeof tab)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  tab === t.id ? 'bg-[#FDEEF2] text-[#C8436B]' : 'text-[#70452E]/75 hover:text-[#3B261C]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#70452E]/50" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar..."
              className="w-full min-h-[42px] pl-9 pr-3 rounded-2xl bg-white border border-[#70452E]/15 text-sm focus:outline-none focus:ring-2 focus:ring-[#F27D9E]/40"
            />
          </div>
          {canManageCatalog && tab === 'productos' && (
            <button
              onClick={() => openProductModal(null)}
              className="min-h-[42px] px-4 rounded-2xl bg-[#F27D9E] text-white text-sm font-bold inline-flex items-center gap-1.5 hover:bg-[#D95980] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Producto
            </button>
          )}
          {canManageCatalog && tab === 'insumos' && (
            <button
              onClick={() => openSupplyModal(null)}
              className="min-h-[42px] px-4 rounded-2xl bg-[#55B8AE] text-white text-sm font-bold inline-flex items-center gap-1.5 hover:bg-[#379187] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Insumo
            </button>
          )}
          {canManageCatalog && tab === 'recetas' && (
            <button
              onClick={() => {
                setRecProductId(products[0]?.id ?? '');
                setRecIngredients([{ supplyId: supplies[0]?.id ?? '', supplyName: supplies[0]?.name ?? '', quantity: 1, unit: supplies[0]?.unit ?? 'unidades' }]);
                setShowRecModal(true);
              }}
              className="min-h-[42px] px-4 rounded-2xl bg-[#A77AB4] text-white text-sm font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Receta
            </button>
          )}
        </div>
      </div>

      {/* Finished Products Table */}
      {tab === 'productos' && (
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-4 sm:p-5 overflow-x-auto">
          {filteredProducts.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#70452E]/65">No hay productos registrados.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                  <th className="py-2.5 pr-3">Producto</th>
                  <th className="py-2.5 pr-3">Categoría</th>
                  <th className="py-2.5 pr-3 text-right">Precio venta</th>
                  <th className="py-2.5 pr-3 text-right">Stock</th>
                  <th className="py-2.5 pr-3 text-right">Mín.</th>
                  <th className="py-2.5 pr-3">Estado stock</th>
                  <th className="py-2.5 pr-3">Vence</th>
                  <th className="py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#70452E]/8">
                {filteredProducts.map((p) => {
                  const st = stockBadge(p.stock, p.minStock, p.trackStock);
                  return (
                    <tr key={p.id} className={`hover:bg-[#FFF9F2] ${!p.active ? 'opacity-55' : ''}`}>
                      <td className="py-3 pr-3">
                        <div className="font-bold text-[#3B261C]">{p.name}</div>
                        <div className="text-[11px] text-[#70452E]/60">
                          {p.presentation || 'Estándar'}
                          {p.internalCode ? ` · ${p.internalCode}` : ''}
                          {!p.active ? ' · Inactivo' : ''}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-xs text-[#70452E] whitespace-nowrap">{p.category}</td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                        {formatSoles(p.price)}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {p.trackStock ? `${p.stock} ${p.unit}` : 'Libre'}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs text-[#70452E]/70">
                        {p.trackStock ? p.minStock : '—'}
                      </td>
                      <td className={`py-3 pr-3 text-xs whitespace-nowrap ${st.cls}`}>{st.label}</td>
                      <td className="py-3 pr-3 font-mono text-xs text-[#70452E]/70 whitespace-nowrap">
                        {p.expiryDate ? formatLimaDisplayDate(p.expiryDate) : '—'}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {!isBoss && p.trackStock && (
                            <button
                              type="button"
                              disabled={alertingId === p.id}
                              onClick={() =>
                                void handleQuickAlert({
                                  targetType: 'product',
                                  targetId: p.id,
                                  targetName: p.name,
                                  category: p.category,
                                  stock: p.stock,
                                  unit: p.unit,
                                })
                              }
                              title="Avisar al BOSS que se está terminando"
                              className={`min-h-[32px] px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                p.stock <= p.minStock
                                  ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                                  : 'bg-[#FFF5E9] text-[#C8436B] hover:bg-[#FDEEF2]'
                              }`}
                            >
                              <Bell className="w-3 h-3" />
                              Avisar
                            </button>
                          )}
                          {(isBoss || canAdjustInventory) && p.trackStock && (
                            <button
                              onClick={() => {
                                setMType('baja');
                                setMovModal({
                                  open: true,
                                  targetType: 'product',
                                  targetId: p.id,
                                  targetName: p.name,
                                  currentStock: p.stock,
                                  unit: p.unit,
                                });
                              }}
                              title="Registrar salida o ajuste"
                              className="p-2 rounded-xl text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer"
                            >
                              <ArrowDownCircle className="w-4 h-4" />
                            </button>
                          )}
                          {canManageCatalog && (
                            <button
                              onClick={() => openProductModal(p)}
                              title="Editar producto / precio"
                              className="p-2 rounded-xl text-[#379187] hover:bg-[#EAF7F5] cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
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
      )}

      {/* Supplies Table */}
      {tab === 'insumos' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {supplyFilterChips.map((chip) => {
              const active = supplyCatFilter === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setSupplyCatFilter(chip)}
                  className={`min-h-[34px] px-3 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#55B8AE] border-[#55B8AE] text-white'
                      : 'bg-white border-[#70452E]/15 text-[#70452E] hover:bg-[#EAF7F5]'
                  }`}
                >
                  {chip}
                </button>
              );
            })}
            {onOpenCleaning && (
              <button
                type="button"
                onClick={onOpenCleaning}
                className="min-h-[34px] px-3 rounded-full text-xs font-bold border border-[#F27D9E]/40 bg-[#FDEEF2] text-[#C8436B] hover:bg-[#F27D9E] hover:text-white transition-colors cursor-pointer ml-auto"
              >
                Ver Limpieza →
              </button>
            )}
          </div>
          <div className="bg-white rounded-3xl border border-[#70452E]/10 p-4 sm:p-5 overflow-x-auto">
          {filteredSupplies.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#70452E]/65">No hay insumos registrados en esta categoría.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                  <th className="py-2.5 pr-3">Insumo / Material</th>
                  <th className="py-2.5 pr-3">Categoría</th>
                  <th className="py-2.5 pr-3 text-right">Stock</th>
                  <th className="py-2.5 pr-3 text-right">Mín.</th>
                  <th className="py-2.5 pr-3 text-right">Costo ref.</th>
                  <th className="py-2.5 pr-3">Proveedor</th>
                  <th className="py-2.5 pr-3">Estado</th>
                  <th className="py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#70452E]/8">
                {filteredSupplies.map((s) => {
                  const st = stockBadge(s.stock, s.minStock, true);
                  return (
                    <tr key={s.id} className="hover:bg-[#FFF9F2]">
                      <td className="py-3 pr-3 font-bold text-[#3B261C]">{s.name}</td>
                      <td className="py-3 pr-3 text-xs text-[#70452E] whitespace-nowrap">{s.category}</td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                        {s.stock} {s.unit}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs text-[#70452E]/70">
                        {s.minStock}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                        {formatSoles(s.purchaseCost)}
                      </td>
                      <td className="py-3 pr-3 text-xs text-[#70452E]/80">{s.supplier || '—'}</td>
                      <td className={`py-3 pr-3 text-xs whitespace-nowrap ${st.cls}`}>{st.label}</td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {!isBoss && (
                            <button
                              type="button"
                              disabled={alertingId === s.id}
                              onClick={() =>
                                void handleQuickAlert({
                                  targetType: 'supply',
                                  targetId: s.id,
                                  targetName: s.name,
                                  category: s.category,
                                  stock: s.stock,
                                  unit: s.unit,
                                })
                              }
                              title="Avisar al BOSS que se está terminando"
                              className={`min-h-[32px] px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                s.stock <= s.minStock
                                  ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                                  : 'bg-[#FFF5E9] text-[#C8436B] hover:bg-[#FDEEF2]'
                              }`}
                            >
                              <Bell className="w-3 h-3" />
                              Avisar
                            </button>
                          )}
                          {(isBoss || canAdjustInventory) && (
                            <button
                              onClick={() => {
                                setMType('consumo');
                                setMovModal({
                                  open: true,
                                  targetType: 'supply',
                                  targetId: s.id,
                                  targetName: s.name,
                                  currentStock: s.stock,
                                  unit: s.unit,
                                });
                              }}
                              title="Registrar consumo / salida"
                              className="p-2 rounded-xl text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer"
                            >
                              <ArrowDownCircle className="w-4 h-4" />
                            </button>
                          )}
                          {canManageCatalog && (
                            <button
                              onClick={() => openSupplyModal(s)}
                              title="Editar insumo"
                              className="p-2 rounded-xl text-[#379187] hover:bg-[#EAF7F5] cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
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
        </div>
      )}

      {/* Recipes Tab */}
      {tab === 'recetas' && (
        <div className="space-y-4">
          <p className="text-sm text-[#70452E]/80">
            Configura cuántos insumos descuenta automáticamente cada producto elaborado al registrarse una venta.
            Si un producto no tiene receta, no descontará insumos automáticamente.
          </p>
          {recipes.length === 0 ? (
            <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center text-sm text-[#70452E]/65">
              Aún no hay recetas configuradas.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {recipes.map((r) => (
                <div key={r.id} className="bg-white rounded-3xl border border-[#70452E]/10 p-5 flex flex-col justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-[#3B261C] text-base">{r.productName}</h3>
                    <ul className="mt-3 space-y-1.5 text-xs text-[#70452E]">
                      {r.ingredients.map((ing, idx) => (
                        <li key={idx} className="flex justify-between border-b border-[#70452E]/8 pb-1">
                          <span>{ing.supplyName}</span>
                          <span className="font-mono tabular-nums font-semibold">
                            {ing.quantity} {ing.unit}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {canManageCatalog && (
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        onClick={() => {
                          setRecProductId(r.productId);
                          setRecIngredients(r.ingredients);
                          setShowRecModal(true);
                        }}
                        className="text-xs font-semibold text-[#379187] hover:underline cursor-pointer"
                      >
                        Editar receta
                      </button>
                      <button
                        onClick={async () => {
                          if (isLocalMode) {
                            updateLocalSnapshot((draft) => {
                              draft.recipes = draft.recipes.filter((item) => item.id !== r.id);
                              return draft;
                            });
                          } else {
                            await deleteDoc(doc(db, 'recipes', r.id));
                          }
                          showToast('Receta eliminada.');
                        }}
                        className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer"
                      >
                        Eliminar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Movements Tab */}
      {tab === 'movimientos' && (
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-4 sm:p-5 overflow-x-auto">
          {filteredMovements.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#70452E]/65">Sin movimientos registrados.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                  <th className="py-2.5 pr-3">Fecha / Hora</th>
                  <th className="py-2.5 pr-3">Tipo</th>
                  <th className="py-2.5 pr-3">Producto / Insumo</th>
                  <th className="py-2.5 pr-3 text-right">Ant.</th>
                  <th className="py-2.5 pr-3 text-right">Ent.</th>
                  <th className="py-2.5 pr-3 text-right">Sal.</th>
                  <th className="py-2.5 pr-3 text-right">Result.</th>
                  <th className="py-2.5 pr-3">Motivo</th>
                  <th className="py-2.5">Responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#70452E]/8">
                {filteredMovements.map((m) => (
                  <tr key={m.id} className="hover:bg-[#FFF9F2]">
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-xs whitespace-nowrap text-[#70452E]/80">
                      {formatLimaDisplayDate(m.dateKey)} · {m.timeStr.slice(0, 5)}
                    </td>
                    <td className="py-2.5 pr-3 text-xs font-bold capitalize whitespace-nowrap">
                      {m.movementType}
                    </td>
                    <td className="py-2.5 pr-3 text-xs font-semibold text-[#3B261C]">{m.targetName}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-xs">{m.previousStock}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-xs text-[#15803D]">
                      {m.qtyIn > 0 ? `+${m.qtyIn}` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-xs text-[#DC2626]">
                      {m.qtyOut > 0 ? `-${m.qtyOut}` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-xs font-bold">
                      {m.resultingStock} {m.unit}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-[#70452E]/80 max-w-[200px] truncate">{m.reason}</td>
                    <td className="py-2.5 text-xs text-[#70452E] whitespace-nowrap">{m.userName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Product Modal */}
      {prodModal.open && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleSaveProduct(e)}
            className="w-full max-w-lg bg-white rounded-3xl p-6 border border-[#70452E]/10 shadow-xl space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#3B261C]">
                {prodModal.editing ? 'Editar producto' : 'Nuevo producto'}
              </h3>
              <button type="button" onClick={() => setProdModal({ open: false, editing: null })} className="p-2 rounded-xl hover:bg-[#FFF5E9] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#70452E] mb-1">Nombre *</label>
                <input value={pName} onChange={(e) => setPName(e.target.value)} required className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Categoría</label>
                <select value={pCat} onChange={(e) => setPCat(e.target.value as ProductCategory)} className="w-full min-h-[44px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white">
                  {PRODUCT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Presentación / tamaño</label>
                <input value={pPres} onChange={(e) => setPPres(e.target.value)} placeholder="Ej. Vaso grande" className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Precio venta (S/) *</label>
                <input type="number" step="0.10" min="0" value={pPrice} onChange={(e) => setPPrice(e.target.value)} required className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Código interno</label>
                <input value={pCode} onChange={(e) => setPCode(e.target.value)} placeholder="Opcional" className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Stock disponible</label>
                <input type="number" step="1" min="0" value={pStock} onChange={(e) => setPStock(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Stock mínimo</label>
                <input type="number" step="1" min="0" value={pMin} onChange={(e) => setPMin(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Unidad</label>
                <input value={pUnit} onChange={(e) => setPUnit(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Fecha vencimiento</label>
                <input type="date" value={pExpiry} onChange={(e) => setPExpiry(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold text-[#3B261C] cursor-pointer pt-1">
                <input type="checkbox" checked={pTrack} onChange={(e) => setPTrack(e.target.checked)} className="w-4 h-4 accent-[#F27D9E]" />
                Controlar stock al vender
              </label>
              <label className="flex items-center gap-2 text-sm font-semibold text-[#3B261C] cursor-pointer pt-1">
                <input type="checkbox" checked={pActive} onChange={(e) => setPActive(e.target.checked)} className="w-4 h-4 accent-[#55B8AE]" />
                Producto activo
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setProdModal({ open: false, editing: null })} className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer">
                Cancelar
              </button>
              <button type="submit" disabled={saving} className="min-h-[44px] px-6 rounded-2xl bg-[#F27D9E] text-white text-sm font-bold hover:bg-[#D95980] disabled:opacity-50 cursor-pointer">
                {saving ? 'Guardando...' : 'Guardar producto'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Supply Modal */}
      {supModal.open && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleSaveSupply(e)}
            className="w-full max-w-lg bg-white rounded-3xl p-6 border border-[#70452E]/10 shadow-xl space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#3B261C]">
                {supModal.editing ? 'Editar insumo' : 'Nuevo insumo / material'}
              </h3>
              <button type="button" onClick={() => setSupModal({ open: false, editing: null })} className="p-2 rounded-xl hover:bg-[#FFF5E9] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#70452E] mb-1">Nombre *</label>
                <input value={sName} onChange={(e) => setSName(e.target.value)} required className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Categoría</label>
                <select value={sCat} onChange={(e) => setSCat(e.target.value)} className="w-full min-h-[44px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white">
                  {SUPPLY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Unidad</label>
                <select value={sUnit} onChange={(e) => setSUnit(e.target.value as SupplyUnit)} className="w-full min-h-[44px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white">
                  {SUPPLY_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Stock disponible</label>
                <input type="number" step="0.01" min="0" value={sStock} onChange={(e) => setSStock(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Stock mínimo</label>
                <input type="number" step="0.01" min="0" value={sMin} onChange={(e) => setSMin(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Costo unitario ref. (S/)</label>
                <input type="number" step="0.01" min="0" value={sCost} onChange={(e) => setSCost(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#70452E] mb-1">Proveedor</label>
                <input value={sSupplier} onChange={(e) => setSSupplier(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#70452E] mb-1">Fecha vencimiento</label>
                <input type="date" value={sExpiry} onChange={(e) => setSExpiry(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold text-[#3B261C] cursor-pointer">
                <input type="checkbox" checked={sActive} onChange={(e) => setSActive(e.target.checked)} className="w-4 h-4 accent-[#55B8AE]" />
                Insumo activo
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSupModal({ open: false, editing: null })} className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer">
                Cancelar
              </button>
              <button type="submit" disabled={saving} className="min-h-[44px] px-6 rounded-2xl bg-[#55B8AE] text-white text-sm font-bold hover:bg-[#379187] disabled:opacity-50 cursor-pointer">
                {saving ? 'Guardando...' : 'Guardar insumo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Movement Modal */}
      {movModal && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={(e) => void handleSaveMovement(e)} className="w-full max-w-md bg-white rounded-3xl p-6 border border-[#70452E]/10 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-[#3B261C]">Registrar movimiento</h3>
            <p className="text-sm text-[#70452E]/80">
              {movModal.targetName} · Stock actual: <strong className="font-mono tabular-nums">{movModal.currentStock} {movModal.unit}</strong>
            </p>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Tipo de movimiento</label>
              <select value={mType} onChange={(e) => setMType(e.target.value as MovementType)} className="w-full min-h-[44px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white">
                <option value="consumo">Consumo de insumos / producción</option>
                <option value="salida">Salida manual</option>
                <option value="vencido">Producto vencido</option>
                <option value="baja">Dado de baja / merma</option>
                <option value="devolucion">Devolución (+ suma stock)</option>
                <option value="ajuste">Ajuste autorizado (- resta stock)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Cantidad ({movModal.unit})</label>
              <input type="number" step="0.01" min="0.01" value={mQty} onChange={(e) => setMQty(e.target.value)} required className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Motivo *</label>
              <input value={mReason} onChange={(e) => setMReason(e.target.value)} required placeholder="Ej. Producción diaria de helados" className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMovModal(null)} className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] cursor-pointer">
                Cancelar
              </button>
              <button type="submit" disabled={saving} className="min-h-[44px] px-6 rounded-2xl bg-[#70452E] text-white text-sm font-bold hover:opacity-90 cursor-pointer">
                Registrar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Recipe Modal */}
      {showRecModal && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <form onSubmit={(e) => void handleSaveRecipe(e)} className="w-full max-w-lg bg-white rounded-3xl p-6 border border-[#70452E]/10 shadow-xl space-y-4 my-auto">
            <h3 className="text-lg font-bold text-[#3B261C]">Receta de producción</h3>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Producto terminado</label>
              <select value={recProductId} onChange={(e) => setRecProductId(e.target.value)} className="w-full min-h-[44px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white">
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-[#70452E]">Insumos que descuenta por unidad vendida</label>
                <button
                  type="button"
                  onClick={() => {
                    if (supplies.length === 0) return;
                    setRecIngredients((prev) => [
                      ...prev,
                      { supplyId: supplies[0].id, supplyName: supplies[0].name, quantity: 1, unit: supplies[0].unit },
                    ]);
                  }}
                  className="text-xs font-bold text-[#A77AB4] hover:underline cursor-pointer"
                >
                  + Agregar insumo
                </button>
              </div>
              {recIngredients.map((ing, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={ing.supplyId}
                    onChange={(e) => {
                      const sup = supplies.find((s) => s.id === e.target.value);
                      if (!sup) return;
                      setRecIngredients((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, supplyId: sup.id, supplyName: sup.name, unit: sup.unit } : row)),
                      );
                    }}
                    className="col-span-6 min-h-[42px] px-2.5 rounded-xl border border-[#70452E]/20 text-xs bg-white"
                  >
                    {supplies.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.unit})</option>)}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={ing.quantity}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value) || 0;
                      setRecIngredients((prev) => prev.map((row, i) => (i === idx ? { ...row, quantity: val } : row)));
                    }}
                    className="col-span-4 min-h-[42px] px-2.5 rounded-xl border border-[#70452E]/20 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setRecIngredients((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-2 min-h-[42px] flex items-center justify-center text-[#DC2626] hover:bg-[#FEF2F2] rounded-xl cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowRecModal(false)} className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] cursor-pointer">
                Cancelar
              </button>
              <button type="submit" disabled={saving} className="min-h-[44px] px-6 rounded-2xl bg-[#A77AB4] text-white text-sm font-bold hover:opacity-90 cursor-pointer">
                Guardar receta
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
