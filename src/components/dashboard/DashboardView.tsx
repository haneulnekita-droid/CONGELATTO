import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calculator,
  Camera,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  LogOut,
  Package,
  PackagePlus,
  Receipt,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { formatSoles, getLimaNowParts } from '../../lib/format.ts';
import { seedOfficialCatalogLocal } from '../../lib/localStore.ts';
import { useToast } from '../common/Toast.tsx';
import { ConitoHeroMascot } from '../common/ConitoGuide.tsx';
import { EvidencePhotoButton } from '../common/EvidenceComponents.tsx';
import { OFFICIAL_LOGO_URL, type AppSection } from '../../types/index.ts';

interface Props {
  onNavigate: (section: AppSection) => void;
}

const CHART_COLORS = ['#F27D9E', '#55B8AE', '#A77AB4', '#70452E', '#E8A87C', '#41B3A3'];

export const DashboardView: React.FC<Props> = ({ onNavigate }) => {
  const {
    isBoss,
    isLocalMode,
    activeActorId,
    activeActorName,
    activeActorColor,
    canRegisterExpenses,
  } = useAuth();
  const {
    products,
    supplies,
    sales,
    expenses,
    stockEntries,
    attendance,
    cashSessions,
    workerSessions,
    pendingDeletionsCount,
    pendingStockAlertsCount,
    alerts,
    activeCashSession,
    todayAttendance,
  } = useData();
  const { showToast } = useToast();
  const [seeding, setSeeding] = useState(false);
  const [bossChartTab, setBossChartTab] = useState<'ventas' | 'pagos' | 'equipo'>('ventas');

  const { dateKey: todayKey, monthKey } = getLimaNowParts();

  const metrics = useMemo(() => {
    const validSales = sales.filter((s) => s.status === 'completada');
    const todaySales = validSales.filter((s) => s.dateKey === todayKey);
    const totalToday = todaySales.reduce((acc, s) => acc + s.total, 0);
    const cashToday = todaySales.filter((s) => s.paymentMethod === 'efectivo').reduce((acc, s) => acc + s.total, 0);
    const yapeToday = todaySales.filter((s) => s.paymentMethod === 'yape').reduce((acc, s) => acc + s.total, 0);

    const activeExpensesToday = expenses.filter(
      (e) => e.status === 'activo' && e.dateKey === todayKey && !e.isInventoryPurchase,
    );
    const allExpensesToday = expenses.filter((e) => e.status === 'activo' && e.dateKey === todayKey);
    const expToday = activeExpensesToday.reduce((acc, e) => acc + e.amount, 0);
    const totalSpentToday = allExpensesToday.reduce((acc, e) => acc + e.amount, 0);
    const netOperating = totalToday - expToday;

    const availProducts = products.filter((p) => p.active && (!p.trackStock || p.stock > 0)).length;
    const availSupplies = supplies.filter((s) => s.active && s.stock > 0).length;
    const lowStock = alerts.filter((a) => a.kind === 'proximo_minimo' || a.kind === 'bajo').length;
    const outOfStock = alerts.filter((a) => a.kind === 'agotado').length;
    const entriesToday = stockEntries.filter((en) => en.dateKey === todayKey).length;
    const attendedToday = attendance.filter((a) => a.dateKey === todayKey).length;
    const pendingCash = cashSessions.filter((c) => c.status === 'pendiente').length;
    const cashDiffTotal = cashSessions
      .filter((c) => c.dateKey === todayKey && c.difference !== undefined)
      .reduce((acc, c) => acc + (c.difference ?? 0), 0);

    return {
      totalToday,
      cashToday,
      yapeToday,
      expToday,
      totalSpentToday,
      netOperating,
      salesCountToday: todaySales.length,
      availProducts,
      availSupplies,
      lowStock,
      outOfStock,
      entriesToday,
      attendedToday,
      pendingCash,
      cashDiffTotal,
      validSales,
    };
  }, [sales, expenses, products, supplies, alerts, stockEntries, attendance, cashSessions, todayKey]);

  const chartData = useMemo(() => {
    const validSales = metrics.validSales;
    // Last 7 days
    const byDay = new Map<string, number>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const key = getLimaNowParts(d).dateKey;
      byDay.set(key, 0);
    }
    validSales.forEach((s) => {
      if (byDay.has(s.dateKey)) byDay.set(s.dateKey, (byDay.get(s.dateKey) ?? 0) + s.total);
    });
    const daily = Array.from(byDay.entries()).map(([k, total]) => ({
      day: k.slice(5).split('-').reverse().join('/'),
      total: Number(total.toFixed(2)),
    }));

    // By month
    const byMonth = new Map<string, number>();
    validSales.forEach((s) => {
      const mk = s.dateKey.slice(0, 7);
      byMonth.set(mk, (byMonth.get(mk) ?? 0) + s.total);
    });
    const monthly = Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([m, total]) => ({ month: m, total: Number(total.toFixed(2)) }));

    // Payment method (this month)
    const monthSales = validSales.filter((s) => s.dateKey.startsWith(monthKey));
    const cashM = monthSales.filter((s) => s.paymentMethod === 'efectivo').reduce((a, s) => a + s.total, 0);
    const yapeM = monthSales.filter((s) => s.paymentMethod === 'yape').reduce((a, s) => a + s.total, 0);
    const byPayment = [
      { name: 'Efectivo', value: Number(cashM.toFixed(2)) },
      { name: 'Yape', value: Number(yapeM.toFixed(2)) },
    ];

    // Top products
    const prodMap = new Map<string, number>();
    validSales.forEach((s) =>
      s.items.forEach((it) => prodMap.set(it.name, (prodMap.get(it.name) ?? 0) + it.quantity)),
    );
    const topProducts = Array.from(prodMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, qty]) => ({ name: name.replace('Helado en cono o vaso', 'Cono/Vaso'), qty }));

    // Expenses by category
    const expMap = new Map<string, number>();
    expenses
      .filter((e) => e.status === 'activo' && !e.isInventoryPurchase)
      .forEach((e) => expMap.set(e.category, (expMap.get(e.category) ?? 0) + e.amount));
    const expByCat = Array.from(expMap.entries()).map(([name, value]) => ({
      name,
      value: Number(value.toFixed(2)),
    }));

    // Sales by collaborator
    const collabMap = new Map<string, number>();
    validSales.forEach((s) =>
      collabMap.set(s.cashierName, (collabMap.get(s.cashierName) ?? 0) + s.total),
    );
    const byCollab = Array.from(collabMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, total]) => ({ name, total: Number(total.toFixed(2)) }));

    return { daily, monthly, byPayment, topProducts, expByCat, byCollab };
  }, [metrics.validSales, expenses, monthKey]);

  const liveFeed = useMemo(() => {
    type FeedItem = {
      id: string;
      kind: 'sale' | 'expense';
      code: string;
      dateKey: string;
      timeStr: string;
      title: string;
      actor: string;
      method: 'efectivo' | 'yape';
      amount: number;
      voided: boolean;
      photoUrl?: string;
      photoMediaId?: string;
    };
    const sItems: FeedItem[] = sales.slice(0, 14).map((s) => ({
      id: `s_${s.id}`,
      kind: 'sale',
      code: s.code,
      dateKey: s.dateKey,
      timeStr: s.timeStr,
      title: s.items.map((it) => `${it.quantity}× ${it.name}`).join(', '),
      actor: s.cashierName,
      method: s.paymentMethod,
      amount: s.total,
      voided: s.status === 'anulada',
      photoUrl: s.receiptUrl,
      photoMediaId: s.receiptMediaId,
    }));
    const eItems: FeedItem[] = expenses.slice(0, 14).map((e) => ({
      id: `e_${e.id}`,
      kind: 'expense',
      code: e.code,
      dateKey: e.dateKey,
      timeStr: e.timeStr,
      title: e.concept,
      actor: e.responsibleName,
      method: e.paymentMethod,
      amount: e.amount,
      voided: e.status === 'anulado',
      photoUrl: e.receiptUrl,
      photoMediaId: e.receiptMediaId,
    }));
    return [...sItems, ...eItems]
      .sort((a, b) => `${b.dateKey} ${b.timeStr}`.localeCompare(`${a.dateKey} ${a.timeStr}`))
      .slice(0, 12);
  }, [sales, expenses]);

  const todayTeam = useMemo(() => {
    type TeamRow = {
      key: string;
      name: string;
      dni?: string;
      color: string;
      salesTotal: number;
      salesCount: number;
      checkInTime?: string;
      checkOutTime?: string;
      checkInPhotoUrl?: string;
      checkInMediaId?: string;
      hasOpenCash: boolean;
    };
    const map = new Map<string, TeamRow>();
    const norm = (s: string) => s.trim().toLowerCase();

    for (const ws of workerSessions) {
      if (ws.dateKey !== todayKey) continue;
      const k = norm(ws.displayName);
      map.set(k, {
        key: ws.uid,
        name: ws.displayName,
        dni: ws.dni,
        color: ws.color || '#55B8AE',
        salesTotal: 0,
        salesCount: 0,
        hasOpenCash: false,
      });
    }

    for (const att of attendance) {
      if (att.dateKey !== todayKey) continue;
      const k = norm(att.userName);
      const prev = map.get(k) ?? {
        key: att.id,
        name: att.userName,
        color: '#F27D9E',
        salesTotal: 0,
        salesCount: 0,
        hasOpenCash: false,
      };
      map.set(k, {
        ...prev,
        checkInTime: att.checkInTime || prev.checkInTime,
        checkOutTime: att.checkOutTime || prev.checkOutTime,
        checkInPhotoUrl: att.checkInPhotoUrl || prev.checkInPhotoUrl,
        checkInMediaId: att.checkInMediaId || prev.checkInMediaId,
      });
    }

    for (const s of sales) {
      if (s.dateKey !== todayKey || s.status !== 'completada') continue;
      const k = norm(s.cashierName);
      const prev = map.get(k) ?? {
        key: `wk_${k}`,
        name: s.cashierName,
        color: '#A77AB4',
        salesTotal: 0,
        salesCount: 0,
        hasOpenCash: false,
      };
      map.set(k, {
        ...prev,
        salesTotal: Number((prev.salesTotal + s.total).toFixed(2)),
        salesCount: prev.salesCount + 1,
      });
    }

    for (const cs of cashSessions) {
      if (cs.status !== 'abierta') continue;
      const k = norm(cs.collaboratorName);
      const prev = map.get(k);
      if (prev) prev.hasOpenCash = true;
    }

    return Array.from(map.values()).sort((a, b) => b.salesTotal - a.salesTotal || a.name.localeCompare(b.name));
  }, [workerSessions, attendance, sales, cashSessions, todayKey]);

  const handleLoadLocalCatalog = () => {
    setSeeding(true);
    try {
      seedOfficialCatalogLocal(activeActorId, activeActorName);
      showToast('¡Menú oficial CONGELATTO cargado! Ya puedes vender.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo cargar el menú.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  // Collaborator & Quick Shift Home
  if (!isBoss) {
    return (
      <div className="space-y-6">
        {/* Hero Cute Conito Welcome + Attendance Prompt & Reminders */}
        <div
          className={`rounded-3xl border-2 p-5 sm:p-6 space-y-4 ${
            !todayAttendance
              ? 'bg-[#FDEEF2] border-[#F27D9E]/45'
              : todayAttendance.status === 'pendiente_salida'
                ? 'bg-[#EAF7F5] border-[#55B8AE]/45'
                : 'bg-white border-[#70452E]/10'
          }`}
        >
          <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5">
            <ConitoHeroMascot sizeClass="w-24 h-24 sm:w-28 sm:h-28" />
            <div className="text-center sm:text-left flex-1 min-w-0">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#70452E]/80 mb-1">
                <span
                  className="w-3 h-3 rounded-full inline-block"
                  style={{ backgroundColor: activeActorColor }}
                />
                <span>{isLocalMode ? 'Turno rápido del día' : 'Equipo CONGELATTO'} · {todayKey}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#3B261C]">
                ¡Hola, {activeActorName}!
              </h2>
              <p className="text-xs sm:text-sm text-[#3B261C]/90 mt-1 leading-relaxed">
                {!todayAttendance ? (
                  <>
                    <strong>Conito te pide primero tu asistencia:</strong> marca tu <strong>entrada con foto</strong> antes de atender. Al terminar te recordaré marcar tu <strong>salida</strong>.
                  </>
                ) : todayAttendance.status === 'pendiente_salida' ? (
                  <>
                    <strong>¡Entrada registrada ({todayAttendance.checkInTime || '--:--'})!</strong> Recuerda: todo queda a tu nombre y al terminar tu turno no olvides marcar tu <strong>salida</strong>.
                  </>
                ) : (
                  <>
                    <strong>¡Excelente trabajo hoy!</strong> Tu asistencia de entrada y salida ya está completa.
                  </>
                )}
              </p>

              <div className="mt-3 flex flex-wrap justify-center sm:justify-start gap-2">
                {!todayAttendance ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('asistencia')}
                    className="min-h-[46px] px-5 rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white text-sm font-extrabold inline-flex items-center gap-2 transition-colors shadow-xs cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    Marcar mi entrada ahora
                  </button>
                ) : todayAttendance.status === 'pendiente_salida' ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('asistencia')}
                    className="min-h-[42px] px-4 rounded-2xl bg-[#379187] hover:bg-[#2B736B] text-white text-xs font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Ir a marcar salida
                  </button>
                ) : null}
                <div className="min-h-[42px] px-3.5 rounded-2xl bg-white/85 border border-[#70452E]/10 text-xs text-[#70452E] inline-flex items-center gap-1.5">
                  <span>Caja:</span>
                  <strong className="text-[#3B261C]">{activeCashSession ? activeCashSession.code : 'Cerrada'}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Clear Reminders Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-3 border-t border-[#70452E]/10">
            <div className="bg-white/90 rounded-2xl p-2.5 flex items-start gap-2 text-[11px] text-[#3B261C]">
              <CheckCircle2 className="w-4 h-4 text-[#379187] shrink-0 mt-0.5" />
              <span><strong>Asistencia:</strong> foto de entrada y recuerda tu <strong>salida</strong>.</span>
            </div>
            <div className="bg-white/90 rounded-2xl p-2.5 flex items-start gap-2 text-[11px] text-[#3B261C]">
              <CheckCircle2 className="w-4 h-4 text-[#C8436B] shrink-0 mt-0.5" />
              <span><strong>Con tu nombre:</strong> ventas, gastos y caja quedan registrados.</span>
            </div>
            <div className="bg-white/90 rounded-2xl p-2.5 flex items-start gap-2 text-[11px] text-[#3B261C]">
              <CheckCircle2 className="w-4 h-4 text-[#70452E] shrink-0 mt-0.5" />
              <span><strong>Efectivo:</strong> monto exacto o cuánto te dan para ver <strong>vuelto</strong>.</span>
            </div>
            <div className="bg-white/90 rounded-2xl p-2.5 flex items-start gap-2 text-[11px] text-[#3B261C]">
              <CheckCircle2 className="w-4 h-4 text-[#A77AB4] shrink-0 mt-0.5" />
              <span><strong>Fotos y Excel:</strong> Yape, boletas y cierre para el <strong>BOSS</strong>.</span>
            </div>
          </div>
        </div>

        {/* Interactive 4-Step Shift Checklist */}
        {(() => {
          const steps: { label: string; sub: string; done: boolean; section: AppSection }[] = [
            {
              label: '1. Entrada',
              sub: todayAttendance ? `Listo (${todayAttendance.checkInTime || '--:--'})` : 'Toca para marcar',
              done: Boolean(todayAttendance),
              section: 'asistencia',
            },
            {
              label: '2. Abrir caja',
              sub: activeCashSession ? activeCashSession.code : 'Ingresa sencillo',
              done: Boolean(activeCashSession),
              section: 'caja',
            },
            {
              label: '3. Vender / Gastos',
              sub: metrics.salesCountToday > 0 ? `${metrics.salesCountToday} venta(s) hoy` : 'Anota tu turno',
              done: metrics.salesCountToday > 0,
              section: 'ventas',
            },
            {
              label: '4. Salida',
              sub: todayAttendance?.status === 'asistio' ? 'Turno completo' : 'No la olvides',
              done: todayAttendance?.status === 'asistio',
              section: 'asistencia',
            },
          ];
          const doneCount = steps.filter((s) => s.done).length;
          return (
            <div className="bg-white rounded-3xl border border-[#70452E]/10 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[#3B261C]">Tu camino del turno hoy</h3>
                <span className="text-xs font-extrabold font-mono text-[#379187]">
                  {doneCount}/4 pasos listos
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#FFF5E9] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#55B8AE] transition-all duration-300"
                  style={{ width: `${(doneCount / 4) * 100}%` }}
                />
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {steps.map((st) => (
                  <button
                    key={st.label}
                    type="button"
                    onClick={() => onNavigate(st.section)}
                    className={`card-pop text-left rounded-2xl p-3 border cursor-pointer flex items-center gap-2.5 ${
                      st.done
                        ? 'bg-[#EAF7F5] border-[#55B8AE]/40 text-[#1F5650]'
                        : 'bg-[#FFF9F2] border-[#70452E]/12 text-[#3B261C] hover:border-[#F27D9E]'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-extrabold ${
                        st.done ? 'bg-[#379187] text-white' : 'bg-white border border-[#70452E]/20 text-[#70452E]'
                      }`}
                    >
                      {st.done ? <CheckCircle2 className="w-4 h-4" /> : st.label[0]}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-extrabold truncate">{st.label}</span>
                      <span className="block text-[10px] opacity-80 truncate">{st.sub}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* One-click official menu loader (BOSS only) */}
        {isBoss && isLocalMode && products.length === 0 && (
          <div className="bg-[#FFF5E9] rounded-3xl border border-[#F27D9E]/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-extrabold text-[#3B261C]">
                Primero carga el menú oficial de CONGELATTO
              </h3>
              <p className="text-xs text-[#70452E]/80 mt-0.5">
                Agrega al instante Paletas, Cremoladas, Adoquines, Helados rápidos y en Cono/Vaso con sus precios en soles (S/).
              </p>
            </div>
            <button
              type="button"
              disabled={seeding}
              onClick={handleLoadLocalCatalog}
              className="min-h-[48px] px-5 rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {seeding ? 'Cargando...' : 'Cargar menú oficial'}
            </button>
          </div>
        )}

        {/* Today's Quick Summary Numbers */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-[#70452E]/10 p-4">
            <div className="text-[11px] font-semibold text-[#70452E]/70">Ventas hoy</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-[#C8436B] mt-1">
              {formatSoles(metrics.totalToday)}
            </div>
            <div className="text-[11px] text-[#70452E]/60 mt-0.5">{metrics.salesCountToday} venta(s)</div>
          </div>
          <div className="bg-white rounded-2xl border border-[#70452E]/10 p-4">
            <div className="text-[11px] font-semibold text-[#70452E]/70">Efectivo hoy</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-[#1F5650] mt-1">
              {formatSoles(metrics.cashToday)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-[#70452E]/10 p-4">
            <div className="text-[11px] font-semibold text-[#70452E]/70">Yape hoy</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-[#5C3D67] mt-1">
              {formatSoles(metrics.yapeToday)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-[#70452E]/10 p-4">
            <div className="text-[11px] font-semibold text-[#70452E]/70">Gastos e insumos hoy</div>
            <div className="text-xl font-extrabold font-mono tabular-nums text-[#991B1B] mt-1">
              {formatSoles(metrics.totalSpentToday)}
            </div>
          </div>
        </div>

        {/* Big Clear Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            onClick={() => onNavigate('ventas')}
            className="card-pop bg-[#FDEEF2] border-2 border-[#F27D9E]/35 rounded-3xl p-6 text-left hover:bg-[#F27D9E] hover:text-white group cursor-pointer"
          >
            <div className="w-12 h-12 rounded-2xl bg-white text-[#D95980] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold">Registrar venta</div>
            <div className="text-xs opacity-85 mt-1">Efectivo (exacto o vuelto) y Yape con foto</div>
          </button>

          {canRegisterExpenses && (
            <button
              onClick={() => onNavigate('gastos')}
              className="card-pop bg-[#FFF5E9] border-2 border-[#70452E]/18 rounded-3xl p-6 text-left hover:bg-[#70452E] hover:text-white group cursor-pointer"
            >
              <div className="w-12 h-12 rounded-2xl bg-white text-[#70452E] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
                <Receipt className="w-6 h-6" />
              </div>
              <div className="text-lg font-extrabold">Gastos e insumos</div>
              <div className="text-xs opacity-85 mt-1">Hielo, azúcar, leche, conos y boleta</div>
            </button>
          )}

          <button
            onClick={() => onNavigate('caja')}
            className="card-pop bg-[#EAF7F5] border-2 border-[#55B8AE]/35 rounded-3xl p-6 text-left hover:bg-[#55B8AE] hover:text-white group cursor-pointer"
          >
            <div className="w-12 h-12 rounded-2xl bg-white text-[#379187] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
              <Calculator className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold">Cuadre de caja</div>
            <div className="text-xs opacity-85 mt-1">Apertura y cierre a tu nombre con foto</div>
          </button>

          <button
            onClick={() => onNavigate('asistencia')}
            className="card-pop bg-[#F5EFF7] border-2 border-[#A77AB4]/35 rounded-3xl p-6 text-left hover:bg-[#A77AB4] hover:text-white group cursor-pointer"
          >
            <div className="w-12 h-12 rounded-2xl bg-white text-[#A77AB4] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
              <Clock className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold">Asistencia</div>
            <div className="text-xs opacity-85 mt-1">Marcar entrada o salida con tu selfie</div>
          </button>

          <button
            onClick={() => onNavigate('alertas')}
            className={`card-pop rounded-3xl p-6 text-left group cursor-pointer border-2 ${
              alerts.some((a) => a.severity === 'rojo')
                ? 'bg-[#FEF2F2] border-[#DC2626]/45 hover:bg-[#DC2626] hover:text-white'
                : 'bg-[#FFFBEB] border-[#D97706]/35 hover:bg-[#D97706] hover:text-white'
            }`}
          >
            <div className="w-12 h-12 rounded-2xl bg-white text-[#DC2626] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
              <Bell className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold flex items-center gap-2">
              <span>Avisar stock bajo</span>
              {alerts.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#DC2626] text-white text-xs font-mono">
                  {alerts.length}
                </span>
              )}
            </div>
            <div className="text-xs opacity-85 mt-1">Comunica al BOSS si falta helado, toppings o limpieza</div>
          </button>

          <button
            onClick={() => onNavigate('inventario')}
            className="card-pop bg-white border-2 border-[#70452E]/15 rounded-3xl p-6 text-left hover:bg-[#3B261C] hover:text-white group cursor-pointer"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#FFF5E9] text-[#70452E] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
              <Package className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold">Ver inventario</div>
            <div className="text-xs opacity-85 mt-1">Consulta stock disponible y avisa al instante</div>
          </button>

          <button
            onClick={() => onNavigate('limpieza')}
            className="card-pop bg-[#EAF7F5] border-2 border-[#55B8AE]/35 rounded-3xl p-6 text-left hover:bg-[#379187] hover:text-white group cursor-pointer"
          >
            <div className="w-12 h-12 rounded-2xl bg-white text-[#379187] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold">Limpieza</div>
            <div className="text-xs opacity-85 mt-1">Detergente, Poet, limpiavidrios y avisos</div>
          </button>

          <button
            onClick={() => onNavigate('solicitudes')}
            className="card-pop bg-white border-2 border-[#F27D9E]/25 rounded-3xl p-6 text-left hover:bg-[#C8436B] hover:text-white group cursor-pointer"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#FDEEF2] text-[#C8436B] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold">Mis solicitudes</div>
            <div className="text-xs opacity-85 mt-1">Pedir corrección o eliminación al BOSS</div>
          </button>

          <button
            onClick={() => onNavigate('reportes')}
            className="card-pop bg-[#FDEEF2] border-2 border-[#F27D9E]/35 rounded-3xl p-6 text-left hover:bg-[#D95980] hover:text-white group cursor-pointer"
          >
            <div className="w-12 h-12 rounded-2xl bg-white text-[#C8436B] flex items-center justify-center mb-3 shadow-xs animate-wiggle-soft">
              <FileText className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold">Reporte del día (PDF)</div>
            <div className="text-xs opacity-85 mt-1">Descarga el resumen de tu turno en PDF</div>
          </button>
        </div>
      </div>
    );
  }

  // BOSS Dashboard — Clear, Live & Manageable
  const coreKpis = [
    {
      label: 'Ventas hoy',
      value: formatSoles(metrics.totalToday),
      sub: `${metrics.salesCountToday} venta(s)`,
      bg: 'bg-[#FDEEF2]/75 border-[#F27D9E]/35',
      accent: 'text-[#C8436B]',
    },
    {
      label: 'Efectivo hoy',
      value: formatSoles(metrics.cashToday),
      sub: 'En caja física',
      bg: 'bg-white border-[#70452E]/10',
      accent: 'text-[#1F5650]',
    },
    {
      label: 'Yape hoy',
      value: formatSoles(metrics.yapeToday),
      sub: 'Con comprobante',
      bg: 'bg-white border-[#70452E]/10',
      accent: 'text-[#5C3D67]',
    },
    {
      label: 'Gastos hoy',
      value: formatSoles(metrics.totalSpentToday),
      sub: `Operativos ${formatSoles(metrics.expToday)}`,
      bg: 'bg-white border-[#70452E]/10',
      accent: 'text-[#991B1B]',
    },
    {
      label: 'Saldo neto hoy',
      value: formatSoles(metrics.netOperating),
      sub: 'Ventas - gastos oper.',
      bg: metrics.netOperating >= 0 ? 'bg-[#EAF7F5]/75 border-[#55B8AE]/35' : 'bg-[#FEF2F2] border-[#DC2626]/25',
      accent: metrics.netOperating >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]',
    },
  ];

  const hasPendingActions =
    pendingStockAlertsCount > 0 || pendingDeletionsCount > 0 || metrics.pendingCash > 0 || alerts.length > 0;

  return (
    <div className="space-y-5">
      {/* Clean Live Header */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={OFFICIAL_LOGO_URL}
            alt="CONGELATTO"
            className="w-14 h-14 sm:w-16 sm:h-16 object-contain rounded-2xl shrink-0"
          />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#3B261C]">
                Panel BOSS
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EAF7F5] border border-[#55B8AE]/40 text-[11px] font-extrabold text-[#1F5650]">
                <span className="w-2 h-2 rounded-full bg-[#16A34A] animate-pulse" />
                EN VIVO
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#70452E]/75 mt-0.5">
              Todo lo que registran tus colaboradores aparece al instante · {todayKey}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('ventas')}
            className="min-h-[44px] px-4 rounded-2xl bg-[#F27D9E] text-white text-xs sm:text-sm font-bold hover:bg-[#D95980] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            Nueva venta
          </button>
          <button
            type="button"
            onClick={() => onNavigate('solicitudes')}
            className={`min-h-[44px] px-4 rounded-2xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              pendingDeletionsCount > 0
                ? 'bg-[#FFFBEB] border border-[#D97706]/35 text-[#92400E] hover:bg-[#FEF3C7]'
                : 'bg-[#FFF5E9] text-[#70452E] hover:bg-[#FDEEF2]'
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            Solicitudes
            {pendingDeletionsCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-[#D97706] text-white text-[10px] font-mono">
                {pendingDeletionsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('reportes')}
            className="min-h-[44px] px-4 rounded-2xl bg-[#EAF7F5] text-[#235F59] text-xs sm:text-sm font-bold hover:bg-[#55B8AE] hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Excel / PDF
          </button>
        </div>
      </div>

      {/* Big Clear Pending Actions Strip */}
      {hasPendingActions && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {pendingStockAlertsCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('alertas')}
              className="text-left bg-[#FEF2F2] border-2 border-[#DC2626]/40 rounded-2xl p-4 flex items-center justify-between gap-3 hover:bg-[#FEE2E2]/80 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Bell className="w-5 h-5 text-[#DC2626] shrink-0" />
                <div>
                  <div className="text-sm font-extrabold text-[#991B1B]">
                    {pendingStockAlertsCount} aviso(s) del equipo
                  </div>
                  <div className="text-xs text-[#991B1B]/80">Se está terminando / agotado</div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#991B1B] shrink-0" />
            </button>
          )}
          {pendingDeletionsCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('solicitudes')}
              className="text-left bg-[#FDEEF2] border-2 border-[#F27D9E]/45 rounded-2xl p-4 flex items-center justify-between gap-3 hover:bg-[#FBCFE0]/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <ShieldAlert className="w-5 h-5 text-[#C8436B] shrink-0" />
                <div>
                  <div className="text-sm font-extrabold text-[#9D174D]">
                    {pendingDeletionsCount} solicitud(es) de eliminación
                  </div>
                  <div className="text-xs text-[#9D174D]/80">Autorizar o rechazar error</div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#9D174D] shrink-0" />
            </button>
          )}
          {metrics.pendingCash > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('caja')}
              className="text-left bg-[#FFFBEB] border border-[#D97706]/30 rounded-2xl p-4 flex items-center justify-between gap-3 hover:bg-[#FEF3C7]/80 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Calculator className="w-5 h-5 text-[#B45309] shrink-0" />
                <div>
                  <div className="text-sm font-extrabold text-[#92400E]">
                    {metrics.pendingCash} cuadre(s) por aprobar
                  </div>
                  <div className="text-xs text-[#92400E]/80">Verificar efectivo y fotos</div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#92400E] shrink-0" />
            </button>
          )}
          {alerts.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('alertas')}
              className="text-left bg-[#FEF2F2] border border-[#DC2626]/20 rounded-2xl p-4 flex items-center justify-between gap-3 hover:bg-[#FEE2E2]/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0" />
                <div>
                  <div className="text-sm font-extrabold text-[#991B1B]">
                    {alerts.length} alerta(s) de inventario
                  </div>
                  <div className="text-xs text-[#991B1B]/80">
                    {metrics.outOfStock} agotado(s) · {metrics.lowStock} bajo(s)
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#991B1B] shrink-0" />
            </button>
          )}
        </div>
      )}

      {/* 5 Core Big Clear KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {coreKpis.map((card) => (
          <div
            key={card.label}
            className={`rounded-3xl border p-4 sm:p-5 flex flex-col justify-between ${card.bg}`}
          >
            <div className="text-xs font-bold text-[#70452E]/80">{card.label}</div>
            <div className={`text-2xl font-extrabold font-mono tabular-nums mt-2 ${card.accent}`}>
              {card.value}
            </div>
            <div className="text-[11px] font-medium text-[#70452E]/65 mt-1">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* 2-Column Live Grid: Activity Feed + Active Team Today */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Live Activity Feed */}
        <div className="xl:col-span-7 bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-[#3B261C]">
                Últimos movimientos en vivo
              </h3>
              <p className="text-xs text-[#70452E]/70">
                Ventas y gastos sincronizados al instante con sus fotos
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('ventas')}
              className="text-xs font-bold text-[#C8436B] hover:underline cursor-pointer whitespace-nowrap"
            >
              Ver ventas
            </button>
          </div>

          {liveFeed.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#70452E]/60">
              Aún no hay movimientos registrados. Apenas un colaborador venda algo, aparecerá aquí.
            </div>
          ) : (
            <div className="divide-y divide-[#70452E]/8 max-h-[430px] overflow-y-auto pr-1">
              {liveFeed.map((item) => (
                <div
                  key={item.id}
                  className={`py-3 flex items-center justify-between gap-3 ${item.voided ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${
                        item.kind === 'sale'
                          ? 'bg-[#FDEEF2] text-[#C8436B]'
                          : 'bg-[#FFF5E9] text-[#70452E]'
                      }`}
                    >
                      {item.kind === 'sale' ? (
                        <ShoppingBag className="w-4 h-4" />
                      ) : (
                        <Receipt className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-[#3B261C] truncate max-w-[230px]">
                          {item.title}
                        </span>
                        {item.voided && (
                          <span className="text-[10px] font-extrabold text-[#DC2626] bg-[#FEF2F2] px-1.5 py-0.5 rounded-full">
                            ANULADA
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#70452E]/70 mt-0.5">
                        <strong>{item.actor}</strong> ·{' '}
                        <span className="uppercase font-semibold">{item.method}</span> ·{' '}
                        {item.dateKey === todayKey ? 'Hoy' : item.dateKey.slice(5)} {item.timeStr.slice(0, 5)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(item.photoUrl || item.photoMediaId) && (
                      <EvidencePhotoButton url={item.photoUrl} mediaId={item.photoMediaId} label="Foto" />
                    )}
                    <span
                      className={`text-sm font-extrabold font-mono tabular-nums whitespace-nowrap ${
                        item.voided
                          ? 'line-through text-[#70452E]/50'
                          : item.kind === 'sale'
                            ? 'text-[#15803D]'
                            : 'text-[#991B1B]'
                      }`}
                    >
                      {item.kind === 'sale' ? '+' : '-'}
                      {formatSoles(item.amount)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Active Team Today (DNI + Name + Attendance + Sales) */}
        <div className="xl:col-span-5 bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#379187]" />
              <h3 className="text-base font-extrabold text-[#3B261C]">
                Equipo hoy ({todayTeam.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('asistencia')}
              className="text-xs font-bold text-[#235F59] hover:underline cursor-pointer whitespace-nowrap"
            >
              Ver asistencia
            </button>
          </div>

          {todayTeam.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#70452E]/60">
              Aún nadie registró turno hoy con nombre y DNI.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
              {todayTeam.map((w) => (
                <div
                  key={w.key}
                  className="rounded-2xl border border-[#70452E]/10 bg-[#FFF9F2]/70 p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-10 h-10 rounded-full text-white font-extrabold text-sm flex items-center justify-center shrink-0"
                      style={{ backgroundColor: w.color }}
                    >
                      {(w.name[0] || '?').toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-[#3B261C] truncate">
                        {w.name}
                      </div>
                      <div className="text-[11px] text-[#70452E]/75 flex flex-wrap items-center gap-x-2">
                        {w.dni && <span className="font-mono font-bold">DNI {w.dni}</span>}
                        {w.checkInTime ? (
                          <span className="text-[#1F5650] font-semibold">
                            Ent. {w.checkInTime.slice(0, 5)}
                            {w.checkOutTime ? ` · Sal. ${w.checkOutTime.slice(0, 5)}` : ''}
                          </span>
                        ) : (
                          <span className="text-[#B45309]">Sin entrada</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-extrabold font-mono tabular-nums text-[#C8436B]">
                      {formatSoles(w.salesTotal)}
                    </div>
                    <div className="flex items-center justify-end gap-1.5 mt-0.5">
                      {w.hasOpenCash && (
                        <span className="text-[10px] font-bold text-[#1F5650] bg-[#EAF7F5] px-1.5 py-0.5 rounded-full">
                          Caja abierta
                        </span>
                      )}
                      {(w.checkInPhotoUrl || w.checkInMediaId) && (
                        <EvidencePhotoButton url={w.checkInPhotoUrl} mediaId={w.checkInMediaId} label="Selfie" />
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Quick Stock Snapshot */}
          <div className="pt-3 border-t border-[#70452E]/10 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[#FFF5E9] p-2">
              <div className="text-[10px] font-bold text-[#70452E]/70">Productos</div>
              <div className="text-base font-extrabold font-mono text-[#3B261C]">{metrics.availProducts}</div>
            </div>
            <div className="rounded-xl bg-[#EAF7F5] p-2">
              <div className="text-[10px] font-bold text-[#1F5650]/80">Insumos</div>
              <div className="text-base font-extrabold font-mono text-[#1F5650]">{metrics.availSupplies}</div>
            </div>
            <div className="rounded-xl bg-[#FDEEF2] p-2">
              <div className="text-[10px] font-bold text-[#C8436B]/85">Dif. caja</div>
              <div
                className={`text-base font-extrabold font-mono ${
                  metrics.cashDiffTotal < 0 ? 'text-[#DC2626]' : 'text-[#15803D]'
                }`}
              >
                {formatSoles(metrics.cashDiffTotal)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Tabbed Analytics Section (Clean, Uncluttered) */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-extrabold text-[#3B261C]">Gráficos y análisis</h3>
          <div className="inline-flex p-1 bg-[#FFF5E9] rounded-2xl gap-1">
            {([
              ['ventas', 'Ventas'],
              ['pagos', 'Pagos y productos'],
              ['equipo', 'Gastos y equipo'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBossChartTab(key)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  bossChartTab === key ? 'bg-white text-[#3B261C] shadow-xs' : 'text-[#70452E]/70 hover:text-[#3B261C]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {bossChartTab === 'ventas' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-[#70452E]/10 p-4">
              <h4 className="text-xs font-bold text-[#70452E] mb-3">Ventas últimos 7 días (S/)</h4>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData.daily}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE6DD" />
                    <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#70452E' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#70452E' }} />
                    <Tooltip formatter={(v) => [formatSoles(Number(v)), 'Ventas']} />
                    <Bar dataKey="total" fill="#F27D9E" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-[#70452E]/10 p-4">
              <h4 className="text-xs font-bold text-[#70452E] mb-3">Ventas por mes (S/)</h4>
              <div className="h-60">
                {chartData.monthly.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#70452E]/55">
                    Sin ventas registradas.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData.monthly}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFE6DD" />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#70452E' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#70452E' }} />
                      <Tooltip formatter={(v) => formatSoles(Number(v))} />
                      <Bar dataKey="total" fill="#A77AB4" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>
        )}

        {bossChartTab === 'pagos' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-[#70452E]/10 p-4">
              <h4 className="text-xs font-bold text-[#70452E] mb-3">
                Ventas por método de pago (mes actual)
              </h4>
              <div className="h-60">
                {chartData.byPayment.every((d) => d.value === 0) ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#70452E]/55">
                    Aún no hay ventas este mes.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={chartData.byPayment}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={86}
                        paddingAngle={4}
                        label={({ name, value }) => `${name}: ${formatSoles(Number(value))}`}
                      >
                        <Cell fill="#55B8AE" />
                        <Cell fill="#A77AB4" />
                      </Pie>
                      <Tooltip formatter={(v) => formatSoles(Number(v))} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-[#70452E]/10 p-4">
              <h4 className="text-xs font-bold text-[#70452E] mb-3">
                Productos más vendidos (unidades)
              </h4>
              <div className="h-60">
                {chartData.topProducts.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#70452E]/55">
                    Sin datos de ventas todavía.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData.topProducts} layout="vertical" margin={{ left: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFE6DD" />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#70452E' }} />
                      <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 10, fill: '#70452E' }} />
                      <Tooltip />
                      <Bar dataKey="qty" fill="#55B8AE" radius={[0, 8, 8, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>
        )}

        {bossChartTab === 'equipo' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-[#70452E]/10 p-4">
              <h4 className="text-xs font-bold text-[#70452E] mb-3">Ventas por colaborador (S/)</h4>
              <div className="h-60">
                {chartData.byCollab.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#70452E]/55">
                    Sin ventas por colaborador todavía.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData.byCollab}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFE6DD" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#70452E' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#70452E' }} />
                      <Tooltip formatter={(v) => formatSoles(Number(v))} />
                      <Bar dataKey="total" fill="#70452E" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-[#70452E]/10 p-4">
              <h4 className="text-xs font-bold text-[#70452E] mb-3">
                Gastos operativos por categoría
              </h4>
              <div className="h-60">
                {chartData.expByCat.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#70452E]/55">
                    Sin gastos operativos registrados.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={chartData.expByCat} dataKey="value" nameKey="name" outerRadius={84} label={({ name }) => name}>
                        {chartData.expByCat.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v) => formatSoles(Number(v))} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
