import React, { useState, useEffect } from 'react';
import {
  X,
  User,
  Sliders,
  Bell,
  Shield,
  Palette,
  Play,
  Check,
  Moon,
  Sun,
  Trash2,
  LogOut,
  Server,
  Globe,
  Ban,
  FileText,
  AlertTriangle,
  Volume2,
  VolumeX,
  Square,
  Music
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage, APP_LANGUAGES, filterLanguages, detectBrowserLanguage } from '../context/LanguageContext';
import { CloudInfrastructureModal } from './CloudInfrastructureModal';
import { Channel } from '../types/video';
import {
  showAdPrivacyOptionsForm,
  subscribePrivacyOptionsRequired,
} from '../services/admobService';
import {
  VIO_SOUND_CATALOG,
  VioSoundId,
  VioSoundPreferences,
  getVioSoundPreferences,
  previewVioSound,
  saveVioSoundPreference,
  stopVioSoundPreview,
} from '../services/vioSoundService';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  onClearHistory?: () => void;
  onOpenProfile?: () => void;
  onOpenAuth?: () => void;
  onPreferencesChange?: () => void;
  isChannelVerified?: boolean;
  blockedChannelIds?: string[];
  channelsMap?: Record<string, Channel>;
  onUnblockChannel?: (channelId: string) => void;
  onDeleteAccount?: () => Promise<void>;
  initialTab?: 'account' | 'playback' | 'notifications' | 'privacy' | 'appearance';
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  isDarkMode,
  onToggleDarkMode,
  onClearHistory,
  onOpenProfile,
  onOpenAuth,
  onPreferencesChange,
  isChannelVerified = false,
  blockedChannelIds = [],
  channelsMap = {},
  onUnblockChannel,
  onDeleteAccount,
  initialTab = 'account',
}) => {
  const { currentUser, userProfile, signOutUser } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const [langQuery, setLangQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'account' | 'playback' | 'notifications' | 'privacy' | 'appearance'>(initialTab);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [adPrivacyOptionsRequired, setAdPrivacyOptionsRequired] = useState(false);

  useEffect(() => {
    return subscribePrivacyOptionsRequired(setAdPrivacyOptionsRequired);
  }, []);

  // Playback settings
  const [autoplayNext, setAutoplayNext] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_autoplay') !== 'false';
  });
  const [defaultQuality, setDefaultQuality] = useState<string>(() => {
    const saved = localStorage.getItem('vio_pref_quality');
    if (saved === '1080p') return '1080p HD';
    if (saved === '720p') return '720p HD';
    if (saved === '1440p' || saved === '4K UHD') return '1080p HD';
    return saved || 'Auto';
  });
  const [ambientMode, setAmbientMode] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_ambient') !== 'false';
  });
  const [subtitlesEnabled, setSubtitlesEnabled] = useState<boolean>(() => {
    return (localStorage.getItem('vio_streaming_subtitles_enabled') || localStorage.getItem('vio_pref_subtitles')) === 'true';
  });

  // Notification settings
  const [notifyUploads, setNotifyUploads] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_notify_uploads') !== 'false';
  });
  const [notifyReplies, setNotifyReplies] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_notify_replies') !== 'false';
  });
  const [notifyMilestones, setNotifyMilestones] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_notify_milestones') !== 'false';
  });
  const [notifySound, setNotifySound] = useState<boolean>(() => {
    return getVioSoundPreferences().notificationsEnabled;
  });
  const [soundPrefs, setSoundPrefs] = useState<VioSoundPreferences>(() => getVioSoundPreferences());
  const [previewingSoundId, setPreviewingSoundId] = useState<VioSoundId | null>(null);
  const [soundNotice, setSoundNotice] = useState<string | null>(null);

  // Privacy settings
  const [saveHistory, setSaveHistory] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_save_history') !== 'false';
  });
  const [restrictedMode, setRestrictedMode] = useState<boolean>(() => {
    return localStorage.getItem('vio_pref_restricted_mode') === 'true';
  });
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [showInfra, setShowInfra] = useState<boolean>(false);
  const [avatarFailed, setAvatarFailed] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      stopVioSoundPreview();
      setPreviewingSoundId(null);
      return;
    }
    setActiveTab(initialTab);
    const fresh = getVioSoundPreferences();
    setSoundPrefs(fresh);
    setNotifySound(fresh.notificationsEnabled);
  }, [isOpen, initialTab]);

  useEffect(() => {
    return () => {
      stopVioSoundPreview();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showInfra) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showInfra, onClose]);

  if (!isOpen) return null;

  const updateSoundPref = <K extends keyof VioSoundPreferences>(
    key: K,
    value: VioSoundPreferences[K],
    label?: string
  ) => {
    saveVioSoundPreference(key, value);
    setSoundPrefs((prev) => ({ ...prev, [key]: value }));
    if (key === 'notificationsEnabled') {
      setNotifySound(Boolean(value));
    }
    showSavedBadge(label || 'Sound preference updated');
  };

  const handleTogglePreview = (id: VioSoundId) => {
    setSoundNotice(null);
    const result = previewVioSound(id, () => {
      setPreviewingSoundId((curr) => (curr === id ? null : curr));
    });
    if (result === 'playing') {
      setPreviewingSoundId(id);
    } else if (result === 'stopped') {
      setPreviewingSoundId(null);
    } else if (result === 'blocked-by-call') {
      setPreviewingSoundId(null);
      setSoundNotice('Sound previews are paused during an active call.');
    } else {
      setPreviewingSoundId(null);
      setSoundNotice('Unable to play audio preview on this device.');
    }
  };

  const showSavedBadge = (msg = 'Preference saved') => {
    setSavedFeedback(msg);
    onPreferencesChange?.();
    setTimeout(() => setSavedFeedback(null), 2000);
  };

  const handleAutoplayToggle = () => {
    const next = !autoplayNext;
    setAutoplayNext(next);
    localStorage.setItem('vio_pref_autoplay', String(next));
    showSavedBadge('Autoplay setting updated');
  };

  const handleQualityChange = (q: string) => {
    setDefaultQuality(q);
    localStorage.setItem('vio_pref_quality', q);
    showSavedBadge(`Default quality set to ${q}`);
  };

  const handleAmbientToggle = () => {
    const next = !ambientMode;
    setAmbientMode(next);
    localStorage.setItem('vio_pref_ambient', String(next));
    showSavedBadge('Ambient lighting updated');
  };

  const handleSubtitlesToggle = () => {
    const next = !subtitlesEnabled;
    setSubtitlesEnabled(next);
    localStorage.setItem('vio_streaming_subtitles_enabled', String(next));
    localStorage.setItem('vio_pref_subtitles', String(next));
    showSavedBadge('Captions default updated');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
      />

      {/* Settings Modal Window */}
      <div className="relative z-10 flex flex-col md:flex-row w-full max-w-3xl max-h-[92vh] bg-[var(--surface)] rounded-3xl border border-[var(--ink-faint)] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 text-[var(--ink)]">
        
        {/* Left Navigation Tabs (YouTube style) */}
        <aside className="w-full md:w-64 bg-[var(--bg)] border-b md:border-b-0 md:border-r border-[var(--ink-faint)] p-4 shrink-0 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 mb-2 border-b border-[var(--ink-faint)]">
              <div className="flex items-center gap-2">
                <Sliders className="h-5 w-5 text-red-500" />
                <h2 className="text-base font-bold text-[var(--ink)]">Settings</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="md:hidden h-10 w-10 flex items-center justify-center rounded-xl text-[var(--ink-medium)] hover:bg-[var(--ink-faint)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible pb-2 md:pb-0 scrollbar-none">
              <button
                type="button"
                onClick={() => setActiveTab('account')}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'account'
                    ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                    : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <User className="h-4 w-4 shrink-0" />
                <span>Account</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('playback')}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'playback'
                    ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                    : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Play className="h-4 w-4 shrink-0" />
                <span>Playback & Performance</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('notifications')}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'notifications'
                    ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                    : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Bell className="h-4 w-4 shrink-0" />
                <span>Notifications</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('privacy')}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'privacy'
                    ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                    : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Shield className="h-4 w-4 shrink-0" />
                <span>Privacy & History</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('appearance')}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'appearance'
                    ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                    : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Palette className="h-4 w-4 shrink-0" />
                <span>Appearance</span>
              </button>
            </nav>
          </div>

          <div className="hidden md:block pt-4 border-t border-[var(--ink-faint)] text-[11px] text-[var(--ink-medium)]">
            Vio streaming v2.4 · 2026
          </div>
        </aside>

        {/* Right Content Area */}
        <main className="flex-1 flex flex-col overflow-y-auto p-4 sm:p-6 min-h-[420px]">
          {/* Header Action Bar */}
          <div className="flex items-center justify-between pb-4 mb-4 border-b border-[var(--ink-faint)]">
            <div>
              <h3 className="text-lg font-bold text-[var(--ink)] capitalize">
                {activeTab === 'playback' ? 'Playback Controls & Quality' : activeTab}
              </h3>
              <p className="text-xs text-[var(--ink-medium)]">
                Manage your viewing experience and personalization settings
              </p>
            </div>
            
            <div className="flex items-center gap-2">
              {savedFeedback && (
                <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 font-semibold animate-in fade-in">
                  <Check className="h-3.5 w-3.5" />
                  {savedFeedback}
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="hidden md:flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--ink-faint)] hover:text-[var(--ink)] transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* TAB 1: ACCOUNT */}
          {activeTab === 'account' && (
            <div className="space-y-5">
              {currentUser ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-14 w-14 rounded-full overflow-hidden ring-2 ring-[#155EEF]/40 shrink-0 bg-[#155EEF]/15 flex items-center justify-center">
                      {avatarFailed || !(userProfile?.photoURL || currentUser.photoURL) ? (
                        <span className="text-lg font-bold text-[#155EEF] dark:text-[#00CFE8]">
                          {(userProfile?.displayName || currentUser.displayName || 'V').charAt(0).toUpperCase()}
                        </span>
                      ) : (
                        <img
                          src={userProfile?.photoURL || currentUser.photoURL || ''}
                          alt="Avatar"
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarFailed(true)}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-[var(--ink)] truncate">
                        {userProfile?.displayName || currentUser.displayName || 'Creator'}
                      </div>
                      <div className="text-xs text-[var(--ink-medium)] truncate">
                        {userProfile?.handle ? `${userProfile.handle} · ${currentUser.email}` : currentUser.email}
                      </div>
                      {isChannelVerified ? (
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                          <Check className="h-3 w-3" />
                          Verified Creator
                        </div>
                      ) : (
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#155EEF] dark:text-[#00CFE8] bg-[#155EEF]/10 px-2 py-0.5 rounded-md">
                          Signed In Account
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenProfile();
                        }}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[var(--ink-faint)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ink-faint)] cursor-pointer"
                      >
                        Edit Profile
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        signOutUser();
                        showSavedBadge('Signed out successfully');
                      }}
                      className="min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] text-center">
                  <div className="h-12 w-12 mx-auto mb-3 rounded-full bg-[#155EEF] text-white flex items-center justify-center shadow-lg">
                    <User className="h-6 w-6" />
                  </div>
                  <h4 className="text-base font-bold text-[var(--ink)]">Sign in to your Vio streaming account</h4>
                  <p className="mt-1 max-w-sm mx-auto text-xs text-[var(--ink-medium)]">
                    Follow channels, save favorites to watch later, like videos, and upload 4K content to Vio streaming Studio.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuth?.();
                    }}
                    className="mt-4 min-h-[42px] px-5 py-2 rounded-full bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
                  >
                    Sign in to Vio streaming
                  </button>
                </div>
              )}

              {/* Channel & Membership Cards */}
              <div className="space-y-3">
                <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] hover:bg-[var(--card-hover)] transition-colors">
                  <div>
                    <div className="text-xs font-semibold text-[var(--ink)]">Channel Monetization &amp; Ledger</div>
                    <div className="text-[11px] text-[var(--ink-medium)]">Track your earnings &amp; payout history in Studio</div>
                  </div>
                  <span className="text-xs font-bold text-[#155EEF] dark:text-[#00CFE8]">
                    {currentUser ? 'Available in Studio' : 'Sign in required'}
                  </span>
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--bg)] hover:bg-[var(--card-hover)] transition-colors">
                  <div>
                    <div className="text-xs font-semibold text-[var(--ink)]">Connected Services &amp; Cloud</div>
                    <div className="text-[11px] text-[var(--ink-medium)]">Vio streaming Cloud Storage &amp; HLS Encoding</div>
                  </div>
                  <span className="text-xs text-[var(--ink-medium)]">Configured</span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PLAYBACK & PERFORMANCE */}
          {activeTab === 'playback' && (
            <div className="space-y-4">
              {/* Autoplay Next */}
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Autoplay Next Video</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Automatically stream recommended video when one finishes</div>
                </div>
                <button
                  type="button"
                  onClick={handleAutoplayToggle}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    autoplayNext ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      autoplayNext ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Default Quality Selector */}
              <div className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-2">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Default Video Streaming Quality</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Preferred playback resolution on Wi-Fi and high-speed broadband</div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
                  {['Auto', '1080p HD', '720p HD', '480p', '360p'].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleQualityChange(q)}
                      className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                        defaultQuality === q
                          ? 'border-[#155EEF] bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8]'
                          : 'border-[var(--ink-faint)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              {/* Ambient Lighting Mode */}
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Ambient Glow / Cinema Mode</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Diffuse player glow around video frame for immersive cinema viewing</div>
                </div>
                <button
                  type="button"
                  onClick={handleAmbientToggle}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    ambientMode ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      ambientMode ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Captions / Subtitles */}
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Always Show Closed Captions</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Automatically display subtitles whenever available</div>
                </div>
                <button
                  type="button"
                  onClick={handleSubtitlesToggle}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    subtitlesEnabled ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      subtitlesEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Cloud Infrastructure & CDN Edge Status */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)] flex items-center gap-1.5">
                    <Server className="h-3.5 w-3.5 text-[#155EEF] dark:text-[#00CFE8] shrink-0" />
                    <span>Cloud Streaming & HLS Transcoding</span>
                  </div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Adaptive bitrate ladder (360p–1080p) & storage inspection</div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInfra(true)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--ink)] text-[var(--bg)] hover:opacity-90 text-xs font-semibold shadow-xs transition-opacity shrink-0 cursor-pointer"
                >
                  View Cloud Stats
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Followed Channels Uploads</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Get notified when creators you follow release new videos or reels</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifyUploads;
                    setNotifyUploads(next);
                    localStorage.setItem('vio_pref_notify_uploads', String(next));
                    showSavedBadge();
                  }}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    notifyUploads ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      notifyUploads ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Replies & Comments Mentions</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Receive alerts when someone replies to your comment or tags your handle</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifyReplies;
                    setNotifyReplies(next);
                    localStorage.setItem('vio_pref_notify_replies', String(next));
                    showSavedBadge();
                  }}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    notifyReplies ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      notifyReplies ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Studio Milestone Alerts</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Celebrate follower milestones, 1K/10K view peaks, and earnings milestones</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifyMilestones;
                    setNotifyMilestones(next);
                    localStorage.setItem('vio_pref_notify_milestones', String(next));
                    showSavedBadge();
                  }}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    notifyMilestones ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      notifyMilestones ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {notifySound ? (
                      <Volume2 className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8] shrink-0 mt-0.5" />
                    ) : (
                      <VolumeX className="h-4 w-4 text-[var(--ink-medium)] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="text-xs font-bold text-[var(--ink)]">Notification Chimes &amp; Sounds</div>
                      <div className="text-[11px] text-[var(--ink-medium)]">
                        Play VIO audio alerts for messages, subscribers, and uploads. Automatically paused during active calls.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Toggle notification sounds"
                    onClick={() => updateSoundPref('notificationsEnabled', !notifySound, !notifySound ? 'Notification sounds enabled' : 'Notification sounds muted')}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                      notifySound ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        notifySound ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Volume slider */}
                <div className="space-y-1.5 pt-2 border-t border-[var(--ink-faint)]">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--ink)]">App Sound Volume</span>
                    <span className="font-mono text-[var(--ink-medium)]">{Math.round(soundPrefs.volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(soundPrefs.volume * 100)}
                    onChange={(e) => updateSoundPref('volume', Number(e.target.value) / 100, `Volume set to ${e.target.value}%`)}
                    className="w-full accent-[#155EEF] cursor-pointer"
                    aria-label="App sound volume"
                  />
                </div>

                {/* Individual event sound toggles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--ink-faint)]">
                  {[
                    { key: 'appOpeningEnabled' as const, label: 'App Opening Sound' },
                    { key: 'callSoundsEnabled' as const, label: 'Call Ringtone & Cues' },
                    { key: 'messageSoundEnabled' as const, label: 'New Message Chime' },
                    { key: 'subscriberSoundEnabled' as const, label: 'New Subscriber Alert' },
                    { key: 'videoSoundEnabled' as const, label: 'New Video Alert' },
                  ].map((item) => {
                    const checked = soundPrefs[item.key];
                    const disabledByMaster =
                      !notifySound &&
                      (item.key === 'messageSoundEnabled' ||
                        item.key === 'subscriberSoundEnabled' ||
                        item.key === 'videoSoundEnabled');
                    return (
                      <button
                        key={item.key}
                        type="button"
                        disabled={disabledByMaster}
                        onClick={() => updateSoundPref(item.key, !checked)}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-[11px] font-semibold transition-colors ${
                          disabledByMaster
                            ? 'opacity-45 border-[var(--ink-faint)] cursor-not-allowed'
                            : checked
                              ? 'border-[#155EEF]/40 bg-[#155EEF]/8 text-[var(--ink)] cursor-pointer'
                              : 'border-[var(--ink-faint)] bg-[var(--surface)] text-[var(--ink-medium)] cursor-pointer hover:bg-[var(--card-hover)]'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            checked && !disabledByMaster ? 'bg-[#155EEF] dark:bg-[#00CFE8]' : 'bg-[var(--ink-faint)]'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* VIO Original Sound Library & Interactive Previews */}
              <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Music className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                    <div>
                      <div className="text-xs font-bold text-[var(--ink)]">VIO Original Sound Identity</div>
                      <div className="text-[11px] text-[var(--ink-medium)]">
                        Preview every original synthesized audio file (44.1 kHz stereo)
                      </div>
                    </div>
                  </div>
                </div>

                {soundNotice && (
                  <div className="text-[11px] font-medium text-amber-600 dark:text-amber-400 bg-amber-500/10 px-3 py-2 rounded-xl">
                    {soundNotice}
                  </div>
                )}

                <div className="space-y-2">
                  {VIO_SOUND_CATALOG.map((asset) => {
                    const isPlaying = previewingSoundId === asset.id;
                    const isHero = asset.id === 'signature-logo';
                    return (
                      <div
                        key={asset.id}
                        className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
                          isHero
                            ? 'border-[#155EEF]/45 bg-[#155EEF]/8'
                            : 'border-[var(--ink-faint)] bg-[var(--surface)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-[var(--ink)] truncate">{asset.label}</span>
                            <span className="text-[10px] font-mono text-[var(--ink-medium)] shrink-0">
                              {asset.durationLabel}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--ink-medium)] truncate">{asset.description}</div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleTogglePreview(asset.id)}
                          aria-label={isPlaying ? `Stop ${asset.label}` : `Preview ${asset.label}`}
                          className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                            isPlaying
                              ? 'bg-rose-500 text-white hover:bg-rose-600'
                              : isHero
                                ? 'bg-[#155EEF] text-white hover:bg-[#0F4ACC]'
                                : 'border border-[var(--ink-faint)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                          }`}
                        >
                          {isPlaying ? (
                            <>
                              <Square className="h-3 w-3 fill-current" />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3 fill-current" />
                              <span>Play</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: PRIVACY & HISTORY */}
          {activeTab === 'privacy' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Keep Watch History</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Record videos you watch to resume later and improve recommendations</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !saveHistory;
                    setSaveHistory(next);
                    localStorage.setItem('vio_pref_save_history', String(next));
                    showSavedBadge();
                  }}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    saveHistory ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      saveHistory ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Clear Watch History</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Wipe all previously viewed clips from your local history</div>
                </div>
                {onClearHistory && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearHistory();
                      showSavedBadge('History cleared');
                    }}
                    className="min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/40 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear All
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)]">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Restricted Mode (Safe Search)</div>
                  <div className="text-[11px] text-[var(--ink-medium)]">Hide mature or 18+ flagged content from your feed and search results</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !restrictedMode;
                    setRestrictedMode(next);
                    localStorage.setItem('vio_pref_restricted_mode', String(next));
                    showSavedBadge();
                  }}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    restrictedMode ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      restrictedMode ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Blocked Creators Management */}
              <div className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
                    <Ban className="h-4 w-4 text-rose-500" />
                    <span>Blocked Channels ({blockedChannelIds.length})</span>
                  </div>
                </div>
                {blockedChannelIds.length === 0 ? (
                  <p className="text-[11px] text-[var(--ink-medium)]">
                    No blocked channels. You can block channels directly from their channel page.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {blockedChannelIds.map((chId) => {
                      const ch = channelsMap[chId];
                      return (
                        <div
                          key={chId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-[var(--ink)] truncate">
                            {ch?.name || chId}
                          </span>
                          {onUnblockChannel && (
                            <button
                              type="button"
                              onClick={() => {
                                onUnblockChannel(chId);
                                showSavedBadge('Channel unblocked');
                              }}
                              className="text-[11px] font-bold text-[#155EEF] dark:text-[#00CFE8] hover:underline shrink-0 cursor-pointer"
                            >
                              Unblock
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Privacy Policy & Terms Links */}
              <div className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
                  <FileText className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                  <span>Legal &amp; Safety Policies</span>
                </div>
                <div className="flex items-center gap-4 text-xs font-semibold">
                  <a
                    href="/privacy-policy.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#155EEF] dark:text-[#00CFE8] hover:underline"
                  >
                    Privacy Policy
                  </a>
                  <a
                    href="/terms.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#155EEF] dark:text-[#00CFE8] hover:underline"
                  >
                    Terms of Service
                  </a>
                </div>
              </div>

              {/* Google UMP Ad Privacy Choices (shown only when required on native Android/iOS) */}
              {adPrivacyOptionsRequired && (
                <div className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--ink-faint)] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-[var(--ink)] flex items-center gap-1.5">
                      <Shield className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                      <span>Ad Privacy Choices</span>
                    </div>
                    <p className="text-[11px] text-[var(--ink-medium)]">
                      Review or update your Google advertising consent preferences at any time.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const opened = await showAdPrivacyOptionsForm();
                      if (opened) showSavedBadge('Ad privacy choices updated');
                    }}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#155EEF]/40 text-xs font-bold text-[#155EEF] dark:text-[#00CFE8] hover:bg-[#155EEF]/10 shrink-0 cursor-pointer"
                  >
                    Manage Consent
                  </button>
                </div>
              )}

              {/* Account Deletion */}
              {currentUser && onDeleteAccount ? (
                <div className="p-3.5 rounded-xl bg-rose-500/5 border border-rose-500/25 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-rose-500 flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>Delete Account</span>
                      </div>
                      <p className="text-[11px] text-[var(--ink-medium)]">
                        Permanently remove your profile, channel metadata, and Firebase Authentication account.
                      </p>
                    </div>
                    {!confirmDeleteAccount && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setConfirmDeleteAccount(true);
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-rose-500/40 text-xs font-bold text-rose-500 hover:bg-rose-500/10 shrink-0 cursor-pointer"
                      >
                        Delete Account
                      </button>
                    )}
                  </div>

                  {deleteError && (
                    <div className="text-[11px] text-rose-500 font-semibold">{deleteError}</div>
                  )}

                  {confirmDeleteAccount && (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-rose-500/20">
                      <span className="text-[11px] text-[var(--ink)] mr-auto">
                        This action cannot be undone. Proceed?
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAccount(false)}
                        disabled={deletingAccount}
                        className="min-h-[34px] px-3 py-1 rounded-lg border border-[var(--ink-faint)] text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={deletingAccount}
                        onClick={async () => {
                          setDeletingAccount(true);
                          setDeleteError(null);
                          try {
                            await onDeleteAccount();
                            setConfirmDeleteAccount(false);
                            onClose();
                          } catch (err: any) {
                            setDeleteError(err?.message || 'Could not delete account. Please sign in again and retry.');
                          } finally {
                            setDeletingAccount(false);
                          }
                        }}
                        className="min-h-[34px] px-3.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                      >
                        {deletingAccount ? 'Deleting...' : 'Confirm Permanent Deletion'}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-rose-500/5 border border-rose-500/25 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-rose-500 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Delete Account</span>
                    </div>
                    <p className="text-[11px] text-[var(--ink-medium)]">
                      Sign in to verify ownership before permanently deleting your Vio streaming account and associated data.
                    </p>
                  </div>
                  {onOpenAuth && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAuth();
                      }}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#155EEF] text-white text-xs font-bold hover:bg-[#0F4ACC] shrink-0 cursor-pointer"
                    >
                      Sign in to delete account
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: APPEARANCE */}
          {activeTab === 'appearance' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
                <div className="text-xs font-bold text-[var(--ink)]">Visual Interface Theme</div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isDarkMode) onToggleDarkMode();
                      showSavedBadge('Dark theme enabled');
                    }}
                    className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      isDarkMode
                        ? 'border-[#155EEF] bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8]'
                        : 'border-[var(--ink-faint)] hover:bg-[var(--card-hover)] text-[var(--ink)]'
                    }`}
                  >
                    <Moon className="h-5 w-5" />
                    <div>
                      <div className="text-xs font-bold">Dark Theme</div>
                      <div className="text-[10px] text-[var(--ink-medium)]">Night cinema contrast</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (isDarkMode) onToggleDarkMode();
                      showSavedBadge('Light theme enabled');
                    }}
                    className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      !isDarkMode
                        ? 'border-[#155EEF] bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8]'
                        : 'border-[var(--ink-faint)] hover:bg-[var(--card-hover)] text-[var(--ink)]'
                    }`}
                  >
                    <Sun className="h-5 w-5 text-amber-500" />
                    <div>
                      <div className="text-xs font-bold">Light Theme</div>
                      <div className="text-[10px] text-[var(--ink-medium)]">Clean day contrast</div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
                    <Globe className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                    <span>{t('nav.language', 'Language')} &amp; Region ({APP_LANGUAGES.length})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const detected = detectBrowserLanguage();
                      const opt = APP_LANGUAGES.find((l) => l.code === detected);
                      setLanguage(detected);
                      showSavedBadge(`Auto-detected: ${opt?.nativeLabel || detected}`);
                    }}
                    className="text-[11px] font-semibold text-[#155EEF] dark:text-[#00CFE8] hover:underline cursor-pointer"
                  >
                    Auto-detect
                  </button>
                </div>
                <p className="text-[11px] text-[var(--ink-medium)]">
                  Search by country or language to use Vio streaming in your native script.
                </p>
                <input
                  type="text"
                  value={langQuery}
                  onChange={(e) => setLangQuery(e.target.value)}
                  placeholder="Search country or language (e.g. India, Brazil, Japan, Arabic)..."
                  className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3.5 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                  {filterLanguages(langQuery).map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        setLanguage(opt.code);
                        showSavedBadge(`Language set to ${opt.nativeLabel}`);
                      }}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        language === opt.code
                          ? 'border-[#155EEF] bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8]'
                          : 'border-[var(--ink-faint)] hover:bg-[var(--card-hover)] text-[var(--ink)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{opt.nativeLabel}</div>
                        <div className="text-[10px] text-[var(--ink-medium)] truncate">
                          {opt.label} · {opt.country}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[var(--surface)] shrink-0">
                        {opt.shortCode}
                      </span>
                    </button>
                  ))}
                  {filterLanguages(langQuery).length === 0 && (
                    <div className="col-span-full py-6 text-center text-xs text-[var(--ink-medium)]">
                      No matching language found for "{langQuery}"
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Cloud Infrastructure & CDN Edge Status Modal */}
      <CloudInfrastructureModal
        isOpen={showInfra}
        onClose={() => setShowInfra(false)}
      />
    </div>
  );
};
