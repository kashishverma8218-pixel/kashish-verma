import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATEGORIES,
  formatViews,
  formatFollowers,
  formatSubscribers,
} from './formatters';
import {
  CATEGORIES as MOCK_CATEGORIES,
  formatViews as mockFormatViews,
  formatFollowers as mockFormatFollowers,
  formatSubscribers as mockFormatSubscribers,
} from '../data/mockData';
import { serverConfig } from '../../server/config';

// 1. Categories preserved & compatibility re-export parity
assert.ok(Array.isArray(CATEGORIES) && CATEGORIES.length === 13, 'CATEGORIES should contain 13 items');
assert.equal(CATEGORIES[0], 'All');
assert.ok(CATEGORIES.includes('Reels'), 'CATEGORIES should include Reels');
assert.deepEqual(MOCK_CATEGORIES, CATEGORIES, 'mockData compatibility re-export must match');

// 2. formatViews output parity
assert.equal(formatViews(0), '0 views');
assert.equal(formatViews(999), '999 views');
assert.equal(formatViews(1500), '2K views');
assert.equal(formatViews(12000), '12K views');
assert.equal(formatViews(1000000), '1M views');
assert.equal(formatViews(4820000), '4.8M views');
assert.equal(mockFormatViews, formatViews);

// 3. formatFollowers & formatSubscribers alias parity
assert.equal(formatFollowers(0), '0 followers');
assert.equal(formatFollowers(420), '420 followers');
assert.equal(formatFollowers(1500), '1.5K followers');
assert.equal(formatFollowers(2000), '2K followers');
assert.equal(formatFollowers(1000000), '1M followers');
assert.equal(formatFollowers(2840000), '2.84M followers');
assert.equal(formatSubscribers, formatFollowers, 'formatSubscribers must alias formatFollowers');
assert.equal(mockFormatFollowers, formatFollowers);
assert.equal(mockFormatSubscribers, formatFollowers);

// 4. Unified upload limits (500 MiB video / 5 MiB image)
const EXPECTED_VIDEO_BYTES = 500 * 1024 * 1024;
const EXPECTED_IMAGE_BYTES = 5 * 1024 * 1024;
if (!process.env.MAX_VIDEO_UPLOAD_BYTES) {
  assert.equal(serverConfig.maxVideoUploadBytes, EXPECTED_VIDEO_BYTES);
}
if (!process.env.MAX_IMAGE_UPLOAD_BYTES) {
  assert.equal(serverConfig.maxImageUploadBytes, EXPECTED_IMAGE_BYTES);
}

// 5. Demo content & simulator removal checks
const streamingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/streamingService.ts'), 'utf8');
assert.ok(streamingSrc.includes("export const DEFAULT_PLAYABLE_VIDEO_URL = '';"), 'DEFAULT_PLAYABLE_VIDEO_URL must be empty');
assert.ok(streamingSrc.includes("export const DEFAULT_PLAYABLE_REEL_URL = '';"), 'DEFAULT_PLAYABLE_REEL_URL must be empty');
assert.ok(streamingSrc.includes('export const MAX_VIDEO_FILE_BYTES = 500 * 1024 * 1024;'), 'Frontend max video size must be 500 MiB');
assert.ok(!streamingSrc.includes('BigBuckBunny'), 'No BigBuckBunny fallback URLs allowed');
assert.ok(!streamingSrc.includes('bunny/movie.mp4'), 'No sample bunny movie URL allowed');
assert.ok(!streamingSrc.includes('flower.mp4'), 'No sample flower reel URL allowed');

const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
assert.ok(!appSrc.includes('INITIAL_VIDEOS'), 'App.tsx must not reference INITIAL_VIDEOS');
assert.ok(!appSrc.includes('INITIAL_REELS'), 'App.tsx must not reference INITIAL_REELS');
assert.ok(!appSrc.includes('INITIAL_NOTIFICATIONS'), 'App.tsx must not reference INITIAL_NOTIFICATIONS');
assert.ok(!appSrc.includes('handleSimulateNotification'), 'App.tsx must not include handleSimulateNotification');
assert.ok(!appSrc.includes('seedInitialFirestoreData'), 'App.tsx must not invoke seedInitialFirestoreData');

const notifPanelSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/NotificationsPanel.tsx'), 'utf8');
assert.ok(!notifPanelSrc.includes('Simulate New Alert'), 'NotificationsPanel must not expose Simulate New Alert');
assert.ok(!notifPanelSrc.includes('Test New Notification'), 'NotificationsPanel must not expose Test New Notification');

const mockDataSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/data/mockData.ts'), 'utf8');
assert.ok(!mockDataSrc.includes('Big Buck Bunny'), 'mockData.ts must not bundle demo video records');

const navbarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Navbar.tsx'), 'utf8');
assert.ok(!navbarSrc.includes('Big Buck Bunny'), 'Navbar.tsx must not inject sample voice search queries');

const uploadModalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/VideoUploadModal.tsx'), 'utf8');
assert.ok(!uploadModalSrc.includes('bunny/movie.mp4'), 'VideoUploadModal must not expose sample bunny URL');
assert.ok(!uploadModalSrc.includes('flower.mp4'), 'VideoUploadModal must not expose sample flower URL');
assert.ok(!uploadModalSrc.includes('Quick sample streams'), 'VideoUploadModal must not expose quick sample stream buttons');
assert.ok(!uploadModalSrc.includes('Demo/local session active'), 'VideoUploadModal must not show demo session copy');

const authModalHygieneSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AuthModal.tsx'), 'utf8');
assert.ok(!authModalHygieneSrc.includes('signInDemoUser'), 'AuthModal must not expose signInDemoUser');
assert.ok(!authModalHygieneSrc.includes('1-Click Dev Creator Login'), 'AuthModal must not expose dev demo login button');

const subtitleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/subtitleParser.ts'), 'utf8');
assert.ok(!subtitleSrc.includes('video-bbb'), 'subtitleParser must not include video-bbb preset tracks');

const metricsPanelSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/HlsStreamingMetricsPanel.tsx'), 'utf8');
assert.ok(!metricsPanelSrc.includes('video-bbb'), 'HlsStreamingMetricsPanel must not include video-bbb');
assert.ok(!metricsPanelSrc.includes('Inject Stall'), 'HlsStreamingMetricsPanel must not include Inject Stall debug control');

const infraModalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CloudInfrastructureModal.tsx'), 'utf8');
assert.ok(!infraModalSrc.includes('285 Edge PoPs'), 'CloudInfrastructureModal must not show synthetic offline fallback telemetry');

assert.ok(fs.existsSync(path.resolve(process.cwd(), 'src/components/EmptyState.tsx')), 'EmptyState component must exist');

const playerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/VideoPlayer.tsx'), 'utf8');
assert.ok(playerSrc.includes('does not have a valid playable stream URL'), 'VideoPlayer must handle missing/invalid URLs');
assert.ok(playerSrc.includes('timed out'), 'VideoPlayer must include loading timeout guard');

const reelsViewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ReelsView.tsx'), 'utf8');
assert.ok(reelsViewSrc.includes('does not have a valid playable video URL'), 'ReelsView must handle missing/invalid URLs');
assert.ok(reelsViewSrc.includes('timed out'), 'ReelsView must include buffering timeout guard');

const collectFiles = (dir: string): string[] => {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) out.push(full);
  }
  return out;
};
for (const filePath of collectFiles(path.resolve(process.cwd(), 'src'))) {
  const contents = fs.readFileSync(filePath, 'utf8');
  assert.ok(!contents.includes('images.unsplash.com'), `Found leftover Unsplash URL in ${path.relative(process.cwd(), filePath)}`);
}

console.log('PASS: All Phase 2 and Final Cleanup unit assertions passed (formatters, upload limits, zero Unsplash/demo assets, player guards).');

