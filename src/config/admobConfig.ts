export const ADMOB_PUBLISHER_ID = 'pub-7864026646346343';
export const ADMOB_PRODUCTION_APP_ID_ANDROID = 'ca-app-pub-7864026646346343~1411946052';
export const ADMOB_PRODUCTION_BANNER_AD_UNIT_ID = 'ca-app-pub-7864026646346343/1143034469';

// Official Google AdMob sample/test IDs (safe for development and debug builds)
export const ADMOB_TEST_APP_ID_ANDROID = 'ca-app-pub-3940256099942544~3347511713';
export const ADMOB_TEST_BANNER_AD_UNIT_ID = 'ca-app-pub-3940256099942544/9214589741';

const BANNER_AD_UNIT_ID_PATTERN = /^ca-app-pub-\d{16}\/\d{10}$/;

export interface NativeBuildMetadata {
  isDebug?: boolean;
  admobUseTestAds?: boolean;
  admobBannerAdUnitId?: string;
}

export interface AdMobBannerConfigInput {
  isProdBuild: boolean;
  isNativePlatform: boolean;
  envBannerAdUnitId?: string;
  forceTestAds?: boolean;
  nativeBuild?: NativeBuildMetadata | null;
}

export interface ResolvedAdMobBannerConfig {
  adUnitId: string;
  isTesting: boolean;
  mode: 'test' | 'production';
}

export function isValidAdMobBannerUnitId(value: string | undefined | null): value is string {
  if (typeof value !== 'string') return false;
  return BANNER_AD_UNIT_ID_PATTERN.test(value.trim());
}

/**
 * Resolves which AdMob Banner Ad Unit ID to use with strict fail-safe test separation.
 * Production Banner Ad Unit ID is only used when ALL release checks pass:
 * - Vite production bundle (isProdBuild === true)
 * - Explicit test override disabled (forceTestAds !== true)
 * - On native Android/iOS, native build metadata is present and confirms non-debug release
 */
export function resolveAdMobBannerConfig(input: AdMobBannerConfigInput): ResolvedAdMobBannerConfig {
  const nativeBuild = input.nativeBuild ?? null;
  const nativeRequiresTest =
    input.isNativePlatform &&
    (!nativeBuild || nativeBuild.isDebug !== false || nativeBuild.admobUseTestAds !== false);

  const useTestAds =
    !input.isProdBuild ||
    input.forceTestAds === true ||
    nativeRequiresTest;

  if (useTestAds) {
    return {
      adUnitId: ADMOB_TEST_BANNER_AD_UNIT_ID,
      isTesting: true,
      mode: 'test',
    };
  }

  const candidateEnv = input.envBannerAdUnitId?.trim();
  const candidateNative = nativeBuild?.admobBannerAdUnitId?.trim();

  const resolvedProdId = isValidAdMobBannerUnitId(candidateEnv)
    ? candidateEnv
    : isValidAdMobBannerUnitId(candidateNative)
    ? candidateNative
    : ADMOB_PRODUCTION_BANNER_AD_UNIT_ID;

  return {
    adUnitId: resolvedProdId,
    isTesting: false,
    mode: 'production',
  };
}
