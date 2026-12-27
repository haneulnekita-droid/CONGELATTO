import React, { useMemo, useState } from 'react';
import { Camera, LogOut, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { getLimaNowParts } from '../../lib/format.ts';
import { ConitoAvatar } from '../common/ConitoGuide.tsx';
import type { AppSection } from '../../types/index.ts';

interface Props {
  activeSection: AppSection;
  onGoToAttendance: () => void;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 21 * 60;
  return h * 60 + m;
}

export const AttendanceReminderBanner: React.FC<Props> = ({
  activeSection,
  onGoToAttendance,
}) => {
  const { activeActorId, activeActorName, isBoss } = useAuth();
  const { todayAttendance, settings } = useData();
  const { dateKey, timeStr } = getLimaNowParts();

  // Dismissal is keyed per worker + date + phase so switching workers re-prompts cleanly
  const phase = !todayAttendance
    ? 'entry'
    : todayAttendance.status === 'pendiente_salida'
      ? 'exit'
      : 'done';

  const dismissKey = `congelatto_att_banner_dismiss_${dateKey}_${activeActorId}_${phase}`;

  const [dismissedKeys, setDismissedKeys] = useState<Record<string, boolean>>(() => ({}));

  const isDismissed = useMemo(() => {
    if (dismissedKeys[dismissKey]) return true;
    try {
      return window.sessionStorage.getItem(dismissKey) === '1';
    } catch {
      return false;
    }
  }, [dismissedKeys, dismissKey]);

  const handleDismiss = () => {
    setDismissedKeys((prev) => ({ ...prev, [dismissKey]: true }));
    try {
      window.sessionStorage.setItem(dismissKey, '1');
    } catch {
      // ignore
    }
  };

  // DashboardView shows the full Conito welcome + attendance guide on 'inicio', so keep this compact banner on other screens
  if (activeSection === 'asistencia' || activeSection === 'inicio' || phase === 'done' || isBoss) return null;

  // Determine if shift end is near (within 30 min) or already passed in Lima time
  const shiftEndStr = settings?.defaultShiftEnd || '21:00';
  const nowMinutes = parseMinutes(timeStr.slice(0, 5));
  const endMinutes = parseMinutes(shiftEndStr);
  const nearShiftEnd = phase === 'exit' && nowMinutes >= endMinutes - 30;

  // Keep exit reminder visible on Inicio & Caja even if dismissed elsewhere, or when near shift end
  const showEvenIfDismissed =
    nearShiftEnd || (phase === 'exit' && activeSection === 'caja');

  if (isDismissed && !showEvenIfDismissed) return null;

  if (phase === 'entry') {
    return (
      <div className="mb-4 rounded-3xl bg-[#FDEEF2] border border-[#F27D9E]/40 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 no-print">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="rounded-full border-2 border-white shadow-xs shrink-0 overflow-hidden">
            <ConitoAvatar sizeClass="w-11 h-11" />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-extrabold text-[#3B261C] leading-snug">
              ¡Hola, {activeActorName}! Marca tu entrada de hoy
            </p>
            <p className="text-[11px] sm:text-xs text-[#70452E]/85 leading-snug mt-0.5">
              Tómate tu foto de entrada antes de atender. Al terminar te recordaré marcar tu salida.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 sm:pl-2">
          <button
            type="button"
            onClick={onGoToAttendance}
            className="flex-1 sm:flex-initial min-h-[42px] px-4 rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Marcar entrada
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Recordar después"
            className="min-h-[42px] px-3 rounded-2xl bg-white/80 hover:bg-white border border-[#70452E]/15 text-[#70452E] text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            Después
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`mb-4 rounded-3xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 border no-print ${
        nearShiftEnd
          ? 'bg-[#FFF5E9] border-[#D97706]/45'
          : 'bg-[#EAF7F5] border-[#55B8AE]/35'
      }`}
    >
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className="rounded-full border-2 border-white shadow-xs shrink-0 overflow-hidden">
          <ConitoAvatar sizeClass="w-10 h-10" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-extrabold text-[#3B261C] leading-snug">
            {nearShiftEnd
              ? `¡Ya casi termina tu turno, ${activeActorName}! Recuerda marcar tu salida`
              : `Entrada marcada (${todayAttendance?.checkInTime || '--:--'}) · No olvides marcar tu salida`}
          </p>
          <p className="text-[11px] sm:text-xs text-[#70452E]/85 leading-snug mt-0.5">
            {nearShiftEnd
              ? `Hora programada de salida: ${shiftEndStr}. Al cerrar caja, pasa por Asistencia.`
              : `Cuando termines tu turno, entra a Asistencia y tómate la foto de salida.`}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0 sm:pl-2">
        <button
          type="button"
          onClick={onGoToAttendance}
          className={`flex-1 sm:flex-initial min-h-[40px] px-4 rounded-2xl text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
            nearShiftEnd
              ? 'bg-[#F27D9E] hover:bg-[#D95980]'
              : 'bg-[#379187] hover:bg-[#2B736B]'
          }`}
        >
          <LogOut className="w-3.5 h-3.5" />
          Marcar salida
        </button>
        {!showEvenIfDismissed && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Entendido"
            className="min-h-[40px] px-3 rounded-2xl bg-white/80 hover:bg-white border border-[#70452E]/15 text-[#70452E] text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            Entendido
          </button>
        )}
      </div>
    </div>
  );
};
