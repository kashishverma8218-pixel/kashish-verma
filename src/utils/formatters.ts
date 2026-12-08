export const CATEGORIES = [
  'All',
  'Custom Feed',
  'Reels',
  'Trending',
  'Animation',
  'Gaming',
  'Sci-Fi & VFX',
  'Nature & Wildlife',
  'Gaming & CGI',
  'Documentary',
  'Music',
  'Education',
  'Recently Uploaded',
];

export function formatViews(views: number): string {
  if (views >= 1000000) {
    return `${(views / 1000000).toFixed(1).replace(/\.0$/, '')}M views`;
  }
  if (views >= 1000) {
    return `${(views / 1000).toFixed(0)}K views`;
  }
  return `${views} views`;
}

export function formatFollowers(subs: number): string {
  if (subs >= 1000000) {
    return `${(subs / 1000000).toFixed(2).replace(/\.00$/, '')}M followers`;
  }
  if (subs >= 1000) {
    return `${(subs / 1000).toFixed(1).replace(/\.0$/, '')}K followers`;
  }
  return `${subs} followers`;
}

// Retain alias for existing callers
export const formatSubscribers = formatFollowers;
