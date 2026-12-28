import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  PackagePlus,
  Send,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { formatLimaDisplayDate, getSafeErrorMessage } from '../../lib/format.ts';
import { resolveStockAlert, submitStockAlert } from '../../lib/stockAlerts.ts';
import { useToast } from '../common/Toast.tsx';
import type { StockAlert, StockAlertTargetType, StockAlertUrgency } from '../../types/index.ts';

interface Props {
  onRegisterEntry: (targetType: 'product' | 'supply', targetId: string) => void;
}

type QuickAlertGroup =
  | 'Helados por litro'
  | 'Paletas'
  | 'Adoquines'
  | 'Toppings'
  | 'Limpieza'
  | 'Cremoladas'
  | 'Otro';

const ALERT_GROUPS: { id: QuickAlertGroup; label: string }[] = [
  { id: 'Helados por litro', label: 'Helado por litro' },
  { id: 'Paletas', label: 'Paletas' },
  { id: 'Adoquines', label: 'Adoquines' },
  { id: 'Toppings', label: 'Toppings' },
  { id: 'Limpieza', label: 'Limpieza' },
  { id: 'Cremoladas', label: 'Cremoladas' },
  { id: 'Otro', label: 'Otro' },
];

export const AlertsView: React.FC<Props> = ({ onRegisterEntry }) => {
  const { user, profile, isBoss, isLocalMode, activeActorId, activeActorName, activeActorDni } = useAuth();
  const { alerts, stockAlerts, pendingStockAlertsCount, products, supplies } = useData();
  const { showToast } = useToast();

  // Filters
  const [filter, setFilter] = useState<'todas' | 'rojo' | 'amarillo'>('todas');
  const [inboxFilter, setInboxFilter] = useState<'pendiente' | 'atendida' | 'todas'>('pendiente');
  const [notifState, setNotifState] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  // Collaborator alert form
  const [group, setGroup] = useState<QuickAlertGroup>('Helados por litro');
  const [selectedKey, setSelectedKey] = useState('');
  const [useCustomText, setUseCustomText] = useState(false);
  const [customName, setCustomName] = useState('');
  const [urgency, setUrgency] = useState<StockAlertUrgency>('bajo');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [quickSendingId, setQuickSendingId] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const redCount = alerts.filter((a) => a.severity === 'rojo').length;
  const yellowCount = alerts.filter((a) => a.severity === 'amarillo').length;
  const healthyProducts = products.filter(
    (p) => p.active && (!p.trackStock || p.stock > Math.ceil(p.minStock * 1.35)),
  ).length;
  const healthySupplies = supplies.filter(
    (s) => s.active && s.stock > Math.ceil(s.minStock * 1.35),
  ).length;

  const shown = filter === 'todas' ? alerts : alerts.filter((a) => a.severity === filter);

  const pendingTargetIds = useMemo(() => {
    const s = new Set<string>();
    for (const a of stockAlerts) {
      if (a.status === 'pendiente' && a.targetId) s.add(a.targetId);
    }
    return s;
  }, [stockAlerts]);

  const groupOptions = useMemo(() => {
    if (group === 'Paletas') {
      return products
        .filter((p) => p.active && p.category === 'PALETAS')
        .map((p) => ({
          key: `product:${p.id}`,
          targetType: 'product' as const,
          targetId: p.id,
          name: p.name,
          category: p.category,
          stock: p.stock,
          unit: p.unit,
        }));
    }
    if (group === 'Adoquines') {
      return products
        .filter((p) => p.active && p.category === 'ADOQUINES')
        .map((p) => ({
          key: `product:${p.id}`,
          targetType: 'product' as const,
          targetId: p.id,
          name: p.name,
          category: p.category,
          stock: p.stock,
          unit: p.unit,
        }));
    }
    if (group === 'Cremoladas') {
      return products
        .filter((p) => p.active && p.category === 'CREMOLADAS')
        .map((p) => ({
          key: `product:${p.id}`,
          targetType: 'product' as const,
          targetId: p.id,
          name: p.name,
          category: p.category,
          stock: p.stock,
          unit: p.unit,
        }));
    }
    if (group === 'Helados por litro' || group === 'Toppings' || group === 'Limpieza') {
      return supplies
        .filter((s) => s.active && s.category === group)
        .map((s) => ({
          key: `supply:${s.id}`,
          targetType: 'supply' as const,
          targetId: s.id,
          name: s.name,
          category: s.category,
          stock: s.stock,
          unit: s.unit,
        }));
    }
    return [
      ...supplies.filter((s) => s.active).map((s) => ({
        key: `supply:${s.id}`,
        targetType: 'supply' as const,
        targetId: s.id,
        name: s.name,
        category: s.category,
        stock: s.stock,
        unit: s.unit,
      })),
      ...products.filter((p) => p.active).map((p) => ({
        key: `product:${p.id}`,
        targetType: 'product' as const,
        targetId: p.id,
        name: p.name,
        category: p.category,
        stock: p.stock,
        unit: p.unit,
      })),
    ];
  }, [group, products, supplies]);

  const filteredInbox = useMemo(() => {
    if (inboxFilter === 'todas') return stockAlerts;
    return stockAlerts.filter((a) => a.status === inboxFilter);
  }, [stockAlerts, inboxFilter]);

  const requestPush = async () => {
    if (typeof Notification === 'undefined') {
      showToast('Este navegador no admite notificaciones.', 'info');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifState(perm);
    if (perm === 'granted') showToast('Notificaciones activadas en este dispositivo.');
    else showToast('Permiso de notificaciones denegado.', 'error');
  };

  const handleSubmitAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo o vuelve a ingresar con tu nombre y DNI.', 'error');
      return;
    }

    const picked = !useCustomText
      ? groupOptions.find((o) => o.key === selectedKey) ?? groupOptions[0]
      : undefined;

    const targetName = useCustomText ? customName.trim() : picked?.name || '';
    if (targetName.length < 2) {
      showToast('Selecciona o escribe qué producto o insumo se está terminando.', 'error');
      return;
    }

    const targetType: StockAlertTargetType = useCustomText ? 'otro' : picked?.targetType ?? 'otro';
    setSending(true);
    try {
      await submitStockAlert({
        targetType,
        targetId: picked?.targetId,
        targetName,
        category: useCustomText ? group : picked?.category || group,
        urgency,
        currentStock: picked?.stock,
        unit: picked?.unit,
        note,
        reportedByUid: isLocalMode ? activeActorId : user?.uid || activeActorId,
        reportedByName: activeActorName,
        reportedByDni: activeActorDni || undefined,
        userEmail: profile?.email,
        isLocalMode,
      });
      showToast(`¡Alerta enviada al BOSS: ${targetName}!`, 'success');
      setNote('');
      setCustomName('');
      setUrgency('bajo');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo enviar la alerta.'), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleQuickAlert = async (a: (typeof alerts)[number]) => {
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo.', 'error');
      return;
    }
    setQuickSendingId(a.id);
    try {
      await submitStockAlert({
        targetType: a.targetType,
        targetId: a.targetId,
        targetName: a.name,
        category: a.category,
        urgency: a.kind === 'agotado' ? 'agotado' : 'bajo',
        currentStock: a.currentStock,
        unit: a.unit,
        note: a.detail,
        reportedByUid: isLocalMode ? activeActorId : user?.uid || activeActorId,
        reportedByName: activeActorName,
        reportedByDni: activeActorDni || undefined,
        userEmail: profile?.email,
        isLocalMode,
      });
      showToast(`¡Avisaste al BOSS sobre ${a.name}!`, 'success');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo enviar la alerta.'), 'error');
    } finally {
      setQuickSendingId(null);
    }
  };

  const handleResolve = async (alert: StockAlert) => {
    if (!isBoss) return;
    setResolvingId(alert.id);
    try {
      await resolveStockAlert({
        alert,
        reviewerUid: user?.uid || activeActorId,
        reviewerName: activeActorName,
        reviewerEmail: profile?.email,
        isLocalMode,
      });
      showToast(`Alerta de ${alert.targetName} marcada como atendida.`, 'success');
    } catch (err) {
      showToast(getSafeErrorMessage(err, 'No se pudo actualizar la alerta.'), 'error');
    } finally {
      setResolvingId(null);
    }
  };

  // COLLABORATOR VIEW — Prominent low-stock reporting to BOSS
  if (!isBoss) {
    return (
      <div className="space-y-5">
        {/* Prominent Alert Form */}
        <form
          onSubmit={(e) => void handleSubmitAlert(e)}
          className="bg-gradient-to-br from-[#FDEEF2] via-white to-[#FFF5E9] rounded-3xl border-2 border-[#F27D9E]/40 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#D95980] text-white flex items-center justify-center shrink-0">
              <Bell className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-[#3B261C]">
                ¡Avisar al BOSS que se está terminando!
              </h2>
              <p className="text-xs sm:text-sm text-[#70452E]/85 mt-0.5">
                El BOSS recibe tu aviso al instante para reponer helados por litro, paletas, adoquines, toppings o limpieza.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-[#70452E]">1. ¿Qué categoría se está terminando?</div>
            <div className="flex flex-wrap gap-1.5">
              {ALERT_GROUPS.map((g) => {
                const active = group === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setGroup(g.id);
                      setSelectedKey('');
                      setUseCustomText(g.id === 'Otro');
                    }}
                    className={`min-h-[36px] px-3.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#D95980] border-[#D95980] text-white'
                        : 'bg-white border-[#70452E]/15 text-[#70452E] hover:bg-[#FFF5E9]'
                    }`}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#70452E]">2. Producto o insumo</label>
              {groupOptions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUseCustomText((v) => !v)}
                  className="text-xs font-bold text-[#379187] hover:underline cursor-pointer"
                >
                  {useCustomText ? 'Elegir de la lista' : 'Escribir otro nombre'}
                </button>
              )}
            </div>
            {!useCustomText && groupOptions.length > 0 ? (
              <select
                value={selectedKey || groupOptions[0]?.key || ''}
                onChange={(e) => setSelectedKey(e.target.value)}
                className="w-full min-h-[48px] px-4 rounded-2xl border border-[#70452E]/20 bg-white text-sm font-semibold text-[#3B261C]"
              >
                {groupOptions.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.name} (actual: {o.stock} {o.unit})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Ej. Poet lavanda, Detergente, Helado de lúcuma por litro..."
                className="w-full min-h-[48px] px-4 rounded-2xl border border-[#70452E]/20 bg-white text-sm font-semibold text-[#3B261C]"
              />
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-[#70452E]">3. ¿Qué tan urgente es?</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setUrgency('bajo')}
                className={`min-h-[48px] rounded-2xl border-2 text-sm font-extrabold transition-colors cursor-pointer ${
                  urgency === 'bajo'
                    ? 'bg-[#FFFBEB] border-[#D97706] text-[#92400E]'
                    : 'bg-white border-[#70452E]/15 text-[#70452E]'
                }`}
              >
                Se está terminando
              </button>
              <button
                type="button"
                onClick={() => setUrgency('agotado')}
                className={`min-h-[48px] rounded-2xl border-2 text-sm font-extrabold transition-colors cursor-pointer ${
                  urgency === 'agotado'
                    ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
                    : 'bg-white border-[#70452E]/15 text-[#70452E]'
                }`}
              >
                Ya se agotó
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#70452E] mb-1">Nota opcional</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej. Queda menos de medio litro / se acabó el Poet..."
              className="w-full min-h-[44px] px-4 rounded-2xl border border-[#70452E]/20 bg-white text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={sending}
            className="w-full min-h-[50px] rounded-2xl bg-[#D95980] hover:bg-[#B83E63] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {sending ? 'Enviando aviso al BOSS...' : 'Enviar alerta al BOSS ahora'}
          </button>
        </form>

        {/* Automatic Low-Stock Items with 1-Tap Alert */}
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-[#3B261C]">
                Productos e insumos bajos ahora ({alerts.length})
              </h3>
              <p className="text-xs text-[#70452E]/70">
                Toca "Avisar" para comunicarlo al BOSS en un segundo.
              </p>
            </div>
          </div>

          {alerts.length === 0 ? (
            <div className="py-6 text-center text-sm text-[#15803D] font-semibold flex items-center justify-center gap-2">
              <CheckCircle2 className="w-5 h-5" />
              No hay productos agotados ni por debajo del mínimo.
            </div>
          ) : (
            <div className="divide-y divide-[#70452E]/8">
              {alerts.map((a) => {
                const alreadySent = pendingTargetIds.has(a.targetId);
                return (
                  <div
                    key={a.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          a.severity === 'rojo'
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : 'bg-[#FFFBEB] text-[#B45309]'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold text-sm text-[#3B261C]">{a.name}</div>
                        <div className="text-xs text-[#70452E]/75">
                          {a.category} · Quedan <strong>{a.currentStock} {a.unit}</strong> (mín. {a.minStock})
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={alreadySent || quickSendingId === a.id}
                      onClick={() => void handleQuickAlert(a)}
                      className={`min-h-[40px] px-4 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-65 ${
                        alreadySent
                          ? 'bg-[#EAF7F5] text-[#1F5650]'
                          : a.severity === 'rojo'
                            ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                            : 'bg-[#D97706] hover:bg-[#B45309] text-white'
                      }`}
                    >
                      {alreadySent ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          Ya avisado
                        </>
                      ) : (
                        <>
                          <Bell className="w-4 h-4" />
                          {quickSendingId === a.id ? 'Enviando...' : 'Avisar al BOSS'}
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sent Alerts History */}
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-3">
          <h3 className="text-base font-extrabold text-[#3B261C]">
            Mis alertas enviadas ({stockAlerts.length})
          </h3>
          {stockAlerts.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#70452E]/65">
              Aún no has enviado alertas al BOSS.
            </p>
          ) : (
            <div className="divide-y divide-[#70452E]/8">
              {stockAlerts.map((sa) => (
                <div key={sa.id} className="py-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-[#3B261C]">{sa.targetName}</span>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                          sa.urgency === 'agotado'
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : 'bg-[#FFFBEB] text-[#B45309]'
                        }`}
                      >
                        {sa.urgency === 'agotado' ? 'AGOTADO' : 'SE TERMINA'}
                      </span>
                    </div>
                    {sa.note && <p className="text-xs text-[#70452E]/80 mt-0.5">{sa.note}</p>}
                    <p className="text-[11px] font-mono text-[#70452E]/60 mt-0.5">
                      {formatLimaDisplayDate(sa.dateKey)} · {sa.timeStr.slice(0, 5)}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                      sa.status === 'atendida'
                        ? 'bg-[#EAF7F5] text-[#1F5650]'
                        : 'bg-[#FDEEF2] text-[#C8436B]'
                    }`}
                  >
                    {sa.status === 'atendida' ? 'Atendida' : 'Pendiente'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // BOSS VIEW — Real-time collaborator alerts inbox + automatic inventory alerts
  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#FDEEF2] rounded-3xl border border-[#F27D9E]/40 p-4 sm:p-5">
          <div className="text-xs font-bold text-[#C8436B]">Avisos del equipo</div>
          <div className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">
            {pendingStockAlertsCount}
          </div>
          <div className="text-xs text-[#70452E]/75 mt-1">Pendientes de abastecer</div>
        </div>
        <div className="bg-white rounded-3xl border border-[#DC2626]/25 p-4 sm:p-5">
          <div className="text-xs font-bold text-[#DC2626]">ROJO · Crítico</div>
          <div className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">{redCount}</div>
          <div className="text-xs text-[#70452E]/70 mt-1">Stock bajo o vencido</div>
        </div>
        <div className="bg-white rounded-3xl border border-[#D97706]/30 p-4 sm:p-5">
          <div className="text-xs font-bold text-[#B45309]">AMARILLO · Atención</div>
          <div className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">{yellowCount}</div>
          <div className="text-xs text-[#70452E]/70 mt-1">Próximo al mínimo</div>
        </div>
        <div className="bg-white rounded-3xl border border-[#16A34A]/25 p-4 sm:p-5">
          <div className="text-xs font-bold text-[#15803D]">VERDE · Suficiente</div>
          <div className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">
            {healthyProducts + healthySupplies}
          </div>
          <div className="text-xs text-[#70452E]/70 mt-1">
            {healthyProducts} prod. · {healthySupplies} ins.
          </div>
        </div>
      </div>

      {/* Real-time Collaborator Alerts Inbox */}
      <div className="bg-white rounded-3xl border-2 border-[#F27D9E]/30 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#3B261C] flex items-center gap-2">
              <Bell className="w-5 h-5 text-[#D95980]" />
              Alertas enviadas por colaboradores
            </h2>
            <p className="text-xs text-[#70452E]/75">
              Recibes al instante lo que tus colaboradores reportan como por terminarse o agotado.
            </p>
          </div>
          <div className="flex gap-1 p-1 bg-[#FFF9F2] rounded-2xl border border-[#70452E]/10">
            {(['pendiente', 'atendida', 'todas'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setInboxFilter(st)}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-bold capitalize cursor-pointer ${
                  inboxFilter === st ? 'bg-[#FDEEF2] text-[#C8436B]' : 'text-[#70452E]/75'
                }`}
              >
                {st === 'pendiente'
                  ? `Pendientes (${pendingStockAlertsCount})`
                  : st === 'atendida'
                    ? 'Atendidas'
                    : `Todas (${stockAlerts.length})`}
              </button>
            ))}
          </div>
        </div>

        {filteredInbox.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#70452E]/65">
            No hay alertas {inboxFilter === 'pendiente' ? 'pendientes ' : ''}reportadas por colaboradores.
          </p>
        ) : (
          <div className="divide-y divide-[#70452E]/8">
            {filteredInbox.map((sa) => (
              <div
                key={sa.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-sm text-[#3B261C]">{sa.targetName}</span>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                        sa.urgency === 'agotado'
                          ? 'bg-[#FEF2F2] text-[#DC2626]'
                          : 'bg-[#FFFBEB] text-[#B45309]'
                      }`}
                    >
                      {sa.urgency === 'agotado' ? 'AGOTADO' : 'SE TERMINA'}
                    </span>
                    {sa.category && (
                      <span className="text-[11px] text-[#70452E]/65">{sa.category}</span>
                    )}
                  </div>
                  <p className="text-xs text-[#70452E]/85">
                    Avisó: <strong>{sa.reportedByName}</strong>
                    {sa.reportedByDni ? ` (DNI ${sa.reportedByDni})` : ''} ·{' '}
                    <span className="font-mono">
                      {formatLimaDisplayDate(sa.dateKey)} {sa.timeStr.slice(0, 5)}
                    </span>
                  </p>
                  {sa.note && <p className="text-xs text-[#3B261C]/85 italic">"{sa.note}"</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {sa.targetId && (sa.targetType === 'product' || sa.targetType === 'supply') && (
                    <button
                      type="button"
                      onClick={() => onRegisterEntry(sa.targetType as 'product' | 'supply', sa.targetId!)}
                      className="min-h-[40px] px-3.5 rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <PackagePlus className="w-4 h-4" />
                      Abastecer ahora
                    </button>
                  )}
                  {sa.status === 'pendiente' ? (
                    <button
                      type="button"
                      disabled={resolvingId === sa.id}
                      onClick={() => void handleResolve(sa)}
                      className="min-h-[40px] px-3.5 rounded-2xl bg-[#FFF5E9] hover:bg-[#EAF7F5] text-[#70452E] hover:text-[#1F5650] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {resolvingId === sa.id ? 'Guardando...' : 'Marcar atendida'}
                    </button>
                  ) : (
                    <span className="text-[11px] font-bold text-[#1F5650] bg-[#EAF7F5] px-3 py-1 rounded-full">
                      Atendida
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Automatic Inventory Alerts Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 p-1 bg-white rounded-2xl border border-[#70452E]/10">
          {(['todas', 'rojo', 'amarillo'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-bold capitalize cursor-pointer ${
                filter === f ? 'bg-[#FDEEF2] text-[#C8436B]' : 'text-[#70452E]/75'
              }`}
            >
              {f === 'todas'
                ? `Automáticas (${alerts.length})`
                : f === 'rojo'
                  ? `Rojo (${redCount})`
                  : `Amarillo (${yellowCount})`}
            </button>
          ))}
        </div>

        {notifState !== 'granted' && notifState !== 'unsupported' && (
          <button
            onClick={() => void requestPush()}
            className="min-h-[42px] px-4 rounded-2xl bg-[#EAF7F5] text-[#235F59] text-xs font-bold inline-flex items-center gap-2 hover:bg-[#55B8AE] hover:text-white transition-colors cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            Activar notificaciones push
          </button>
        )}
      </div>

      {/* Automatic Alert List */}
      {shown.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center">
          <CheckCircle2 className="w-10 h-10 text-[#16A34A] mx-auto mb-3" />
          <h3 className="text-lg font-bold text-[#3B261C]">Todo en orden</h3>
          <p className="text-sm text-[#70452E]/75 mt-1">
            No hay alertas automáticas activas en este filtro.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-[#70452E]/10 divide-y divide-[#70452E]/8 overflow-hidden">
          {shown.map((a) => (
            <div
              key={a.id}
              className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FFF9F2]"
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    a.severity === 'rojo'
                      ? 'bg-[#FEF2F2] text-[#DC2626]'
                      : 'bg-[#FFFBEB] text-[#B45309]'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-[#3B261C]">{a.name}</span>
                    <span className="text-[11px] text-[#70452E]/65">
                      {a.targetType === 'product' ? 'Producto' : 'Insumo'} · {a.category}
                    </span>
                  </div>
                  <p
                    className={`text-xs font-semibold mt-0.5 ${
                      a.severity === 'rojo' ? 'text-[#DC2626]' : 'text-[#B45309]'
                    }`}
                  >
                    {a.severity === 'rojo' ? 'ROJO' : 'AMARILLO'} — {a.detail}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#70452E]/70 mt-0.5">
                    Actual: {a.currentStock} {a.unit} · Mínimo: {a.minStock} {a.unit}
                    {a.expiryDate ? ` · Vence: ${formatLimaDisplayDate(a.expiryDate)}` : ''}
                  </p>
                </div>
              </div>
              <button
                onClick={() => onRegisterEntry(a.targetType, a.targetId)}
                className="min-h-[44px] px-4 rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
              >
                <PackagePlus className="w-4 h-4" />
                Abastecer
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
