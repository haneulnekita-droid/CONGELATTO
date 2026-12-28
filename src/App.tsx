import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { DataProvider } from './context/DataContext.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { ToastProvider, useToast } from './components/common/Toast.tsx';
import { LoginScreen } from './components/auth/LoginScreen.tsx';
import { WorkerSwitcherModal } from './components/auth/WorkerSwitcherModal.tsx';
import { AppShell } from './components/layout/AppShell.tsx';
import { DashboardView } from './components/dashboard/DashboardView.tsx';
import { SalesView } from './components/sales/SalesView.tsx';
import { InventoryView } from './components/inventory/InventoryView.tsx';
import { CleaningView } from './components/cleaning/CleaningView.tsx';
import { StockEntriesView } from './components/inventory/StockEntriesView.tsx';
import { AlertsView } from './components/alerts/AlertsView.tsx';
import { ExpensesView } from './components/expenses/ExpensesView.tsx';
import { CashRegisterView } from './components/cash/CashRegisterView.tsx';
import { AttendanceView } from './components/attendance/AttendanceView.tsx';
import { AttendanceReminderBanner } from './components/attendance/AttendanceReminderBanner.tsx';
import { CollaboratorsView } from './components/team/CollaboratorsView.tsx';
import { ReportsView } from './components/reports/ReportsView.tsx';
import { DeletionRequestsView } from './components/requests/DeletionRequestsView.tsx';
import { AuditHistoryView } from './components/history/AuditHistoryView.tsx';
import { SettingsView } from './components/settings/SettingsView.tsx';
import { ConitoGuide } from './components/common/ConitoGuide.tsx';
import { SyncLocalBanner } from './components/common/SyncLocalBanner.tsx';
import { OFFICIAL_LOGO_URL, type AppSection } from './types/index.ts';

const CONITO_HIDDEN_KEY = 'congelatto_conito_hidden';

const AppContent: React.FC = () => {
  const {
    profile,
    authReady,
    isCloudConnected,
    isLocalMode,
    needsEmailVerification,
    signOutUser,
  } = useAuth();
  const { showToast } = useToast();
  const [section, setSection] = useState<AppSection>('inicio');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [guideHidden, setGuideHidden] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(CONITO_HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [guideOpenSignal, setGuideOpenSignal] = useState(0);
  const [entryPreselect, setEntryPreselect] = useState<{
    targetType: 'product' | 'supply';
    targetId: string;
  } | null>(null);

  const handleHideGuide = () => {
    setGuideHidden(true);
    try {
      window.localStorage.setItem(CONITO_HIDDEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  const handleShowGuide = () => {
    setGuideHidden(false);
    setGuideOpenSignal((n) => n + 1);
    try {
      window.localStorage.removeItem(CONITO_HIDDEN_KEY);
    } catch {
      // ignore
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FFF5E9] flex flex-col items-center justify-center p-6">
        <img
          src={OFFICIAL_LOGO_URL}
          alt="CONGELATTO"
          className="w-32 h-32 object-contain mb-4 rounded-3xl"
        />
        <p className="text-sm font-semibold text-[#70452E]">Cargando CONGELATTO...</p>
      </div>
    );
  }

  if ((!isCloudConnected && !isLocalMode) || needsEmailVerification) {
    return <LoginScreen onQuickStart={(initial) => setSection(initial)} />;
  }

  if (isCloudConnected && profile && !profile.active) {
    return (
      <div className="min-h-screen bg-[#FFF5E9] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-[#70452E]/10 p-8 text-center shadow-sm space-y-4">
          <img
            src={OFFICIAL_LOGO_URL}
            alt="CONGELATTO"
            className="w-24 h-24 object-contain mx-auto rounded-2xl"
          />
          <h2 className="text-xl font-bold text-[#3B261C]">Cuenta desactivada</h2>
          <p className="text-sm text-[#70452E]/80">
            Tu cuenta se encuentra desactivada temporalmente. Comunícate con el administrador (BOSS)
            de CONGELATTO para reactivar tu acceso.
          </p>
          <button
            onClick={() => void signOutUser()}
            className="min-h-[44px] px-6 rounded-2xl bg-[#F27D9E] text-white font-semibold hover:bg-[#D95980] cursor-pointer"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  return (
    <DataProvider>
      <AppShell
        activeSection={section}
        onNavigate={setSection}
        onOpenWorkerSwitcher={() => setSwitcherOpen(true)}
        onShowGuide={handleShowGuide}
      >
        <SyncLocalBanner />
        <AttendanceReminderBanner
          activeSection={section}
          onGoToAttendance={() => setSection('asistencia')}
        />
        {section === 'inicio' && <DashboardView onNavigate={setSection} />}
        {section === 'ventas' && (
          <SalesView onGoToSettings={() => setSection('configuracion')} />
        )}
        {section === 'inventario' && <InventoryView onOpenCleaning={() => setSection('limpieza')} />}
        {section === 'limpieza' && (
          <CleaningView
            onRegisterEntry={(targetType, targetId) => {
              setEntryPreselect({ targetType, targetId });
              setSection('ingresos');
            }}
          />
        )}
        {section === 'ingresos' && (
          <StockEntriesView
            preselect={entryPreselect}
            onClearPreselect={() => setEntryPreselect(null)}
          />
        )}
        {section === 'alertas' && (
          <AlertsView
            onRegisterEntry={(targetType, targetId) => {
              setEntryPreselect({ targetType, targetId });
              setSection('ingresos');
            }}
          />
        )}
        {section === 'gastos' && <ExpensesView />}
        {section === 'caja' && <CashRegisterView />}
        {section === 'asistencia' && <AttendanceView />}
        {section === 'colaboradores' && <CollaboratorsView />}
        {section === 'reportes' && <ReportsView />}
        {section === 'solicitudes' && <DeletionRequestsView />}
        {section === 'historial' && <AuditHistoryView />}
        {section === 'configuracion' && <SettingsView />}
      </AppShell>

      <ConitoGuide
        activeSection={section}
        hidden={guideHidden}
        onHide={handleHideGuide}
        onNavigate={setSection}
        forceOpenSignal={guideOpenSignal}
      />

      <WorkerSwitcherModal
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onSwitched={(name) => showToast(`Turno activo ahora: ${name}`, 'success')}
      />
    </DataProvider>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
