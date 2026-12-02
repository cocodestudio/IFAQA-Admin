'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  onIdTokenChanged,
  User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { getFirebaseAuth, getFirestoreDb } from './firebase';
import { triggerNavigationProgress } from './nav-progress';
import { AdminSession } from './types';

async function syncServerAdminCookie(user: User): Promise<void> {
  const idToken = await user.getIdToken();
  const res = await fetch('/api/admin/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || 'Unable to establish verified server admin session.');
  }
}

export interface AdminPreferences {
  designation: string;
  clinicPhone: string;
  clinicLocation: string;
  defaultCourier: string;
  lowStockThreshold: number;
}

const DEFAULT_PREFS: AdminPreferences = {
  designation: 'Chief Hakeem & Administrator',
  clinicPhone: '+91 97298 40336',
  clinicLocation: 'Saharanpur, Uttar Pradesh',
  defaultCourier: 'Delhivery',
  lowStockThreshold: 10,
};

export function sanitizeLoginInput(identifier: string): string {
  if (!identifier || typeof identifier !== 'string') return '';
  const injectionPattern = /['";`]|--|\$where|\$gt|\$ne|\$or|\$regex/i;
  if (injectionPattern.test(identifier)) {
    throw new Error(
      'SECURITY_ALERT: Malicious input characters detected in authentication identifier.'
    );
  }
  return identifier.trim();
}

interface AuthContextType {
  session: AdminSession | null;
  preferences: AdminPreferences;
  loading: boolean;
  error: string | null;
  loginWithCredentials: (email: string, pass: string) => Promise<boolean>;
  updateAdminProfile: (
    updates: Partial<Pick<AdminSession, 'displayName' | 'phoneNumber'>> &
      Partial<AdminPreferences>
  ) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function verifyFirebaseAdmin(
  firebaseUser: User
): Promise<{ displayName: string }> {
  const tokenResult = await firebaseUser.getIdTokenResult();
  const hasAdminClaim = tokenResult.claims?.admin === true;

  let displayName = firebaseUser.displayName || 'Administrator';
  let hasAdminDoc = false;
  let isDeactivated = false;

  const db = getFirestoreDb();
  if (db) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
      if (adminSnap.exists()) {
        const data = adminSnap.data() as { isActive?: boolean; displayName?: string };
        if (data.isActive === false) {
          isDeactivated = true;
        } else {
          hasAdminDoc = true;
          if (data.displayName) displayName = data.displayName;
        }
      }
    } catch {
      // Firestore returns permission-denied when admins/{uid} does not exist yet
      hasAdminDoc = false;
    }
  }

  if (isDeactivated) {
    throw new Error(
      'FORBIDDEN: This admin account is marked inactive (isActive: false) in Firestore.'
    );
  }

  if (!hasAdminClaim && !hasAdminDoc) {
    throw new Error(
      `FIRESTORE_PERMISSION_MISSING: Signed in as ${firebaseUser.email || firebaseUser.uid}, lekin Firestore "admins" collection mein Document ID "${firebaseUser.uid}" nahi mila. Firebase Console -> Firestore Database -> "admins" collection mein exact Document ID "${firebaseUser.uid}" (isActive: true) create karein.`
    );
  }

  return { displayName };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [preferences, setPreferences] = useState<AdminPreferences>(DEFAULT_PREFS);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let active = true;
    let unsubscribeAuth: (() => void) | undefined;

    const clearLocalSession = () => {
      try {
        localStorage.removeItem('ifaqa_admin_session');
      } catch {}
      document.cookie =
        'ifaqa_admin_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    };

    const hydrateSession = async () => {
      try {
        const savedPrefs = localStorage.getItem('ifaqa_admin_preferences');
        if (savedPrefs && active) {
          setPreferences({ ...DEFAULT_PREFS, ...JSON.parse(savedPrefs) });
        }

        let storedParsed: AdminSession | null = null;
        const stored = localStorage.getItem('ifaqa_admin_session');
        if (stored) {
          const parsed: AdminSession = JSON.parse(stored);
          if (parsed.tokenExpiresAt && Date.now() > parsed.tokenExpiresAt) {
            clearLocalSession();
            if (active) setSession(null);
            if (pathname !== '/login') {
              triggerNavigationProgress('/login');
              router.push('/login?expired=true');
            }
            return;
          }
          if (parsed.role === 'admin' && parsed.uid) {
            storedParsed = parsed;
          } else {
            clearLocalSession();
          }
        }

        const fbAuth = getFirebaseAuth();
        if (fbAuth) {
          // Wait until Firebase Auth restores IndexedDB credentials before mounting protected pages
          await fbAuth.authStateReady();
          const currentUser = fbAuth.currentUser;

          if (!currentUser) {
            clearLocalSession();
            if (active) setSession(null);
            return;
          }

          try {
            const { displayName } = await verifyFirebaseAdmin(currentUser);
            await syncServerAdminCookie(currentUser);
            const verifiedSession: AdminSession = {
              uid: currentUser.uid,
              email: currentUser.email || storedParsed?.email || '',
              displayName:
                storedParsed?.uid === currentUser.uid && storedParsed.displayName
                  ? storedParsed.displayName
                  : displayName,
              role: 'admin',
              phoneNumber: storedParsed?.phoneNumber || currentUser.phoneNumber || '',
              tokenExpiresAt:
                storedParsed?.tokenExpiresAt || Date.now() + 24 * 60 * 60 * 1000,
            };
            localStorage.setItem('ifaqa_admin_session', JSON.stringify(verifiedSession));
            if (active) setSession(verifiedSession);
          } catch (verifyErr: unknown) {
            clearLocalSession();
            await firebaseSignOut(fbAuth).catch(() => {});
            void fetch('/api/admin/session', { method: 'DELETE' }).catch(() => {});
            if (active) {
              setSession(null);
              setError(
                verifyErr instanceof Error
                  ? verifyErr.message
                  : 'Admin permissions could not be verified.'
              );
            }
            return;
          }

          const unsubAuth = onAuthStateChanged(fbAuth, (user) => {
            if (!user && active) {
              clearLocalSession();
              void fetch('/api/admin/session', { method: 'DELETE' }).catch(() => {});
              setSession(null);
            }
          });
          const unsubToken = onIdTokenChanged(fbAuth, (user) => {
            if (user && active) {
              void syncServerAdminCookie(user).catch(() => {});
            }
          });
          unsubscribeAuth = () => {
            unsubAuth();
            unsubToken();
          };
        } else {
          clearLocalSession();
          if (active) setSession(null);
        }
      } catch {
        clearLocalSession();
        if (active) setSession(null);
      } finally {
        if (active) setLoading(false);
      }
    };

    void hydrateSession();

    return () => {
      active = false;
      if (unsubscribeAuth) unsubscribeAuth();
    };
    // Run once on mount to hydrate Firebase Auth state cleanly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveSession = (newSession: AdminSession) => {
    setSession(newSession);
    localStorage.setItem('ifaqa_admin_session', JSON.stringify(newSession));
  };

  const updateAdminProfile = (
    updates: Partial<Pick<AdminSession, 'displayName' | 'phoneNumber'>> &
      Partial<AdminPreferences>
  ) => {
    setSession((prev) => {
      if (!prev) return prev;
      const nextSession: AdminSession = {
        ...prev,
        ...(updates.displayName !== undefined ? { displayName: updates.displayName } : {}),
        ...(updates.phoneNumber !== undefined ? { phoneNumber: updates.phoneNumber } : {}),
      };
      try {
        localStorage.setItem('ifaqa_admin_session', JSON.stringify(nextSession));
      } catch { }
      return nextSession;
    });

    setPreferences((prev) => {
      const nextPrefs: AdminPreferences = {
        ...prev,
        ...(updates.designation !== undefined ? { designation: updates.designation } : {}),
        ...(updates.clinicPhone !== undefined ? { clinicPhone: updates.clinicPhone } : {}),
        ...(updates.clinicLocation !== undefined
          ? { clinicLocation: updates.clinicLocation }
          : {}),
        ...(updates.defaultCourier !== undefined ? { defaultCourier: updates.defaultCourier } : {}),
        ...(updates.lowStockThreshold !== undefined
          ? { lowStockThreshold: updates.lowStockThreshold }
          : {}),
      };
      try {
        localStorage.setItem('ifaqa_admin_preferences', JSON.stringify(nextPrefs));
      } catch { }
      return nextPrefs;
    });
  };

  const loginWithCredentials = async (email: string, pass: string): Promise<boolean> => {
    setError(null);
    try {
      const cleanEmail = sanitizeLoginInput(email).toLowerCase();
      if (!pass || pass.trim() === '') {
        throw new Error('Password is required.');
      }

      const fbAuth = getFirebaseAuth();
      if (!fbAuth) {
        throw new Error('Firebase Auth is not initialized on this browser.');
      }

      const cred = await signInWithEmailAndPassword(fbAuth, cleanEmail, pass);
      const resolvedUid = cred.user.uid;
      let resolvedName = cred.user.displayName || 'Administrator';
      try {
        const verified = await verifyFirebaseAdmin(cred.user);
        resolvedName = verified.displayName;
        await syncServerAdminCookie(cred.user);
      } catch (verifyErr: unknown) {
        await firebaseSignOut(fbAuth).catch(() => {});
        void fetch('/api/admin/session', { method: 'DELETE' }).catch(() => {});
        throw verifyErr;
      }

      const newSession: AdminSession = {
        uid: resolvedUid,
        email: cleanEmail,
        displayName: resolvedName,
        role: 'admin',
        phoneNumber: cred.user.phoneNumber || '',
        tokenExpiresAt: Date.now() + 24 * 60 * 60 * 1000,
      };

      saveSession(newSession);
      triggerNavigationProgress('/');
      router.push('/');
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      setError(msg);
      return false;
    }
  };

  const logout = () => {
    const fbAuth = getFirebaseAuth();
    if (fbAuth) {
      void firebaseSignOut(fbAuth).catch(() => {});
    }
    try {
      localStorage.removeItem('ifaqa_admin_session');
    } catch {}
    void fetch('/api/admin/session', { method: 'DELETE' }).catch(() => {});
    setSession(null);
    triggerNavigationProgress('/login');
    router.push('/login');
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        preferences,
        loading,
        error,
        loginWithCredentials,
        updateAdminProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAdminAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAdminAuth must be used within an AuthProvider');
  }
  return context;
}
