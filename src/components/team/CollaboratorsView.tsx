import React from 'react';
import { ShieldCheck, Users } from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, logAudit } from '../../lib/firebase.ts';
import { getSafeErrorMessage } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { useToast } from '../common/Toast.tsx';
import { BOOTSTRAP_BOSS_EMAIL, type UserProfile } from '../../types/index.ts';

export const CollaboratorsView: React.FC = () => {
  const { user, profile, isBoss } = useAuth();
  const { team } = useData();
  const { showToast } = useToast();

  if (!isBoss) {
    return (
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center text-sm text-[#70452E]">
        Acceso restringido al administrador BOSS.
      </div>
    );
  }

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
    <div className="space-y-5">
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 flex items-start gap-3">
        <Users className="w-6 h-6 text-[#A77AB4] shrink-0 mt-0.5" />
        <div className="text-sm text-[#70452E]/85 leading-relaxed">
          Cuando un trabajador inicie sesión con su cuenta de Google (o correo verificado) aparecerá
          automáticamente aquí como <strong>Colaborador</strong>. Desde este panel puedes activar o
          desactivar permisos individuales y horarios de entrada/salida.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {team.map((member) => {
          const isOwnerEmail = member.email.toLowerCase() === BOOTSTRAP_BOSS_EMAIL.toLowerCase();
          return (
            <div key={member.id} className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-bold text-base text-[#3B261C]">{member.displayName}</div>
                  <div className="text-xs text-[#70452E]/70">{member.email}</div>
                  <div className="text-xs font-semibold text-[#A77AB4] mt-1">
                    {member.role === 'boss' ? 'Administrador BOSS' : 'Colaborador'} ·{' '}
                    <span className={member.active ? 'text-[#15803D]' : 'text-[#DC2626]'}>
                      {member.active ? 'Activo' : 'Desactivado'}
                    </span>
                  </div>
                </div>
                {!isOwnerEmail && (
                  <button
                    onClick={() => void toggleRole(member)}
                    className="min-h-[38px] px-3 rounded-xl border border-[#A77AB4]/40 text-xs font-bold text-[#5C3D67] hover:bg-[#F5EFF7] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {member.role === 'boss' ? 'Pasar a Collab' : 'Hacer BOSS'}
                  </button>
                )}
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
                    'active' | 'canRegisterExpenses' | 'canRegisterEntries' | 'canAdjustInventory' | 'canOpenCloseCash'
                  >;
                  return (
                    <label key={perm.key} className="flex items-center gap-2 font-semibold text-[#3B261C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(member[k])}
                        disabled={isOwnerEmail && perm.key === 'active'}
                        onChange={(e) => void updatePermission(member, k, e.target.checked)}
                        className="w-4 h-4 accent-[#55B8AE]"
                      />
                      {perm.label}
                    </label>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#70452E]/10">
                <div>
                  <label className="block text-[11px] font-bold text-[#70452E]/70 mb-1">Hora entrada</label>
                  <input
                    type="time"
                    value={member.shiftStart || '09:00'}
                    onChange={(e) => void updateShift(member, 'shiftStart', e.target.value)}
                    className="w-full min-h-[38px] px-2.5 rounded-xl border border-[#70452E]/20 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#70452E]/70 mb-1">Hora salida</label>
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
      </div>
    </div>
  );
};
