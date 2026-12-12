import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signInWithCredential,
  GoogleAuthProvider,
  signOut,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { GoogleSignIn, ErrorCode as GoogleSignInErrorCode } from '@capawesome/capacitor-google-sign-in';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { auth, googleProvider, googleWebClientId, db } from '../firebase';
import { DEFAULT_AVATAR_URL, DEFAULT_BANNER_URL } from '../utils/defaultAssets';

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
  resetPassword: (email: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  updateUserProfileData: (updates: Partial<UserProfile>) => Promise<void>;
  verifyBackendSession: () => Promise<{ success: boolean; token: string | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEFAULT_AVATAR = DEFAULT_AVATAR_URL;
const DEFAULT_BANNER = DEFAULT_BANNER_URL;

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
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      message = host
        ? `Google Sign-In is blocked because "${host}" is not in Firebase Authorized Domains. Add it in Firebase Console → Authentication → Settings → Authorized domains, or sign in with Email & Password below.`
        : 'This domain is not authorized for Firebase Authentication in this project. Add it in Firebase Console → Authentication → Settings → Authorized domains.';
      break;
    }
    case GoogleSignInErrorCode.SignInCanceled:
      if (/developer_error|10:|sha|oauth|client|cannot find a matching/i.test(fallbackMessage)) {
        message = `Google Sign-In configuration incomplete on Android (${fallbackMessage}). Verify Android OAuth client, SHA-1/SHA-256, and google-services.json.`;
      } else {
        message = 'Google Sign-In was canceled before completion.';
      }
      break;
    case GoogleSignInErrorCode.NoCredentialAvailable:
      message = 'No Google account is available on this Android device. Please sign in to a Google account in device settings and try again.';
      break;
    case GoogleSignInErrorCode.ProviderConfigurationError:
      message = 'Google Play Services or Credential Provider is unavailable or misconfigured on this device.';
      break;
  }

  const formatted = new Error(message) as Error & { code?: string };
  if (code) formatted.code = code;
  return formatted;
}

let nativeGoogleSignInInitPromise: Promise<void> | null = null;

async function ensureNativeGoogleSignInInitialized(): Promise<void> {
  if (!googleWebClientId) {
    throw new Error('Google Web OAuth Client ID is missing in Firebase configuration.');
  }
  if (!nativeGoogleSignInInitPromise) {
    nativeGoogleSignInInitPromise = GoogleSignIn.initialize({
      clientId: googleWebClientId,
    }).catch((err) => {
      nativeGoogleSignInInitPromise = null;
      throw err;
    });
  }
  await nativeGoogleSignInInitPromise;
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
      sendEmailVerification(cred.user).catch(() => {});
      const token = await cred.user.getIdToken();
      setJwtToken(token);
      await fetchOrCreateProfile(cred.user, displayName, handle);
    } catch (err) {
      throw formatFirebaseAuthError(err);
    }
  };

  const signInWithGoogle = async () => {
    try {
      let cred;
      if (Capacitor.isNativePlatform()) {
        await ensureNativeGoogleSignInInitialized();
        const nativeResult = await GoogleSignIn.signIn();
        const idToken = nativeResult?.idToken;
        if (!idToken) {
          throw new Error(
            'Native Google Sign-In did not return a valid ID token. Please verify android/app/google-services.json and SHA-1/SHA-256 configuration in Firebase Console.'
          );
        }
        const credential = GoogleAuthProvider.credential(idToken);
        cred = await signInWithCredential(auth, credential);
      } else {
        cred = await signInWithPopup(auth, googleProvider);
      }

      setIsFirebaseAuthenticated(true);
      setCurrentUser(cred.user);
      const token = await cred.user.getIdToken();
      setJwtToken(token);
      await fetchOrCreateProfile(cred.user);
    } catch (err) {
      throw formatFirebaseAuthError(err);
    }
  };

  const resetPassword = async (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      throw new Error('Please enter your email address first.');
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (err) {
      throw formatFirebaseAuthError(err);
    }
  };

  const signOutUser = async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        await GoogleSignIn.signOut().catch(() => {});
      }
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

    const allowedUpdates: Partial<Pick<UserProfile, 'displayName' | 'handle' | 'photoURL' | 'bannerURL' | 'bio'>> = {};
    if (typeof updates.displayName === 'string') {
      allowedUpdates.displayName = updates.displayName.trim().slice(0, 100);
    }
    if (typeof updates.handle === 'string') {
      allowedUpdates.handle = updates.handle.trim().slice(0, 60);
    }
    if (typeof updates.photoURL === 'string') {
      allowedUpdates.photoURL = updates.photoURL.trim().slice(0, 2048);
    }
    if (typeof updates.bannerURL === 'string') {
      allowedUpdates.bannerURL = updates.bannerURL.trim().slice(0, 2048);
    }
    if (typeof updates.bio === 'string') {
      allowedUpdates.bio = updates.bio.trim().slice(0, 1000);
    }

    if (Object.keys(allowedUpdates).length === 0) return;

    const userDocRef = doc(db, 'users', firebaseUser.uid);
    await updateDoc(userDocRef, allowedUpdates);

    if (allowedUpdates.displayName || (allowedUpdates.photoURL && allowedUpdates.photoURL.startsWith('http'))) {
      try {
        await updateProfile(firebaseUser, {
          displayName: allowedUpdates.displayName,
          photoURL: allowedUpdates.photoURL && allowedUpdates.photoURL.startsWith('http') ? allowedUpdates.photoURL : undefined,
        });
      } catch {
        // ignore if Firebase Auth rejects non-http URI or offline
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
      return { ...base, ...allowedUpdates };
    });

    if (allowedUpdates.displayName !== undefined || allowedUpdates.photoURL !== undefined) {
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
        resetPassword,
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
