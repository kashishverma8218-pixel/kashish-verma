import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { auth, googleProvider, db } from '../firebase';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  handle: string;
  photoURL: string;
  bannerURL: string;
  bio: string;
  subscribersCount: number;
  createdAt: number;
}

interface AuthContextType {
  currentUser: User | null;
  userProfile: UserProfile | null;
  jwtToken: string | null;
  isAuthenticated: boolean;
  isFirebaseAuthenticated: boolean;
  loading: boolean;
  signInWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string, displayName: string, handle: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInDemoUser: () => Promise<void>;
  signOutUser: () => Promise<void>;
  updateUserProfileData: (updates: Partial<UserProfile>) => Promise<void>;
  verifyBackendSession: () => Promise<{ success: boolean; token: string | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80';
const DEFAULT_BANNER = 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?auto=format&fit=crop&w=1600&q=80';

export const isDemoLoginAvailable =
  import.meta.env.DEV &&
  Boolean(import.meta.env.VITE_DEV_DEMO_EMAIL && import.meta.env.VITE_DEV_DEMO_PASSWORD);

export function formatFirebaseAuthError(err: unknown): Error & { code?: string } {
  const code = (err as { code?: string } | null)?.code || '';
  const fallbackMessage =
    err instanceof Error && err.message ? err.message : 'Authentication failed. Please try again.';

  let message = fallbackMessage;
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      message = 'Invalid email or password. Please check your credentials and try again.';
      break;
    case 'auth/email-already-in-use':
      message = 'An account with this email already exists. Please sign in instead.';
      break;
    case 'auth/weak-password':
      message = 'Password is too weak. Please choose at least 6 characters.';
      break;
    case 'auth/invalid-email':
      message = 'Please enter a valid email address.';
      break;
    case 'auth/operation-not-allowed':
      message =
        'Email/Password sign-in is disabled in Firebase Authentication for this project. Please use Continue with Google, or enable Email/Password in Firebase Console → Authentication → Sign-in method.';
      break;
    case 'auth/configuration-not-found':
      message = 'Firebase Authentication configuration was not found for this project.';
      break;
    case 'auth/network-request-failed':
      message = 'Network error while connecting to Firebase Authentication. Please check your internet connection.';
      break;
    case 'auth/too-many-requests':
      message = 'Too many authentication attempts. Please wait a moment and try again.';
      break;
    case 'auth/user-disabled':
      message = 'This account has been disabled.';
      break;
    case 'auth/popup-closed-by-user':
      message = 'Google Sign-In was canceled before completion.';
      break;
    case 'auth/popup-blocked':
    case 'auth/operation-not-supported-in-this-environment':
      message = 'Google Sign-In popup was blocked or unsupported in this environment. Please allow popups or use Email Sign-In.';
      break;
    case 'auth/unauthorized-domain':
      message = 'This domain is not authorized for Firebase Authentication in this project.';
      break;
  }

  const formatted = new Error(message) as Error & { code?: string };
  if (code) formatted.code = code;
  return formatted;
}

function clearLegacyLocalAuthArtifacts() {
  try {
    localStorage.removeItem('vio_auth_is_local');
    localStorage.removeItem('vio_jwt_token');
    sessionStorage.removeItem('vio_jwt_token');
  } catch {
    // ignore storage errors
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(() => auth.currentUser);
  const [jwtToken, setJwtToken] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFirebaseAuthenticated, setIsFirebaseAuthenticated] = useState<boolean>(() => Boolean(auth.currentUser?.uid));

  const fetchOrCreateProfile = async (user: User, customDisplayName?: string, customHandle?: string) => {
    try {
      const userDocRef = doc(db, 'users', user.uid);
      const userDoc = await getDoc(userDocRef);

      if (userDoc.exists()) {
        const data = userDoc.data() as UserProfile;
        setUserProfile(data);
        return data;
      }

      const defaultName = customDisplayName || user.displayName || user.email?.split('@')[0] || 'Creator';
      const sanitizedHandleSeed = defaultName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'creator';
      const defaultHandle = customHandle || `@${sanitizedHandleSeed}`;
      const newProfile: UserProfile = {
        uid: user.uid,
        email: user.email || '',
        displayName: defaultName,
        handle: defaultHandle,
        photoURL: user.photoURL || DEFAULT_AVATAR,
        bannerURL: DEFAULT_BANNER,
        bio: 'Filmmaker, visual animator, and digital creator on Vio streaming.',
        subscribersCount: 0,
        createdAt: Date.now(),
      };

      await setDoc(userDocRef, newProfile);
      setUserProfile(newProfile);
      return newProfile;
    } catch (err) {
      console.warn('Error fetching or creating user profile in Firestore:', err);
      const defaultName = customDisplayName || user.displayName || user.email?.split('@')[0] || 'Creator';
      const sanitizedHandleSeed = defaultName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'creator';
      const fallbackProfile: UserProfile = {
        uid: user.uid,
        email: user.email || '',
        displayName: defaultName,
        handle: customHandle || `@${sanitizedHandleSeed}`,
        photoURL: user.photoURL || DEFAULT_AVATAR,
        bannerURL: DEFAULT_BANNER,
        bio: 'Digital creator on Vio streaming.',
        subscribersCount: 0,
        createdAt: Date.now(),
      };
      setUserProfile(fallbackProfile);
      return fallbackProfile;
    }
  };

  useEffect(() => {
    clearLegacyLocalAuthArtifacts();

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      clearLegacyLocalAuthArtifacts();
      if (user) {
        setIsFirebaseAuthenticated(true);
        setCurrentUser(user);
        try {
          const idToken = await user.getIdToken();
          setJwtToken(idToken);
        } catch {
          setJwtToken(null);
        }
        await fetchOrCreateProfile(user);
      } else {
        try {
          localStorage.removeItem('vio_auth_profile');
        } catch {
          // ignore
        }
        setIsFirebaseAuthenticated(false);
        setCurrentUser(null);
        setUserProfile(null);
        setJwtToken(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const signInWithEmail = async (email: string, pass: string) => {
    try {
      const cred = await signInWithEmailAndPassword(auth, email, pass);
      setIsFirebaseAuthenticated(true);
      setCurrentUser(cred.user);
      const token = await cred.user.getIdToken();
      setJwtToken(token);
      await fetchOrCreateProfile(cred.user);
    } catch (err) {
      throw formatFirebaseAuthError(err);
    }
  };

  const signUpWithEmail = async (email: string, pass: string, displayName: string, handle: string) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      setIsFirebaseAuthenticated(true);
      setCurrentUser(cred.user);
      if (displayName) {
        await updateProfile(cred.user, { displayName });
      }
      const token = await cred.user.getIdToken();
      setJwtToken(token);
      await fetchOrCreateProfile(cred.user, displayName, handle);
    } catch (err) {
      throw formatFirebaseAuthError(err);
    }
  };

  const signInWithGoogle = async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setIsFirebaseAuthenticated(true);
      setCurrentUser(cred.user);
      const token = await cred.user.getIdToken();
      setJwtToken(token);
      await fetchOrCreateProfile(cred.user);
    } catch (err) {
      throw formatFirebaseAuthError(err);
    }
  };

  const signInDemoUser = async () => {
    if (!import.meta.env.DEV) {
      throw new Error('Demo login is disabled in production builds. Please sign in with Google or Email/Password.');
    }
    const devEmail = (import.meta.env.VITE_DEV_DEMO_EMAIL || '').trim();
    const devPassword = import.meta.env.VITE_DEV_DEMO_PASSWORD || '';
    if (!devEmail || !devPassword) {
      throw new Error(
        'Development demo credentials are not configured. Set VITE_DEV_DEMO_EMAIL and VITE_DEV_DEMO_PASSWORD locally or sign in with Firebase.'
      );
    }
    await signInWithEmail(devEmail, devPassword);
  };

  const signOutUser = async () => {
    try {
      await signOut(auth);
    } finally {
      clearLegacyLocalAuthArtifacts();
      try {
        localStorage.removeItem('vio_auth_profile');
      } catch {
        // ignore
      }
      setJwtToken(null);
      setUserProfile(null);
      setCurrentUser(null);
      setIsFirebaseAuthenticated(false);
    }
  };

  const updateUserProfileData = async (updates: Partial<UserProfile>) => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      throw new Error('You must be signed in to update your profile.');
    }

    const userDocRef = doc(db, 'users', firebaseUser.uid);
    await updateDoc(userDocRef, updates);

    if (updates.displayName || (updates.photoURL && updates.photoURL.startsWith('http'))) {
      try {
        await updateProfile(firebaseUser, {
          displayName: updates.displayName,
          photoURL: updates.photoURL && updates.photoURL.startsWith('http') ? updates.photoURL : undefined,
        });
      } catch {
        // ignore if Firebase Auth rejects data URI or offline
      }
    }

    setUserProfile((prev) => {
      const base: UserProfile = prev || {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName: firebaseUser.displayName || 'Creator',
        handle: '@creator',
        photoURL: firebaseUser.photoURL || DEFAULT_AVATAR,
        bannerURL: DEFAULT_BANNER,
        bio: '',
        subscribersCount: 0,
        createdAt: Date.now(),
      };
      return { ...base, ...updates };
    });

    if (updates.displayName !== undefined || updates.photoURL !== undefined) {
      setCurrentUser(auth.currentUser);
    }
  };

  const verifyBackendSession = async (): Promise<{ success: boolean; token: string | null }> => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      setJwtToken(null);
      return { success: false, token: null };
    }

    try {
      const freshIdToken = await firebaseUser.getIdToken(true);
      setJwtToken(freshIdToken);
      return { success: Boolean(freshIdToken), token: freshIdToken };
    } catch {
      return { success: false, token: null };
    }
  };

  const isAuthenticated = Boolean(auth.currentUser && currentUser);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        userProfile,
        jwtToken,
        isAuthenticated,
        isFirebaseAuthenticated,
        loading,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        signInDemoUser,
        signOutUser,
        updateUserProfileData,
        verifyBackendSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
