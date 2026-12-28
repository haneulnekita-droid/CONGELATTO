import React, { useState } from 'react';
import { Camera, CheckCircle2, Clock, LogOut } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, logAudit, uploadEvidencePhoto } from '../../lib/firebase.ts';
import {
  calcLateMinutes,
  compressImageToBlobAndDataUrl,
  formatLimaDisplayDate,
  formatMinutesToHours,
  getLimaNowParts,
  getSafeErrorMessage,
} from '../../lib/format.ts';
import { appendLocalAudit, updateLocalSnapshot } from '../../lib/localStore.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { useToast } from '../common/Toast.tsx';
import { CameraCaptureModal, EvidencePhotoButton } from '../common/EvidenceComponents.tsx';
import { ConitoAvatar } from '../common/ConitoGuide.tsx';
import type { AttendanceRecord } from '../../types/index.ts';

export const AttendanceView: React.FC = () => {
  const { user, profile, isBoss, isLocalMode, activeActorId, activeActorName, activeActorColor } = useAuth();
  const { attendance, todayAttendance, settings } = useData();
  const { showToast } = useToast();

  const [camAction, setCamAction] = useState<'in' | 'out' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const scheduledStart = profile?.shiftStart || settings?.defaultShiftStart || '09:00';
  const grace = settings?.lateGraceMinutes ?? 5;

  const handleCapture = async (input: string | File) => {
    if (!camAction) return;
    if (!isLocalMode && (!user || !profile)) {
      showToast('Tu sesión aún se está preparando. Espera un segundo o vuelve a ingresar con tu nombre y DNI.', 'error');
      return;
    }
    const action = camAction;
    setCamAction(null);
    setSubmitting(true);
    try {
      const now = getLimaNowParts();
      const workerKey = activeActorId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
      const docId = `att_${now.dateKey.replaceAll('-', '')}_${workerKey}`;

      let photoUrl = '';
      let mediaId = '';
      if (isLocalMode) {
        const compressed = await compressImageToBlobAndDataUrl(input, 480, 0.55);
        photoUrl = compressed.dataUrl;
      } else {
        const up = await uploadEvidencePhoto(input, 'attendance');
        photoUrl = up.url;
        mediaId = up.mediaId;
      }

      if (action === 'in') {
        if (todayAttendance) {
          showToast(`${activeActorName} ya registró su entrada hoy.`, 'info');
          setSubmitting(false);
          return;
        }
        const lateMins = calcLateMinutes(now.timeStr, scheduledStart, grace);

        if (isLocalMode) {
          const rec: AttendanceRecord = {
            id: docId,
            dateKey: now.dateKey,
            userUid: activeActorId,
            userName: activeActorName,
            checkInTime: now.timeStr.slice(0, 5),
            checkInIso: now.iso,
            checkInPhotoUrl: photoUrl,
            checkInMediaId: mediaId,
            status: 'pendiente_salida',
            isLate: lateMins > 0,
            lateMinutes: lateMins,
          };
          updateLocalSnapshot((draft) => {
            draft.attendance = [rec, ...draft.attendance.filter((a) => a.id !== docId)];
            appendLocalAudit(draft, {
              operationType: 'asistencia_entrada',
              module: 'asistencia',
              entityId: docId,
              summary: `Entrada registrada por ${activeActorName} a las ${now.timeStr.slice(0, 5)}${lateMins > 0 ? ` (tardanza ${lateMins} min)` : ''}.`,
              userUid: activeActorId,
              userName: activeActorName,
            });
            return draft;
          });
        } else if (user && profile) {
          const cloudDocId = `att_${now.dateKey.replaceAll('-', '')}_${user.uid.slice(0, 20)}`;
          await setDoc(doc(db, 'attendance', cloudDocId), {
            dateKey: now.dateKey,
            userUid: user.uid,
            userName: activeActorName,
            checkInTime: now.timeStr.slice(0, 5),
            checkInIso: now.iso,
            checkInPhotoUrl: photoUrl,
            checkInMediaId: mediaId,
            status: 'pendiente_salida',
            isLate: lateMins > 0,
            lateMinutes: lateMins,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await logAudit({
            operationType: 'asistencia_entrada',
            module: 'asistencia',
            entityId: cloudDocId,
            summary: `Entrada registrada por ${activeActorName} a las ${now.timeStr.slice(0, 5)}${lateMins > 0 ? ` (tardanza ${lateMins} min)` : ''}.`,
            userUid: user.uid,
            userName: activeActorName,
            userEmail: profile.email,
          });
        }
        showToast(
          lateMins > 0
            ? `Entrada registrada (${now.timeStr.slice(0, 5)} · tardanza ${lateMins} min). ¡No olvides marcar tu salida al terminar!`
            : `¡Entrada de ${activeActorName} registrada (${now.timeStr.slice(0, 5)})! No olvides marcar tu salida al terminar tu turno.`,
        );
      } else {
        if (!todayAttendance) {
          showToast('Primero debes registrar tu entrada de hoy.', 'error');
          setSubmitting(false);
          return;
        }
        if (todayAttendance.status === 'asistio') {
          showToast(`${activeActorName} ya registró su salida hoy.`, 'info');
          setSubmitting(false);
          return;
        }
        const inMs = todayAttendance.checkInIso ? new Date(todayAttendance.checkInIso).getTime() : Date.now();
        const workedMinutes = Math.max(1, Math.round((Date.now() - inMs) / 60000));

        if (isLocalMode) {
          updateLocalSnapshot((draft) => {
            const idx = draft.attendance.findIndex((a) => a.id === todayAttendance.id);
            if (idx >= 0) {
              draft.attendance[idx] = {
                ...draft.attendance[idx],
                checkOutTime: now.timeStr.slice(0, 5),
                checkOutIso: now.iso,
                checkOutPhotoUrl: photoUrl,
                checkOutMediaId: mediaId,
                workedMinutes,
                status: 'asistio',
              };
            }
            appendLocalAudit(draft, {
              operationType: 'asistencia_salida',
              module: 'asistencia',
              entityId: todayAttendance.id,
              summary: `Salida registrada por ${activeActorName} a las ${now.timeStr.slice(0, 5)} (${formatMinutesToHours(workedMinutes)}).`,
              userUid: activeActorId,
              userName: activeActorName,
            });
            return draft;
          });
        } else if (user && profile) {
          await updateDoc(doc(db, 'attendance', todayAttendance.id), {
            checkOutTime: now.timeStr.slice(0, 5),
            checkOutIso: now.iso,
            checkOutPhotoUrl: photoUrl,
            checkOutMediaId: mediaId,
            workedMinutes,
            status: 'asistio',
            updatedAt: serverTimestamp(),
          });
          await logAudit({
            operationType: 'asistencia_salida',
            module: 'asistencia',
            entityId: todayAttendance.id,
            summary: `Salida registrada por ${activeActorName} a las ${now.timeStr.slice(0, 5)} (${formatMinutesToHours(workedMinutes)}).`,
            userUid: user.uid,
            userName: activeActorName,
            userEmail: profile.email,
          });
        }
        showToast(`¡Salida de ${activeActorName} registrada! Tiempo: ${formatMinutesToHours(workedMinutes)}.`);
      }
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Worker Check-In / Check-Out Action Panel */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#3B261C] flex items-center gap-2">
              <span className="w-3 h-3 rounded-full inline-block" style={{ backgroundColor: activeActorColor }} />
              <span>Asistencia de {activeActorName}</span>
            </h2>
            <p className="text-xs text-[#70452E]/75">
              Horario programado: <span className="font-mono font-semibold">{scheduledStart}</span> · Tolerancia: {grace} min · Hora oficial Lima
            </p>
          </div>
          {todayAttendance && (
            <span className="text-xs font-bold text-[#379187]">
              Hoy: {todayAttendance.status === 'asistio' ? 'Jornada completada' : 'Pendiente de salida'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            disabled={submitting || !!todayAttendance}
            onClick={() => setCamAction('in')}
            className="min-h-[84px] rounded-3xl bg-[#55B8AE] hover:bg-[#379187] text-white font-extrabold text-base flex items-center justify-center gap-3 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <Camera className="w-6 h-6" />
            <div className="text-left">
              <div>REGISTRAR ENTRADA</div>
              <div className="text-xs font-normal opacity-90">
                {todayAttendance?.checkInTime
                  ? `Marcado a las ${todayAttendance.checkInTime}`
                  : 'Con fotografía en vivo'}
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={submitting || !todayAttendance || todayAttendance.status === 'asistio'}
            onClick={() => setCamAction('out')}
            className="min-h-[84px] rounded-3xl bg-[#F27D9E] hover:bg-[#D95980] text-white font-extrabold text-base flex items-center justify-center gap-3 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <LogOut className="w-6 h-6" />
            <div className="text-left">
              <div>REGISTRAR SALIDA</div>
              <div className="text-xs font-normal opacity-90">
                {todayAttendance?.checkOutTime
                  ? `Marcado a las ${todayAttendance.checkOutTime}`
                  : 'Con fotografía en vivo'}
              </div>
            </div>
          </button>
        </div>

        {!todayAttendance && (
          <div className="p-4 rounded-2xl bg-[#FFF5E9] border border-[#70452E]/10 flex items-center gap-3">
            <ConitoAvatar sizeClass="w-11 h-11" />
            <p className="text-xs sm:text-sm text-[#3B261C] leading-snug">
              <strong>¡Hola, {activeActorName}!</strong> Toca <strong>Registrar entrada</strong> para empezar tu día. Cuando termines, vuelve aquí para marcar tu salida.
            </p>
          </div>
        )}

        {todayAttendance?.status === 'pendiente_salida' && (
          <div className="p-4 rounded-2xl bg-[#FDEEF2] border border-[#F27D9E]/35 flex items-center gap-3">
            <ConitoAvatar sizeClass="w-11 h-11" />
            <p className="text-xs sm:text-sm text-[#3B261C] leading-snug">
              <strong>¡Excelente, {activeActorName}!</strong> Tu entrada quedó marcada a las{' '}
              <strong className="font-mono">{todayAttendance.checkInTime}</strong>.{' '}
              Recuerda marcar tu <strong>salida</strong> al terminar tu turno para guardar tus horas trabajadas.
            </p>
          </div>
        )}

        {todayAttendance?.status === 'asistio' && (
          <div className="p-4 rounded-2xl bg-[#EAF7F5] text-[#1F5650] text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>
              Asistencia de hoy completada ({todayAttendance.checkInTime} → {todayAttendance.checkOutTime} ·{' '}
              {formatMinutesToHours(todayAttendance.workedMinutes)}).
            </span>
          </div>
        )}
      </div>

      {/* Attendance Log */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 overflow-x-auto">
        <div className="flex items-center gap-2 mb-4">
          <Clock className="w-5 h-5 text-[#A77AB4]" />
          <h3 className="text-base font-bold text-[#3B261C]">
            {isBoss ? 'Historial de asistencias del equipo' : 'Mi historial de asistencia'} ({attendance.length})
          </h3>
        </div>
        {attendance.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#70452E]/65">Sin registros de asistencia.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                <th className="py-2.5 pr-3">Fecha</th>
                <th className="py-2.5 pr-3">Trabajador</th>
                <th className="py-2.5 pr-3">Entrada</th>
                <th className="py-2.5 pr-3">Foto entrada</th>
                <th className="py-2.5 pr-3">Salida</th>
                <th className="py-2.5 pr-3">Foto salida</th>
                <th className="py-2.5 pr-3 text-right">Tiempo</th>
                <th className="py-2.5 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {attendance.map((a) => (
                <tr key={a.id} className="hover:bg-[#FFF9F2]">
                  <td className="py-3 pr-3 font-mono text-xs whitespace-nowrap">{formatLimaDisplayDate(a.dateKey)}</td>
                  <td className="py-3 pr-3 font-bold text-xs text-[#3B261C] whitespace-nowrap">{a.userName}</td>
                  <td className="py-3 pr-3 font-mono text-xs whitespace-nowrap">
                    {a.checkInTime || '—'}
                    {a.isLate && <span className="ml-1 text-[#DC2626] font-bold">({a.lateMinutes}m tarde)</span>}
                  </td>
                  <td className="py-3 pr-3">
                    <EvidencePhotoButton url={a.checkInPhotoUrl} mediaId={a.checkInMediaId} label="Ver foto" thumb />
                  </td>
                  <td className="py-3 pr-3 font-mono text-xs whitespace-nowrap">{a.checkOutTime || '—'}</td>
                  <td className="py-3 pr-3">
                    <EvidencePhotoButton url={a.checkOutPhotoUrl} mediaId={a.checkOutMediaId} label="Ver foto" thumb />
                  </td>
                  <td className="py-3 pr-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                    {formatMinutesToHours(a.workedMinutes)}
                  </td>
                  <td className="py-3 text-right text-xs font-bold whitespace-nowrap">
                    {a.status === 'asistio' ? (
                      <span className="text-[#15803D]">Asistió</span>
                    ) : a.status === 'pendiente_salida' ? (
                      <span className="text-[#B45309]">Pendiente de salida</span>
                    ) : (
                      <span className="text-[#DC2626]">{a.status}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {camAction && (
        <CameraCaptureModal
          title={camAction === 'in' ? 'Fotografía de entrada' : 'Fotografía de salida'}
          facingMode="user"
          onCapture={(img) => void handleCapture(img)}
          onClose={() => setCamAction(null)}
        />
      )}
    </div>
  );
};
