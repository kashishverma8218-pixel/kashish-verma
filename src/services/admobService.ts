import {
  AdMob,
  AdmobConsentStatus,
  BannerAdPluginEvents,
  BannerAdPosition,
  BannerAdSize,
  type AdMobBannerSize,
} from '@capacitor-community/admob';
import type { PluginListenerHandle } from '@capacitor/core';
import { isNativeCapacitorRuntime } from '../config/apiConfig';
import {
  resolveAdMobBannerConfig,
  type NativeBuildMetadata,
  type ResolvedAdMobBannerConfig,
} from '../config/admobConfig';

const PRIVACY_OPTIONS_REQUIRED_STATUS = 'REQUIRED';

declare global {
  interface Window {
    __VIO_NATIVE_BUILD__?: NativeBuildMetadata;
  }
}

type HeightListener = (heightDp: number) => void;
type PrivacyOptionsListener = (required: boolean) => void;

let initialized = false;
let initPromise: Promise<boolean> | null = null;
let listenersRegistered = false;
let bannerCreated = false;
let bannerVisible = false;
let lastAppliedMargin = -1;
let canRequestAds = false;
let privacyOptionsRequired = false;
let currentBannerHeight = 0;
let currentConfig: ResolvedAdMobBannerConfig | null = null;
let listenerHandles: PluginListenerHandle[] = [];

const heightListeners = new Set<HeightListener>();
const privacyListeners = new Set<PrivacyOptionsListener>();

function emitHeight(heightDp: number): void {
  const safeHeight = Number.isFinite(heightDp) && heightDp > 0 ? Math.round(heightDp) : 0;
  currentBannerHeight = safeHeight;
  heightListeners.forEach((listener) => listener(safeHeight));
}

function emitPrivacyRequired(required: boolean): void {
  privacyOptionsRequired = required;
  privacyListeners.forEach((listener) => listener(required));
}

function readNativeBuildMetadata(): NativeBuildMetadata | null {
  if (typeof window === 'undefined') return null;
  return window.__VIO_NATIVE_BUILD__ ?? null;
}

function waitForNativeBuildMetadata(timeoutMs = 1500): Promise<NativeBuildMetadata | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.__VIO_NATIVE_BUILD__) return Promise.resolve(window.__VIO_NATIVE_BUILD__);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: NativeBuildMetadata | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('vio-native-build-ready', handleReady as EventListener);
      window.clearTimeout(timerId);
      resolve(value);
    };

    const handleReady = () => finish(readNativeBuildMetadata());
    const timerId = window.setTimeout(() => finish(readNativeBuildMetadata()), timeoutMs);
    window.addEventListener('vio-native-build-ready', handleReady as EventListener, { once: true });
  });
}

function getRuntimeBannerConfig(nativeBuild: NativeBuildMetadata | null): ResolvedAdMobBannerConfig {
  const envForceTest = String(import.meta.env.VITE_ADMOB_USE_TEST_ADS || '').trim().toLowerCase() === 'true';
  const envUnitId = String(import.meta.env.VITE_ADMOB_BANNER_AD_UNIT_ID || '').trim() || undefined;
  return resolveAdMobBannerConfig({
    isProdBuild: Boolean(import.meta.env.PROD),
    isNativePlatform: isNativeCapacitorRuntime(),
    envBannerAdUnitId: envUnitId,
    forceTestAds: envForceTest,
    nativeBuild,
  });
}

async function registerBannerListeners(): Promise<void> {
  if (listenersRegistered || !isNativeCapacitorRuntime()) return;
  listenersRegistered = true;
  try {
    const sizeHandle = await AdMob.addListener(
      BannerAdPluginEvents.SizeChanged,
      (info: AdMobBannerSize) => {
        if (bannerVisible) {
          emitHeight(info?.height ?? 0);
        }
      }
    );
    const loadedHandle = await AdMob.addListener(BannerAdPluginEvents.Loaded, async () => {
      if (!bannerVisible) return;
      try {
        const size = await AdMob.getBannerSize();
        if (bannerVisible && size?.height > 0) {
          emitHeight(size.height);
        }
      } catch {
        // Leave previously reported height intact
      }
    });
    const failedHandle = await AdMob.addListener(BannerAdPluginEvents.FailedToLoad, () => {
      emitHeight(0);
    });
    listenerHandles = [sizeHandle, loadedHandle, failedHandle];
  } catch {
    listenersRegistered = false;
  }
}

async function runConsentFlow(): Promise<{ canRequest: boolean; privacyRequired: boolean }> {
  try {
    let consentInfo = await AdMob.requestConsentInfo({
      tagForUnderAgeOfConsent: false,
    });

    if (
      consentInfo.isConsentFormAvailable &&
      consentInfo.status === AdmobConsentStatus.REQUIRED
    ) {
      consentInfo = await AdMob.showConsentForm();
    }

    const privacyRequired =
      consentInfo.privacyOptionsRequirementStatus === PRIVACY_OPTIONS_REQUIRED_STATUS;

    return {
      canRequest: Boolean(consentInfo.canRequestAds),
      privacyRequired,
    };
  } catch {
    // If UMP consent request fails transiently (e.g. offline), fail safely without forcing ads.
    return {
      canRequest: false,
      privacyRequired: false,
    };
  }
}

export async function initializeAdMob(): Promise<boolean> {
  if (!isNativeCapacitorRuntime()) return false;
  if (initialized) return canRequestAds;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const nativeBuild = await waitForNativeBuildMetadata();
      const resolved = getRuntimeBannerConfig(nativeBuild);
      currentConfig = resolved;

      await AdMob.initialize({
        initializeForTesting: resolved.isTesting,
      });

      await registerBannerListeners();

      const consent = await runConsentFlow();
      canRequestAds = consent.canRequest;
      emitPrivacyRequired(consent.privacyRequired);
      initialized = true;
      return canRequestAds;
    } catch {
      canRequestAds = false;
      emitPrivacyRequired(false);
      return false;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

export function isAdPrivacyOptionsRequired(): boolean {
  return isNativeCapacitorRuntime() && privacyOptionsRequired;
}

export function subscribeBannerHeight(listener: HeightListener): () => void {
  heightListeners.add(listener);
  listener(currentBannerHeight);
  return () => {
    heightListeners.delete(listener);
  };
}

export function subscribePrivacyOptionsRequired(listener: PrivacyOptionsListener): () => void {
  privacyListeners.add(listener);
  listener(privacyOptionsRequired);
  return () => {
    privacyListeners.delete(listener);
  };
}

export async function showAdPrivacyOptionsForm(): Promise<boolean> {
  if (!isNativeCapacitorRuntime() || !privacyOptionsRequired) return false;
  try {
    await AdMob.showPrivacyOptionsForm();
    const consentInfo = await AdMob.requestConsentInfo({
      tagForUnderAgeOfConsent: false,
    });
    canRequestAds = Boolean(consentInfo.canRequestAds);
    emitPrivacyRequired(
      consentInfo.privacyOptionsRequirementStatus === PRIVACY_OPTIONS_REQUIRED_STATUS
    );
    if (!canRequestAds) {
      await removeHomeBanner();
    }
    return true;
  } catch {
    return false;
  }
}

export async function showHomeBanner(bottomMarginDp: number): Promise<void> {
  if (!isNativeCapacitorRuntime()) return;

  const ready = await initializeAdMob();
  if (!ready || !canRequestAds) {
    emitHeight(0);
    return;
  }

  const normalizedMargin = Math.max(0, Math.round(bottomMarginDp));
  const resolved = currentConfig ?? getRuntimeBannerConfig(readNativeBuildMetadata());

  try {
    if (bannerCreated && lastAppliedMargin === normalizedMargin) {
      if (!bannerVisible) {
        await AdMob.resumeBanner();
        bannerVisible = true;
        const size = await AdMob.getBannerSize().catch(() => ({ width: 0, height: 0 }));
        emitHeight(size.height);
      }
      return;
    }

    if (bannerCreated && lastAppliedMargin !== normalizedMargin) {
      await AdMob.removeBanner().catch(() => {});
      bannerCreated = false;
    }

    bannerVisible = true;
    lastAppliedMargin = normalizedMargin;
    await AdMob.showBanner({
      adId: resolved.adUnitId,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin: normalizedMargin,
      isTesting: resolved.isTesting,
    });
    bannerCreated = true;

    const size = await AdMob.getBannerSize().catch(() => ({ width: 0, height: 0 }));
    if (bannerVisible && size.height > 0) {
      emitHeight(size.height);
    }
  } catch {
    bannerVisible = false;
    emitHeight(0);
  }
}

export async function hideHomeBanner(): Promise<void> {
  if (!isNativeCapacitorRuntime()) {
    emitHeight(0);
    return;
  }
  bannerVisible = false;
  emitHeight(0);
  if (!bannerCreated) return;
  try {
    await AdMob.hideBanner();
  } catch {
    // Ignore hide errors when activity is transitioning
  }
}

export async function removeHomeBanner(): Promise<void> {
  bannerVisible = false;
  lastAppliedMargin = -1;
  emitHeight(0);
  if (!isNativeCapacitorRuntime()) return;
  if (!bannerCreated) return;
  bannerCreated = false;
  try {
    await AdMob.removeBanner();
  } catch {
    // Ignore remove errors when activity is closing
  }
}

export async function disposeAdMobListeners(): Promise<void> {
  await removeHomeBanner();
  const handles = listenerHandles;
  listenerHandles = [];
  listenersRegistered = false;
  for (const handle of handles) {
    await handle.remove().catch(() => {});
  }
}
