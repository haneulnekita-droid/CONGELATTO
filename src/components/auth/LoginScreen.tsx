import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Cloud,
  Eye,
  EyeOff,
  LogIn,
  MailCheck,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { registerWithEmail, signInWithEmail, signInWithGoogle } from '../../lib/firebase.ts';
import { formatLimaDisplayDate, getLimaNowParts, getSafeErrorMessage } from '../../lib/format.ts';
import {
  OFFICIAL_LOGO_URL,
  WORKER_COLORS,
  type AppSection,
  type DailyWorker,
} from '../../types/index.ts';
import { cleanDniInput, useAuth } from '../../context/AuthContext.tsx';
import { PWAInstallButton } from '../common/EvidenceComponents.tsx';
import { ConitoAvatar, ConitoHeroMascot } from '../common/ConitoGuide.tsx';

interface Props {
  onQuickStart?: (initialSection: AppSection) => void;
}

export const LoginScreen: React.FC<Props> = ({ onQuickStart }) => {
  const {
    user,
    needsEmailVerification,
    recentWorkers,
    enterWithNameAndDni,
    refreshProfile,
    resendVerification,
    signOutUser,
  } = useAuth();

  // Primary panel toggle: name+DNI daily check-in vs cloud/admin account
  const [view, setView] = useState<'nombre' | 'nube'>('nombre');

  // Interactive 2-step daily name + DNI flow
  const [step, setStep] = useState<1 | 2>(1);
  const [nameInput, setNameInput] = useState('');
  const [dniInput, setDniInput] = useState('');
  const [selectedColor, setSelectedColor] = useState(WORKER_COLORS[0]);
  const [nameError, setNameError] = useState('');
  const [enteringWorker, setEnteringWorker] = useState(false);

  // Cloud / email auth
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const { greeting, displayDate } = useMemo(() => {
    const parts = getLimaNowParts();
    const g =
      parts.hour < 12 ? '¡Buenos días!' : parts.hour < 19 ? '¡Buenas tardes!' : '¡Buenas noches!';
    return { greeting: g, displayDate: formatLimaDisplayDate(parts.dateKey) };
  }, []);

  if (needsEmailVerification && user) {
    return (
      <div className="min-h-screen bg-[#FFF5E9] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border border-[#70452E]/10 p-8 text-center shadow-sm">
          <img
            src={OFFICIAL_LOGO_URL}
            alt="CONGELATTO"
            className="w-28 h-28 object-contain mx-auto mb-5"
          />
          <div className="w-12 h-12 rounded-2xl bg-[#EAF7F5] text-[#379187] flex items-center justify-center mx-auto mb-4">
            <MailCheck className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold text-[#3B261C] mb-2">Verifica tu correo</h1>
          <p className="text-sm text-[#70452E]/85 leading-relaxed mb-6">
            Enviamos un enlace de verificación a <strong>{user.email}</strong>. Por seguridad,
            confirma tu correo antes de acceder en modo nube.
          </p>
          {error && (
            <p className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#DC2626]/20 rounded-xl p-3 mb-4">
              {error}
            </p>
          )}
          {info && (
            <p className="text-xs font-medium text-[#235F59] bg-[#EAF7F5] border border-[#55B8AE]/30 rounded-xl p-3 mb-4">
              {info}
            </p>
          )}
          <div className="flex flex-col gap-2.5">
            <button
              onClick={async () => {
                setError('');
                setSubmitting(true);
                try {
                  await refreshProfile();
                } catch (e) {
                  setError(getSafeErrorMessage(e));
                } finally {
                  setSubmitting(false);
                }
              }}
              disabled={submitting}
              className="w-full min-h-[48px] rounded-2xl bg-[#F27D9E] text-white font-semibold hover:bg-[#D95980] transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Ya verifiqué mi correo
            </button>
            <button
              onClick={async () => {
                setError('');
                try {
                  await resendVerification();
                  setInfo('Enlace reenviado correctamente. Revisa tu bandeja o spam.');
                } catch (e) {
                  setError(getSafeErrorMessage(e));
                }
              }}
              className="w-full min-h-[44px] rounded-2xl border border-[#70452E]/20 text-[#70452E] font-semibold hover:bg-[#FFF5E9] transition-colors cursor-pointer"
            >
              Reenviar correo
            </button>
            <button
              onClick={() => void signOutUser()}
              className="w-full min-h-[40px] text-xs font-semibold text-[#70452E]/70 hover:text-[#3B261C] cursor-pointer"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleContinueStep1 = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = nameInput.trim();
    const cleanDni = cleanDniInput(dniInput);
    if (clean.length < 2) {
      setNameError('Escribe tu nombre para empezar (mínimo 2 letras).');
      return;
    }
    if (!/^\d{8}$/.test(cleanDni)) {
      setNameError('Ingresa tu DNI completo de 8 dígitos numéricos (sin espacios ni letras).');
      return;
    }
    setNameError('');
    setStep(2);
  };

  const handlePickRecent = (w: DailyWorker) => {
    setNameInput(w.name);
    const savedDni = w.dni ? cleanDniInput(w.dni) : '';
    setDniInput(savedDni);
    const matched = WORKER_COLORS.find((c) => c.hex === w.color) ?? WORKER_COLORS[0];
    setSelectedColor(matched);
    setNameError('');
    if (/^\d{8}$/.test(savedDni)) {
      setStep(2);
    } else {
      setNameError('Completa tu DNI de 8 dígitos para sincronizar en la nube con el BOSS.');
    }
  };

  const handleEnterApp = async (section: AppSection) => {
    const clean = nameInput.trim();
    const cleanDni = cleanDniInput(dniInput);
    if (clean.length < 2) {
      setStep(1);
      setNameError('Escribe tu nombre para continuar.');
      return;
    }
    if (!/^\d{8}$/.test(cleanDni)) {
      setStep(1);
      setNameError('Ingresa un DNI válido de 8 dígitos.');
      return;
    }
    setEnteringWorker(true);
    setNameError('');
    try {
      await enterWithNameAndDni(clean, cleanDni, selectedColor.hex, selectedColor.flavorName);
      onQuickStart?.(section);
    } catch (err) {
      setNameError(getSafeErrorMessage(err, 'No se pudo iniciar tu turno.'));
    } finally {
      setEnteringWorker(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(getSafeErrorMessage(e, 'No se pudo iniciar sesión con Google.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email.trim() || !password) {
      setError('Completa tu correo electrónico y contraseña.');
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else {
        if (!displayName.trim()) {
          setError('Ingresa tu nombre completo.');
          setSubmitting(false);
          return;
        }
        await registerWithEmail(email, password, displayName);
        setInfo('Cuenta creada. Revisa tu correo para verificar tu cuenta.');
      }
    } catch (err) {
      setError(getSafeErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const previewInitial = (nameInput.trim()[0] || 'C').toUpperCase();

  return (
    <div className="min-h-screen bg-cream-sprinkles flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white rounded-[2rem] border-2 border-[#70452E]/10 shadow-md overflow-hidden items-stretch">
        {/* Left Brand Panel */}
        <div className="lg:col-span-5 bg-[#FFF5E9] p-6 sm:p-8 flex flex-col items-center justify-center text-center border-b lg:border-b-0 lg:border-r border-[#70452E]/10">
          <img
            src={OFFICIAL_LOGO_URL}
            alt="CONGELATTO — Helados artesanales y más"
            className="w-28 h-28 sm:w-36 sm:h-36 object-contain mb-3 rounded-3xl"
          />
          <h1
            className="text-2xl font-extrabold tracking-tight text-[#70452E]"
            style={{ textWrap: 'balance' }}
          >
            {greeting}
          </h1>
          <p className="mt-1 text-xs sm:text-sm font-semibold text-[#70452E]/80">
            Hoy es {displayDate} · Hora Lima
          </p>

          {/* Cute Conito Hero Guide */}
          <div className="mt-5 w-full max-w-xs flex flex-col items-center">
            <ConitoHeroMascot sizeClass="w-28 h-28 sm:w-32 sm:h-32" />
            <div className="relative -mt-2 bg-white rounded-3xl border-2 border-[#F27D9E]/40 p-3.5 shadow-sm text-left">
              <div className="text-[11px] font-extrabold text-[#C8436B] mb-0.5">
                Conito te guía hoy:
              </div>
              <p className="text-xs text-[#3B261C] leading-snug">
                {view === 'nube'
                  ? '¡Hola, BOSS! Conecta Google para ver todas las ventas, cajas y fotos desde cualquier celular.'
                  : step === 1
                    ? nameInput.trim().length >= 2 && dniInput.length === 8
                      ? `¡Genial, ${nameInput.trim()}! Toca Continuar y todo se guardará en automático.`
                      : '¡Hola! Soy Conito. Solo pon tu nombre y DNI (sin correo) para que todo se suba en vivo.'
                    : `¡Listo, ${nameInput.trim()}! Primero marca tu entrada con foto. ¡Yo te recuerdo marcar tu salida!`}
              </p>
            </div>
          </div>

          <div className="mt-4">
            <PWAInstallButton compact />
          </div>
        </div>

        {/* Right Interactive Entry Panel */}
        <div className="lg:col-span-7 p-6 sm:p-9 flex flex-col justify-center">
          {/* Simple Switcher */}
          <div className="flex gap-1 p-1 bg-[#FFF5E9] rounded-2xl mb-6">
            <button
              type="button"
              onClick={() => {
                setView('nombre');
                setError('');
              }}
              className={`flex-1 min-h-[44px] rounded-xl text-sm font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-2 ${
                view === 'nombre'
                  ? 'bg-white text-[#C8436B] shadow-xs'
                  : 'text-[#70452E]/70 hover:text-[#3B261C]'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              Entrar con mi nombre
            </button>
            <button
              type="button"
              onClick={() => {
                setView('nube');
                setError('');
              }}
              className={`flex-1 min-h-[44px] rounded-xl text-sm font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-2 ${
                view === 'nube'
                  ? 'bg-white text-[#235F59] shadow-xs'
                  : 'text-[#70452E]/70 hover:text-[#3B261C]'
              }`}
            >
              <Cloud className="w-4 h-4" />
              Nube / BOSS
            </button>
          </div>

          {view === 'nombre' ? (
            step === 1 ? (
              <form onSubmit={handleContinueStep1} className="space-y-5">
                {/* Friendly 2-Step Indicator */}
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 rounded-full bg-[#F27D9E]" />
                  <div className="h-2 flex-1 rounded-full bg-[#FFF5E9] border border-[#70452E]/10" />
                  <span className="text-[11px] font-extrabold text-[#C8436B] whitespace-nowrap">
                    Paso 1 de 2
                  </span>
                </div>

                <div className="flex items-start gap-3">
                  <div className="lg:hidden rounded-2xl border-2 border-[#F27D9E]/45 bg-[#FFF5E9] p-1 shadow-xs shrink-0 animate-conito-float">
                    <ConitoAvatar sizeClass="w-14 h-14" className="rounded-xl" />
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-extrabold text-[#3B261C]">
                      ¡Registra tu turno rápido!
                    </h2>
                    <p className="text-sm text-[#70452E]/75 mt-0.5">
                      Sin correo ni contraseña. Solo tu <strong>nombre y DNI</strong> para que tus ventas suban automático en vivo.
                    </p>
                  </div>
                </div>

                {/* Live Avatar + Name & DNI Inputs */}
                <div className="space-y-3">
                  <div className="flex items-center gap-3.5">
                    <div
                      className="w-14 h-14 sm:w-16 sm:h-16 rounded-full text-white font-extrabold text-2xl flex items-center justify-center shrink-0 transition-all shadow-xs"
                      style={{ backgroundColor: selectedColor.hex }}
                      aria-hidden="true"
                    >
                      {previewInitial}
                    </div>
                    <div className="flex-1 min-w-0">
                      <label htmlFor="daily-worker-name" className="block text-xs font-bold text-[#70452E] mb-1">
                        Tu nombre *
                      </label>
                      <input
                        id="daily-worker-name"
                        type="text"
                        value={nameInput}
                        onChange={(e) => {
                          setNameInput(e.target.value);
                          setNameError('');
                        }}
                        placeholder="Ej. Valeria, Carlos, Rosa..."
                        maxLength={40}
                        autoFocus
                        className="w-full min-h-[50px] px-4 rounded-2xl border-2 border-[#70452E]/15 bg-[#FFF9F2] text-base font-bold text-[#3B261C] placeholder:font-normal placeholder:text-[#70452E]/45 focus:outline-none focus:ring-2 focus:ring-[#F27D9E]/35 focus:border-[#F27D9E]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="daily-worker-dni" className="block text-xs font-bold text-[#70452E] mb-1">
                      Número de DNI (8 dígitos) *
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="daily-worker-dni"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={8}
                        value={dniInput}
                        onChange={(e) => {
                          setDniInput(cleanDniInput(e.target.value));
                          setNameError('');
                        }}
                        placeholder="Ej. 71234567"
                        className="flex-1 min-h-[50px] px-4 rounded-2xl border-2 border-[#70452E]/15 bg-[#FFF9F2] text-lg font-extrabold font-mono tracking-widest text-[#3B261C] placeholder:font-normal placeholder:tracking-normal placeholder:text-[#70452E]/45 focus:outline-none focus:ring-2 focus:ring-[#55B8AE]/35 focus:border-[#55B8AE]"
                      />
                      <span
                        className={`text-xs font-mono font-bold px-3 min-h-[50px] rounded-2xl inline-flex items-center border ${
                          dniInput.length === 8
                            ? 'bg-[#EAF7F5] border-[#55B8AE]/40 text-[#1F5650]'
                            : 'bg-white border-[#70452E]/10 text-[#70452E]/60'
                        }`}
                      >
                        {dniInput.length}/8
                      </span>
                    </div>
                  </div>
                </div>

                {/* Flavor Color Picker */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#70452E]/75">
                    Elige tu sabor favorito: <span className="text-[#3B261C]">{selectedColor.flavorName}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {WORKER_COLORS.map((c) => {
                      const active = selectedColor.hex === c.hex;
                      return (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setSelectedColor(c)}
                          className={`min-h-[40px] px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer ${
                            active
                              ? 'border-[#3B261C] bg-[#FFF5E9] text-[#3B261C] scale-[1.03]'
                              : 'border-[#70452E]/15 bg-white text-[#70452E] hover:bg-[#FFF9F2]'
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-full shrink-0"
                            style={{ backgroundColor: c.hex }}
                          />
                          <span>{c.flavorName}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Recent Workers Quick Tap */}
                {recentWorkers.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-[#70452E]/10">
                    <div className="text-xs font-bold text-[#70452E]/70">
                      O toca un nombre reciente:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {recentWorkers.slice(0, 6).map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => handlePickRecent(w)}
                          className="min-h-[42px] pl-1.5 pr-3.5 rounded-full border border-[#70452E]/15 bg-white hover:border-[#F27D9E] hover:bg-[#FDEEF2]/50 inline-flex items-center gap-2 text-sm font-bold text-[#3B261C] transition-colors cursor-pointer"
                        >
                          <span
                            className="w-7 h-7 rounded-full text-white text-xs font-extrabold flex items-center justify-center shrink-0"
                            style={{ backgroundColor: w.color }}
                          >
                            {(w.name[0] || '?').toUpperCase()}
                          </span>
                          <span>{w.name}</span>
                          {w.dni && (
                            <span className="text-[10px] font-mono text-[#70452E]/65">
                              ···{w.dni.slice(-3)}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {nameError && (
                  <p className="text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#DC2626]/20 rounded-2xl p-3">
                    {nameError}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[54px] rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white font-extrabold text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Continuar</span>
                  <ArrowRight className="w-5 h-5" />
                </button>
              </form>
            ) : (
              /* Step 2: Friendly confirmation + where to start */
              <div className="space-y-4">
                {/* Friendly 2-Step Indicator */}
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#70452E]/75 hover:text-[#3B261C] cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Cambiar nombre
                  </button>
                  <div className="flex items-center gap-1.5 flex-1 max-w-[160px]">
                    <div className="h-2 flex-1 rounded-full bg-[#55B8AE]" />
                    <div className="h-2 flex-1 rounded-full bg-[#F27D9E]" />
                  </div>
                  <span className="text-[11px] font-extrabold text-[#1F5650] whitespace-nowrap">
                    Paso 2 de 2
                  </span>
                </div>

                <div className="rounded-3xl bg-[#FDEEF2] border-2 border-[#F27D9E]/40 p-4 sm:p-5 space-y-3.5 animate-conito-pop">
                  <div className="flex items-center gap-3.5">
                    <div className="rounded-2xl border-2 border-white bg-white p-0.5 shadow-xs shrink-0">
                      <ConitoAvatar sizeClass="w-16 h-16" className="rounded-xl" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-extrabold text-[#C8436B]">
                        ¡Conito te da la bienvenida!
                      </div>
                      <h2 className="text-xl sm:text-2xl font-extrabold text-[#3B261C] truncate">
                        ¡Hola, {nameInput.trim()}!
                      </h2>
                      <p className="text-xs text-[#70452E]/80 flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                          style={{ backgroundColor: selectedColor.hex }}
                        />
                        <span>Sabor {selectedColor.flavorName} · DNI {dniInput} · {displayDate}</span>
                      </p>
                    </div>
                  </div>

                  {/* Checklist reminding everything indicated */}
                  <div className="bg-white/95 rounded-2xl border border-[#F27D9E]/25 p-3.5 space-y-2">
                    <div className="text-xs font-extrabold text-[#3B261C]">
                      Antes de empezar, recuerda:
                    </div>
                    <ul className="space-y-1.5 text-xs text-[#3B261C]">
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#379187] shrink-0 mt-0.5" />
                        <span><strong>Marca tu entrada</strong> ahora con tu foto (y al terminar, no olvides tu <strong>salida</strong>).</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#379187] shrink-0 mt-0.5" />
                        <span>Todo lo que vendas, gastes o cierres en <strong>caja</strong> queda registrado <strong>en vivo con tu nombre y DNI</strong>.</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#379187] shrink-0 mt-0.5" />
                        <span>Si cometes un error al registrar, usa <strong>Solicitar eliminación</strong> para que el <strong>BOSS</strong> lo autorice.</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#379187] shrink-0 mt-0.5" />
                        <span>Toma foto a <strong>Yape, boletas y cierre de caja</strong> para que el <strong>BOSS</strong> lo verifique todo.</span>
                      </li>
                    </ul>
                  </div>
                </div>

                {nameError && (
                  <p className="text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] border border-[#DC2626]/20 rounded-2xl p-3">
                    {nameError}
                  </p>
                )}

                <button
                  type="button"
                  disabled={enteringWorker}
                  onClick={() => void handleEnterApp('asistencia')}
                  className="w-full min-h-[56px] rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white font-extrabold text-base inline-flex items-center justify-center gap-2 transition-colors shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  <span>{enteringWorker ? 'Conectando a la nube...' : 'Registrar mi entrada ahora'}</span>
                  {!enteringWorker && <ArrowRight className="w-5 h-5" />}
                </button>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#70452E]/70 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    O ir directo (Conito te recordará tu entrada ahí):
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={enteringWorker}
                      onClick={() => void handleEnterApp('ventas')}
                      className="min-h-[64px] p-2.5 rounded-2xl bg-[#FDEEF2] border border-[#F27D9E]/35 text-[#C8436B] hover:bg-[#F27D9E] hover:text-white transition-colors flex flex-col items-center justify-center gap-1 disabled:opacity-60 cursor-pointer"
                    >
                      <ShoppingBag className="w-5 h-5" />
                      <span className="text-xs font-extrabold">Vender</span>
                    </button>
                    <button
                      type="button"
                      disabled={enteringWorker}
                      onClick={() => void handleEnterApp('gastos')}
                      className="min-h-[64px] p-2.5 rounded-2xl bg-[#FFF5E9] border border-[#70452E]/20 text-[#70452E] hover:bg-[#70452E] hover:text-white transition-colors flex flex-col items-center justify-center gap-1 disabled:opacity-60 cursor-pointer"
                    >
                      <Receipt className="w-5 h-5" />
                      <span className="text-xs font-extrabold">Gastos</span>
                    </button>
                    <button
                      type="button"
                      disabled={enteringWorker}
                      onClick={() => void handleEnterApp('inicio')}
                      className="min-h-[64px] p-2.5 rounded-2xl bg-white border border-[#70452E]/15 text-[#3B261C] hover:bg-[#70452E] hover:text-white transition-colors flex flex-col items-center justify-center gap-1 disabled:opacity-60 cursor-pointer"
                    >
                      <ArrowRight className="w-5 h-5" />
                      <span className="text-xs font-extrabold">Inicio</span>
                    </button>
                  </div>
                </div>
              </div>
            )
          ) : (
            /* Cloud / BOSS Panel */
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-[#3B261C]">
                  Acceso Nube y Administrador (BOSS)
                </h2>
                <p className="text-sm text-[#70452E]/75 mt-1">
                  Conecta tu cuenta para sincronizar ventas, inventario y fotos entre varios
                  celulares en tiempo real.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleGoogle()}
                disabled={submitting}
                className="w-full min-h-[52px] px-4 rounded-2xl border border-[#70452E]/20 bg-white hover:bg-[#FFF9F2] text-[#3B261C] font-bold text-sm inline-flex items-center justify-center gap-3 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                Continuar con Google
              </button>

              {!showEmailForm ? (
                <button
                  type="button"
                  onClick={() => setShowEmailForm(true)}
                  className="w-full min-h-[42px] text-xs font-bold text-[#70452E]/75 hover:text-[#3B261C] cursor-pointer"
                >
                  O usar correo electrónico y contraseña
                </button>
              ) : (
                <div className="space-y-3 pt-2 border-t border-[#70452E]/10">
                  <div className="flex gap-1 p-1 bg-[#FFF5E9] rounded-2xl">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError('');
                      }}
                      className={`flex-1 min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                        mode === 'login' ? 'bg-white text-[#3B261C] shadow-xs' : 'text-[#70452E]/70'
                      }`}
                    >
                      Iniciar sesión
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setError('');
                      }}
                      className={`flex-1 min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                        mode === 'register' ? 'bg-white text-[#3B261C] shadow-xs' : 'text-[#70452E]/70'
                      }`}
                    >
                      Registrarme
                    </button>
                  </div>

                  <form onSubmit={(e) => void handleSubmitEmail(e)} className="space-y-3">
                    {mode === 'register' && (
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Nombre completo"
                        className="w-full min-h-[44px] px-4 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm"
                      />
                    )}
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="correo@ejemplo.com"
                      autoComplete="email"
                      className="w-full min-h-[44px] px-4 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm"
                    />
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Contraseña (mín. 6 caracteres)"
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        className="w-full min-h-[44px] pl-4 pr-12 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label="Mostrar u ocultar contraseña"
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#70452E]/60 cursor-pointer"
                      >
                        {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[46px] rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                      {submitting
                        ? 'Ingresando...'
                        : mode === 'login'
                          ? 'Entrar en la nube'
                          : 'Crear cuenta'}
                    </button>
                  </form>
                </div>
              )}

              {error && (
                <p className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#DC2626]/20 rounded-xl p-3 leading-relaxed">
                  {error}
                </p>
              )}
              {info && (
                <p className="text-xs font-medium text-[#235F59] bg-[#EAF7F5] border border-[#55B8AE]/30 rounded-xl p-3 leading-relaxed">
                  {info}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
