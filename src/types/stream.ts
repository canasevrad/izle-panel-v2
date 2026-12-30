export type SourceCategory =
  | 'tv'
  | 'sports'
  | 'film'
  | 'music'
  | 'hidden'
  | 'cinema_vod'
  | 'iptv_vault';

export type StoredSourceCategory = 'sports' | 'tv' | 'general';

export type CategoryFilter = 'all' | 'favorites' | SourceCategory;

export type SourceStatusFilter = 'all' | 'enabled' | 'disabled';

export type WorkspaceMode = 'live' | 'cinema' | 'iptv';

export type CinemaMediaType = 'movie' | 'series';

export type CinemaSubtitleTrack = {
  label: string;
  lang: string;
  url: string;
};

export type CinemaMetadata = {
  mediaType?: CinemaMediaType;
  imdbId?: string;
  tmdbId?: string;
  poster?: string;
  backdrop?: string;
  year?: string;
  rating?: string;
  runtime?: string;
  genres?: string[];
  overview?: string;
  director?: string;
  cast?: string;
  shared?: boolean;
  variantLabels?: string[];
  subtitles?: CinemaSubtitleTrack[];
};

export type StreamSource = {
  id: string;
  name: string;
  url: string;
  urls: string[];
  category: SourceCategory;
  enabled: boolean;
  cinemaMeta?: CinemaMetadata;
  iptvVaultRaw?: string;
};

export type AccessLogEventType = 'login' | 'logout';

export type UserRole = 'admin' | 'viewer';

export type AccessLogRecord = {
  id: string;
  email: string;
  event_type: AccessLogEventType;
  role: UserRole;
  created_at: string;
};

export type SourceHealthStatus = 'unknown' | 'ok' | 'failed';

export type QualitySortMode = 'off' | 'fps_first' | 'resolution_first';

export type SourceHealthRecord = {
  status: SourceHealthStatus;
  checkedAt: number;
  detail: string;
  workingCount?: number;
  totalCount?: number;
  bestFps?: number | null;
  bestResolution?: string;
  bestVariantIndex?: number;
  bestResVariantIndex?: number;
  variantFps?: Record<number, number | null>;
  variantResolutions?: Record<number, string>;
};

export type TvFocusArea = 'categories' | 'sources' | 'playerControls';

export type TvPlayerControl =
  | 'toggleAutoSwitch'
  | 'cycleVariant'
  | 'seekToLive'
  | 'reloadSource'
  | 'previousSource'
  | 'nextSource'
  | 'toggleOledStage'
  | 'toggleFullscreen';

export type MultiViewMode = 'single' | 'double' | 'quad';

export type LeftPanelMode = 'open' | 'closed' | 'auto';

export type PlayerState = 'idle' | 'loading' | 'ready' | 'failed';

export type StorageMode = 'cloud' | 'local';

export type MessageType = 'info' | 'success' | 'error';

export type PlayerLiveSummary = {
  isLive: boolean;
  isBehind: boolean;
  autoCatchUp: boolean;
};

export type PlayerLiveActionsHandle = {
  seekToLive: () => { ok: boolean; message: string };
  toggleAutoCatchUp: () => { enabled: boolean; message: string };
};
