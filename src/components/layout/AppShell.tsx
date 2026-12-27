import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Clock,
  Cloud,
  FileBarChart2,
  History,
  Home,
  LogOut,
  Menu,
  Package,
  PackagePlus,
  Receipt,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { getLimaNowParts } from '../../lib/format.ts';
import { signInWithGoogle } from '../../lib/firebase.ts';
import { OFFICIAL_LOGO_URL, type AppSection } from '../../types/index.ts';
import { OfflineBanner, PWAInstallButton } from '../common/EvidenceComponents.tsx';
import { ConitoAvatar } from '../common/ConitoGuide.tsx';
import { useToast } from '../common/Toast.tsx';

interface NavItem {
  id: AppSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
  badge?: number;
}

interface Props {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onOpenWorkerSwitcher: () => void;
  onShowGuide: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<Props> = ({
  activeSection,
  onNavigate,
  onOpenWorkerSwitcher,
  onShowGuide,
  children,
}) => {
  const {
    profile,
    isBoss,
    isWorkerSession,
    isLocalMode,
    activeActorName,
    activeActorDni,
    activeActorColor,
    workerAuthNotice,
    canRegisterExpenses,
    canRegisterEntries,
    signOutUser,
  } = useAuth();
  const { alerts, cashSessions, pendingDeletionsCount } = useData();
  const { showToast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [connectingCloud, setConnectingCloud] = useState(false);
  const [limaClock, setLimaClock] = useState(() => getLimaNowParts().timeStr.slice(0, 5));

  useEffect(() => {
    const id = window.setInterval(() => {
      setLimaClock(getLimaNowParts().timeStr.slice(0, 5));
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const criticalAlertsCount = alerts.length;
  const pendingCashCount = isBoss ? cashSessions.filter((c) => c.status === 'pendiente').length : 0;

  const allNavItems: NavItem[] = [
    { id: 'inicio', label: 'Inicio', icon: Home, visible: true },
    { id: 'ventas', label: 'Ventas', icon: ShoppingBag, visible: true },
    { id: 'gastos', label: 'Gastos e insumos', icon: Receipt, visible: isLocalMode || isBoss || canRegisterExpenses },
    { id: 'caja', label: 'Cuadre de caja', icon: Calculator, visible: true, badge: pendingCashCount },
    { id: 'asistencia', label: 'Asistencia', icon: Clock, visible: true },
    { id: 'inventario', label: 'Inventario', icon: Package, visible: true },
    { id: 'ingresos', label: 'Registrar ingresos', icon: PackagePlus, visible: isLocalMode || isBoss || canRegisterEntries },
    {
      id: 'solicitudes',
      label: 'Solicitudes',
      icon: ShieldAlert,
      visible: true,
      badge: isBoss ? pendingDeletionsCount : 0,
    },
    { id: 'alertas', label: 'Alertas', icon: AlertTriangle, visible: isBoss || isLocalMode, badge: criticalAlertsCount },
    { id: 'colaboradores', label: 'Colaboradores', icon: Users, visible: isBoss },
    { id: 'reportes', label: 'Reportes', icon: FileBarChart2, visible: isBoss || isLocalMode },
    { id: 'historial', label: 'Historial', icon: History, visible: isBoss || isLocalMode },
    { id: 'configuracion', label: 'Configuración', icon: Settings, visible: true },
  ];
  const navItems: NavItem[] = allNavItems.filter((item) => item.visible);

  const mobileTabs: NavItem[] = [
    { id: 'inicio', label: 'Inicio', icon: Home, visible: true },
    { id: 'ventas', label: 'Ventas', icon: ShoppingBag, visible: true },
    { id: 'gastos', label: 'Gastos', icon: Receipt, visible: true },
    { id: 'caja', label: 'Caja', icon: Calculator, visible: true, badge: pendingCashCount },
  ];

  const activeTitle = navItems.find((i) => i.id === activeSection)?.label || 'CONGELATTO';
  const actorInitial = (activeActorName[0] || '?').toUpperCase();

  const handleSelect = (id: AppSection) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  const handleConnectGoogle = async () => {
    setConnectingCloud(true);
    try {
      await signInWithGoogle();
      showToast('¡Conectado a la nube de CONGELATTO!', 'success');
    } catch {
      showToast('No se pudo conectar con Google. Puedes seguir trabajando en modo local.', 'info');
    } finally {
      setConnectingCloud(false);
    }
  };

  return (
    <div className="min-h-screen bg-cream-sprinkles text-[#3B261C] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-[#70452E]/10 sticky top-0 h-screen no-print">
        <div className="px-5 py-4 border-b border-[#70452E]/10 flex items-center gap-3">
          <img
            src={OFFICIAL_LOGO_URL}
            alt="CONGELATTO"
            className="w-12 h-12 object-contain rounded-xl shrink-0"
          />
          <div className="min-w-0">
            <div className="text-base font-extrabold tracking-tight text-[#70452E] truncate">
              CONGELATTO
            </div>
            <div className="text-[11px] font-medium text-[#70452E]/65 truncate">
              {isBoss
                ? 'Administrador BOSS'
                : isWorkerSession
                  ? `En vivo · DNI ${activeActorDni}`
                  : isLocalMode
                    ? 'Turno rápido (local)'
                    : 'Colaborador'}
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 min-h-[42px] px-3.5 rounded-2xl text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#FDEEF2] text-[#C8436B]'
                    : 'text-[#70452E]/85 hover:bg-[#FFF5E9] hover:text-[#3B261C]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="truncate whitespace-nowrap">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="text-xs font-mono tabular-nums font-bold text-[#D95980]">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#70452E]/10 space-y-2">
          <button
            type="button"
            onClick={onOpenWorkerSwitcher}
            className="w-full px-3 py-2.5 rounded-2xl bg-[#FFF5E9] hover:bg-[#FDEEF2] transition-colors flex items-center gap-2.5 text-left cursor-pointer"
          >
            <span
              className="w-9 h-9 rounded-full text-white font-extrabold text-sm flex items-center justify-center shrink-0"
              style={{ backgroundColor: activeActorColor }}
            >
              {actorInitial}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-[#3B261C] truncate">
                {activeActorName}
              </p>
              <p className="text-[11px] font-semibold text-[#C8436B] truncate">
                Cambiar persona
              </p>
            </div>
            <RefreshCw className="w-3.5 h-3.5 text-[#70452E]/60 shrink-0" />
          </button>

          {!isLocalMode && profile?.email && (
            <p className="px-2 text-[10px] text-[#70452E]/60 truncate">{profile.email}</p>
          )}

          <button
            type="button"
            onClick={onShowGuide}
            className="w-full flex items-center justify-center gap-2 min-h-[38px] px-3 rounded-2xl text-xs font-semibold text-[#70452E] hover:bg-[#FDEEF2] hover:text-[#C8436B] transition-colors cursor-pointer"
          >
            <ConitoAvatar sizeClass="w-5 h-5" alt="Conito" />
            <span>Guía de Conito</span>
          </button>

          <button
            onClick={() => void signOutUser()}
            className="w-full flex items-center justify-center gap-2 min-h-[40px] px-3 rounded-2xl text-xs font-semibold text-[#70452E] hover:bg-[#FEF2F2] hover:text-[#991B1B] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{isLocalMode ? 'Salir del turno' : 'Cerrar sesión'}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <OfflineBanner />

        {/* Compact Top Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#70452E]/10 px-4 lg:px-7 h-14 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={OFFICIAL_LOGO_URL}
              alt="CONGELATTO"
              className="w-8 h-8 object-contain rounded-lg lg:hidden shrink-0"
            />
            <h1 className="text-base lg:text-lg font-bold text-[#3B261C] truncate whitespace-nowrap">
              {activeTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenWorkerSwitcher}
              className="min-h-[38px] pl-1.5 pr-3 rounded-full bg-[#FFF5E9] hover:bg-[#FDEEF2] border border-[#70452E]/15 inline-flex items-center gap-2 text-xs font-bold text-[#3B261C] transition-colors cursor-pointer"
              title="Cambiar persona en turno"
            >
              <span
                className="w-6 h-6 rounded-full text-white text-[11px] font-extrabold flex items-center justify-center shrink-0"
                style={{ backgroundColor: activeActorColor }}
              >
                {actorInitial}
              </span>
              <span className="max-w-[96px] sm:max-w-[140px] truncate">{activeActorName}</span>
              <span className="hidden sm:inline text-[#C8436B]">· Cambiar</span>
            </button>

            <span className="hidden md:inline text-xs font-mono tabular-nums text-[#70452E]/70 whitespace-nowrap">
              Lima {limaClock}
            </span>
            <PWAInstallButton compact />
          </div>
        </header>

        {/* Friendly Local Mode Banner */}
        {isLocalMode && (
          <div className="bg-[#EAF7F5] border-b border-[#55B8AE]/30 px-4 lg:px-7 py-2 flex flex-wrap items-center justify-between gap-2 text-xs no-print">
            <span className="text-[#1F5650] font-medium">
              {workerAuthNotice || (
                <>
                  Guardando en este dispositivo (<strong>modo rápido</strong>). Conecta Google cuando quieras sincronizar varios celulares.
                </>
              )}
            </span>
            <button
              type="button"
              disabled={connectingCloud}
              onClick={() => void handleConnectGoogle()}
              className="min-h-[32px] px-3 rounded-xl bg-white border border-[#55B8AE]/45 text-[#1F5650] font-bold inline-flex items-center gap-1.5 hover:bg-[#55B8AE] hover:text-white transition-colors cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5" />
              {connectingCloud ? 'Conectando...' : 'Conectar Google'}
            </button>
          </div>
        )}

        {/* Scrollable Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-7 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#70452E]/10 grid grid-cols-5 h-[60px] pb-safe no-print">
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleSelect(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer relative ${
                active ? 'text-[#D95980]' : 'text-[#70452E]/70'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-semibold truncate max-w-full px-1">
                {tab.label}
              </span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="absolute top-1.5 right-3 text-[10px] font-bold text-[#D95980] font-mono tabular-nums">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
        <button
          onClick={() => setDrawerOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer ${
            drawerOpen ? 'text-[#D95980]' : 'text-[#70452E]/70'
          }`}
        >
          <Menu className="w-5 h-5" />
          <span className="text-[10px] font-semibold">Más</span>
        </button>
      </nav>

      {/* Mobile Drawer Sheet */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end no-print"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl max-h-[82vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[#70452E]/20 rounded-full mx-auto mt-3 mb-1" />
            <div className="flex items-center justify-between px-5 py-3 border-b border-[#70452E]/10">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenWorkerSwitcher();
                }}
                className="flex items-center gap-2.5 text-left cursor-pointer"
              >
                <span
                  className="w-9 h-9 rounded-full text-white font-extrabold text-sm flex items-center justify-center shrink-0"
                  style={{ backgroundColor: activeActorColor }}
                >
                  {actorInitial}
                </span>
                <div>
                  <div className="text-sm font-bold text-[#3B261C]">{activeActorName}</div>
                  <div className="text-[11px] font-semibold text-[#C8436B]">
                    Toca para cambiar de persona
                  </div>
                </div>
              </button>
              <button
                onClick={() => setDrawerOpen(false)}
                aria-label="Cerrar menú"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#70452E] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-3 grid grid-cols-2 gap-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleSelect(item.id)}
                    className={`flex items-center gap-2.5 min-h-[48px] px-3.5 rounded-2xl text-left text-sm font-semibold border cursor-pointer ${
                      active
                        ? 'bg-[#FDEEF2] border-[#F27D9E]/40 text-[#C8436B]'
                        : 'bg-[#FFF9F2] border-[#70452E]/10 text-[#3B261C]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate flex-1">{item.label}</span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="text-xs font-mono tabular-nums font-bold text-[#D95980]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="p-4 border-t border-[#70452E]/10 pb-safe space-y-2">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onShowGuide();
                }}
                className="w-full min-h-[44px] rounded-2xl bg-[#FFF5E9] text-[#3B261C] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ConitoAvatar sizeClass="w-6 h-6" alt="Conito" />
                Guía y consejos de Conito
              </button>
              <button
                onClick={() => void signOutUser()}
                className="w-full min-h-[48px] rounded-2xl bg-[#FEF2F2] text-[#991B1B] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                {isLocalMode ? 'Salir del turno' : 'Cerrar sesión'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
