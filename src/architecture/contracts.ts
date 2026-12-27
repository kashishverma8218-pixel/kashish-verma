/**
 * VIO Streaming — Replaceable Provider & Domain Adapter Contracts (2026–2076)
 *
 * Pure zero-dependency TypeScript interfaces decoupling VIO's product domain
 * from specific cloud vendors, databases, codecs, AI providers, and payment
 * processors. Existing Firebase/GCP integrations remain active and untouched;
 * new modules can target these contracts so future migrations never require
 * rebuilding the entire application.
 */

export interface SchemaVersionedRecord {
  id: string;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
}

export interface AdapterHealthStatus {
  provider: string;
  ok: boolean;
  region?: string;
  checkedAt: number;
  detail?: string;
}

export interface AuthSessionUser {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  roles: ReadonlyArray<string>;
}

export interface AuthProviderAdapter {
  readonly providerName: string;
  getCurrentUser(): Promise<AuthSessionUser | null>;
  getAccessToken(forceRefresh?: boolean): Promise<string | null>;
  signOut(): Promise<void>;
  onAuthStateChange(listener: (user: AuthSessionUser | null) => void): () => void;
}

export interface QueryPaginationOptions {
  limit: number;
  cursor?: string | null;
  orderByField?: string;
  direction?: 'asc' | 'desc';
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  fromCache: boolean;
}

export interface SchemaMigration<TOld, TNew> {
  fromVersion: number;
  toVersion: number;
  migrate(record: TOld): TNew;
}

export interface DatabaseRepositoryAdapter<TRecord extends SchemaVersionedRecord> {
  readonly providerName: string;
  readonly collectionName: string;
  getById(id: string): Promise<TRecord | null>;
  list(options: QueryPaginationOptions): Promise<PaginatedResult<TRecord>>;
  upsert(record: TRecord): Promise<void>;
  deleteById(id: string): Promise<void>;
  healthCheck(): Promise<AdapterHealthStatus>;
}

export interface MediaUploadIntent {
  objectKey: string;
  contentType: string;
  maxBytes: number;
  ownerUid: string;
}

export interface SignedMediaAccess {
  url: string;
  expiresAt: number;
  cacheControl?: string;
}

export interface MediaStorageAdapter {
  readonly providerName: string;
  createUploadIntent(intent: MediaUploadIntent): Promise<SignedMediaAccess>;
  createReadAccess(objectKey: string, ttlSeconds: number): Promise<SignedMediaAccess>;
  deleteObject(objectKey: string): Promise<void>;
  healthCheck(): Promise<AdapterHealthStatus>;
}

export type SupportedResolutionTier =
  | '360p'
  | '480p'
  | '720p'
  | '1080p'
  | '1440p'
  | '2160p'
  | '4320p';

export interface MediaStreamManifest {
  mediaId: string;
  protocol: 'hls' | 'dash' | 'll-hls' | 'webrtc' | 'progressive' | 'future';
  manifestUrl: string;
  codecs: ReadonlyArray<string>;
  maxResolution: SupportedResolutionTier;
  isLive: boolean;
  isSpatial?: boolean;
}

export interface StreamingCodecAdapter {
  readonly adapterId: string;
  supportsManifest(manifest: MediaStreamManifest): boolean;
  getSupportedResolutionTiers(): ReadonlyArray<SupportedResolutionTier>;
  attach(target: HTMLVideoElement, manifest: MediaStreamManifest): Promise<() => void>;
}

export type AiCapability =
  | 'recommendations'
  | 'captions'
  | 'translation'
  | 'moderation'
  | 'spam-detection'
  | 'creator-assist'
  | 'semantic-search'
  | 'accessibility';

export interface AiRequestContext {
  capability: AiCapability;
  locale: string;
  requesterUid?: string;
  timeoutMs?: number;
}

export interface AiServiceAdapter {
  readonly providerName: string;
  supports(capability: AiCapability): boolean;
  invoke<TInput, TOutput>(ctx: AiRequestContext, input: TInput): Promise<TOutput>;
  healthCheck(): Promise<AdapterHealthStatus>;
}

export interface CommunicationCallOffer {
  callId: string;
  conversationId: string;
  mode: 'audio' | 'video' | 'spatial';
  senderUid: string;
  recipientUid: string;
}

export interface CommunicationAdapter {
  readonly transportName: string;
  sendMessage(conversationId: string, payload: { senderUid: string; text: string }): Promise<string>;
  signalCall(offer: CommunicationCallOffer): Promise<void>;
  healthCheck(): Promise<AdapterHealthStatus>;
}

export interface BackgroundJobDescriptor<TPayload = unknown> {
  jobId: string;
  queue: 'transcode' | 'backup' | 'moderation' | 'captions' | 'analytics' | 'notifications';
  payload: TPayload;
  attempts: number;
  maxAttempts: number;
  scheduledAt: number;
}

export interface BackgroundJobQueueAdapter {
  readonly providerName: string;
  enqueue<TPayload>(job: Omit<BackgroundJobDescriptor<TPayload>, 'attempts'>): Promise<{ jobId: string }>;
  getStatus(jobId: string): Promise<'queued' | 'running' | 'completed' | 'failed' | 'unknown'>;
}

export interface LedgerAuditEntry {
  entryId: string;
  accountId: string;
  type: 'ad-revenue' | 'membership' | 'subscription' | 'sponsorship' | 'payout' | 'adjustment';
  amountMinorUnits: number;
  currency: string;
  idempotencyKey: string;
  recordedAt: number;
}

export interface LedgerSettlementAdapter {
  readonly providerName: string;
  readonly realPaymentsEnabled: boolean;
  recordAuditEntry(entry: LedgerAuditEntry): Promise<void>;
  getBalanceMinorUnits(accountId: string, currency: string): Promise<number>;
  healthCheck(): Promise<AdapterHealthStatus>;
}
