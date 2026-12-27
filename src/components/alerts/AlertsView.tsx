import React, { useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, PackagePlus } from 'lucide-react';
import { useData } from '../../context/DataContext.tsx';
import { formatLimaDisplayDate } from '../../lib/format.ts';
import { useToast } from '../common/Toast.tsx';

interface Props {
  onRegisterEntry: (targetType: 'product' | 'supply', targetId: string) => void;
}

export const AlertsView: React.FC<Props> = ({ onRegisterEntry }) => {
  const { alerts, products, supplies } = useData();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<'todas' | 'rojo' | 'amarillo'>('todas');
  const [notifState, setNotifState] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  const redCount = alerts.filter((a) => a.severity === 'rojo').length;
  const yellowCount = alerts.filter((a) => a.severity === 'amarillo').length;
  const healthyProducts = products.filter((p) => p.active && (!p.trackStock || p.stock > Math.ceil(p.minStock * 1.35))).length;
  const healthySupplies = supplies.filter((s) => s.active && s.stock > Math.ceil(s.minStock * 1.35)).length;

  const shown = filter === 'todas' ? alerts : alerts.filter((a) => a.severity === filter);

  const requestPush = async () => {
    if (typeof Notification === 'undefined') {
      showToast('Este navegador no admite notificaciones.', 'info');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifState(perm);
    if (perm === 'granted') {
      showToast('Notificaciones activadas en este dispositivo.');
    } else {
      showToast('Permiso de notificaciones denegado.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-3xl border border-[#DC2626]/25 p-5">
          <div className="text-xs font-bold text-[#DC2626]">ROJO · Crítico / Agotado</div>
          <div className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">{redCount}</div>
          <div className="text-xs text-[#70452E]/70 mt-1">Stock bajo, agotado o vencido</div>
        </div>
        <div className="bg-white rounded-3xl border border-[#D97706]/30 p-5">
          <div className="text-xs font-bold text-[#B45309]">AMARILLO · Atención</div>
          <div className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">{yellowCount}</div>
          <div className="text-xs text-[#70452E]/70 mt-1">Próximo al mínimo o por vencer</div>
        </div>
        <div className="bg-white rounded-3xl border border-[#16A34A]/25 p-5">
          <div className="text-xs font-bold text-[#15803D]">VERDE · Stock suficiente</div>
          <div className="text-3xl font-extrabold font-mono tabular-nums text-[#3B261C] mt-1">
            {healthyProducts + healthySupplies}
          </div>
          <div className="text-xs text-[#70452E]/70 mt-1">
            {healthyProducts} productos · {healthySupplies} insumos
          </div>
        </div>
      </div>

      {/* Controls */}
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
              {f === 'todas' ? `Todas (${alerts.length})` : f === 'rojo' ? `Rojo (${redCount})` : `Amarillo (${yellowCount})`}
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

      {/* Alert List */}
      {shown.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-12 text-center">
          <CheckCircle2 className="w-10 h-10 text-[#16A34A] mx-auto mb-3" />
          <h3 className="text-lg font-bold text-[#3B261C]">Todo en orden</h3>
          <p className="text-sm text-[#70452E]/75 mt-1">
            No hay alertas activas en este filtro.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-[#70452E]/10 divide-y divide-[#70452E]/8 overflow-hidden">
          {shown.map((a) => (
            <div key={a.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FFF9F2]">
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
                  <p className={`text-xs font-semibold mt-0.5 ${a.severity === 'rojo' ? 'text-[#DC2626]' : 'text-[#B45309]'}`}>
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
                Registrar nuevo ingreso
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
