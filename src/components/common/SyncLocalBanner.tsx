import React, { useEffect, useState } from 'react';
import { CheckCircle2, CloudUpload, Loader2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { subscribeLocalStore } from '../../lib/localStore.ts';
import {
  getLocalSyncSummary,
  syncLocalToCloud,
  type LocalSyncSummary,
  type SyncProgress,
} from '../../lib/syncLocalToCloud.ts';
import { useToast } from './Toast.tsx';

export const SyncLocalBanner: React.FC = () => {
  const { user, profile, isCloudConnected, isBoss } = useAuth();
  const { showToast } = useToast();

  const [summary, setSummary] = useState<LocalSyncSummary>(() => getLocalSyncSummary());
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [lastErrors, setLastErrors] = useState<string[]>([]);

  useEffect(() => {
    const refresh = () => setSummary(getLocalSyncSummary());
    refresh();
    return subscribeLocalStore(refresh);
  }, [isCloudConnected]);

  if (!isCloudConnected || !user || dismissed || summary.totalRecords === 0) {
    return null;
  }

  const canSyncCatalog = isBoss;
  const effectiveCount = canSyncCatalog
    ? summary.totalRecords
    : summary.transactionalTotal;

  if (effectiveCount === 0) return null;

  const handleSync = async () => {
    setSyncing(true);
    setLastErrors([]);
    setProgress({ label: 'Preparando subida...', done: 0, total: Math.max(1, effectiveCount) });
    try {
      const res = await syncLocalToCloud({
        userUid: user.uid,
        userEmail: profile?.email || user.email || undefined,
        isBoss,
        canEntries: isBoss || Boolean(profile?.canRegisterEntries),
        canExpenses: isBoss || Boolean(profile?.canRegisterExpenses),
        onProgress: setProgress,
      });

      setSummary(getLocalSyncSummary());
      if (res.errors.length > 0) {
        setLastErrors(res.errors);
        showToast(
          `Se subieron ${res.syncedCount} registro(s) y ${res.photosUploaded} foto(s). Quedaron ${res.errors.length} por revisar.`,
          'info',
        );
      } else {
        showToast(
          `¡Todo subido a la nube! ${res.syncedCount} registro(s) y ${res.photosUploaded} foto(s) listas para verificación del BOSS.`,
          'success',
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo completar la sincronización.', 'error');
    } finally {
      setSyncing(false);
      setProgress(null);
    }
  };

  const pct = progress ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <div className="mb-4 rounded-3xl bg-[#EAF7F5] border border-[#55B8AE]/45 p-4 sm:p-5 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-[#379187] text-white flex items-center justify-center shrink-0">
            {syncing ? <Loader2 className="w-5 h-5 animate-spin" /> : <CloudUpload className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-extrabold text-[#1F5650]">
              Hay {effectiveCount} registro(s) {summary.photos > 0 ? `y ${summary.photos} foto(s)` : ''} guardados en este dispositivo
            </h4>
            <p className="text-xs text-[#1F5650]/85 mt-0.5 leading-relaxed">
              Súbelos a la nube para que el BOSS verifique todas las ventas, cajas, gastos, asistencias y fotos desde cualquier dispositivo.
              Se conservará el nombre exacto de cada colaborador en turno.
            </p>
            {syncing && progress && (
              <div className="mt-2.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold text-[#1F5650]">
                  <span className="truncate pr-2">{progress.label}</span>
                  <span className="font-mono">{pct}%</span>
                </div>
                <div className="h-2 rounded-full bg-white/80 overflow-hidden">
                  <div
                    className="h-full bg-[#379187] transition-all duration-200"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )}
            {lastErrors.length > 0 && (
              <div className="mt-2 rounded-2xl bg-white/90 border border-[#DC2626]/20 p-2.5 text-[11px] text-[#991B1B] space-y-0.5">
                <div className="font-bold">Algunos registros no se pudieron subir:</div>
                {lastErrors.slice(0, 3).map((e, i) => (
                  <div key={i} className="truncate">• {e}</div>
                ))}
                {lastErrors.length > 3 && <div>• y {lastErrors.length - 3} más.</div>}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            className="min-h-[44px] px-4 rounded-2xl bg-[#379187] hover:bg-[#2B736B] text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {syncing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Subiendo...
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                Subir a la nube
              </>
            )}
          </button>
          {!syncing && (
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Ocultar aviso temporalmente"
              className="w-10 h-10 rounded-xl text-[#1F5650]/70 hover:bg-white/70 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
