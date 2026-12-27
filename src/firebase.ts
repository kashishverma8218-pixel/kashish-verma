import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  enableNetwork,
  doc,
  getDocFromServer,
  Firestore
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { initializeAppCheck, ReCaptchaV3Provider, getToken, AppCheck } from 'firebase/app-check';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize Firebase App
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const googleWebClientId = (
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ||
  (firebaseConfig as { oAuthClientId?: string }).oAuthClientId ||
  ''
).trim();

function createFirestoreInstance(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId || undefined;
  if (typeof window === 'undefined') {
    try {
      return initializeFirestore(app, {}, databaseId);
    } catch {
      return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    }
  }
  try {
    // Use WebChannel with automatic buffering-proxy long-polling fallback and
    // persistent multi-tab IndexedDB cache so transient 10s backend timeouts
    // keep the app responsive with cached data instead of starting empty.
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          localCache: memoryLocalCache(),
        },
        databaseId
      );
    } catch {
      return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    }
  }
}

export const db = createFirestoreInstance();

if (typeof window !== 'undefined') {
  const globalWindow = window as Window & { __vioFirestoreOnlineBound?: boolean };
  if (!globalWindow.__vioFirestoreOnlineBound) {
    globalWindow.__vioFirestoreOnlineBound = true;
    window.addEventListener('online', () => {
      enableNetwork(db).catch(() => {});
    });
  }
}

export const storage = getStorage(app);

const appCheckSiteKey = (
  import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY ||
  (firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey ||
  ''
).trim();

function isValidRecaptchaSiteKey(key: string): boolean {
  // Google reCAPTCHA v3 / Enterprise site keys begin with "6L" (never "AIza..." Firebase/Cloud API keys).
  return /^6L[A-Za-z0-9_-]{20,}$/.test(key);
}

let appCheckInstance: AppCheck | null = null;
if (typeof window !== 'undefined' && appCheckSiteKey.length > 0) {
  if (!isValidRecaptchaSiteKey(appCheckSiteKey)) {
    console.warn(
      'Firebase App Check skipped: VITE_FIREBASE_APP_CHECK_SITE_KEY is not a valid reCAPTCHA site key (expected "6L..." prefix).'
    );
  } else {
    try {
      appCheckInstance = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch (err) {
      console.warn('Firebase App Check initialization skipped:', err);
    }
  }
}

export const appCheck = appCheckInstance;

export async function getOptionalAppCheckToken(forceRefresh = false): Promise<string | null> {
  if (!appCheckInstance) return null;
  try {
    const result = await getToken(appCheckInstance, forceRefresh);
    return result?.token || null;
  } catch {
    return null;
  }
}

let pendingConnectionCheck: Promise<boolean> | null = null;

export async function testFirestoreConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  if (pendingConnectionCheck) {
    return pendingConnectionCheck;
  }
  pendingConnectionCheck = (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return true;
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      const message = error instanceof Error ? error.message : '';
      if (
        message.includes('the client is offline') ||
        code === 'unavailable' ||
        code === 'deadline-exceeded'
      ) {
        console.warn('Firestore appears offline or unreachable; continuing with local cache.');
      }
      return false;
    } finally {
      pendingConnectionCheck = null;
    }
  })();
  return pendingConnectionCheck;
}

export default app;
