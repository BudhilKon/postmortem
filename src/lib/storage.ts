import type { CachedReview, ChessComRecentGame, ExtractedGame, ReviewSettings } from '../types/chess';

const PENDING_KEY = 'argus_pending_game';
const PENDING_ERROR_KEY = 'argus_pending_error';
const HISTORY_KEY = 'argus_review_history';
const SETTINGS_KEY = 'argus_settings';
const KNOWN_USERS_KEY = 'argus_known_usernames';
const MAX_HISTORY = 40;

import { DEFAULT_ENGINE_ID, getMaxThreads } from './engineCatalog';

export const DEFAULT_SETTINGS: ReviewSettings = {
  theme: 'dark',
  uiStyle: 'glass',
  pieceStyle: 'light',
  depthPreset: 'standard',
  soundEnabled: true,
  showBestArrow: true,
  showThreatArrow: true,
  showCoordinates: true,
  showMoveBadges: true,
  showEvalBar: true,
  multiPv: 3,
  boardSize: 0, // 0 = auto-fit
  engineId: DEFAULT_ENGINE_ID,
  engineThreads: Math.max(1, Math.min(4, getMaxThreads() - 1)),
  autoCheckUpdates: true,
};

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.storage?.local;
}

async function storageGet<T>(key: string): Promise<T | null> {
  if (hasChromeStorage()) {
    const res = await chrome.storage.local.get([key]);
    return (res[key] as T) ?? null;
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function storageSet<T>(key: string, value: T): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota fallback
  }
}

async function storageRemove(keys: string[]): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.remove(keys);
    return;
  }
  for (const k of keys) localStorage.removeItem(k);
}

export async function consumePendingGame(): Promise<{ game: ExtractedGame | null; error: string | null }> {
  const game = await storageGet<ExtractedGame>(PENDING_KEY);
  const error = await storageGet<string>(PENDING_ERROR_KEY);
  if (game || error) {
    await storageRemove([PENDING_KEY, PENDING_ERROR_KEY]);
  }
  return { game, error };
}

export async function loadSettings(): Promise<ReviewSettings> {
  const saved = await storageGet<Partial<ReviewSettings>>(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(saved || {}) };
}

export async function saveSettings(settings: ReviewSettings): Promise<void> {
  await storageSet(SETTINGS_KEY, settings);
}

export async function loadHistory(): Promise<CachedReview[]> {
  const list = await storageGet<CachedReview[]>(HISTORY_KEY);
  return Array.isArray(list) ? list : [];
}

export async function saveReviewToHistory(review: CachedReview): Promise<void> {
  const list = await loadHistory();
  const filtered = list.filter((item) => item.game.id !== review.game.id);
  const next = [review, ...filtered].slice(0, MAX_HISTORY);
  await storageSet(HISTORY_KEY, next);
}

export async function deleteReviewFromHistory(gameId: string): Promise<void> {
  const list = await loadHistory();
  await storageSet(
    HISTORY_KEY,
    list.filter((item) => item.game.id !== gameId)
  );
}

export async function findCachedReview(gameId: string): Promise<CachedReview | null> {
  const list = await loadHistory();
  return list.find((item) => item.game.id === gameId) ?? null;
}

export interface ChessComPlayerProfile {
  username: string;
  name?: string;
  avatar?: string;
  title?: string;
  country?: string;
  followers?: number;
  source: 'api' | 'recent';
}

export async function loadKnownUsernames(): Promise<string[]> {
  const list = await storageGet<string[]>(KNOWN_USERS_KEY);
  return Array.isArray(list) ? list : [];
}

export async function rememberUsernames(names: string[]): Promise<void> {
  const existing = await loadKnownUsernames();
  const seen = new Set(existing.map((n) => n.toLowerCase()));
  const next = [...existing];
  for (const raw of names) {
    const clean = raw.trim();
    if (!clean || /\s/.test(clean) || clean === 'White' || clean === 'Black') continue;
    if (!seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      next.unshift(clean);
    }
  }
  await storageSet(KNOWN_USERS_KEY, next.slice(0, 80));
}

/** Exact profile lookup against Chess.com's official Public Data API. */
export async function fetchChessComPlayerProfile(
  username: string,
  signal?: AbortSignal
): Promise<ChessComPlayerProfile | null> {
  const clean = username.trim().toLowerCase();
  if (!clean || clean.length < 2 || /\s/.test(clean)) return null;
  try {
    const res = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}`, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      username?: string;
      name?: string;
      avatar?: string;
      title?: string;
      country?: string;
      followers?: number;
    };
    if (!data.username) return null;
    return {
      username: data.username,
      name: data.name,
      avatar: data.avatar,
      title: data.title,
      country: data.country?.split('/').pop(),
      followers: data.followers,
      source: 'api',
    };
  } catch {
    return null;
  }
}

/** Fetches the latest games from Chess.com's official Public Data API (PubAPI). */
export async function fetchRecentChessComGames(username: string, limit = 10): Promise<ChessComRecentGame[]> {
  const clean = username.trim().toLowerCase();
  if (!clean) throw new Error('Enter a Chess.com username.');

  const archivesRes = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(clean)}/games/archives`);
  if (archivesRes.status === 404) {
    throw new Error(`Player "${username}" was not found on Chess.com.`);
  }
  if (!archivesRes.ok) {
    throw new Error(`Chess.com API returned status ${archivesRes.status}.`);
  }
  const data = (await archivesRes.json()) as { archives?: string[] };
  if (!data.archives || data.archives.length === 0) return [];

  const collected: ChessComRecentGame[] = [];
  const months = data.archives.slice(-2).reverse();
  for (const monthUrl of months) {
    const res = await fetch(monthUrl);
    if (!res.ok) continue;
    const mData = (await res.json()) as { games?: ChessComRecentGame[] };
    const games = (mData.games || [])
      .filter((g) => !!g.pgn)
      .sort((a, b) => (b.end_time || 0) - (a.end_time || 0));
    collected.push(...games);
    if (collected.length >= limit) break;
  }

  return collected.slice(0, limit);
}

export async function fetchLichessGameByIdOrUrl(input: string): Promise<string> {
  const m = input.trim().match(/(?:lichess\.org\/)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?/);
  if (!m) throw new Error('Invalid Lichess game URL or ID.');
  const res = await fetch(`https://lichess.org/game/export/${m[1]}?clocks=1&evals=0&opening=1`, {
    headers: { Accept: 'application/x-chess-pgn' },
  });
  if (!res.ok) throw new Error(`Could not load Lichess game (${res.status}).`);
  return await res.text();
}
