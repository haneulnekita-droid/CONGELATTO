import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  IdCard,
  Mail,
  PauseCircle,
  PlayCircle,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, logAudit } from '../../lib/firebase.ts';
import { computeBossInviteId, isValidInviteEmail, normalizeInviteEmail } from '../../lib/bossInvites.ts';
import { formatLimaDisplayDate, getSafeErrorMessage } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { useToast } from '../common/Toast.tsx';
import {
  BOOTSTRAP_BOSS_EMAIL,
  type BossInvite,
  type UserProfile,
  type WorkerSession,
} from '../../types/index.ts';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const CollaboratorsView: React.FC = () => {
  const { user, profile, isBoss, isLocalMode, recentWorkers } = useAuth();
  const { team, workerSessions, bossInvites } = useData();
  const { showToast } = useToast();

  const [confirmDeleteWorkerId, setConfirmDeleteWorkerId] = useState<string | null>(null);
  const [confirmDeleteInviteId, setConfirmDeleteInviteId] = useState<string | null>(null);

  // Modal to grant BOSS access by email to a DNI collaborator (or standalone email)
  const [inviteModal, setInviteModal] = useState<{
    open: boolean;
    worker?: WorkerSession;
    displayName: string;
    dni: string;
    email: string;
  }>({ open: false, displayName: '', dni: '', email: '' });
  const [savingInvite, setSavingInvite] = useState(false);

  const bossMembers = useMemo(
    () => team.filter((m) => m.role === 'boss'),
    [team],
  );
  const otherEmailMembers = useMemo(
    () => team.filter((m) => m.role !== 'boss'),
    [team],
  );
  const pendingInvites = useMemo(
    () => bossInvites.filter((inv) => inv.status === 'pendiente'),
    [bossInvites],
  );

  // Map DNI -> invite so each collaborator card shows if BOSS email was already linked
  const inviteByDni = useMemo(() => {
    const map = new Map<string, BossInvite>();
    for (const inv of bossInvites) {
      if (inv.dni) map.set(inv.dni, inv);
    }
    return map;
  }, [bossInvites]);

  if (!isBoss) {
    return (
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center text-sm text-[#70452E]">
        Acceso restringido al administrador BOSS.
      </div>
    );
  }

  const toggleWorkerActive = async (ws: WorkerSession) => {
    if (!user || !profile) return;
    try {
      await updateDoc(doc(db, 'worker_sessions', ws.uid), {
        active: !ws.active,
        lastSeenAt: serverTimestamp(),
      });
      await logAudit({
        operationType: 'permiso_usuario',
        module: 'colaboradores',
        entityId: ws.uid,
        summary: `Colaborador ${ws.displayName} (DNI ${ws.dni}) ${!ws.active ? 'activado' : 'pausado'}.`,
        userUid: user.uid,
        userName: profile.displayName,
        userEmail: profile.email,
      });
      showToast(!ws.active ? 'Colaborador activado.' : 'Colaborador pausado.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    }
  };

  const handleDeleteWorker = async (ws: WorkerSession) => {
    if (!user || !profile) return;
    try {
      await deleteDoc(doc(db, 'worker_sessions', ws.uid));
      await logAudit({
        operationType: 'eliminacion_colaborador',
        module: 'colaboradores',
        entityId: ws.uid,
        summary: `Colaborador eliminado: ${ws.displayName} (DNI ${ws.dni}).`,
        userUid: user.uid,
        userName: profile.displayName,
        userEmail: profile.email,
      });
      setConfirmDeleteWorkerId(null);
      showToast('Colaborador eliminado del registro.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    }
  };

  const openInviteModalForWorker = (ws: WorkerSession) => {
    const existing = inviteByDni.get(ws.dni);
    setInviteModal({
      open: true,
      worker: ws,
      displayName: ws.displayName,
      dni: ws.dni,
      email: existing?.email || '',
    });
  };

  const openBlankInviteModal = () => {
    setInviteModal({
      open: true,
      displayName: '',
      dni: '',
      email: '',
    });
  };

  const handleSaveBossInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    const cleanEmail = normalizeInviteEmail(inviteModal.email);
    const cleanName = inviteModal.displayName.trim().slice(0, 100);
    const cleanDni = inviteModal.dni.replace(/\D/g, '').slice(0, 8);

    if (cleanName.length < 2) {
      showToast('Escribe el nombre de la persona.', 'error');
      return;
    }
    if (!isValidInviteEmail(cleanEmail)) {
      showToast('Ingresa un correo electrónico válido (ej. nombre@gmail.com).', 'error');
      return;
    }
    if (cleanDni && !/^\d{8}$/.test(cleanDni)) {
      showToast('El DNI debe tener 8 dígitos numéricos.', 'error');
      return;
    }

    setSavingInvite(true);
    try {
      const inviteId = await computeBossInviteId(cleanEmail);
      await setDoc(doc(db, 'boss_invites', inviteId), {
        email: cleanEmail,
        displayName: cleanName,
        ...(cleanDni ? { dni: cleanDni } : {}),
        ...(inviteModal.worker?.uid ? { workerUid: inviteModal.worker.uid } : {}),
        status: 'pendiente',
        grantedByUid: user.uid,
        grantedByName: profile.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        operationType: 'autorizacion_boss',
        module: 'colaboradores',
        entityId: inviteId,
        summary: `Acceso BOSS habilitado para ${cleanName} (${cleanEmail}).`,
        userUid: user.uid,
        userName: profile.displayName,
        userEmail: profile.email,
      });
      setInviteModal({ open: false, displayName: '', dni: '', email: '' });
      showToast(`Listo: cuando ${cleanName} entre con ${cleanEmail} en Nube / BOSS tendrá acceso total.`);
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSavingInvite(false);
    }
  };

  const handleDeleteInvite = async (inv: BossInvite) => {
    if (!user || !profile) return;
    try {
      await deleteDoc(doc(db, 'boss_invites', inv.id));
      await logAudit({
        operationType: 'revocacion_boss',
        module: 'colaboradores',
        entityId: inv.id,
        summary: `Invitación BOSS cancelada para ${inv.displayName} (${inv.email}).`,
        userUid: user.uid,
        userName: profile.displayName,
        userEmail: profile.email,
      });
      setConfirmDeleteInviteId(null);
      showToast('Invitación BOSS cancelada.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    }
  };

  const updatePermission = async (
    target: UserProfile,
    field: keyof Pick<
      UserProfile,
      | 'active'
      | 'canRegisterExpenses'
      | 'canRegisterEntries'
      | 'canAdjustInventory'
      | 'canOpenCloseCash'
    >,
    value: boolean,
  ) => {
    if (!user || !profile) return;
    try {
      await updateDoc(doc(db, 'users', target.id), {
        [field]: value,
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        operationType: 'permiso_usuario',
        module: 'colaboradores',
        entityId: target.id,
        summary: `Permiso ${field} = ${value ? 'SÍ' : 'NO'} para ${target.displayName}.`,
        userUid: user.uid,
        userName: profile.displayName,
        userEmail: profile.email,
      });
      showToast('Permiso actualizado.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    }
  };

  const toggleRole = async (target: UserProfile) => {
    if (!user || !profile) return;
    if (target.email.toLowerCase() === BOOTSTRAP_BOSS_EMAIL.toLowerCase()) {
      showToast('El propietario principal no puede quitarse el rol BOSS.', 'info');
      return;
    }
    const nextRole = target.role === 'boss' ? 'collaborator' : 'boss';
    try {
      await updateDoc(doc(db, 'users', target.id), {
        role: nextRole,
        canViewOwnSalesOnly: nextRole !== 'boss',
        canRegisterExpenses: nextRole === 'boss',
        canRegisterEntries: nextRole === 'boss',
        canAdjustInventory: nextRole === 'boss',
        updatedAt: serverTimestamp(),
      });
      if (nextRole === 'boss') {
        await setDoc(doc(db, 'admins', target.id), {
          uid: target.id,
          email: target.email,
          grantedAt: serverTimestamp(),
        });
      } else {
        await deleteDoc(doc(db, 'admins', target.id));
      }
      await logAudit({
        operationType: 'cambio_rol',
        module: 'colaboradores',
        entityId: target.id,
        summary: `Rol de ${target.displayName} cambiado a ${nextRole.toUpperCase()}.`,
        userUid: user.uid,
        userName: profile.displayName,
        userEmail: profile.email,
      });
      showToast(`Rol actualizado a ${nextRole === 'boss' ? 'BOSS' : 'Colaborador'}.`);
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    }
  };

  const updateShift = async (target: UserProfile, field: 'shiftStart' | 'shiftEnd', val: string) => {
    try {
      await updateDoc(doc(db, 'users', target.id), {
        [field]: val,
        updatedAt: serverTimestamp(),
      });
      showToast('Horario actualizado.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Banner explicativo claro */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 flex items-start gap-3">
        <div className="w-10 h-10 rounded-2xl bg-[#F5EFF7] text-[#A77AB4] flex items-center justify-center shrink-0">
          <Users className="w-5 h-5" />
        </div>
        <div className="text-sm text-[#70452E]/85 leading-relaxed">
          Aquí aparecen automáticamente todos los colaboradores que ingresan con su{' '}
          <strong>Nombre y DNI</strong> (no se les pide correo). Solo cuando quieras darle a alguien
          acceso de <strong>BOSS</strong>, toca <strong>Dar acceso BOSS</strong> y recién ahí
          escribes su correo de Google.
        </div>
      </div>

      {/* Sección 1: Colaboradores registrados por Nombre y DNI */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <IdCard className="w-5 h-5 text-[#55B8AE]" />
            <h2 className="text-base font-bold text-[#3B261C]">
              Colaboradores (Nombre y DNI)
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-[#EAF7F5] text-[#235F59] text-xs font-bold">
              {isLocalMode ? recentWorkers.length : workerSessions.length}
            </span>
          </div>
          {isLocalMode && (
            <span className="text-xs font-semibold text-[#B45309] bg-[#FEF3C7] px-3 py-1 rounded-full">
              Modo local (sin nube)
            </span>
          )}
        </div>

        {!isLocalMode && workerSessions.length === 0 ? (
          <div className="bg-white rounded-3xl border border-dashed border-[#70452E]/20 p-8 text-center">
            <Users className="w-8 h-8 text-[#70452E]/30 mx-auto mb-2" />
            <p className="text-sm font-bold text-[#3B261C]">
              Aún no hay colaboradores registrados
            </p>
            <p className="text-xs text-[#70452E]/70 mt-1 max-w-md mx-auto">
              En cuanto un trabajador abra la app y escriba su <strong>Nombre y DNI</strong>,
              aparecerá automáticamente en esta lista.
            </p>
          </div>
        ) : isLocalMode ? (
          recentWorkers.length === 0 ? (
            <div className="bg-white rounded-3xl border border-dashed border-[#70452E]/20 p-8 text-center text-sm text-[#70452E]/70">
              Aún no hay colaboradores guardados en este dispositivo.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {recentWorkers.map((w) => (
                <div
                  key={w.id}
                  className="bg-white rounded-3xl border border-[#70452E]/10 p-5 flex items-center gap-3.5"
                >
                  <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold text-sm shrink-0"
                    style={{ backgroundColor: w.color || '#55B8AE' }}
                  >
                    {getInitials(w.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#3B261C] truncate">{w.name}</div>
                    <div className="text-xs font-mono text-[#70452E]/80">
                      DNI: {w.dni || 'Sin DNI'}
                    </div>
                    <div className="text-[11px] text-[#70452E]/60 mt-0.5">
                      Guardado solo en este dispositivo
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {workerSessions.map((ws) => {
              const linkedInvite = inviteByDni.get(ws.dni);
              const isConfirmingDel = confirmDeleteWorkerId === ws.id;
              return (
                <div
                  key={ws.id}
                  className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold text-sm shrink-0"
                        style={{ backgroundColor: ws.color || '#55B8AE' }}
                      >
                        {getInitials(ws.displayName)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-base text-[#3B261C] truncate">
                          {ws.displayName}
                        </div>
                        <div className="text-xs font-mono font-semibold text-[#70452E]/80">
                          DNI: {ws.dni}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] mt-1">
                          <span
                            className={`font-bold ${
                              ws.active ? 'text-[#15803D]' : 'text-[#DC2626]'
                            }`}
                          >
                            {ws.active ? 'Activo' : 'Pausado'}
                          </span>
                          <span className="text-[#70452E]/40">·</span>
                          <span className="text-[#70452E]/70 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Último ingreso: {formatLimaDisplayDate(ws.dateKey)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {linkedInvite && (
                    <div
                      className={`rounded-2xl px-3.5 py-2.5 text-xs flex items-center gap-2 ${
                        linkedInvite.status === 'activado'
                          ? 'bg-[#EAF7F5] text-[#235F59]'
                          : 'bg-[#F5EFF7] text-[#5C3D67]'
                      }`}
                    >
                      {linkedInvite.status === 'activado' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <Crown className="w-4 h-4 shrink-0" />
                      )}
                      <span className="min-w-0 truncate">
                        {linkedInvite.status === 'activado'
                          ? `BOSS activo: ${linkedInvite.email}`
                          : `Acceso BOSS pendiente: ${linkedInvite.email}`}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#70452E]/10">
                    <button
                      onClick={() => void toggleWorkerActive(ws)}
                      className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        ws.active
                          ? 'border-[#70452E]/20 text-[#70452E] hover:bg-[#FFF5E9]'
                          : 'border-[#55B8AE]/40 text-[#235F59] bg-[#EAF7F5] hover:bg-[#d8f1ed]'
                      }`}
                    >
                      {ws.active ? (
                        <>
                          <PauseCircle className="w-4 h-4" />
                          Pausar
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-4 h-4" />
                          Activar
                        </>
                      )}
                    </button>

                    <button
                      onClick={() => openInviteModalForWorker(ws)}
                      className="min-h-[38px] px-3 rounded-xl border border-[#A77AB4]/40 bg-[#F5EFF7] text-xs font-bold text-[#5C3D67] hover:bg-[#ebddef] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Crown className="w-4 h-4" />
                      {linkedInvite ? 'Cambiar correo BOSS' : 'Dar acceso BOSS'}
                    </button>

                    {!isConfirmingDel ? (
                      <button
                        onClick={() => setConfirmDeleteWorkerId(ws.id)}
                        className="min-h-[38px] px-3 rounded-xl border border-[#DC2626]/20 text-xs font-bold text-[#B91C1C] hover:bg-[#FEF2F2] inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                      >
                        <Trash2 className="w-4 h-4" />
                        Eliminar
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          onClick={() => void handleDeleteWorker(ws)}
                          className="min-h-[38px] px-3 rounded-xl bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
                        >
                          Sí, borrar
                        </button>
                        <button
                          onClick={() => setConfirmDeleteWorkerId(null)}
                          className="min-h-[38px] px-2.5 rounded-xl border border-[#70452E]/20 text-xs font-bold text-[#70452E] cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Sección 2: Accesos BOSS (con correo) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crown className="w-5 h-5 text-[#A77AB4]" />
            <h2 className="text-base font-bold text-[#3B261C]">
              Accesos BOSS (con correo)
            </h2>
          </div>
          {!isLocalMode && (
            <button
              onClick={openBlankInviteModal}
              className="min-h-[40px] px-4 rounded-2xl bg-[#A77AB4] text-white text-xs font-bold hover:bg-[#8f619d] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              Autorizar otro correo BOSS
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {bossMembers.map((member) => {
            const isOwnerEmail = member.email.toLowerCase() === BOOTSTRAP_BOSS_EMAIL.toLowerCase();
            return (
              <div
                key={member.id}
                className="bg-white rounded-3xl border border-[#A77AB4]/25 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-base text-[#3B261C] flex items-center gap-2">
                      <span className="truncate">{member.displayName}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[#F5EFF7] text-[#5C3D67] text-[10px] font-bold shrink-0">
                        {isOwnerEmail ? 'Principal' : 'BOSS'}
                      </span>
                    </div>
                    <div className="text-xs text-[#70452E]/75 inline-flex items-center gap-1 mt-0.5">
                      <Mail className="w-3.5 h-3.5" />
                      {member.email}
                    </div>
                  </div>
                  {!isOwnerEmail && (
                    <button
                      onClick={() => void toggleRole(member)}
                      className="min-h-[36px] px-3 rounded-xl border border-[#70452E]/20 text-xs font-bold text-[#70452E] hover:bg-[#FFF5E9] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Quitar BOSS
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#70452E]/10">
                  <div>
                    <label className="block text-[11px] font-bold text-[#70452E]/70 mb-1">
                      Hora entrada
                    </label>
                    <input
                      type="time"
                      value={member.shiftStart || '09:00'}
                      onChange={(e) => void updateShift(member, 'shiftStart', e.target.value)}
                      className="w-full min-h-[38px] px-2.5 rounded-xl border border-[#70452E]/20 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#70452E]/70 mb-1">
                      Hora salida
                    </label>
                    <input
                      type="time"
                      value={member.shiftEnd || '21:00'}
                      onChange={(e) => void updateShift(member, 'shiftEnd', e.target.value)}
                      className="w-full min-h-[38px] px-2.5 rounded-xl border border-[#70452E]/20 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
            );
          })}

          {pendingInvites.map((inv) => {
            const isConfirmingCancel = confirmDeleteInviteId === inv.id;
            return (
              <div
                key={inv.id}
                className="bg-[#FDF9FE] rounded-3xl border border-dashed border-[#A77AB4]/40 p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-base text-[#3B261C] flex items-center gap-2">
                      <span className="truncate">{inv.displayName}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309] text-[10px] font-bold shrink-0">
                        Pendiente de ingresar
                      </span>
                    </div>
                    <div className="text-xs text-[#5C3D67] inline-flex items-center gap-1 mt-0.5 break-all">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      {inv.email}
                    </div>
                    {inv.dni && (
                      <div className="text-[11px] font-mono text-[#70452E]/70 mt-0.5">
                        DNI: {inv.dni}
                      </div>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-[#70452E]/75 leading-relaxed">
                  Cuando esta persona toque <strong>Nube / BOSS</strong> e inicie sesión con{' '}
                  <strong>{inv.email}</strong>, se activará automáticamente como BOSS.
                </p>
                <div className="flex justify-end">
                  {!isConfirmingCancel ? (
                    <button
                      onClick={() => setConfirmDeleteInviteId(inv.id)}
                      className="min-h-[34px] px-3 rounded-xl border border-[#DC2626]/20 text-xs font-bold text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                    >
                      Cancelar invitación
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => void handleDeleteInvite(inv)}
                        className="min-h-[34px] px-3 rounded-xl bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
                      >
                        Sí, cancelar
                      </button>
                      <button
                        onClick={() => setConfirmDeleteInviteId(null)}
                        className="min-h-[34px] px-2.5 rounded-xl border border-[#70452E]/20 text-xs font-bold text-[#70452E] cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Sección 3: Solo se muestra si alguien inició sesión anteriormente con correo sin ser BOSS */}
      {otherEmailMembers.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-[#70452E]/80">
            Otras cuentas registradas con correo
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {otherEmailMembers.map((member) => (
              <div
                key={member.id}
                className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-base text-[#3B261C] truncate">
                      {member.displayName}
                    </div>
                    <div className="text-xs text-[#70452E]/70 truncate">{member.email}</div>
                    <div className="text-xs font-semibold mt-1">
                      <span className={member.active ? 'text-[#15803D]' : 'text-[#DC2626]'}>
                        {member.active ? 'Activo' : 'Desactivado'}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => void toggleRole(member)}
                    className="min-h-[38px] px-3 rounded-xl border border-[#A77AB4]/40 text-xs font-bold text-[#5C3D67] hover:bg-[#F5EFF7] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Crown className="w-4 h-4" />
                    Hacer BOSS
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  {[
                    { key: 'active', label: 'Cuenta activa' },
                    { key: 'canRegisterExpenses', label: 'Registrar gastos' },
                    { key: 'canRegisterEntries', label: 'Registrar ingresos' },
                    { key: 'canAdjustInventory', label: 'Ajustar inventario' },
                    { key: 'canOpenCloseCash', label: 'Abrir/cerrar caja' },
                  ].map((perm) => {
                    const k = perm.key as keyof Pick<
                      UserProfile,
                      | 'active'
                      | 'canRegisterExpenses'
                      | 'canRegisterEntries'
                      | 'canAdjustInventory'
                      | 'canOpenCloseCash'
                    >;
                    return (
                      <label
                        key={perm.key}
                        className="flex items-center gap-2 font-semibold text-[#3B261C] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(member[k])}
                          onChange={(e) => void updatePermission(member, k, e.target.checked)}
                          className="w-4 h-4 accent-[#55B8AE]"
                        />
                        {perm.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Modal para asignar correo BOSS */}
      {inviteModal.open && (
        <div className="fixed inset-0 z-50 bg-[#3B261C]/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#70452E]/10 shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#F5EFF7] text-[#A77AB4] flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-[#3B261C]">Dar acceso BOSS</h3>
                  <p className="text-xs text-[#70452E]/70">
                    Recién aquí se pide el correo de Google.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInviteModal({ open: false, displayName: '', dni: '', email: '' })}
                className="p-2 rounded-xl text-[#70452E]/60 hover:bg-[#FFF5E9] cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveBossInvite(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#3B261C] mb-1">Nombre</label>
                <input
                  type="text"
                  required
                  value={inviteModal.displayName}
                  onChange={(e) =>
                    setInviteModal((prev) => ({ ...prev, displayName: e.target.value }))
                  }
                  placeholder="Ej. María Pérez"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm focus:outline-none focus:border-[#A77AB4]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#3B261C] mb-1">
                  DNI (opcional)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={inviteModal.dni}
                  onChange={(e) =>
                    setInviteModal((prev) => ({
                      ...prev,
                      dni: e.target.value.replace(/\D/g, '').slice(0, 8),
                    }))
                  }
                  placeholder="8 dígitos"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono focus:outline-none focus:border-[#A77AB4]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#3B261C] mb-1">
                  Correo de Google para acceso BOSS
                </label>
                <input
                  type="email"
                  required
                  value={inviteModal.email}
                  onChange={(e) =>
                    setInviteModal((prev) => ({ ...prev, email: e.target.value }))
                  }
                  placeholder="ejemplo@gmail.com"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm focus:outline-none focus:border-[#A77AB4]"
                />
              </div>

              <div className="rounded-2xl bg-[#FFF5E9] p-3 text-xs text-[#70452E]/85 leading-relaxed">
                Luego, esa persona solo debe tocar <strong>Nube / BOSS</strong> en la pantalla de
                inicio y entrar con este correo para tener control total.
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setInviteModal({ open: false, displayName: '', dni: '', email: '' })
                  }
                  className="flex-1 min-h-[44px] rounded-2xl border border-[#70452E]/20 text-sm font-bold text-[#70452E] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingInvite}
                  className="flex-1 min-h-[44px] rounded-2xl bg-[#A77AB4] text-white text-sm font-bold hover:bg-[#8f619d] disabled:opacity-60 cursor-pointer"
                >
                  {savingInvite ? 'Guardando...' : 'Autorizar BOSS'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
