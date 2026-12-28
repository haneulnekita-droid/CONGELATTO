import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { onAuthStateChanged, type User, sendEmailVerification } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  logOut,
  OperationType,
  signInAsAnonymousWorker,
  testConnection,
} from '../lib/firebase.ts';
import { getLimaNowParts } from '../lib/format.ts';
import { computeBossInviteId, normalizeInviteEmail } from '../lib/bossInvites.ts';
import {
  BOOTSTRAP_BOSS_EMAIL,
  WORKER_COLORS,
  type DailyWorker,
  type UserProfile,
  type WorkerSession,
} from '../types/index.ts';

const DAILY_WORKER_KEY = 'congelatto_daily_worker';
const RECENT_WORKERS_KEY = 'congelatto_recent_workers';
const QUICK_MODE_KEY = 'congelatto_quick_mode';

function slugifyWorkerName(name: string): string {
  const clean = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'turno';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function cleanDniInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 8);
}

function buildWorkerProfile(ws: WorkerSession): UserProfile {
  return {
    id: ws.uid,
    uid: ws.uid,
    email: '',
    displayName: ws.displayName,
    role: 'collaborator',
    active: ws.active,
    canRegisterExpenses: true,
    canRegisterEntries: false,
    canAdjustInventory: false,
    canViewOwnSalesOnly: true,
    canOpenCloseCash: true,
  };
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  workerSession: WorkerSession | null;
  authReady: boolean;
  isBoss: boolean;
  isWorkerSession: boolean;
  isCloudConnected: boolean;
  isLocalMode: boolean;
  quickModeActive: boolean;
  needsEmailVerification: boolean;
  dailyWorker: DailyWorker | null;
  recentWorkers: DailyWorker[];
  activeActorId: string;
  activeActorName: string;
  activeActorDni: string;
  activeActorColor: string;
  activeActorFlavor: string;
  workerAuthNotice: string | null;
  canRegisterExpenses: boolean;
  canRegisterEntries: boolean;
  canAdjustInventory: boolean;
  canOpenCloseCash: boolean;
  setDailyWorkerByName: (name: string, color?: string, flavorName?: string, dni?: string) => DailyWorker;
  enterQuickShift: (name: string, color?: string, flavorName?: string, dni?: string) => DailyWorker;
  enterWithNameAndDni: (
    name: string,
    dni: string,
    color?: string,
    flavorName?: string,
  ) => Promise<{ mode: 'cloud' | 'local'; reason?: string }>;
  exitQuickShift: () => void;
  clearDailyWorker: () => void;
  refreshProfile: () => Promise<void>;
  resendVerification: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [workerSession, setWorkerSession] = useState<WorkerSession | null>(null);
  const [workerAuthNotice, setWorkerAuthNotice] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const creatingWorkerRef = useRef(false);

  const [recentWorkers, setRecentWorkers] = useState<DailyWorker[]>(() =>
    readJson<DailyWorker[]>(RECENT_WORKERS_KEY, []),
  );
  const [dailyWorker, setDailyWorker] = useState<DailyWorker | null>(() => {
    const saved = readJson<DailyWorker | null>(DAILY_WORKER_KEY, null);
    if (!saved) return null;
    const today = getLimaNowParts().dateKey;
    return saved.dateKey === today ? saved : null;
  });
  const [quickModeActive, setQuickModeActive] = useState<boolean>(() => {
    const active = readJson<boolean>(QUICK_MODE_KEY, false);
    const saved = readJson<DailyWorker | null>(DAILY_WORKER_KEY, null);
    return active && !!saved && saved.dateKey === getLimaNowParts().dateKey;
  });

  const persistDailyWorker = useCallback(
    (name: string, color?: string, flavorName?: string, dni?: string): DailyWorker => {
      const trimmed = name.trim().slice(0, 50);
      const cleanedDni = dni ? cleanDniInput(dni) : '';
      const slug = slugifyWorkerName(trimmed);
      const today = getLimaNowParts().dateKey;
      const nowIso = new Date().toISOString();
      const paletteItem =
        WORKER_COLORS.find((c) => c.hex === color) ??
        WORKER_COLORS[slug.length % WORKER_COLORS.length];
      const worker: DailyWorker = {
        id: cleanedDni ? `wk_${cleanedDni}` : `wk_${slug}`,
        name: trimmed,
        ...(cleanedDni ? { dni: cleanedDni } : {}),
        color: color || paletteItem.hex,
        flavorName: flavorName || paletteItem.flavorName,
        dateKey: today,
        lastUsedAt: nowIso,
      };

      setDailyWorker(worker);
      try {
        window.localStorage.setItem(DAILY_WORKER_KEY, JSON.stringify(worker));
      } catch {
        // ignore storage errors
      }

      setRecentWorkers((prev) => {
        const next = [worker, ...prev.filter((w) => w.id !== worker.id)].slice(0, 12);
        try {
          window.localStorage.setItem(RECENT_WORKERS_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });

      return worker;
    },
    [],
  );

  const setDailyWorkerByName = useCallback(
    (name: string, color?: string, flavorName?: string, dni?: string) => {
      const w = persistDailyWorker(name, color, flavorName, dni);
      // Sync live worker_session document if currently signed in as anonymous worker
      const current = auth.currentUser;
      if (current?.isAnonymous && workerSession) {
        const finalDni = cleanDniInput(dni || workerSession.dni || '');
        if (/^\d{8}$/.test(finalDni)) {
          const today = getLimaNowParts().dateKey;
          const wsRef = doc(db, 'worker_sessions', current.uid);
          void updateDoc(wsRef, {
            displayName: w.name.slice(0, 100),
            dni: finalDni,
            color: w.color.slice(0, 16),
            flavorName: w.flavorName.slice(0, 40),
            dateKey: today,
            lastSeenAt: serverTimestamp(),
          })
            .then(() => {
              const updated: WorkerSession = {
                ...workerSession,
                displayName: w.name.slice(0, 100),
                dni: finalDni,
                color: w.color.slice(0, 16),
                flavorName: w.flavorName.slice(0, 40),
                dateKey: today,
              };
              setWorkerSession(updated);
              setProfile(buildWorkerProfile(updated));
            })
            .catch((err) => {
              console.warn('No se pudo actualizar sesión de colaborador en nube:', err);
            });
        }
      }
      return w;
    },
    [persistDailyWorker, workerSession],
  );

  const enterQuickShift = useCallback(
    (name: string, color?: string, flavorName?: string, dni?: string) => {
      const worker = persistDailyWorker(name, color, flavorName, dni);
      setQuickModeActive(true);
      try {
        window.localStorage.setItem(QUICK_MODE_KEY, JSON.stringify(true));
      } catch {
        // ignore
      }
      return worker;
    },
    [persistDailyWorker],
  );

  const enterWithNameAndDni = useCallback(
    async (
      name: string,
      dni: string,
      color?: string,
      flavorName?: string,
    ): Promise<{ mode: 'cloud' | 'local'; reason?: string }> => {
      const cleanName = name.trim().slice(0, 100);
      const cleanDni = cleanDniInput(dni);
      if (cleanName.length < 2) {
        throw new Error('Escribe tu nombre completo (mínimo 2 letras).');
      }
      if (!/^\d{8}$/.test(cleanDni)) {
        throw new Error('Ingresa un DNI válido de 8 dígitos numéricos.');
      }

      const worker = persistDailyWorker(cleanName, color, flavorName, cleanDni);
      const today = getLimaNowParts().dateKey;
      setWorkerAuthNotice(null);

      creatingWorkerRef.current = true;
      try {
        const fbUser =
          auth.currentUser && auth.currentUser.isAnonymous
            ? auth.currentUser
            : (await signInAsAnonymousWorker()).user;

        const wsRef = doc(db, 'worker_sessions', fbUser.uid);
        const existingSnap = await getDoc(wsRef);
        const sessionPayload: WorkerSession = {
          id: fbUser.uid,
          uid: fbUser.uid,
          displayName: cleanName,
          dni: cleanDni,
          color: worker.color.slice(0, 16),
          flavorName: worker.flavorName.slice(0, 40),
          active: existingSnap.exists() ? existingSnap.data().active !== false : true,
          dateKey: today,
        };

        if (existingSnap.exists()) {
          await updateDoc(wsRef, {
            displayName: sessionPayload.displayName,
            dni: sessionPayload.dni,
            color: sessionPayload.color,
            flavorName: sessionPayload.flavorName,
            dateKey: today,
            lastSeenAt: serverTimestamp(),
          });
        } else {
          await setDoc(wsRef, {
            uid: sessionPayload.uid,
            displayName: sessionPayload.displayName,
            dni: sessionPayload.dni,
            color: sessionPayload.color,
            flavorName: sessionPayload.flavorName,
            active: true,
            dateKey: today,
            createdAt: serverTimestamp(),
            lastSeenAt: serverTimestamp(),
          });
        }

        setQuickModeActive(false);
        try {
          window.localStorage.removeItem(QUICK_MODE_KEY);
        } catch {
          // ignore
        }
        setUser(fbUser);
        setWorkerSession(sessionPayload);
        setProfile(buildWorkerProfile(sessionPayload));
        return { mode: 'cloud' };
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        const msg = err instanceof Error ? err.message : '';
        if (
          code === 'auth/operation-not-allowed' ||
          code === 'auth/admin-restricted-operation' ||
          msg.includes('operation-not-allowed') ||
          msg.includes('admin-restricted-operation')
        ) {
          setWorkerAuthNotice(
            'Guardando en este dispositivo con tu nombre y DNI. No necesitas hacer nada más.',
          );
          enterQuickShift(cleanName, worker.color, worker.flavorName, cleanDni);
          return { mode: 'local', reason: 'anonymous_disabled' };
        }

        console.warn('Error iniciando sesión anónima en nube:', err);
        setWorkerAuthNotice(
          'Sin conexión a la nube en este momento: tus registros se guardan en este dispositivo.',
        );
        enterQuickShift(cleanName, worker.color, worker.flavorName, cleanDni);
        return { mode: 'local', reason: 'network_or_config' };
      } finally {
        creatingWorkerRef.current = false;
      }
    },
    [persistDailyWorker, enterQuickShift],
  );

  const exitQuickShift = useCallback(() => {
    setQuickModeActive(false);
    try {
      window.localStorage.removeItem(QUICK_MODE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const clearDailyWorker = useCallback(() => {
    setDailyWorker(null);
    setQuickModeActive(false);
    try {
      window.localStorage.removeItem(DAILY_WORKER_KEY);
      window.localStorage.removeItem(QUICK_MODE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const loadWorkerSession = useCallback(async (fbUser: User) => {
    const wsRef = doc(db, 'worker_sessions', fbUser.uid);
    try {
      const snap = await getDoc(wsRef);
      if (!snap.exists()) {
        setWorkerSession(null);
        setProfile(null);
        return;
      }
      const data = snap.data() as Omit<WorkerSession, 'id'>;
      const ws: WorkerSession = { id: snap.id, ...data };
      if (!ws.active) {
        setWorkerSession(ws);
        setProfile(buildWorkerProfile(ws));
        return;
      }
      const today = getLimaNowParts().dateKey;
      // Keep dailyWorker in sync for UI badges
      setDailyWorker({
        id: `wk_${ws.dni}`,
        name: ws.displayName,
        dni: ws.dni,
        color: ws.color,
        flavorName: ws.flavorName,
        dateKey: today,
        lastUsedAt: new Date().toISOString(),
      });
      setWorkerSession(ws);
      setProfile(buildWorkerProfile(ws));
      if (ws.dateKey !== today) {
        void updateDoc(wsRef, { dateKey: today, lastSeenAt: serverTimestamp() }).catch(() => {
          // ignore non-fatal refresh error
        });
      }
    } catch (err) {
      console.warn('No se pudo cargar worker_session:', err);
      setWorkerSession(null);
      setProfile(null);
    }
  }, []);

  const loadOrCreateProfile = useCallback(
    async (fbUser: User) => {
      if (fbUser.isAnonymous) {
        await loadWorkerSession(fbUser);
        return;
      }

      setWorkerSession(null);
      const isBootstrapBoss =
        fbUser.emailVerified && fbUser.email?.toLowerCase() === BOOTSTRAP_BOSS_EMAIL.toLowerCase();

      if (!fbUser.emailVerified) {
        setProfile({
          id: fbUser.uid,
          uid: fbUser.uid,
          email: fbUser.email ?? '',
          displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Usuario',
          role: 'collaborator',
          active: false,
          canRegisterExpenses: false,
          canRegisterEntries: false,
          canAdjustInventory: false,
          canViewOwnSalesOnly: true,
          canOpenCloseCash: false,
        });
        return;
      }

      const userRef = doc(db, 'users', fbUser.uid);
      try {
        const snap = await getDoc(userRef);
        const normalizedEmail = normalizeInviteEmail(fbUser.email ?? '');
        let promotedByInvite = false;

        if (isBootstrapBoss) {
          const adminRef = doc(db, 'admins', fbUser.uid);
          const adminSnap = await getDoc(adminRef);
          if (!adminSnap.exists()) {
            await setDoc(adminRef, {
              uid: fbUser.uid,
              email: fbUser.email ?? BOOTSTRAP_BOSS_EMAIL,
              grantedAt: serverTimestamp(),
            });
          }
        } else if (normalizedEmail) {
          const adminRef = doc(db, 'admins', fbUser.uid);
          const adminSnap = await getDoc(adminRef);
          if (!adminSnap.exists()) {
            try {
              const inviteId = await computeBossInviteId(normalizedEmail);
              const inviteRef = doc(db, 'boss_invites', inviteId);
              const inviteSnap = await getDoc(inviteRef);
              if (
                inviteSnap.exists() &&
                inviteSnap.data().status === 'pendiente' &&
                normalizeInviteEmail(String(inviteSnap.data().email || '')) === normalizedEmail
              ) {
                await setDoc(adminRef, {
                  uid: fbUser.uid,
                  email: normalizedEmail,
                  inviteId,
                  grantedAt: serverTimestamp(),
                });
                await updateDoc(inviteRef, {
                  status: 'activado',
                  activatedByUid: fbUser.uid,
                  updatedAt: serverTimestamp(),
                });
                promotedByInvite = true;
              }
            } catch {
              // Non-invited user: ignore permission-denied when checking invite doc
            }
          } else {
            promotedByInvite = true;
          }
        }

        const shouldBeBoss = isBootstrapBoss || promotedByInvite;

        if (snap.exists()) {
          const data = snap.data() as Omit<UserProfile, 'id'>;
          if (shouldBeBoss && data.role !== 'boss') {
            const promotedFields = {
              role: 'boss' as const,
              active: true,
              canRegisterExpenses: true,
              canRegisterEntries: true,
              canAdjustInventory: true,
              canViewOwnSalesOnly: false,
              canOpenCloseCash: true,
              updatedAt: serverTimestamp(),
            };
            await updateDoc(userRef, promotedFields);
            setProfile({ id: snap.id, ...data, ...promotedFields });
          } else {
            setProfile({ id: snap.id, ...data });
          }
        } else {
          const newProfile = {
            uid: fbUser.uid,
            email: (fbUser.email ?? '').slice(0, 160),
            displayName: (fbUser.displayName || fbUser.email?.split('@')[0] || 'Colaborador').slice(0, 100),
            role: shouldBeBoss ? ('boss' as const) : ('collaborator' as const),
            active: true,
            canRegisterExpenses: shouldBeBoss,
            canRegisterEntries: shouldBeBoss,
            canAdjustInventory: shouldBeBoss,
            canViewOwnSalesOnly: !shouldBeBoss,
            canOpenCloseCash: true,
            shiftStart: '09:00',
            shiftEnd: '21:00',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, newProfile);
          setProfile({ id: fbUser.uid, ...newProfile });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
      }
    },
    [loadWorkerSession],
  );

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (fbUser) {
        if (fbUser.emailVerified) {
          setQuickModeActive(false);
          setWorkerAuthNotice(null);
          try {
            window.localStorage.removeItem(QUICK_MODE_KEY);
          } catch {
            // ignore
          }
        }
        if (fbUser.isAnonymous && creatingWorkerRef.current) {
          setAuthReady(true);
          return;
        }
        try {
          await loadOrCreateProfile(fbUser);
        } catch (err) {
          console.error('Error cargando perfil:', err);
        }
      } else {
        setProfile(null);
        setWorkerSession(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadOrCreateProfile]);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    const updated = auth.currentUser;
    setUser(updated);
    await loadOrCreateProfile(updated);
  }, [loadOrCreateProfile]);

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const signOutUser = useCallback(async () => {
    if (user) {
      await logOut();
    }
    setUser(null);
    setProfile(null);
    setWorkerSession(null);
    setWorkerAuthNotice(null);
    setQuickModeActive(false);
    try {
      window.localStorage.removeItem(QUICK_MODE_KEY);
    } catch {
      // ignore
    }
  }, [user]);

  const isWorkerSession = !!user && user.isAnonymous && !!workerSession;
  const needsEmailVerification = !!user && !user.isAnonymous && !user.emailVerified;
  const isCloudConnected =
    !!user && ((user.emailVerified && !user.isAnonymous) || (user.isAnonymous && !!workerSession));
  const isLocalMode = !isCloudConnected && quickModeActive && !!dailyWorker;

  // Strictly false for anonymous workers
  const isBoss =
    isCloudConnected &&
    !user.isAnonymous &&
    (user.email?.toLowerCase() === BOOTSTRAP_BOSS_EMAIL.toLowerCase() || profile?.role === 'boss');

  const activeActorId = useMemo(() => {
    if (isLocalMode && dailyWorker) return dailyWorker.id;
    if (user?.uid) return user.uid;
    return dailyWorker?.id || 'local';
  }, [isLocalMode, dailyWorker, user?.uid]);

  const activeActorName = useMemo(() => {
    if (workerSession?.displayName) return workerSession.displayName;
    if (dailyWorker?.name) return dailyWorker.name;
    if (profile?.displayName) return profile.displayName;
    return 'Colaborador';
  }, [workerSession?.displayName, dailyWorker?.name, profile?.displayName]);

  const activeActorDni = useMemo(() => {
    return workerSession?.dni || dailyWorker?.dni || '';
  }, [workerSession?.dni, dailyWorker?.dni]);

  const activeActorColor =
    workerSession?.color || dailyWorker?.color || (isBoss ? '#F27D9E' : '#55B8AE');
  const activeActorFlavor =
    workerSession?.flavorName || dailyWorker?.flavorName || (isBoss ? 'Fresa' : 'Menta');

  const value: AuthContextValue = {
    user,
    profile,
    workerSession,
    authReady,
    isBoss,
    isWorkerSession,
    isCloudConnected,
    isLocalMode,
    quickModeActive,
    needsEmailVerification,
    dailyWorker,
    recentWorkers,
    activeActorId,
    activeActorName,
    activeActorDni,
    activeActorColor,
    activeActorFlavor,
    workerAuthNotice,
    canRegisterExpenses:
      isLocalMode || isBoss || isWorkerSession || (!!profile?.active && profile?.canRegisterExpenses !== false),
    canRegisterEntries:
      isBoss || (!!profile?.active && !!profile?.canRegisterEntries),
    canAdjustInventory:
      isBoss || (!!profile?.active && !!profile?.canAdjustInventory),
    canOpenCloseCash:
      isLocalMode || isBoss || isWorkerSession || (!!profile?.active && profile?.canOpenCloseCash !== false),
    setDailyWorkerByName,
    enterQuickShift,
    enterWithNameAndDni,
    exitQuickShift,
    clearDailyWorker,
    refreshProfile,
    resendVerification,
    signOutUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider.');
  return ctx;
}
