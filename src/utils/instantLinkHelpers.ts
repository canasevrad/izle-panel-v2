import { upgradeRawStreamUrlForHttpsPlayback } from './huhuHelpers';
import {
  isValidUrl,
  normalizeUrl,
  splitRawUrlCandidates,
  type PlayerModeOverride,
} from './streamHelpers';

export const EPHEMERAL_SOURCE_ID_PREFIX = 'ephemeral:';
const RECENT_INSTANT_LINKS_KEY = 'stream-hub-recent-instant-links-v1';
const MAX_RECENT_INSTANT_LINKS = 5;

export type RecentInstantLinkItem = {
  id: string;
  title: string;
  urls: string[];
  playerMode: PlayerModeOverride;
  usedAt: number;
};

export function isEphemeralSourceId(sourceId: string | null | undefined): boolean {
  return Boolean(sourceId && sourceId.startsWith(EPHEMERAL_SOURCE_ID_PREFIX));
}

function cleanTrailingUrlPunctuation(raw: string): string {
  let cleaned = raw.trim();
  while (cleaned.length > 0) {
    const lastChar = cleaned[cleaned.length - 1];
    if (lastChar === ',' || lastChar === ';' || lastChar === '"' || lastChar === "'" || lastChar === '>') {
      cleaned = cleaned.slice(0, -1);
      continue;
    }
    if (lastChar === ')') {
      const opens = (cleaned.match(/\(/g) ?? []).length;
      const closes = (cleaned.match(/\)/g) ?? []).length;
      if (closes > opens) {
        cleaned = cleaned.slice(0, -1);
        continue;
      }
    }
    if (lastChar === ']') {
      const opens = (cleaned.match(/\[/g) ?? []).length;
      const closes = (cleaned.match(/\]/g) ?? []).length;
      if (closes > opens) {
        cleaned = cleaned.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return cleaned;
}

export function extractInstantUrls(rawInput: string): string[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const candidates: string[] = [];
  const lines = splitRawUrlCandidates(trimmed);

  for (const line of lines) {
    if (line.includes('|') && /(?:referer|origin)\s*=/i.test(line)) {
      const upgraded = upgradeRawStreamUrlForHttpsPlayback(line).finalUrl;
      if (upgraded) {
        candidates.push(cleanTrailingUrlPunctuation(upgraded));
        continue;
      }
    }
    const explicitMatches = line.match(/https?:\/\/[^\s"'<>|]+/gi);
    if (explicitMatches && explicitMatches.length > 0) {
      for (const match of explicitMatches) {
        const cleaned = cleanTrailingUrlPunctuation(match);
        const upgraded = upgradeRawStreamUrlForHttpsPlayback(cleaned).finalUrl;
        candidates.push(upgraded || cleaned);
      }
    } else {
      const cleaned = cleanTrailingUrlPunctuation(line);
      const upgraded = upgradeRawStreamUrlForHttpsPlayback(cleaned).finalUrl;
      candidates.push(upgraded || cleaned);
    }
  }

  const seen = new Set<string>();
  const validUrls: string[] = [];

  for (const candidate of candidates) {
    const normalized = normalizeUrl(candidate);
    if (!isValidUrl(normalized)) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    validUrls.push(normalized);
  }

  return validUrls;
}

export function buildInstantStreamTitle(customTitle: string, primaryUrl: string): string {
  const trimmedTitle = customTitle.trim();
  if (trimmedTitle) return trimmedTitle;

  try {
    const parsed = new URL(primaryUrl);
    const host = parsed.hostname.replace(/^www\./i, '');
    return host ? `Anlik Yayin (${host})` : 'Anlik Yayin';
  } catch {
    return 'Anlik Yayin';
  }
}

export function loadRecentInstantLinks(): RecentInstantLinkItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RECENT_INSTANT_LINKS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const items: RecentInstantLinkItem[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Partial<RecentInstantLinkItem>;
      const validUrls = Array.isArray(item.urls)
        ? item.urls.map((u) => normalizeUrl(String(u))).filter((u) => isValidUrl(u))
        : [];
      if (validUrls.length === 0) continue;

      const mode: PlayerModeOverride =
        item.playerMode === 'video' || item.playerMode === 'iframe' ? item.playerMode : 'auto';

      items.push({
        id: typeof item.id === 'string' && item.id ? item.id : `inst-${Date.now()}-${items.length}`,
        title: buildInstantStreamTitle(String(item.title ?? ''), validUrls[0]),
        urls: validUrls,
        playerMode: mode,
        usedAt: typeof item.usedAt === 'number' ? item.usedAt : Date.now(),
      });
    }

    return items.slice(0, MAX_RECENT_INSTANT_LINKS);
  } catch {
    return [];
  }
}

export function saveRecentInstantLink(params: {
  urls: string[];
  title: string;
  playerMode: PlayerModeOverride;
}): RecentInstantLinkItem[] {
  const validUrls = params.urls.map((u) => normalizeUrl(u)).filter((u) => isValidUrl(u));
  if (validUrls.length === 0) return loadRecentInstantLinks();

  const resolvedTitle = buildInstantStreamTitle(params.title, validUrls[0]);
  const primaryKey = validUrls[0].toLowerCase();
  const current = loadRecentInstantLinks().filter(
    (item) => (item.urls[0] ?? '').toLowerCase() !== primaryKey,
  );

  const next: RecentInstantLinkItem[] = [
    {
      id: `inst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: resolvedTitle,
      urls: validUrls,
      playerMode: params.playerMode,
      usedAt: Date.now(),
    },
    ...current,
  ].slice(0, MAX_RECENT_INSTANT_LINKS);

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(RECENT_INSTANT_LINKS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors.
    }
  }

  return next;
}

export function clearRecentInstantLinks(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(RECENT_INSTANT_LINKS_KEY);
  } catch {
    // Ignore storage errors.
  }
}
