import React, { useEffect, useState } from 'react';
import { Bell, Cloud, Save, Sparkles } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, logAudit, signInWithGoogle } from '../../lib/firebase.ts';
import { getSafeErrorMessage } from '../../lib/format.ts';
import { seedOfficialCatalog } from '../../lib/seedData.ts';
import { appendLocalAudit, seedOfficialCatalogLocal, updateLocalSnapshot } from '../../lib/localStore.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { useToast } from '../common/Toast.tsx';
import { PWAInstallButton } from '../common/EvidenceComponents.tsx';
import { OFFICIAL_LOGO_URL } from '../../types/index.ts';

export const SettingsView: React.FC = () => {
  const { user, profile, isBoss, isLocalMode, activeActorId, activeActorName } = useAuth();
  const { settings, products } = useData();
  const { showToast } = useToast();

  const canEditSettings = isBoss || isLocalMode;

  const [shopName, setShopName] = useState(settings?.shopName || 'CONGELATTO');
  const [cashMode, setCashMode] = useState<'individual' | 'shared'>(settings?.cashMode || 'individual');
  const [defaultShiftStart, setDefaultShiftStart] = useState(settings?.defaultShiftStart || '09:00');
  const [defaultShiftEnd, setDefaultShiftEnd] = useState(settings?.defaultShiftEnd || '21:00');
  const [lateGraceMinutes, setLateGraceMinutes] = useState(String(settings?.lateGraceMinutes ?? 5));
  const [yapeNumber, setYapeNumber] = useState(settings?.yapeNumber || '');
  const [address, setAddress] = useState(settings?.address || '');
  const [phone, setPhone] = useState(settings?.phone || '');
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setShopName(settings.shopName || 'CONGELATTO');
    setCashMode(settings.cashMode || 'individual');
    setDefaultShiftStart(settings.defaultShiftStart || '09:00');
    setDefaultShiftEnd(settings.defaultShiftEnd || '21:00');
    setLateGraceMinutes(String(settings.lateGraceMinutes ?? 5));
    setYapeNumber(settings.yapeNumber || '');
    setAddress(settings.address || '');
    setPhone(settings.phone || '');
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    if (!isLocalMode && (!user || !profile)) return;
    setSaving(true);
    try {
      const nextSettings = {
        shopName: shopName.trim().slice(0, 80) || 'CONGELATTO',
        cashMode,
        defaultShiftStart,
        defaultShiftEnd,
        lateGraceMinutes: Math.max(0, Math.min(180, Number.parseInt(lateGraceMinutes || '5', 10) || 0)),
        yapeNumber: yapeNumber.trim().slice(0, 30),
        address: address.trim().slice(0, 200),
        phone: phone.trim().slice(0, 30),
        catalogSeeded: settings?.catalogSeeded ?? false,
      };

      if (isLocalMode) {
        updateLocalSnapshot((draft) => {
          draft.settings = { ...nextSettings, updatedByUid: activeActorId };
          appendLocalAudit(draft, {
            operationType: 'actualizar_configuracion',
            module: 'configuracion',
            entityId: 'shop_config',
            summary: `Configuración guardada localmente (caja: ${cashMode}, entrada: ${defaultShiftStart}).`,
            userUid: activeActorId,
            userName: activeActorName,
          });
          return draft;
        });
        showToast('Configuración guardada.');
        return;
      }

      if (!user || !profile) return;
      await setDoc(
        doc(db, 'settings', 'shop_config'),
        {
          ...nextSettings,
          updatedAt: serverTimestamp(),
          updatedByUid: user.uid,
        },
        { merge: true },
      );
      await logAudit({
        operationType: 'actualizar_configuracion',
        module: 'configuracion',
        entityId: 'shop_config',
        summary: `Configuración actualizada (caja: ${cashMode}, entrada: ${defaultShiftStart}).`,
        userUid: user.uid,
        userName: activeActorName,
        userEmail: profile.email,
      });
      showToast('Configuración guardada.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedCatalog = async () => {
    if (!canEditSettings) return;
    if (!isLocalMode && (!user || !profile)) return;
    setSeeding(true);
    try {
      if (isLocalMode) {
        seedOfficialCatalogLocal(activeActorId, activeActorName);
        showToast('Catálogo oficial CONGELATTO cargado correctamente.');
        return;
      }
      if (!user || !profile) return;
      await seedOfficialCatalog(user.uid, activeActorName, profile.email);
      showToast('Catálogo oficial CONGELATTO cargado correctamente.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleConnectGoogle = async () => {
    setConnecting(true);
    try {
      await signInWithGoogle();
      showToast('¡Conectado con Google! Sincronización en la nube activa.');
    } catch (err) {
      showToast(getSafeErrorMessage(err), 'error');
    } finally {
      setConnecting(false);
    }
  };

  const enableNotifications = async () => {
    if (typeof Notification === 'undefined') {
      showToast('Este navegador no admite notificaciones.', 'info');
      return;
    }
    const p = await Notification.requestPermission();
    if (p === 'granted') showToast('Notificaciones activadas.');
    else showToast('Permiso de notificaciones no concedido.', 'error');
  };

  return (
    <div className="max-w-3xl space-y-5">
      {/* Brand & PWA Install Card */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img src={OFFICIAL_LOGO_URL} alt="CONGELATTO" className="w-16 h-16 object-contain rounded-2xl" />
          <div>
            <h2 className="text-lg font-extrabold text-[#3B261C]">CONGELATTO</h2>
            <p className="text-xs text-[#70452E]/70">
              Zona horaria: America/Lima · Moneda: Soles peruanos (S/)
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => void enableNotifications()}
            className="min-h-[44px] px-4 rounded-2xl border border-[#70452E]/20 text-xs font-bold text-[#70452E] hover:bg-[#FFF5E9] inline-flex items-center gap-2 cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            Notificaciones
          </button>
        </div>
      </div>

      {/* Cloud Sync Upsell for Local Mode */}
      {isLocalMode && (
        <div className="bg-[#EAF7F5] rounded-3xl border border-[#55B8AE]/45 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-extrabold text-[#1F5650] flex items-center gap-2">
              <Cloud className="w-5 h-5" />
              Sincronización en la nube (Modo BOSS)
            </h3>
            <p className="text-xs text-[#1F5650]/85 mt-1">
              Ahora estás usando el <strong>Modo Turno Rápido</strong> guardado en este dispositivo.
              Conecta tu cuenta de Google para sincronizar ventas, fotos y reportes entre varios celulares.
            </p>
          </div>
          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleConnectGoogle()}
            className="min-h-[46px] px-5 rounded-2xl bg-[#379187] hover:bg-[#2B736B] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <Cloud className="w-4 h-4" />
            {connecting ? 'Conectando...' : 'Conectar Google'}
          </button>
        </div>
      )}

      {/* Official Catalog Bootstrapper (BOSS or Local Mode) */}
      {canEditSettings && (
        <div className="bg-[#FFF5E9] rounded-3xl border border-[#F27D9E]/35 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-[#3B261C]">Catálogo oficial CONGELATTO</h3>
            <p className="text-xs text-[#70452E]/80 mt-1">
              Carga en un clic las categorías y precios oficiales (Paletas S/ 1.00–2.00, Cremoladas S/ 2.00–5.00,
              Adoquines S/ 1.00–2.00, Helados rápidos y en cono/vaso) junto con insumos base.
              Actualmente tienes <strong>{products.length}</strong> productos.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedCatalog()}
            className="min-h-[46px] px-5 rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {seeding ? 'Cargando...' : 'Cargar catálogo oficial'}
          </button>
        </div>
      )}

      {/* Main Config Form */}
      {canEditSettings ? (
        <form onSubmit={(e) => void handleSave(e)} className="bg-white rounded-3xl border border-[#70452E]/10 p-6 space-y-4">
          <h3 className="text-base font-bold text-[#3B261C]">Parámetros generales</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Nombre del negocio</label>
              <input value={shopName} onChange={(e) => setShopName(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Modalidad de caja</label>
              <select value={cashMode} onChange={(e) => setCashMode(e.target.value as 'individual' | 'shared')} className="w-full min-h-[44px] px-3 rounded-2xl border border-[#70452E]/20 text-sm bg-white">
                <option value="individual">Caja individual por colaborador y turno</option>
                <option value="shared">Caja compartida por turno</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Número Yape (se muestra al cobrar)</label>
              <input value={yapeNumber} onChange={(e) => setYapeNumber(e.target.value)} placeholder="Ej. 999 888 777" className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Teléfono</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Hora entrada por defecto</label>
              <input type="time" value={defaultShiftStart} onChange={(e) => setDefaultShiftStart(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Hora salida por defecto</label>
              <input type="time" value={defaultShiftEnd} onChange={(e) => setDefaultShiftEnd(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Tolerancia de tardanza (minutos)</label>
              <input type="number" min="0" max="180" value={lateGraceMinutes} onChange={(e) => setLateGraceMinutes(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#70452E] mb-1">Dirección del local</label>
              <input value={address} onChange={(e) => setAddress(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#70452E]/20 text-sm" />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] px-6 rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Guardando...' : 'Guardar configuración'}
          </button>
        </form>
      ) : (
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-6 text-sm text-[#70452E]/80">
          Los parámetros del negocio solo pueden ser modificados por el administrador (BOSS).
        </div>
      )}
    </div>
  );
};
