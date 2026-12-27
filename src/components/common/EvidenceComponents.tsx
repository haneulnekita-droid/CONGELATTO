import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Image as ImageIcon,
  RefreshCw,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { resolvePhotoUrl } from '../../lib/firebase.ts';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWAInstall.ts';

/**
 * In-app PWA install trigger with iOS Safari modal guide.
 */
export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 font-semibold rounded-2xl bg-[#55B8AE] text-white hover:bg-[#379187] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[44px] px-4 py-2.5 text-sm'
        }`}
      >
        <Download className="w-4 h-4" />
        <span>Instalar app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 font-semibold rounded-2xl border border-[#55B8AE]/50 text-[#379187] bg-[#EAF7F5] hover:bg-[#55B8AE] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[44px] px-4 py-2.5 text-sm'
          }`}
        >
          <Download className="w-4 h-4" />
          <span>Instalar en iPhone</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-3xl bg-white p-6 border border-[#70452E]/10 shadow-lg">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-lg font-bold text-[#3B261C]">Instalar CONGELATTO</h3>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar"
                  className="p-2 rounded-xl hover:bg-[#FFF5E9] text-[#70452E] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-[#70452E] leading-relaxed">
                1. Pulsa el botón <strong>Compartir</strong> en la barra de Safari.
                <br />
                2. Desliza hacia abajo y elige <strong>Agregar a inicio</strong>.
              </p>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-2xl bg-[#F27D9E] text-white font-semibold hover:bg-[#D95980] transition-colors cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

/**
 * Non-intrusive offline indicator banner.
 */
export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="bg-[#FFF4E5] border-b border-[#D97706]/25 px-4 py-2 text-center text-xs font-medium text-[#92400E] flex items-center justify-center gap-2 no-print">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Sin conexión a internet. Mostrando datos guardados en el dispositivo.</span>
    </div>
  );
};

/**
 * Reusable live camera capture + file upload modal (works on desktop webcams and mobile cameras).
 */
export const CameraCaptureModal: React.FC<{
  title: string;
  facingMode?: 'user' | 'environment';
  onCapture: (dataUrlOrFile: string | File) => void;
  onClose: () => void;
}> = ({ title, facingMode = 'environment', onCapture, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [camError, setCamError] = useState<string>('');
  const [activeFacing, setActiveFacing] = useState<'user' | 'environment'>(facingMode);
  const [ready, setReady] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setCamError('');

    const start = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCamError('Este dispositivo no permite abrir la cámara directamente. Usa "Subir imagen".');
        return;
      }
      try {
        stopStream();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: activeFacing, width: { ideal: 960 }, height: { ideal: 960 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setReady(true);
        }
      } catch {
        setCamError('No se pudo activar la cámara. Permite el acceso o selecciona una fotografía.');
      }
    };

    void start();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [activeFacing]);

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || !ready) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopStream();
    onCapture(dataUrl);
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white rounded-3xl overflow-hidden border border-[#70452E]/10 shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#70452E]/10">
          <h3 className="text-base font-bold text-[#3B261C]">{title}</h3>
          <button
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Cerrar cámara"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#70452E] hover:bg-[#FFF5E9] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4">
          <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-[#2B1B13] flex items-center justify-center">
            {camError ? (
              <div className="p-6 text-center text-white/85 text-sm leading-relaxed">
                <Camera className="w-10 h-10 mx-auto mb-3 opacity-60" />
                <p>{camError}</p>
              </div>
            ) : (
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-cover"
              />
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {!camError && (
              <button
                onClick={handleSnap}
                disabled={!ready}
                className="min-h-[48px] px-4 rounded-2xl bg-[#F27D9E] text-white font-semibold hover:bg-[#D95980] disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Camera className="w-5 h-5" />
                Tomar foto
              </button>
            )}
            <button
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[48px] px-4 rounded-2xl bg-[#EAF7F5] text-[#235F59] font-semibold hover:bg-[#55B8AE] hover:text-white inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Subir imagen
            </button>
          </div>

          {!camError && (
            <button
              onClick={() => setActiveFacing((prev) => (prev === 'user' ? 'environment' : 'user'))}
              className="mt-2.5 w-full min-h-[40px] text-xs font-semibold text-[#70452E]/80 hover:text-[#3B261C] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Cambiar cámara ({activeFacing === 'user' ? 'frontal' : 'trasera'})
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture={facingMode === 'user' ? 'user' : 'environment'}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                stopStream();
                onCapture(file);
              }
            }}
          />
        </div>
      </div>
    </div>
  );
};

/**
 * Displays a stored evidence photo (Firebase Storage URL or `/media/{id}` fallback) with click-to-enlarge modal.
 */
export const EvidencePhotoButton: React.FC<{
  url?: string;
  mediaId?: string;
  label?: string;
  thumb?: boolean;
}> = ({ url, mediaId, label = 'Ver comprobante', thumb = false }) => {
  const [open, setOpen] = useState(false);
  const [src, setSrc] = useState<string | null>(url || null);
  const [loading, setLoading] = useState(false);

  const hasRef = Boolean((url && url.length > 5) || (mediaId && mediaId.length > 2));
  useEffect(() => {
    if (thumb && hasRef && !src) {
      void resolvePhotoUrl(url, mediaId).then((res) => {
        if (res) setSrc(res);
      });
    }
  }, [thumb, hasRef, src, url, mediaId]);

  if (!hasRef) return <span className="text-xs text-[#70452E]/45">—</span>;

  const handleOpen = async () => {
    setOpen(true);
    if (!src) {
      setLoading(true);
      const resolved = await resolvePhotoUrl(url, mediaId);
      setSrc(resolved);
      setLoading(false);
    }
  };

  return (
    <>
      {thumb && src ? (
        <button
          onClick={() => void handleOpen()}
          className="w-11 h-11 rounded-xl overflow-hidden border border-[#70452E]/15 hover:opacity-85 transition cursor-pointer shrink-0"
          title={label}
        >
          <img src={src} alt={label} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
        </button>
      ) : (
        <button
          onClick={() => void handleOpen()}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#379187] hover:text-[#235F59] underline-offset-2 hover:underline cursor-pointer whitespace-nowrap"
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>{label}</span>
        </button>
      )}

      {open && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-white rounded-3xl overflow-hidden max-w-lg w-full shadow-2xl border border-[#70452E]/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#70452E]/10">
              <span className="text-sm font-bold text-[#3B261C]">{label}</span>
              <button
                onClick={() => setOpen(false)}
                aria-label="Cerrar imagen"
                className="p-2 rounded-xl hover:bg-[#FFF5E9] text-[#70452E] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-[#FFF9F2] flex items-center justify-center min-h-[260px]">
              {loading ? (
                <p className="text-sm text-[#70452E]/70">Cargando fotografía...</p>
              ) : src ? (
                <img
                  src={src}
                  alt={label}
                  className="max-h-[70vh] w-auto rounded-2xl object-contain"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <p className="text-sm text-[#70452E]/70">No se pudo cargar la fotografía.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
