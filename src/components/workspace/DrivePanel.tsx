import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  HardDrive,
  Folder,
  FolderPlus,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Star,
  Trash2,
  Users,
  Upload,
  RefreshCw,
  Search,
  Download,
  ExternalLink,
  Pencil,
  RotateCcw,
  ChevronRight,
  AlertCircle,
  X,
} from 'lucide-react';
import {
  DriveAbout,
  DriveFileItem,
  createDriveFolder,
  deleteDriveFilePermanently,
  downloadDriveFile,
  fetchDriveAbout,
  formatDriveBytes,
  friendlyDriveMimeType,
  isDriveFolder,
  listDriveFiles,
  renameDriveFile,
  setDriveFileStarred,
  setDriveFileTrashed,
  uploadDriveFile,
} from '../../services/googleDriveService';
import { WorkspaceApiError } from '../../services/googleWorkspaceAuth';
import { ConfirmDialogState } from './WorkspaceConfirmModal';

interface DrivePanelProps {
  accessToken: string;
  onAuthExpired: () => void;
  requestConfirm: (dialog: ConfirmDialogState) => void;
  onNotice: (message: string, tone?: 'success' | 'error') => void;
}

type DriveViewMode = 'myDrive' | 'starred' | 'shared' | 'trash';

interface BreadcrumbItem {
  id: string;
  name: string;
}

function renderDriveIcon(file: DriveFileItem) {
  if (isDriveFolder(file)) {
    return <Folder className="h-5 w-5 text-[#155EEF] dark:text-[#00CFE8]" />;
  }
  if (file.mimeType.startsWith('video/')) {
    return <Film className="h-5 w-5 text-[#713BFF]" />;
  }
  if (file.mimeType.startsWith('image/')) {
    return <ImageIcon className="h-5 w-5 text-emerald-500" />;
  }
  if (file.mimeType.startsWith('audio/')) {
    return <Music className="h-5 w-5 text-amber-500" />;
  }
  return <FileText className="h-5 w-5 text-[var(--ink-medium)]" />;
}

export const DrivePanel: React.FC<DrivePanelProps> = ({
  accessToken,
  onAuthExpired,
  requestConfirm,
  onNotice,
}) => {
  const [about, setAbout] = useState<DriveAbout | null>(null);
  const [viewMode, setViewMode] = useState<DriveViewMode>('myDrive');
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([{ id: 'root', name: 'My Drive' }]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const [renameTarget, setRenameTarget] = useState<DriveFileItem | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

  const handleApiError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof WorkspaceApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error && err.message ? err.message : fallback);
    },
    [onAuthExpired]
  );

  const loadAbout = useCallback(async () => {
    try {
      const info = await fetchDriveAbout(accessToken);
      setAbout(info);
    } catch (err) {
      handleApiError(err, 'Could not load Google Drive quota.');
    }
  }, [accessToken, handleApiError]);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listDriveFiles(accessToken, {
        view: viewMode,
        parentId: currentFolder.id,
        query: appliedQuery,
        pageSize: 50,
      });
      setFiles(res.files);
    } catch (err) {
      handleApiError(err, 'Could not load Google Drive files.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, viewMode, currentFolder.id, appliedQuery, handleApiError]);

  useEffect(() => {
    void loadAbout();
  }, [loadAbout]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const handleFilePicked = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;

    requestConfirm({
      title: `Upload "${picked.name}" to Google Drive?`,
      description: `The file will be uploaded into "${currentFolder.name}".`,
      confirmLabel: 'Upload file',
      details: [`Size: ${formatDriveBytes(picked.size)}`, `Type: ${picked.type || 'Binary file'}`],
      onConfirm: async () => {
        await uploadDriveFile(accessToken, picked, currentFolder.id);
        onNotice(`Uploaded "${picked.name}" to Google Drive.`, 'success');
        void loadFiles();
        void loadAbout();
      },
    });
  };

  const triggerCreateFolder = () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    requestConfirm({
      title: `Create folder "${trimmed}"?`,
      description: `This creates a new folder inside "${currentFolder.name}" in Google Drive.`,
      confirmLabel: 'Create folder',
      onConfirm: async () => {
        await createDriveFolder(accessToken, trimmed, currentFolder.id);
        setNewFolderName('');
        setNewFolderOpen(false);
        onNotice(`Folder "${trimmed}" created.`, 'success');
        void loadFiles();
      },
    });
  };

  const triggerRename = () => {
    if (!renameTarget || !renameValue.trim()) return;
    const nextName = renameValue.trim();
    requestConfirm({
      title: 'Rename Drive item?',
      description: `Rename "${renameTarget.name}" to "${nextName}".`,
      confirmLabel: 'Rename',
      onConfirm: async () => {
        await renameDriveFile(accessToken, renameTarget.id, nextName);
        setRenameTarget(null);
        setRenameValue('');
        onNotice(`Renamed to "${nextName}".`, 'success');
        void loadFiles();
      },
    });
  };

  const triggerToggleStar = (file: DriveFileItem) => {
    const nextStarred = !file.starred;
    requestConfirm({
      title: nextStarred ? 'Star Drive item?' : 'Remove star from Drive item?',
      description: `${nextStarred ? 'Add star to' : 'Remove star from'} "${file.name}".`,
      confirmLabel: nextStarred ? 'Star' : 'Unstar',
      onConfirm: async () => {
        await setDriveFileStarred(accessToken, file.id, nextStarred);
        onNotice(nextStarred ? 'Added to Starred.' : 'Removed from Starred.', 'success');
        void loadFiles();
      },
    });
  };

  const triggerTrashOrRestore = (file: DriveFileItem) => {
    const isTrashed = viewMode === 'trash' || Boolean(file.trashed);
    requestConfirm({
      title: isTrashed ? `Restore "${file.name}"?` : `Move "${file.name}" to Trash?`,
      description: isTrashed
        ? 'This item will be restored from Google Drive Trash.'
        : 'You can restore this item later from Google Drive Trash.',
      confirmLabel: isTrashed ? 'Restore' : 'Move to Trash',
      tone: isTrashed ? 'primary' : 'danger',
      onConfirm: async () => {
        await setDriveFileTrashed(accessToken, file.id, !isTrashed);
        onNotice(isTrashed ? 'Item restored.' : 'Moved to Trash.', 'success');
        void loadFiles();
      },
    });
  };

  const triggerDeletePermanently = (file: DriveFileItem) => {
    requestConfirm({
      title: `Permanently delete "${file.name}"?`,
      description: 'This cannot be undone and the file will be removed from Google Drive forever.',
      confirmLabel: 'Delete forever',
      tone: 'danger',
      onConfirm: async () => {
        await deleteDriveFilePermanently(accessToken, file.id);
        onNotice(`Permanently deleted "${file.name}".`, 'success');
        void loadFiles();
        void loadAbout();
      },
    });
  };

  const handleDownload = async (file: DriveFileItem) => {
    try {
      await downloadDriveFile(accessToken, file);
      onNotice(`Downloading "${file.name}"...`, 'success');
    } catch (err) {
      handleApiError(err, 'Could not download file.');
    }
  };

  const quotaLimit = Number(about?.storageQuota?.limit || 0);
  const quotaUsage = Number(about?.storageQuota?.usage || 0);
  const quotaPercent = quotaLimit > 0 ? Math.min(100, Math.round((quotaUsage / quotaLimit) * 100)) : 0;

  const navButtons: Array<{ id: DriveViewMode; label: string; icon: React.ReactNode }> = [
    { id: 'myDrive', label: 'My Drive', icon: <HardDrive className="h-4 w-4" /> },
    { id: 'starred', label: 'Starred', icon: <Star className="h-4 w-4" /> },
    { id: 'shared', label: 'Shared with me', icon: <Users className="h-4 w-4" /> },
    { id: 'trash', label: 'Trash', icon: <Trash2 className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        onChange={handleFilePicked}
        className="hidden"
      />

      {/* Top toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQuery(searchInput);
          }}
          className="relative flex-1 max-w-xl"
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-medium)]" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search Google Drive files..."
            className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] py-2 pl-9 pr-9 text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setAppliedQuery('');
              }}
              aria-label="Clear Drive search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadFiles();
              void loadAbout();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setNewFolderOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New folder
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110 px-4 py-2 text-xs font-semibold text-white shadow-sm cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-600 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
          <button
            type="button"
            onClick={() => void loadFiles()}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] gap-4">
        {/* Drive sidebar */}
        <div className="space-y-4">
          <div className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navButtons.map((btn) => {
              const active = viewMode === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setViewMode(btn.id);
                    setAppliedQuery('');
                    setSearchInput('');
                    if (btn.id === 'myDrive') {
                      setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
                    }
                  }}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8] font-semibold'
                      : 'text-[var(--ink)]/85 hover:bg-[var(--card-hover)]'
                  }`}
                >
                  {btn.icon}
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>

          {about?.storageQuota && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-3 space-y-2">
              <div className="text-xs font-semibold text-[var(--ink)]">Storage</div>
              <div className="h-1.5 rounded-full bg-[var(--ink-faint)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#155EEF] to-[#00CFE8]"
                  style={{ width: `${quotaPercent}%` }}
                />
              </div>
              <div className="text-[11px] text-[var(--ink-medium)]">
                {formatDriveBytes(quotaUsage)} used
                {quotaLimit > 0 ? ` of ${formatDriveBytes(quotaLimit)}` : ''}
              </div>
            </div>
          )}
        </div>

        {/* File list */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] overflow-hidden">
          {viewMode === 'myDrive' && !appliedQuery && (
            <div className="flex flex-wrap items-center gap-1 px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-xs">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.id}>
                  {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-[var(--ink-medium)]" />}
                  <button
                    type="button"
                    onClick={() => setBreadcrumbs((prev) => prev.slice(0, idx + 1))}
                    className={`rounded-md px-1.5 py-0.5 cursor-pointer ${
                      idx === breadcrumbs.length - 1
                        ? 'font-bold text-[var(--ink)]'
                        : 'text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              ))}
            </div>
          )}

          {loading ? (
            <div className="divide-y divide-[var(--border-subtle)]">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="flex items-center gap-3 p-4 animate-pulse">
                  <div className="h-5 w-5 rounded bg-[var(--ink-faint)]" />
                  <div className="h-4 flex-1 rounded bg-[var(--ink-faint)]" />
                  <div className="h-3 w-20 rounded bg-[var(--ink-faint)]" />
                </div>
              ))}
            </div>
          ) : files.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
              <HardDrive className="h-10 w-10 text-[var(--ink-medium)] mb-3" />
              <p className="text-sm font-semibold text-[var(--ink)]">No files found</p>
              <p className="text-xs text-[var(--ink-medium)] mt-1">
                {appliedQuery
                  ? 'No Google Drive files matched your search.'
                  : 'Upload a file or create a folder to get started.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-xs text-[var(--ink-medium)]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Name</th>
                    <th className="hidden sm:table-cell px-4 py-2.5 font-semibold">Type</th>
                    <th className="hidden md:table-cell px-4 py-2.5 font-semibold">Size</th>
                    <th className="hidden lg:table-cell px-4 py-2.5 font-semibold">Modified</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {files.map((file) => {
                    const folder = isDriveFolder(file);
                    return (
                      <tr key={file.id} className="hover:bg-[var(--card-hover)]/60 transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {renderDriveIcon(file)}
                            {folder && viewMode !== 'trash' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setViewMode('myDrive');
                                  setAppliedQuery('');
                                  setSearchInput('');
                                  setBreadcrumbs((prev) => [...prev, { id: file.id, name: file.name }]);
                                }}
                                className="font-semibold text-[var(--ink)] hover:text-[#155EEF] dark:hover:text-[#00CFE8] truncate text-left cursor-pointer"
                              >
                                {file.name}
                              </button>
                            ) : (
                              <span className="font-medium text-[var(--ink)] truncate">{file.name}</span>
                            )}
                            {file.starred && (
                              <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                            )}
                          </div>
                        </td>
                        <td className="hidden sm:table-cell px-4 py-3 text-xs text-[var(--ink-medium)] whitespace-nowrap">
                          {friendlyDriveMimeType(file.mimeType)}
                        </td>
                        <td className="hidden md:table-cell px-4 py-3 text-xs text-[var(--ink-medium)] whitespace-nowrap">
                          {folder ? '—' : formatDriveBytes(file.size)}
                        </td>
                        <td className="hidden lg:table-cell px-4 py-3 text-xs text-[var(--ink-medium)] whitespace-nowrap">
                          {file.modifiedTime
                            ? new Date(file.modifiedTime).toLocaleDateString([], {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })
                            : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            {file.webViewLink && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open in Google Drive"
                                className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)]"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                            {!folder && (
                              <button
                                type="button"
                                onClick={() => void handleDownload(file)}
                                title="Download / Export"
                                className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => triggerToggleStar(file)}
                              title={file.starred ? 'Remove star' : 'Star item'}
                              className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-amber-500 cursor-pointer"
                            >
                              <Star className={`h-3.5 w-3.5 ${file.starred ? 'fill-amber-400 text-amber-400' : ''}`} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenameTarget(file);
                                setRenameValue(file.name);
                              }}
                              title="Rename"
                              className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerTrashOrRestore(file)}
                              title={viewMode === 'trash' ? 'Restore' : 'Move to Trash'}
                              className="rounded-lg p-1.5 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-rose-500 cursor-pointer"
                            >
                              {viewMode === 'trash' ? (
                                <RotateCcw className="h-3.5 w-3.5" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                            {viewMode === 'trash' && (
                              <button
                                type="button"
                                onClick={() => triggerDeletePermanently(file)}
                                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* New folder modal */}
      {newFolderOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create new Google Drive folder"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-[var(--ink)]">New folder</h3>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name"
              className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="rounded-xl border border-[var(--ink-faint)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={triggerCreateFolder}
                className="rounded-xl bg-[#155EEF] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename modal */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Rename Google Drive item"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-[var(--ink)]">Rename item</h3>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[#155EEF] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-xl border border-[var(--ink-faint)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={triggerRename}
                className="rounded-xl bg-[#155EEF] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Save name
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
