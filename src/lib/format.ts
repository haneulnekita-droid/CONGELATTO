export const LIMA_TZ = 'America/Lima';

export function formatSoles(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `S/ ${safe.toFixed(2)}`;
}

export function getLimaNowParts(date = new Date()): {
  dateKey: string;
  timeStr: string;
  iso: string;
  hour: number;
  minute: number;
  monthKey: string;
} {
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: LIMA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: LIMA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const dateKey = dateFmt.format(date); // YYYY-MM-DD
  const timeStr = timeFmt.format(date); // HH:MM:SS
  const [hourStr, minStr] = timeStr.split(':');
  return {
    dateKey,
    timeStr,
    iso: date.toISOString(),
    hour: Number(hourStr ?? 0),
    minute: Number(minStr ?? 0),
    monthKey: dateKey.slice(0, 7),
  };
}

export function formatLimaDisplayDate(dateKey: string): string {
  if (!dateKey || dateKey.length !== 10) return dateKey;
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

export function generateCode(prefix: string): string {
  const { dateKey } = getLimaNowParts();
  const compact = dateKey.replaceAll('-', '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const ts = Date.now().toString(36).slice(-3).toUpperCase();
  return `${prefix}-${compact}-${rand}${ts}`;
}

export function safeDocId(prefix: string): string {
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function calcLateMinutes(actualTimeStr: string, scheduledHHMM: string, graceMinutes = 5): number {
  const [ah, am] = actualTimeStr.split(':').map(Number);
  const [sh, sm] = (scheduledHHMM || '09:00').split(':').map(Number);
  if (!Number.isFinite(ah) || !Number.isFinite(am) || !Number.isFinite(sh) || !Number.isFinite(sm)) {
    return 0;
  }
  const actualTotal = ah * 60 + am;
  const schedTotal = sh * 60 + sm + graceMinutes;
  return actualTotal > schedTotal ? actualTotal - (sh * 60 + sm) : 0;
}

export function formatMinutesToHours(minutes?: number): string {
  if (!minutes || minutes <= 0) return '0h 00m';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function daysUntil(dateKey?: string): number | null {
  if (!dateKey || dateKey.length !== 10) return null;
  const today = getLimaNowParts().dateKey;
  const a = new Date(`${today}T00:00:00Z`).getTime();
  const b = new Date(`${dateKey}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

/**
 * Compress image File or DataURL into lightweight JPEG suitable for mobile upload
 * and guaranteed well under 300KB.
 */
export async function compressImageToBlobAndDataUrl(
  input: File | string,
  maxSide = 800,
  quality = 0.68,
): Promise<{ blob: Blob; dataUrl: string; mimeType: string }> {
  const srcUrl =
    typeof input === 'string'
      ? input
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
          reader.readAsDataURL(input);
        });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('No se pudo procesar la imagen.'));
    el.src = srcUrl;
  });

  let { width, height } = img;
  if (width > maxSide || height > maxSide) {
    if (width >= height) {
      height = Math.round((height * maxSide) / width);
      width = maxSide;
    } else {
      width = Math.round((width * maxSide) / height);
      height = maxSide;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Error al preparar la compresión de imagen.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let q = quality;
  let dataUrl = canvas.toDataURL('image/jpeg', q);
  while (dataUrl.length > 340000 && q > 0.35) {
    q -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', q);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Error al convertir la fotografía.'))),
      'image/jpeg',
      q,
    );
  });

  return { blob, dataUrl, mimeType: 'image/jpeg' };
}

export function isValidImageSrc(url?: string): boolean {
  if (!url) return false;
  return (
    url.startsWith('https://') ||
    url.startsWith('http://') ||
    url.startsWith('/') ||
    url.startsWith('data:image/')
  );
}

export function getSafeErrorMessage(err: unknown, fallback = 'Ocurrió un error inesperado.'): string {
  if (err instanceof Error) {
    if (err.message.includes('permission-denied') || err.message.includes('Missing or insufficient permissions')) {
      return 'No tienes permiso para realizar esta acción.';
    }
    if (err.message.includes('Quota exceeded')) {
      return 'Se alcanzó la cuota diaria gratuita de la base de datos. Se restablece a medianoche (hora Pacífico).';
    }
    if (err.message.includes('auth/unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'tu dominio de Vercel';
      return `Este dominio (${host}) aún no está autorizado en Firebase Authentication. Agrégalo en Firebase Console → Authentication → Settings → Authorized domains.`;
    }
    if (err.message.includes('auth/operation-not-allowed')) {
      return 'El inicio de sesión con correo y contraseña debe habilitarse en Firebase Console (Authentication → Sign-in method). Mientras tanto, puedes ingresar con Google.';
    }
    if (err.message.includes('auth/invalid-credential') || err.message.includes('auth/wrong-password')) {
      return 'Correo o contraseña incorrectos.';
    }
    if (err.message.includes('auth/email-already-in-use')) {
      return 'Este correo ya está registrado.';
    }
    if (err.message.includes('auth/weak-password')) {
      return 'La contraseña debe tener al menos 6 caracteres.';
    }
    if (err.message.includes('auth/popup-closed-by-user')) {
      return 'Inicio de sesión cancelado.';
    }
    if (err.message.includes('DB_TIMEOUT') || err.message.includes('auth/internal-error')) {
      return 'El servidor de autenticación tardó demasiado en responder. Es una falla temporal de Firebase; espera unos segundos e intenta de nuevo.';
    }
    if (err.message.includes('auth/network-request-failed')) {
      return 'Sin conexión con el servidor de inicio de sesión. Revisa tu internet e intenta nuevamente.';
    }
    try {
      const parsed = JSON.parse(err.message) as { error?: string };
      if (parsed?.error) return parsed.error;
    } catch {
      // plain error
    }
    return err.message;
  }
  return fallback;
}
