import React, { useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Camera,
  CheckCircle2,
  List,
  Minus,
  Plus,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
  Ban,
  Flag,
} from 'lucide-react';
import { doc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, logAudit, OperationType, uploadEvidencePhoto } from '../../lib/firebase.ts';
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
import {
  appendLocalAudit,
  seedOfficialCatalogLocal,
  updateLocalSnapshot,
} from '../../lib/localStore.ts';
import { INITIAL_PRODUCTS } from '../../lib/seedData.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { useToast } from '../common/Toast.tsx';
import { CameraCaptureModal, EvidencePhotoButton } from '../common/EvidenceComponents.tsx';
import {
  PRODUCT_CATEGORIES,
  type PaymentMethod,
  type Product,
  type ProductCategory,
  type Sale,
  type SaleItem,
} from '../../types/index.ts';

interface CartLine {
  product: Product;
  quantity: number;
}

const CATEGORY_TINTS: Record<ProductCategory, { bg: string; text: string; border: string }> = {
  PALETAS: { bg: 'bg-[#FDEEF2]', text: 'text-[#C8436B]', border: 'border-[#F27D9E]/30' },
  CREMOLADAS: { bg: 'bg-[#EAF7F5]', text: 'text-[#235F59]', border: 'border-[#55B8AE]/35' },
  ADOQUINES: { bg: 'bg-[#F5EFF7]', text: 'text-[#5C3D67]', border: 'border-[#A77AB4]/35' },
  'HELADOS RÁPIDOS': { bg: 'bg-[#FFF5E9]', text: 'text-[#70452E]', border: 'border-[#70452E]/20' },
  'HELADOS EN CONO O VASO': { bg: 'bg-[#FDEEF2]', text: 'text-[#70452E]', border: 'border-[#F27D9E]/30' },
  'OTROS PRODUCTOS': { bg: 'bg-[#F4F1ED]', text: 'text-[#4D3B31]', border: 'border-[#70452E]/15' },
};

export const SalesView: React.FC<{ onGoToSettings?: () => void }> = ({ onGoToSettings }) => {
  const { user, profile, isBoss, isLocalMode, activeActorId, activeActorName, activeActorDni } = useAuth();
  const { products, recipes, sales, activeCashSession, settings, deletionRequests } = useData();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'pos' | 'historial'>('pos');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | 'TODAS'>('TODAS');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo');
  const [cashMode, setCashMode] = useState<'exacto' | 'otro'>('exacto');
  const [cashReceivedStr, setCashReceivedStr] = useState('');
  const [yapePhotoInput, setYapePhotoInput] = useState<string | File | null>(null);
  const [yapePreview, setYapePreview] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successReceipt, setSuccessReceipt] = useState<{
    code: string;
    total: number;
    received: number;
    method: PaymentMethod;
    change: number;
    cashier: string;
  } | null>(null);
  const [voidTarget, setVoidTarget] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [requestTarget, setRequestTarget] = useState<Sale | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [dateFilter, setDateFilter] = useState(getLimaNowParts().dateKey);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cashInputRef = useRef<HTMLInputElement | null>(null);

  const usingFallbackCatalog = products.length === 0;
  const activeProducts = useMemo<Product[]>(() => {
    const live = products.filter((p) => p.active);
    if (live.length > 0 || products.length > 0) return live;
    // Fallback official menu so sales options are always available even before BOSS initializes catalog
    return INITIAL_PRODUCTS.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      presentation: p.presentation,
      price: p.price,
      internalCode: p.internalCode,
      trackStock: false,
      stock: 0,
      minStock: p.minStock,
      unit: p.unit,
      active: true,
      createdByUid: 'system_menu',
    }));
  }, [products]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === 'TODAS') return activeProducts;
    return activeProducts.filter((p) => p.category === selectedCategory);
  }, [activeProducts, selectedCategory]);

  const cartTotal = useMemo(
    () => Number(cart.reduce((acc, line) => acc + line.product.price * line.quantity, 0).toFixed(2)),
    [cart],
  );
  const cartCount = useMemo(() => cart.reduce((acc, line) => acc + line.quantity, 0), [cart]);

  // If user chose "Exacto (tal cual)", received is always equal to cartTotal
  const effectiveReceived = useMemo(() => {
    if (paymentMethod !== 'efectivo') return cartTotal;
    if (cashMode === 'exacto') return cartTotal;
    const parsed = Number.parseFloat(cashReceivedStr || '0');
    return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : 0;
  }, [paymentMethod, cashMode, cartTotal, cashReceivedStr]);

  const changeAmount = Number((effectiveReceived - cartTotal).toFixed(2));
  const cashInsufficient =
    paymentMethod === 'efectivo' && cart.length > 0 && effectiveReceived < cartTotal;

  // Smart quick bill buttons (include rounded next S/ 5 or S/ 10 when useful)
  const quickBillOptions = useMemo(() => {
    const base = [5, 10, 20, 50, 100];
    if (cartTotal <= 0) return base;
    const set = new Set<number>(base);
    const next5 = Math.ceil(cartTotal / 5) * 5;
    if (next5 > cartTotal) set.add(next5);
    return Array.from(set).sort((a, b) => a - b).slice(0, 6);
  }, [cartTotal]);

  const addToCart = (product: Product) => {
    setError('');
    setSuccessReceipt(null);
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      const nextQty = (existing?.quantity ?? 0) + 1;
      if (existing) {
        return prev.map((l) => (l.product.id === product.id ? { ...l, quantity: nextQty } : l));
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    setError('');
    setCart((prev) =>
      prev
        .map((l) => {
          if (l.product.id !== productId) return l;
          const next = l.quantity + delta;
          if (next <= 0) return null;
          return { ...l, quantity: next };
        })
        .filter((x): x is CartLine => x !== null),
    );
  };

  const removeLine = (productId: string) => {
    setCart((prev) => prev.filter((l) => l.product.id !== productId));
  };

  const handleYapeFile = (input: string | File) => {
    setYapePhotoInput(input);
    setError('');
    if (typeof input === 'string') {
      setYapePreview(input);
    } else {
      const reader = new FileReader();
      reader.onload = () => setYapePreview(String(reader.result));
      reader.readAsDataURL(input);
    }
    setShowCamera(false);
  };

  const handleConfirmSale = async () => {
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo o vuelve a ingresar con tu nombre y DNI.', 'error');
      return;
    }
    setError('');
    if (cart.length === 0) {
      setError('Agrega al menos un producto al carrito.');
      return;
    }
    if (paymentMethod === 'efectivo' && effectiveReceived < cartTotal) {
      setError('El dinero que entrega el cliente es menor al total de la venta.');
      return;
    }
    if (paymentMethod === 'yape' && !yapePhotoInput) {
      setError('Debes tomar o subir la fotografía del comprobante de Yape antes de confirmar.');
      return;
    }

    setSubmitting(true);
    try {
      const { dateKey, timeStr } = getLimaNowParts();
      const saleId = safeDocId('vta');
      const saleCode = generateCode('VTA');
      const itemsPayload: SaleItem[] = cart.map((l) => ({
        productId: l.product.id,
        name: l.product.name,
        category: l.product.category,
        unitPrice: l.product.price,
        quantity: l.quantity,
        subtotal: Number((l.product.price * l.quantity).toFixed(2)),
        trackStock: l.product.trackStock,
      }));
      const finalTotal = Number(cartTotal.toFixed(2));
      const finalReceived = paymentMethod === 'efectivo' ? Number(effectiveReceived.toFixed(2)) : finalTotal;
      const finalChange =
        paymentMethod === 'efectivo' ? Number(Math.max(0, finalReceived - finalTotal).toFixed(2)) : 0;

      // Collect recipe consumption requirements by supplyId
      const recipeNeeds = new Map<string, { name: string; qty: number; unit: string }>();
      for (const line of cart) {
        const recipe = recipes.find((r) => r.active && r.productId === line.product.id);
        if (!recipe) continue;
        for (const ing of recipe.ingredients) {
          const prev = recipeNeeds.get(ing.supplyId);
          recipeNeeds.set(ing.supplyId, {
            name: ing.supplyName,
            qty: Number(((prev?.qty ?? 0) + ing.quantity * line.quantity).toFixed(4)),
            unit: ing.unit,
          });
        }
      }

      if (isLocalMode) {
        let receiptUrl = '';
        if (paymentMethod === 'yape' && yapePhotoInput) {
          const compressed = await compressImageToBlobAndDataUrl(yapePhotoInput, 560, 0.58);
          receiptUrl = compressed.dataUrl;
        }

        updateLocalSnapshot((draft) => {
          const openCash = draft.cashSessions.find((c) => c.status === 'abierta');

          draft.sales = [
            {
              id: saleId,
              code: saleCode,
              dateKey,
              timeStr,
              items: itemsPayload,
              itemCount: cartCount,
              total: finalTotal,
              paymentMethod,
              cashReceived: finalReceived,
              changeGiven: finalChange,
              receiptUrl,
              receiptMediaId: '',
              cashierUid: activeActorId,
              cashierName: activeActorName,
              cashSessionId: openCash?.id ?? '',
              status: 'completada',
            },
            ...draft.sales,
          ];

          // Deduct tracked product stock
          for (const line of cart) {
            if (!line.product.trackStock) continue;
            const idx = draft.products.findIndex((p) => p.id === line.product.id);
            if (idx === -1) continue;
            const prevStock = Number(draft.products[idx].stock ?? 0);
            const newStock = Math.max(0, Number((prevStock - line.quantity).toFixed(4)));
            draft.products[idx] = { ...draft.products[idx], stock: newStock };
            draft.movements = [
              {
                id: safeDocId('mov'),
                code: generateCode('MOV'),
                targetType: 'product',
                targetId: line.product.id,
                targetName: line.product.name,
                movementType: 'venta',
                previousStock: prevStock,
                qtyIn: 0,
                qtyOut: line.quantity,
                resultingStock: newStock,
                unit: line.product.unit,
                reason: `Venta ${saleCode}`,
                dateKey,
                timeStr,
                userUid: activeActorId,
                userName: activeActorName,
                refId: saleId,
              },
              ...draft.movements,
            ];
          }

          // Deduct recipe supplies
          for (const [supId, need] of recipeNeeds.entries()) {
            const idx = draft.supplies.findIndex((s) => s.id === supId);
            if (idx === -1) continue;
            const prevStock = Number(draft.supplies[idx].stock ?? 0);
            const newStock = Math.max(0, Number((prevStock - need.qty).toFixed(4)));
            draft.supplies[idx] = { ...draft.supplies[idx], stock: newStock };
            draft.movements = [
              {
                id: safeDocId('mov'),
                code: generateCode('MOV'),
                targetType: 'supply',
                targetId: supId,
                targetName: need.name,
                movementType: 'consumo',
                previousStock: prevStock,
                qtyIn: 0,
                qtyOut: need.qty,
                resultingStock: newStock,
                unit: need.unit,
                reason: `Consumo automático por receta (${saleCode})`,
                dateKey,
                timeStr,
                userUid: activeActorId,
                userName: activeActorName,
                refId: saleId,
              },
              ...draft.movements,
            ];
          }

          // Update active cash session
          if (openCash) {
            const idx = draft.cashSessions.findIndex((c) => c.id === openCash.id);
            if (idx !== -1) {
              const nextCashSales =
                paymentMethod === 'efectivo'
                  ? Number((openCash.cashSales + finalTotal).toFixed(2))
                  : openCash.cashSales;
              const nextYapeSales =
                paymentMethod === 'yape'
                  ? Number((openCash.yapeSales + finalTotal).toFixed(2))
                  : openCash.yapeSales;
              draft.cashSessions[idx] = {
                ...openCash,
                cashSales: nextCashSales,
                yapeSales: nextYapeSales,
                salesCount: openCash.salesCount + 1,
                expectedCash: Number(
                  (
                    openCash.openingAmount +
                    nextCashSales -
                    openCash.cashExpenses -
                    openCash.withdrawals
                  ).toFixed(2),
                ),
              };
            }
          }

          appendLocalAudit(draft, {
            operationType: 'venta',
            module: 'ventas',
            entityId: saleId,
            summary: `Venta ${saleCode} por ${formatSoles(finalTotal)} (${paymentMethod.toUpperCase()}) · ${activeActorName}`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
      } else {
        // Cloud Mode (Firestore)
        let receiptUrl = '';
        let receiptMediaId = '';
        if (paymentMethod === 'yape' && yapePhotoInput) {
          const uploaded = await uploadEvidencePhoto(yapePhotoInput, 'yape');
          receiptUrl = uploaded.url;
          receiptMediaId = uploaded.mediaId;
        }

        await runTransaction(db, async (tx) => {
          const prodSnaps = new Map<string, number>();
          for (const line of cart) {
            if (!line.product.trackStock) continue;
            const pRef = doc(db, 'products', line.product.id);
            const pSnap = await tx.get(pRef);
            if (!pSnap.exists()) continue;
            const current = Number(pSnap.data().stock ?? 0);
            prodSnaps.set(line.product.id, current);
          }

          const supSnaps = new Map<string, number>();
          for (const [supId] of recipeNeeds.entries()) {
            const sRef = doc(db, 'supplies', supId);
            const sSnap = await tx.get(sRef);
            if (!sSnap.exists()) continue;
            const current = Number(sSnap.data().stock ?? 0);
            supSnaps.set(supId, current);
          }

          interface CashSnapshotData {
            cashSales?: number;
            yapeSales?: number;
            salesCount?: number;
            openingAmount?: number;
            cashExpenses?: number;
            withdrawals?: number;
            status?: string;
          }
          let cashData: CashSnapshotData | null = null;
          if (activeCashSession) {
            const cRef = doc(db, 'cash_sessions', activeCashSession.id);
            const cSnap = await tx.get(cRef);
            if (cSnap.exists() && cSnap.data().status === 'abierta') {
              cashData = cSnap.data() as CashSnapshotData;
            }
          }

          tx.set(doc(db, 'sales', saleId), {
            code: saleCode,
            dateKey,
            timeStr,
            items: itemsPayload,
            itemCount: cartCount,
            total: finalTotal,
            paymentMethod,
            cashReceived: finalReceived,
            changeGiven: finalChange,
            receiptUrl,
            receiptMediaId,
            cashierUid: user!.uid,
            cashierName: activeActorName,
            cashSessionId: cashData && activeCashSession ? activeCashSession.id : '',
            status: 'completada',
            createdAt: serverTimestamp(),
          });

          for (const line of cart) {
            if (!line.product.trackStock || !prodSnaps.has(line.product.id)) continue;
            const prevStock = prodSnaps.get(line.product.id) ?? 0;
            const newStock = Math.max(0, Number((prevStock - line.quantity).toFixed(4)));
            tx.update(doc(db, 'products', line.product.id), {
              stock: newStock,
              updatedAt: serverTimestamp(),
            });
            tx.set(doc(db, 'inventory_movements', safeDocId('mov')), {
              code: generateCode('MOV'),
              targetType: 'product',
              targetId: line.product.id,
              targetName: line.product.name,
              movementType: 'venta',
              previousStock: prevStock,
              qtyIn: 0,
              qtyOut: line.quantity,
              resultingStock: newStock,
              unit: line.product.unit,
              reason: `Venta ${saleCode}`,
              dateKey,
              timeStr,
              userUid: user!.uid,
              userName: activeActorName,
              refId: saleId,
              createdAt: serverTimestamp(),
            });
          }

          for (const [supId, need] of recipeNeeds.entries()) {
            if (!supSnaps.has(supId)) continue;
            const prevStock = supSnaps.get(supId) ?? 0;
            const newStock = Math.max(0, Number((prevStock - need.qty).toFixed(4)));
            tx.update(doc(db, 'supplies', supId), {
              stock: newStock,
              updatedAt: serverTimestamp(),
            });
            tx.set(doc(db, 'inventory_movements', safeDocId('mov')), {
              code: generateCode('MOV'),
              targetType: 'supply',
              targetId: supId,
              targetName: need.name,
              movementType: 'consumo',
              previousStock: prevStock,
              qtyIn: 0,
              qtyOut: need.qty,
              resultingStock: newStock,
              unit: need.unit,
              reason: `Consumo automático por receta (${saleCode})`,
              dateKey,
              timeStr,
              userUid: user!.uid,
              userName: activeActorName,
              refId: saleId,
              createdAt: serverTimestamp(),
            });
          }

          if (cashData && activeCashSession) {
            const nextCashSales =
              paymentMethod === 'efectivo'
                ? Number((Number(cashData.cashSales || 0) + finalTotal).toFixed(2))
                : Number(cashData.cashSales || 0);
            const nextYapeSales =
              paymentMethod === 'yape'
                ? Number((Number(cashData.yapeSales || 0) + finalTotal).toFixed(2))
                : Number(cashData.yapeSales || 0);
            const nextExpected = Number(
              (
                Number(cashData.openingAmount || 0) +
                nextCashSales -
                Number(cashData.cashExpenses || 0) -
                Number(cashData.withdrawals || 0)
              ).toFixed(2),
            );
            tx.update(doc(db, 'cash_sessions', activeCashSession.id), {
              cashSales: nextCashSales,
              yapeSales: nextYapeSales,
              salesCount: Number(cashData.salesCount || 0) + 1,
              expectedCash: nextExpected,
              updatedAt: serverTimestamp(),
            });
          }
        });

        await logAudit({
          operationType: 'venta',
          module: 'ventas',
          entityId: saleId,
          summary: `Venta ${saleCode} por ${formatSoles(finalTotal)} (${paymentMethod.toUpperCase()}) · ${activeActorName}`,
          userUid: user!.uid,
          userName: activeActorName,
          userEmail: profile?.email,
        });
      }

      setSuccessReceipt({
        code: saleCode,
        total: finalTotal,
        received: finalReceived,
        method: paymentMethod,
        change: finalChange,
        cashier: activeActorName,
      });
      setCart([]);
      setCashMode('exacto');
      setCashReceivedStr('');
      setYapePhotoInput(null);
      setYapePreview(null);
      showToast(
        paymentMethod === 'efectivo' && finalChange > 0
          ? `¡Venta registrada! Dar vuelto: ${formatSoles(finalChange)}`
          : '¡Venta registrada correctamente!',
        'success',
      );
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, 'sales');
      }
      setError(getSafeErrorMessage(err, 'No se pudo registrar la venta.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoidSale = async () => {
    if (!voidTarget || !isBoss) return;
    if (!voidReason.trim()) {
      showToast('Ingresa el motivo de la anulación.', 'error');
      return;
    }
    try {
      const { dateKey, timeStr } = getLimaNowParts();
      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          const idx = draft.sales.findIndex((s) => s.id === voidTarget.id);
          if (idx !== -1) {
            draft.sales[idx] = {
              ...draft.sales[idx],
              status: 'anulada',
              voidReason: voidReason.trim().slice(0, 300),
              voidedByUid: activeActorId,
              voidedByName: activeActorName,
              voidedAt: `${dateKey} ${timeStr}`,
            };
          }
          appendLocalAudit(draft, {
            operationType: 'anulacion',
            module: 'ventas',
            entityId: voidTarget.id,
            summary: `Venta ${voidTarget.code} anulada (${formatSoles(voidTarget.total)}).`,
            reason: voidReason.trim(),
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
      } else {
        if (!user || !profile) return;
        await updateDoc(doc(db, 'sales', voidTarget.id), {
          status: 'anulada',
          voidReason: voidReason.trim().slice(0, 300),
          voidedByUid: user.uid,
          voidedByName: activeActorName,
          voidedAt: `${dateKey} ${timeStr}`,
        });
        await logAudit({
          operationType: 'anulacion',
          module: 'ventas',
          entityId: voidTarget.id,
          summary: `Venta ${voidTarget.code} anulada (${formatSoles(voidTarget.total)}).`,
          reason: voidReason.trim(),
          userUid: user.uid,
          userName: activeActorName,
          userEmail: profile.email,
        });
      }
      showToast(`Venta ${voidTarget.code} anulada conservando el registro original.`);
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    }
  };

  const handleRequestDeletion = async () => {
    if (!requestTarget) return;
    if (requestReason.trim().length < 3) {
      showToast('Explica el motivo del error (mínimo 3 caracteres).', 'error');
      return;
    }
    setRequestSubmitting(true);
    try {
      await submitDeletionRequest({
        targetCollection: 'sales',
        targetId: requestTarget.id,
        targetCode: requestTarget.code,
        targetSummary: requestTarget.items.map((it) => `${it.quantity}× ${it.name}`).join(', '),
        targetAmount: requestTarget.total,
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

  const pendingSaleRequestIds = useMemo(
    () =>
      new Set(
        deletionRequests
          .filter((r) => r.targetCollection === 'sales' && r.status === 'pendiente')
          .map((r) => r.targetId),
      ),
    [deletionRequests],
  );

  const filteredSales = useMemo(
    () => (dateFilter ? sales.filter((s) => s.dateKey === dateFilter) : sales),
    [sales, dateFilter],
  );

  return (
    <div className="space-y-5">
      {/* Top Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-white rounded-2xl border border-[#70452E]/10">
          <button
            onClick={() => setTab('pos')}
            className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'pos' ? 'bg-[#FDEEF2] text-[#C8436B]' : 'text-[#70452E]/75 hover:text-[#3B261C]'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            Nueva venta
          </button>
          <button
            onClick={() => setTab('historial')}
            className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'historial' ? 'bg-[#EAF7F5] text-[#235F59]' : 'text-[#70452E]/75 hover:text-[#3B261C]'
            }`}
          >
            <List className="w-4 h-4" />
            {isBoss ? 'Ventas registradas' : 'Mis ventas'} ({sales.length})
          </button>
        </div>

        <div className="text-xs text-[#70452E]/75">
          {activeCashSession ? (
            <span>
              Caja abierta: <strong className="text-[#235F59]">{activeCashSession.code}</strong>
            </span>
          ) : (
            <span className="text-[#92400E]">Sin caja abierta (opcional, ábrela en Caja)</span>
          )}
        </div>
      </div>

      {tab === 'pos' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Catalog Area */}
          <div className="xl:col-span-7 2xl:col-span-8 space-y-4">
            {/* Category filter strip */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              <button
                onClick={() => setSelectedCategory('TODAS')}
                className={`min-h-[42px] px-4 rounded-2xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  selectedCategory === 'TODAS'
                    ? 'bg-[#70452E] text-white border-[#70452E]'
                    : 'bg-white text-[#70452E] border-[#70452E]/15 hover:bg-[#FFF5E9]'
                }`}
              >
                Todas ({activeProducts.length})
              </button>
              {PRODUCT_CATEGORIES.map((cat) => {
                const count = activeProducts.filter((p) => p.category === cat).length;
                if (count === 0) return null;
                return (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[42px] px-4 rounded-2xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-[#F27D9E] text-white border-[#F27D9E]'
                        : 'bg-white text-[#70452E] border-[#70452E]/15 hover:bg-[#FFF5E9]'
                    }`}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
            </div>

            {usingFallbackCatalog && (
              <div className="bg-[#FFF5E9] border border-[#F27D9E]/35 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#70452E]">
                <span>
                  Mostrando el <strong>menú oficial CONGELATTO</strong> para que siempre puedas vender. Cuando el BOSS cargue o abastezca el inventario, aquí verás el stock en tiempo real.
                </span>
                {isLocalMode ? (
                  <button
                    type="button"
                    onClick={() => {
                      seedOfficialCatalogLocal(activeActorId, activeActorName);
                      showToast('¡Menú oficial CONGELATTO guardado con control de stock!', 'success');
                    }}
                    className="min-h-[36px] px-3.5 rounded-xl bg-[#F27D9E] text-white font-bold hover:bg-[#D95980] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Activar stock
                  </button>
                ) : (
                  isBoss &&
                  onGoToSettings && (
                    <button
                      type="button"
                      onClick={onGoToSettings}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#F27D9E] text-white font-bold hover:bg-[#D95980] shrink-0 cursor-pointer"
                    >
                      Cargar inventario
                    </button>
                  )
                )}
              </div>
            )}

            {activeProducts.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center space-y-3">
                <ShoppingBag className="w-10 h-10 text-[#F27D9E] mx-auto opacity-80" />
                <h3 className="text-lg font-bold text-[#3B261C]">No hay productos activos</h3>
                <p className="text-sm text-[#70452E]/75 max-w-md mx-auto">
                  {isBoss
                    ? 'Activa productos en Inventario o carga el menú oficial desde Configuración.'
                    : 'Solicita al administrador (BOSS) que active los productos disponibles.'}
                </p>
                {isBoss && onGoToSettings && (
                  <button
                    onClick={onGoToSettings}
                    className="min-h-[46px] px-6 rounded-2xl bg-[#F27D9E] text-white font-semibold hover:bg-[#D95980] cursor-pointer"
                  >
                    Ir a Configuración
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {filteredProducts.map((p) => {
                  const tint = CATEGORY_TINTS[p.category];
                  const inCart = cart.find((l) => l.product.id === p.id)?.quantity ?? 0;
                  const outOfStock = p.trackStock && p.stock <= 0;
                  const lowStock = p.trackStock && p.stock > 0 && p.stock <= p.minStock;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addToCart(p)}
                      className={`text-left p-4 rounded-3xl border bg-white hover:bg-[#FFF9F2] active:scale-[0.98] transition-all flex flex-col justify-between min-h-[126px] cursor-pointer ${
                        inCart > 0
                          ? 'border-[#F27D9E] ring-2 ring-[#F27D9E]/20'
                          : outOfStock
                            ? 'border-[#DC2626]/35'
                            : tint.border
                      }`}
                    >
                      <div className="w-full">
                        <div className="text-[11px] font-semibold text-[#70452E]/65 truncate">
                          {p.category}
                        </div>
                        <div className="text-sm font-bold text-[#3B261C] leading-snug mt-0.5 line-clamp-2">
                          {p.name}
                        </div>
                        {p.presentation && (
                          <div className="text-[11px] text-[#70452E]/60 mt-0.5 truncate">
                            {p.presentation}
                          </div>
                        )}
                      </div>

                      <div className="flex items-end justify-between gap-2 mt-3 pt-2 border-t border-[#70452E]/8 w-full">
                        <span className="text-lg font-extrabold font-mono tabular-nums text-[#70452E]">
                          {formatSoles(p.price)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold tabular-nums text-right ${
                            inCart > 0
                              ? 'text-[#D95980]'
                              : outOfStock
                                ? 'text-[#DC2626]'
                                : lowStock
                                  ? 'text-[#B45309]'
                                  : 'text-[#379187]'
                          }`}
                        >
                          {inCart > 0
                            ? `${inCart} en carrito`
                            : p.trackStock
                              ? outOfStock
                                ? '0 disp.'
                                : `${p.stock} disp.`
                              : 'Disponible'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cart & Checkout Panel */}
          <div className="xl:col-span-5 2xl:col-span-4 bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-5 xl:sticky xl:top-20">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#3B261C]">
                Carrito ({cartCount})
              </h2>
              {cart.length > 0 && (
                <button
                  onClick={() => {
                    setCart([]);
                    setError('');
                  }}
                  className="text-xs font-semibold text-[#991B1B] hover:underline cursor-pointer"
                >
                  Vaciar
                </button>
              )}
            </div>

            {/* Post-sale receipt with prominent change */}
            {successReceipt && (
              <div className="p-4 rounded-2xl bg-[#EAF7F5] border border-[#55B8AE]/45 text-[#1F5650] space-y-1.5">
                <div className="flex items-center gap-2 font-extrabold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-[#379187] shrink-0" />
                  <span>¡Venta registrada! ({successReceipt.code})</span>
                </div>
                <div className="text-xs font-mono tabular-nums">
                  Cobro: <strong>{formatSoles(successReceipt.total)}</strong> ·{' '}
                  {successReceipt.method === 'efectivo'
                    ? `Pagó con ${formatSoles(successReceipt.received)}`
                    : 'YAPE'} · {successReceipt.cashier}
                </div>
                {successReceipt.method === 'efectivo' && (
                  <div className="pt-1.5 mt-1 border-t border-[#55B8AE]/30 flex items-baseline justify-between">
                    <span className="text-xs font-bold">
                      {successReceipt.change === 0 ? 'Pago exacto' : 'Vuelto a entregar:'}
                    </span>
                    <span className="text-2xl font-extrabold font-mono tabular-nums text-[#166534]">
                      {formatSoles(successReceipt.change)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {cart.length === 0 ? (
              <div className="py-8 text-center text-sm text-[#70452E]/60 border-y border-dashed border-[#70452E]/15">
                Toca cualquier producto para agregarlo al pedido.
              </div>
            ) : (
              <div className="divide-y divide-[#70452E]/10 max-h-[240px] overflow-y-auto pr-1">
                {cart.map((line) => (
                  <div key={line.product.id} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#3B261C] truncate">
                        {line.product.name}
                      </div>
                      <div className="text-xs text-[#70452E]/70 font-mono tabular-nums">
                        {formatSoles(line.product.price)} c/u ·{' '}
                        <strong>{formatSoles(line.product.price * line.quantity)}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => updateQty(line.product.id, -1)}
                        aria-label="Disminuir cantidad"
                        className="w-9 h-9 rounded-xl bg-[#FFF5E9] text-[#70452E] flex items-center justify-center hover:bg-[#FDEEF2] cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-7 text-center text-sm font-bold font-mono tabular-nums">
                        {line.quantity}
                      </span>
                      <button
                        onClick={() => updateQty(line.product.id, 1)}
                        aria-label="Aumentar cantidad"
                        className="w-9 h-9 rounded-xl bg-[#FFF5E9] text-[#70452E] flex items-center justify-center hover:bg-[#EAF7F5] cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => removeLine(line.product.id)}
                        aria-label="Eliminar producto"
                        className="w-9 h-9 rounded-xl text-[#991B1B]/70 hover:bg-[#FEF2F2] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Total */}
            <div className="flex items-baseline justify-between pt-2 border-t border-[#70452E]/10">
              <span className="text-sm font-bold text-[#70452E]">TOTAL A COBRAR</span>
              <span className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C]">
                {formatSoles(cartTotal)}
              </span>
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('efectivo');
                    setError('');
                  }}
                  className={`min-h-[52px] rounded-2xl border font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    paymentMethod === 'efectivo'
                      ? 'bg-[#EAF7F5] border-[#55B8AE] text-[#1F5650]'
                      : 'bg-white border-[#70452E]/15 text-[#70452E]'
                  }`}
                >
                  <Banknote className="w-5 h-5" />
                  Efectivo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('yape');
                    setError('');
                  }}
                  className={`min-h-[52px] rounded-2xl border font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    paymentMethod === 'yape'
                      ? 'bg-[#F5EFF7] border-[#A77AB4] text-[#5C3D67]'
                      : 'bg-white border-[#70452E]/15 text-[#70452E]'
                  }`}
                >
                  <Smartphone className="w-5 h-5" />
                  Yape
                </button>
              </div>

              {paymentMethod === 'efectivo' ? (
                <div className="space-y-3 p-4 rounded-2xl bg-[#FFF9F2] border border-[#70452E]/10">
                  {/* Clear Exact vs Other Amount choice */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCashMode('exacto');
                        setCashReceivedStr(cartTotal > 0 ? cartTotal.toFixed(2) : '');
                        setError('');
                      }}
                      className={`min-h-[48px] px-3 rounded-2xl border text-xs font-extrabold transition-all cursor-pointer flex flex-col items-center justify-center leading-tight ${
                        cashMode === 'exacto'
                          ? 'bg-[#55B8AE] border-[#55B8AE] text-white'
                          : 'bg-white border-[#70452E]/15 text-[#70452E] hover:bg-[#EAF7F5]'
                      }`}
                    >
                      <span>Monto exacto</span>
                      <span className="font-mono tabular-nums opacity-95">
                        {formatSoles(cartTotal)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCashMode('otro');
                        setError('');
                        window.setTimeout(() => cashInputRef.current?.focus(), 40);
                      }}
                      className={`min-h-[48px] px-3 rounded-2xl border text-xs font-extrabold transition-all cursor-pointer flex flex-col items-center justify-center leading-tight ${
                        cashMode === 'otro'
                          ? 'bg-[#70452E] border-[#70452E] text-white'
                          : 'bg-white border-[#70452E]/15 text-[#70452E] hover:bg-[#FFF5E9]'
                      }`}
                    >
                      <span>Me da otro monto</span>
                      <span className="font-normal opacity-90">Calcular vuelto</span>
                    </button>
                  </div>

                  {/* Quick Bill Buttons & Custom Input */}
                  {cashMode === 'otro' && (
                    <div className="space-y-2.5">
                      <label htmlFor="cash-given-input" className="block text-xs font-bold text-[#70452E]">
                        ¿Cuánto dinero te da el cliente? (S/)
                      </label>
                      <input
                        id="cash-given-input"
                        ref={cashInputRef}
                        type="number"
                        min="0"
                        step="0.10"
                        inputMode="decimal"
                        value={cashReceivedStr}
                        onChange={(e) => {
                          setCashReceivedStr(e.target.value);
                          setError('');
                        }}
                        placeholder={cartTotal > 0 ? cartTotal.toFixed(2) : '0.00'}
                        className="w-full min-h-[52px] px-4 rounded-2xl border-2 border-[#55B8AE]/45 bg-white text-2xl font-extrabold font-mono tabular-nums text-[#3B261C] focus:outline-none focus:ring-2 focus:ring-[#55B8AE]/40 focus:border-[#55B8AE]"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {quickBillOptions.map((v) => {
                          const selected = Number.parseFloat(cashReceivedStr || '0') === v;
                          return (
                            <button
                              key={v}
                              type="button"
                              onClick={() => {
                                setCashReceivedStr(String(v));
                                setError('');
                              }}
                              className={`px-3 min-h-[38px] rounded-xl border text-xs font-extrabold font-mono tabular-nums cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-[#70452E] text-white border-[#70452E]'
                                  : 'bg-white border-[#70452E]/15 text-[#70452E] hover:bg-[#FFF5E9]'
                              }`}
                            >
                              S/ {v}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* CRYSTAL CLEAR 3-LINE CALCULATION SUMMARY */}
                  <div
                    className={`rounded-2xl p-4 border space-y-2 ${
                      cart.length === 0
                        ? 'bg-white border-[#70452E]/10 text-[#70452E]/60'
                        : cashInsufficient
                          ? 'bg-[#FEF2F2] border-[#DC2626]/35 text-[#991B1B]'
                          : 'bg-[#EAF7F5] border-[#55B8AE]/50 text-[#1F5650]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold opacity-90">
                      <span>Total a cobrar</span>
                      <span className="font-mono tabular-nums">{formatSoles(cartTotal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs font-semibold opacity-90">
                      <span>Cliente te paga con</span>
                      <span className="font-mono tabular-nums">{formatSoles(effectiveReceived)}</span>
                    </div>
                    <div className="pt-2 border-t border-current/15 flex items-baseline justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wide">
                        {cart.length === 0
                          ? 'Vuelto'
                          : cashInsufficient
                            ? 'Falta dinero'
                            : changeAmount === 0
                              ? '¡Pago exacto!'
                              : 'Vuelto a dar'}
                      </span>
                      <span className="text-3xl font-extrabold font-mono tabular-nums">
                        {cart.length === 0
                          ? 'S/ 0.00'
                          : cashInsufficient
                            ? formatSoles(Math.abs(changeAmount))
                            : changeAmount === 0
                              ? 'S/ 0.00'
                              : formatSoles(changeAmount)}
                      </span>
                    </div>
                    {cart.length > 0 && !cashInsufficient && changeAmount === 0 && (
                      <div className="text-[11px] font-semibold text-center opacity-85">
                        No tienes que dar vuelto (monto tal cual).
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3 p-4 rounded-2xl bg-[#F5EFF7]/70 border border-[#A77AB4]/30">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#5C3D67]">
                      Comprobante de Yape (obligatorio)
                    </span>
                    {settings?.yapeNumber && (
                      <span className="text-xs font-mono tabular-nums text-[#5C3D67]">
                        {settings.yapeNumber}
                      </span>
                    )}
                  </div>

                  {yapePreview ? (
                    <div className="relative rounded-2xl overflow-hidden border border-[#A77AB4]/40 bg-white">
                      <img
                        src={yapePreview}
                        alt="Vista previa comprobante Yape"
                        className="w-full max-h-48 object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setYapePhotoInput(null);
                          setYapePreview(null);
                        }}
                        aria-label="Quitar comprobante"
                        className="absolute top-2 right-2 w-9 h-9 rounded-xl bg-black/65 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCamera(true)}
                        className="min-h-[52px] rounded-2xl bg-[#A77AB4] text-white font-semibold text-xs inline-flex flex-col items-center justify-center gap-1 hover:opacity-90 cursor-pointer"
                      >
                        <Camera className="w-5 h-5" />
                        Tomar foto
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[52px] rounded-2xl bg-white border border-[#A77AB4]/45 text-[#5C3D67] font-semibold text-xs inline-flex flex-col items-center justify-center gap-1 hover:bg-[#F5EFF7] cursor-pointer"
                      >
                        <Upload className="w-5 h-5" />
                        Subir imagen
                      </button>
                    </div>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleYapeFile(f);
                    }}
                  />
                </div>
              )}
            </div>

            {error && (
              <p className="text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#DC2626]/25 rounded-2xl p-3">
                {error}
              </p>
            )}

            <button
              type="button"
              disabled={
                submitting ||
                cart.length === 0 ||
                cashInsufficient ||
                (paymentMethod === 'yape' && !yapePhotoInput)
              }
              onClick={() => void handleConfirmSale()}
              className="w-full min-h-[54px] rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white font-extrabold text-base transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? 'Registrando venta...' : `Confirmar venta · ${formatSoles(cartTotal)}`}
            </button>
          </div>
        </div>
      ) : (
        /* Sales History Tab */
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[#3B261C]">
              {isBoss ? 'Historial de ventas' : 'Mis ventas registradas'}
            </h2>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-[#70452E]/20 text-xs font-mono text-[#3B261C]"
              />
              {dateFilter && (
                <button
                  onClick={() => setDateFilter('')}
                  className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer"
                >
                  Ver todas
                </button>
              )}
            </div>
          </div>

          {filteredSales.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#70452E]/65">
              No hay ventas registradas para esta fecha.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                    <th className="py-2.5 pr-3">Código</th>
                    <th className="py-2.5 pr-3">Fecha / Hora</th>
                    <th className="py-2.5 pr-3">Productos</th>
                    <th className="py-2.5 pr-3">Pago</th>
                    <th className="py-2.5 pr-3">Detalle / Vuelto</th>
                    <th className="py-2.5 pr-3">Atendió</th>
                    <th className="py-2.5 pr-3 text-right">Total</th>
                    <th className="py-2.5 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#70452E]/8">
                  {filteredSales.map((s) => (
                    <tr key={s.id} className="hover:bg-[#FFF9F2]">
                      <td className="py-3 pr-3 font-mono text-xs font-semibold whitespace-nowrap">
                        {s.code}
                      </td>
                      <td className="py-3 pr-3 font-mono tabular-nums text-xs whitespace-nowrap text-[#70452E]/80">
                        {formatLimaDisplayDate(s.dateKey)} · {s.timeStr.slice(0, 5)}
                      </td>
                      <td className="py-3 pr-3 text-xs text-[#3B261C] max-w-[240px]">
                        {s.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                      </td>
                      <td className="py-3 pr-3 text-xs font-semibold whitespace-nowrap">
                        {s.paymentMethod === 'yape' ? 'Yape' : 'Efectivo'}
                      </td>
                      <td className="py-3 pr-3">
                        {s.paymentMethod === 'yape' ? (
                          <EvidencePhotoButton url={s.receiptUrl} mediaId={s.receiptMediaId} label="Ver Yape" />
                        ) : (
                          <span className="text-xs font-mono tabular-nums text-[#70452E]/75">
                            Pagó {formatSoles(s.cashReceived)} · Vuelto {formatSoles(s.changeGiven)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-xs text-[#70452E] whitespace-nowrap">
                        {s.cashierName}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                        {formatSoles(s.total)}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {s.status === 'anulada' ? (
                          <span className="text-xs font-bold text-[#DC2626]" title={s.voidReason}>
                            Anulada
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            {pendingSaleRequestIds.has(s.id) ? (
                              <span className="text-[11px] font-bold text-[#92400E] bg-[#FFFBEB] border border-[#D97706]/25 px-2 py-0.5 rounded-full">
                                Revisión BOSS
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-[#16A34A]">Completada</span>
                            )}
                            {isBoss ? (
                              <button
                                onClick={() => {
                                  setVoidTarget(s);
                                  setVoidReason('');
                                }}
                                title="Anular venta"
                                className="p-1.5 rounded-lg text-[#991B1B]/70 hover:bg-[#FEF2F2] cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              !pendingSaleRequestIds.has(s.id) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRequestTarget(s);
                                    setRequestReason('');
                                  }}
                                  title="Solicitar eliminación por error"
                                  className="px-2 py-1 rounded-lg bg-[#FFF5E9] hover:bg-[#FDEEF2] text-[#C8436B] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Flag className="w-3 h-3" />
                                  Error
                                </button>
                              )
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Camera Modal for Yape */}
      {showCamera && (
        <CameraCaptureModal
          title="Foto del comprobante Yape"
          facingMode="environment"
          onCapture={handleYapeFile}
          onClose={() => setShowCamera(false)}
        />
      )}

      {/* Void Sale Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 border border-[#70452E]/10 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-[#3B261C]">Anular venta {voidTarget.code}</h3>
            <p className="text-sm text-[#70452E]/80">
              La venta se conservará en el historial marcada como <strong>Anulada</strong> por{' '}
              {formatSoles(voidTarget.total)}.
            </p>
            <textarea
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              rows={3}
              placeholder="Escribe el motivo obligatorio de la anulación..."
              className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#F27D9E]/40"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setVoidTarget(null)}
                className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={() => void handleVoidSale()}
                className="min-h-[44px] px-5 rounded-2xl bg-[#DC2626] text-white text-sm font-bold hover:opacity-90 cursor-pointer"
              >
                Confirmar anulación
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Collaborator Request Deletion Modal */}
      {requestTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 border border-[#70452E]/10 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-[#3B261C]">
              Pedir eliminación de {requestTarget.code}
            </h3>
            <p className="text-sm text-[#70452E]/80">
              Se enviará una solicitud al <strong>BOSS</strong> para autorizar la anulación de{' '}
              <strong>{formatSoles(requestTarget.total)}</strong>.
            </p>
            <textarea
              value={requestReason}
              onChange={(e) => setRequestReason(e.target.value)}
              rows={3}
              maxLength={400}
              placeholder="Ej. Lo registré dos veces por error..."
              className="w-full p-3 rounded-2xl border border-[#70452E]/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#F27D9E]/40"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="min-h-[44px] px-4 rounded-2xl text-sm font-semibold text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={requestSubmitting}
                onClick={() => void handleRequestDeletion()}
                className="min-h-[44px] px-5 rounded-2xl bg-[#F27D9E] text-white text-sm font-bold hover:bg-[#D95980] disabled:opacity-50 cursor-pointer"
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
