import { workspaceApiFetch } from './googleWorkspaceAuth';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface GmailProfile {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
}

export interface GmailLabel {
  id: string;
  name: string;
  type: 'system' | 'user';
  messagesTotal?: number;
  messagesUnread?: number;
}

export interface GmailHeader {
  name: string;
  value: string;
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  headers?: GmailHeader[];
  parts?: GmailPayloadPart[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
  internalDate?: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  bodyText: string;
  isUnread: boolean;
  isStarred: boolean;
  isTrashed: boolean;
}

export interface GmailDraftSummary {
  id: string;
  messageId: string;
  subject: string;
  to: string;
  snippet: string;
}

function decodeBase64Url(input: string): string {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function stripHtmlToPlainText(html: string): string {
  if (!html) return '';
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
      return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
    } catch {
      // fall through to safe regex fallback
    }
  }
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractPlainBody(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data).trim();
  }
  if (payload.parts && payload.parts.length > 0) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        return decodeBase64Url(part.body.data).trim();
      }
    }
    for (const part of payload.parts) {
      const nested = extractPlainBody(part);
      if (nested) return nested;
    }
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return stripHtmlToPlainText(decodeBase64Url(payload.body.data));
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data).trim();
  }
  return '';
}

function getHeader(headers: GmailHeader[] | undefined, target: string): string {
  if (!headers) return '';
  const match = headers.find((h) => h.name.toLowerCase() === target.toLowerCase());
  return match?.value || '';
}

function parseGmailMessage(raw: {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPayloadPart;
}): GmailMessage {
  const headers = raw.payload?.headers;
  const labelIds = raw.labelIds || [];
  const rawBody = extractPlainBody(raw.payload);
  return {
    id: raw.id,
    threadId: raw.threadId,
    labelIds,
    snippet: raw.snippet || '',
    internalDate: raw.internalDate,
    subject: getHeader(headers, 'Subject') || '(No subject)',
    from: getHeader(headers, 'From') || 'Unknown sender',
    to: getHeader(headers, 'To'),
    date: getHeader(headers, 'Date'),
    bodyText: rawBody || raw.snippet || '',
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    isTrashed: labelIds.includes('TRASH'),
  };
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function buildRfc2822Message(to: string, subject: string, body: string): string {
  const safeTo = sanitizeHeaderValue(to);
  const safeSubject = sanitizeHeaderValue(subject);
  const encodedSubject = /[^\x20-\x7E]/.test(safeSubject)
    ? `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(safeSubject)))}?=`
    : safeSubject;

  const rawEmail = [
    `To: ${safeTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');

  return encodeBase64Url(rawEmail);
}

export async function fetchGmailProfile(accessToken: string): Promise<GmailProfile> {
  return workspaceApiFetch<GmailProfile>(`${GMAIL_API_BASE}/profile`, accessToken);
}

export async function fetchGmailLabels(accessToken: string): Promise<GmailLabel[]> {
  const data = await workspaceApiFetch<{ labels?: GmailLabel[] }>(
    `${GMAIL_API_BASE}/labels`,
    accessToken
  );
  return data.labels || [];
}

export async function listGmailMessages(
  accessToken: string,
  options: { labelId?: string; query?: string; maxResults?: number; pageToken?: string } = {}
): Promise<{ messages: GmailMessage[]; nextPageToken?: string; resultSizeEstimate: number }> {
  const params = new URLSearchParams();
  params.set('maxResults', String(options.maxResults ?? 20));
  if (options.labelId && options.labelId !== 'ALL') {
    params.append('labelIds', options.labelId);
  }
  if (options.query?.trim()) {
    params.set('q', options.query.trim());
  }
  if (options.pageToken) {
    params.set('pageToken', options.pageToken);
  }

  const listData = await workspaceApiFetch<{
    messages?: Array<{ id: string; threadId: string }>;
    nextPageToken?: string;
    resultSizeEstimate?: number;
  }>(`${GMAIL_API_BASE}/messages?${params.toString()}`, accessToken);

  const refs = listData.messages || [];
  if (refs.length === 0) {
    return { messages: [], nextPageToken: undefined, resultSizeEstimate: 0 };
  }

  const details = await Promise.all(
    refs.map((ref) =>
      workspaceApiFetch<{
        id: string;
        threadId: string;
        labelIds?: string[];
        snippet?: string;
        internalDate?: string;
        payload?: GmailPayloadPart;
      }>(
        `${GMAIL_API_BASE}/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`,
        accessToken
      )
    )
  );

  return {
    messages: details.map(parseGmailMessage),
    nextPageToken: listData.nextPageToken,
    resultSizeEstimate: listData.resultSizeEstimate || details.length,
  };
}

export async function getGmailMessage(accessToken: string, messageId: string): Promise<GmailMessage> {
  const raw = await workspaceApiFetch<{
    id: string;
    threadId: string;
    labelIds?: string[];
    snippet?: string;
    internalDate?: string;
    payload?: GmailPayloadPart;
  }>(`${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}?format=full`, accessToken);
  return parseGmailMessage(raw);
}

export async function listGmailDrafts(accessToken: string, maxResults = 20): Promise<GmailDraftSummary[]> {
  const data = await workspaceApiFetch<{
    drafts?: Array<{ id: string; message: { id: string; threadId: string } }>;
  }>(`${GMAIL_API_BASE}/drafts?maxResults=${maxResults}`, accessToken);

  const drafts = data.drafts || [];
  if (drafts.length === 0) return [];

  const summaries = await Promise.all(
    drafts.map(async (draft) => {
      try {
        const msg = await getGmailMessage(accessToken, draft.message.id);
        return {
          id: draft.id,
          messageId: draft.message.id,
          subject: msg.subject,
          to: msg.to,
          snippet: msg.snippet,
        };
      } catch {
        return {
          id: draft.id,
          messageId: draft.message.id,
          subject: '(Draft)',
          to: '',
          snippet: '',
        };
      }
    })
  );
  return summaries;
}

export async function sendGmailMessage(
  accessToken: string,
  payload: { to: string; subject: string; body: string }
): Promise<{ id: string; threadId: string }> {
  const raw = buildRfc2822Message(payload.to, payload.subject, payload.body);
  return workspaceApiFetch<{ id: string; threadId: string }>(`${GMAIL_API_BASE}/messages/send`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
}

export async function createGmailDraft(
  accessToken: string,
  payload: { to: string; subject: string; body: string }
): Promise<{ id: string }> {
  const raw = buildRfc2822Message(payload.to, payload.subject, payload.body);
  return workspaceApiFetch<{ id: string }>(`${GMAIL_API_BASE}/drafts`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { raw } }),
  });
}

export async function modifyGmailMessage(
  accessToken: string,
  messageId: string,
  changes: { addLabelIds?: string[]; removeLabelIds?: string[] }
): Promise<void> {
  await workspaceApiFetch(`${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}/modify`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      addLabelIds: changes.addLabelIds || [],
      removeLabelIds: changes.removeLabelIds || [],
    }),
  });
}

export async function trashGmailMessage(accessToken: string, messageId: string): Promise<void> {
  await workspaceApiFetch(`${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}/trash`, accessToken, {
    method: 'POST',
  });
}

export async function untrashGmailMessage(accessToken: string, messageId: string): Promise<void> {
  await workspaceApiFetch(`${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}/untrash`, accessToken, {
    method: 'POST',
  });
}

export async function deleteGmailMessagePermanently(
  accessToken: string,
  messageId: string
): Promise<void> {
  await workspaceApiFetch(`${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}`, accessToken, {
    method: 'DELETE',
  });
}

export async function createGmailLabel(accessToken: string, name: string): Promise<GmailLabel> {
  return workspaceApiFetch<GmailLabel>(`${GMAIL_API_BASE}/labels`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: name.trim(),
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show',
    }),
  });
}

export async function deleteGmailLabel(accessToken: string, labelId: string): Promise<void> {
  await workspaceApiFetch(`${GMAIL_API_BASE}/labels/${encodeURIComponent(labelId)}`, accessToken, {
    method: 'DELETE',
  });
}
