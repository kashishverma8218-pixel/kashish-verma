import { workspaceApiFetch, WorkspaceApiError, clearWorkspaceAccessToken } from './googleWorkspaceAuth';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  iconLink?: string;
  thumbnailLink?: string;
  webViewLink?: string;
  webContentLink?: string;
  trashed?: boolean;
  starred?: boolean;
  parents?: string[];
}

export interface DriveAbout {
  user?: {
    displayName?: string;
    emailAddress?: string;
    photoLink?: string;
  };
  storageQuota?: {
    limit?: string;
    usage?: string;
    usageInDrive?: string;
    usageInDriveTrash?: string;
  };
}

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function isDriveFolder(file: DriveFileItem): boolean {
  return file.mimeType === DRIVE_FOLDER_MIME;
}

export function formatDriveBytes(raw?: string | number): string {
  const num = typeof raw === 'string' ? Number(raw) : raw;
  if (!num || Number.isNaN(num) || num <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = num;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function friendlyDriveMimeType(mimeType: string): string {
  if (mimeType === DRIVE_FOLDER_MIME) return 'Folder';
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (mimeType === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (mimeType === 'application/vnd.google-apps.form') return 'Google Form';
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType.startsWith('video/')) return 'Video';
  if (mimeType.startsWith('image/')) return 'Image';
  if (mimeType.startsWith('audio/')) return 'Audio';
  if (mimeType.startsWith('text/')) return 'Text';
  return 'File';
}

export async function fetchDriveAbout(accessToken: string): Promise<DriveAbout> {
  return workspaceApiFetch<DriveAbout>(
    `${DRIVE_API_BASE}/about?fields=user(displayName,emailAddress,photoLink),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)`,
    accessToken
  );
}

export async function listDriveFiles(
  accessToken: string,
  options: {
    parentId?: string;
    query?: string;
    view?: 'myDrive' | 'starred' | 'shared' | 'trash';
    pageSize?: number;
    pageToken?: string;
  } = {}
): Promise<{ files: DriveFileItem[]; nextPageToken?: string }> {
  const filters: string[] = [];
  const view = options.view || 'myDrive';

  if (view === 'trash') {
    filters.push('trashed = true');
  } else {
    filters.push('trashed = false');
    if (view === 'starred') {
      filters.push('starred = true');
    } else if (view === 'shared') {
      filters.push('sharedWithMe = true');
    } else if (!options.query?.trim()) {
      const parent = escapeDriveQueryValue(options.parentId || 'root');
      filters.push(`'${parent}' in parents`);
    }
  }

  if (options.query?.trim()) {
    filters.push(`name contains '${escapeDriveQueryValue(options.query.trim())}'`);
  }

  const params = new URLSearchParams({
    q: filters.join(' and '),
    pageSize: String(options.pageSize ?? 40),
    orderBy: 'folder,modifiedTime desc',
    fields:
      'nextPageToken,files(id,name,mimeType,size,modifiedTime,iconLink,thumbnailLink,webViewLink,webContentLink,trashed,starred,parents)',
  });

  if (options.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const data = await workspaceApiFetch<{ files?: DriveFileItem[]; nextPageToken?: string }>(
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    accessToken
  );

  return { files: data.files || [], nextPageToken: data.nextPageToken };
}

export async function createDriveFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<DriveFileItem> {
  const body: Record<string, unknown> = {
    name: name.trim(),
    mimeType: DRIVE_FOLDER_MIME,
  };
  if (parentId && parentId !== 'root') {
    body.parents = [parentId];
  }
  return workspaceApiFetch<DriveFileItem>(
    `${DRIVE_API_BASE}/files?fields=id,name,mimeType,modifiedTime,webViewLink,parents`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
}

export async function uploadDriveFile(
  accessToken: string,
  file: File,
  parentId?: string
): Promise<DriveFileItem> {
  const metadata: Record<string, unknown> = {
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
  };
  if (parentId && parentId !== 'root') {
    metadata.parents = [parentId];
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  const response = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink,parents`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    }
  );

  if (!response.ok) {
    if (response.status === 401) {
      clearWorkspaceAccessToken();
    }
    let message = `Drive upload failed (${response.status}).`;
    try {
      const err = (await response.json()) as { error?: { message?: string } };
      if (err?.error?.message) message = err.error.message;
    } catch {
      // ignore
    }
    throw new WorkspaceApiError(message, response.status);
  }
  return (await response.json()) as DriveFileItem;
}

export async function renameDriveFile(
  accessToken: string,
  fileId: string,
  newName: string
): Promise<DriveFileItem> {
  return workspaceApiFetch<DriveFileItem>(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink,trashed,starred`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName.trim() }),
    }
  );
}

export async function setDriveFileTrashed(
  accessToken: string,
  fileId: string,
  trashed: boolean
): Promise<void> {
  await workspaceApiFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed }),
  });
}

export async function setDriveFileStarred(
  accessToken: string,
  fileId: string,
  starred: boolean
): Promise<void> {
  await workspaceApiFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ starred }),
  });
}

export async function deleteDriveFilePermanently(
  accessToken: string,
  fileId: string
): Promise<void> {
  await workspaceApiFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'DELETE',
  });
}

export async function downloadDriveFile(accessToken: string, file: DriveFileItem): Promise<void> {
  let url = `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}?alt=media`;
  let fileName = file.name;

  if (file.mimeType === 'application/vnd.google-apps.document') {
    url = `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=application/pdf`;
    fileName = `${file.name}.pdf`;
  } else if (file.mimeType === 'application/vnd.google-apps.spreadsheet') {
    url = `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=text/csv`;
    fileName = `${file.name}.csv`;
  } else if (file.mimeType === 'application/vnd.google-apps.presentation') {
    url = `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=application/pdf`;
    fileName = `${file.name}.pdf`;
  }

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    if (response.status === 401) clearWorkspaceAccessToken();
    throw new WorkspaceApiError(`Could not download "${file.name}" (${response.status}).`, response.status);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}
