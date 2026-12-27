import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { onAuthStateChanged, type User, sendEmailVerification } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  logOut,
  OperationType,
  testConnection,
} from '../lib/firebase.ts';
import { getLimaNowParts } from '../lib/format.ts';
import {
  BOOTSTRAP_BOSS_EMAIL,
  WORKER_COLORS,
  type DailyWorker,
  type UserProfile,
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

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  isBoss: boolean;
  isCloudConnected: boolean;
  isLocalMode: boolean;
  quickModeActive: boolean;
  needsEmailVerification: boolean;
  dailyWorker: DailyWorker | null;
  recentWorkers: DailyWorker[];
  activeActorId: string;
  activeActorName: string;
  activeActorColor: string;
  activeActorFlavor: string;
  canRegisterExpenses: boolean;
  canRegisterEntries: boolean;
  canAdjustInventory: boolean;
  canOpenCloseCash: boolean;
  setDailyWorkerByName: (name: string, color?: string, flavorName?: string) => DailyWorker;
  enterQuickShift: (name: string, color?: string, flavorName?: string) => DailyWorker;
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
  const [authReady, setAuthReady] = useState(false);

  const [recentWorkers, setRecentWorkers] = useState<DailyWorker[]>(() =>
    readJson<DailyWorker[]>(RECENT_WORKERS_KEY, []),
  );
  const [dailyWorker, setDailyWorker] = useState<DailyWorker | null>(() => {
    const saved = readJson<DailyWorker | null>(DAILY_WORKER_KEY, null);
    if (!saved) return null;
    // Keep worker only if registered for today (Lima time)
    const today = getLimaNowParts().dateKey;
    return saved.dateKey === today ? saved : null;
  });
  const [quickModeActive, setQuickModeActive] = useState<boolean>(() => {
    const active = readJson<boolean>(QUICK_MODE_KEY, false);
    const saved = readJson<DailyWorker | null>(DAILY_WORKER_KEY, null);
    return active && !!saved && saved.dateKey === getLimaNowParts().dateKey;
  });

  const persistDailyWorker = useCallback((name: string, color?: string, flavorName?: string): DailyWorker => {
    const trimmed = name.trim().slice(0, 50);
    const slug = slugifyWorkerName(trimmed);
    const today = getLimaNowParts().dateKey;
    const nowIso = new Date().toISOString();
    const paletteItem =
      WORKER_COLORS.find((c) => c.hex === color) ??
      WORKER_COLORS[slug.length % WORKER_COLORS.length];
    const worker: DailyWorker = {
      id: `wk_${slug}`,
      name: trimmed,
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
  }, []);

  const setDailyWorkerByName = useCallback(
    (name: string, color?: string, flavorName?: string) => persistDailyWorker(name, color, flavorName),
    [persistDailyWorker],
  );

  const enterQuickShift = useCallback(
    (name: string, color?: string, flavorName?: string) => {
      const worker = persistDailyWorker(name, color, flavorName);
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

  const loadOrCreateProfile = useCallback(async (fbUser: User) => {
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
      }

      if (snap.exists()) {
        const data = snap.data() as Omit<UserProfile, 'id'>;
        setProfile({ id: snap.id, ...data });
      } else {
        const newProfile = {
          uid: fbUser.uid,
          email: (fbUser.email ?? '').slice(0, 160),
          displayName: (fbUser.displayName || fbUser.email?.split('@')[0] || 'Colaborador').slice(0, 100),
          role: isBootstrapBoss ? ('boss' as const) : ('collaborator' as const),
          active: true,
          canRegisterExpenses: true,
          canRegisterEntries: isBootstrapBoss,
          canAdjustInventory: isBootstrapBoss,
          canViewOwnSalesOnly: !isBootstrapBoss,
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
  }, []);

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (fbUser) {
        // When connecting with Google/Email, leave local quick mode automatically
        if (fbUser.emailVerified) {
          setQuickModeActive(false);
          try {
            window.localStorage.removeItem(QUICK_MODE_KEY);
          } catch {
            // ignore
          }
        }
        try {
          await loadOrCreateProfile(fbUser);
        } catch (err) {
          console.error('Error cargando perfil:', err);
        }
      } else {
        setProfile(null);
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
    setQuickModeActive(false);
    try {
      window.localStorage.removeItem(QUICK_MODE_KEY);
    } catch {
      // ignore
    }
  }, [user]);

  const needsEmailVerification = !!user && !user.emailVerified;
  const isCloudConnected = !!user && !needsEmailVerification;
  const isLocalMode = !isCloudConnected && quickModeActive && !!dailyWorker;

  const isBoss =
    isCloudConnected &&
    (user.email?.toLowerCase() === BOOTSTRAP_BOSS_EMAIL.toLowerCase() || profile?.role === 'boss');

  const activeActorId = useMemo(() => {
    if (isLocalMode && dailyWorker) return dailyWorker.id;
    return user?.uid || dailyWorker?.id || 'local';
  }, [isLocalMode, dailyWorker, user?.uid]);

  const activeActorName = useMemo(() => {
    if (dailyWorker?.name) return dailyWorker.name;
    if (profile?.displayName) return profile.displayName;
    return 'Colaborador';
  }, [dailyWorker?.name, profile?.displayName]);

  const activeActorColor = dailyWorker?.color || (isBoss ? '#F27D9E' : '#55B8AE');
  const activeActorFlavor = dailyWorker?.flavorName || (isBoss ? 'Fresa' : 'Menta');

  const value: AuthContextValue = {
    user,
    profile,
    authReady,
    isBoss,
    isCloudConnected,
    isLocalMode,
    quickModeActive,
    needsEmailVerification,
    dailyWorker,
    recentWorkers,
    activeActorId,
    activeActorName,
    activeActorColor,
    activeActorFlavor,
    // Allow collaborators & quick-shift users to register daily supply/operational expenses smoothly
    canRegisterExpenses: isLocalMode || isBoss || (!!profile?.active && profile?.canRegisterExpenses !== false),
    canRegisterEntries: isLocalMode || isBoss || (!!profile?.active && !!profile?.canRegisterEntries),
    canAdjustInventory: isLocalMode || isBoss || (!!profile?.active && !!profile?.canAdjustInventory),
    canOpenCloseCash: isLocalMode || isBoss || (!!profile?.active && profile?.canOpenCloseCash !== false),
    setDailyWorkerByName,
    enterQuickShift,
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
