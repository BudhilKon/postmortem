import type { ExtractedGame, ExtractionResponse } from '../types/chess';
import {
  UPDATE_ALARM_NAME,
  UPDATE_PERIOD_MINUTES,
  checkForGitHubUpdate,
  dismissUpdateVersion,
  loadAutoCheckUpdates,
  loadUpdateState,
  saveAutoCheckUpdates,
  syncActionBadge,
} from '../lib/updater';

const PENDING_KEY = 'argus_pending_game';
const PENDING_ERROR_KEY = 'argus_pending_error';
const PENDING_SOURCE_URL_KEY = 'argus_pending_source_url';

async function ensureDailyUpdateAlarm(): Promise<void> {
  const enabled = await loadAutoCheckUpdates();
  if (!enabled) {
    await chrome.alarms.clear(UPDATE_ALARM_NAME);
    return;
  }
  const existing = await chrome.alarms.get(UPDATE_ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(UPDATE_ALARM_NAME, {
      delayInMinutes: 1,
      periodInMinutes: UPDATE_PERIOD_MINUTES,
    });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void ensureDailyUpdateAlarm();
  void loadUpdateState().then(syncActionBadge);
});

chrome.runtime.onStartup.addListener(() => {
  void ensureDailyUpdateAlarm();
  void loadUpdateState().then(syncActionBadge);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === UPDATE_ALARM_NAME) {
    void loadAutoCheckUpdates().then((enabled) => {
      if (enabled) void checkForGitHubUpdate();
    });
  }
});

function isSupportedGameSite(url?: string): boolean {
  if (!url) return false;
  return /^https:\/\/(www\.)?(chess\.com|lichess\.org)\//i.test(url);
}

async function openReviewTab(query = ''): Promise<void> {
  const url = chrome.runtime.getURL(`review.html${query}`);
  await chrome.tabs.create({ url, active: true });
}

async function trySendMessage(tabId: number): Promise<ExtractionResponse | null> {
  try {
    const resp = (await chrome.tabs.sendMessage(tabId, { type: 'ARGUS_EXTRACT_GAME' })) as ExtractionResponse;
    return resp ?? null;
  } catch {
    return null;
  }
}

async function fetchLichessPgnFromUrl(url: string): Promise<ExtractedGame | null> {
  const match = url.match(/lichess\.org\/([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:[/?#]|$)/);
  if (!match) return null;
  const gameId = match[1];
  const reserved = new Set(['training', 'analysis', 'lobby', 'learn', 'practice', 'study', 'puzzle', 'player', 'streamer', 'tv', 'forum', 'inbox']);
  if (reserved.has(gameId.toLowerCase())) return null;

  try {
    const res = await fetch(`https://lichess.org/game/export/${gameId}?clocks=1&evals=0&opening=1`, {
      headers: { Accept: 'application/x-chess-pgn' },
    });
    if (!res.ok) return null;
    const pgn = (await res.text()).trim();
    if (!pgn || !pgn.includes('[Event ')) return null;
    return parseMinimalGameFromPgn(pgn, 'lichess', url, gameId);
  } catch {
    return null;
  }
}

function parseMinimalGameFromPgn(
  pgn: string,
  source: ExtractedGame['source'],
  url: string,
  idSuffix: string
): ExtractedGame {
  const headers: Record<string, string> = {};
  const re = /^\[(\w+)\s+"([^"]*)"\]/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pgn)) !== null) {
    headers[m[1]] = m[2];
  }
  const whiteRating = headers.WhiteElo ? parseInt(headers.WhiteElo, 10) : undefined;
  const blackRating = headers.BlackElo ? parseInt(headers.BlackElo, 10) : undefined;
  return {
    id: `${source}:${idSuffix}`,
    source,
    url,
    pgn,
    headers,
    whiteName: headers.White || 'White',
    blackName: headers.Black || 'Black',
    whiteRating: Number.isFinite(whiteRating) ? whiteRating : undefined,
    blackRating: Number.isFinite(blackRating) ? blackRating : undefined,
    result: headers.Result || '*',
    termination: headers.Termination,
    timeControl: headers.TimeControl,
    date: headers.UTCDate || headers.Date,
    eco: headers.ECO,
    openingName: headers.Opening,
    extractedAt: Date.now(),
  };
}

async function fetchChessComOfficialPgn(
  url: string,
  domGame: ExtractedGame | null
): Promise<ExtractedGame | null> {
  const idMatch = url.match(/chess\.com\/(?:analysis\/)?game\/(?:live|daily)\/(\d+)/i);
  const gameId = idMatch?.[1];
  const candidateUsers = new Set<string>();
  if (domGame?.whiteName && domGame.whiteName !== 'White' && !/\s/.test(domGame.whiteName)) {
    candidateUsers.add(domGame.whiteName.toLowerCase());
  }
  if (domGame?.blackName && domGame.blackName !== 'Black' && !/\s/.test(domGame.blackName)) {
    candidateUsers.add(domGame.blackName.toLowerCase());
  }
  if (!gameId || candidateUsers.size === 0) return null;

  for (const user of candidateUsers) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const archivesRes = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!archivesRes.ok) continue;
      const { archives } = (await archivesRes.json()) as { archives?: string[] };
      if (!archives || archives.length === 0) continue;

      // Check most recent 2 months
      const recentMonths = archives.slice(-2).reverse();
      for (const monthUrl of recentMonths) {
        const c2 = new AbortController();
        const t2 = setTimeout(() => c2.abort(), 4500);
        const monthRes = await fetch(monthUrl, { signal: c2.signal });
        clearTimeout(t2);
        if (!monthRes.ok) continue;
        const data = (await monthRes.json()) as {
          games?: Array<{ url?: string; pgn?: string; time_class?: string; time_control?: string }>;
        };
        const found = data.games?.find((g) => g.url && g.url.endsWith(`/${gameId}`));
        if (found?.pgn) {
          const parsed = parseMinimalGameFromPgn(found.pgn, 'chess.com', found.url || url, gameId);
          parsed.timeClass = found.time_class;
          parsed.timeControl = found.time_control || parsed.timeControl;
          if (domGame?.flipped !== undefined) parsed.flipped = domGame.flipped;
          return parsed;
        }
      }
    } catch {
      // Fallback to DOM game
    }
  }
  return null;
}

chrome.action.onClicked.addListener(async (tab) => {
  const tabUrl = tab.url || '';
  await chrome.storage.local.remove([PENDING_KEY, PENDING_ERROR_KEY]);
  await chrome.storage.local.set({ [PENDING_SOURCE_URL_KEY]: tabUrl });

  if (!tab.id || !isSupportedGameSite(tabUrl)) {
    await chrome.storage.local.set({
      [PENDING_ERROR_KEY]: 'Open a completed Chess.com or Lichess game and click the extension again, or load a game below.',
    });
    await openReviewTab('?mode=home');
    return;
  }

  let extraction: ExtractionResponse | null = await trySendMessage(tab.id);

  // If content script wasn't injected yet (e.g. tab existed before extension reload/install), inject it now.
  if (!extraction) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });
      extraction = await trySendMessage(tab.id);
    } catch {
      // Fall through to API extraction
    }
  }

  let finalGame: ExtractedGame | null = extraction?.ok && extraction.game ? extraction.game : null;

  // Prefer official PGN (exact headers + [%clk] timestamps) when available on Chess.com or Lichess
  if (tabUrl.includes('lichess.org')) {
    const lichessGame = await fetchLichessPgnFromUrl(tabUrl);
    if (lichessGame) {
      if (finalGame?.flipped !== undefined) lichessGame.flipped = finalGame.flipped;
      finalGame = lichessGame;
    }
  } else if (tabUrl.includes('chess.com')) {
    const official = await fetchChessComOfficialPgn(tabUrl, finalGame);
    if (official) {
      // Keep DOM clocks only if official PGN somehow lacks them
      if (!official.pgn.includes('[%clk') && finalGame?.clocks?.length) {
        official.clocks = finalGame.clocks;
      }
      if (finalGame?.whiteAvatar) official.whiteAvatar = finalGame.whiteAvatar;
      if (finalGame?.blackAvatar) official.blackAvatar = finalGame.blackAvatar;
      finalGame = official;
    }
  }

  if (finalGame) {
    await chrome.storage.local.set({ [PENDING_KEY]: finalGame });
    await openReviewTab(`?game=${encodeURIComponent(finalGame.id)}`);
  } else {
    await chrome.storage.local.set({
      [PENDING_ERROR_KEY]:
        extraction?.error ||
        'Could not detect a completed game on this tab. Finish a game, copy its PGN, or search your Chess.com username below.',
    });
    await openReviewTab('?mode=home');
  }
});

// Handle messages from content script ("Postmortem Report" button) and review UI (update checks)
chrome.runtime.onMessage.addListener(
  (
    message: { type?: string; game?: ExtractedGame; url?: string; repo?: string; version?: string; enabled?: boolean },
    _sender,
    sendResponse
  ) => {
    if (message?.type === 'POSTMORTEM_SET_AUTO_CHECK' && typeof message.enabled === 'boolean') {
      void saveAutoCheckUpdates(message.enabled)
        .then(() => ensureDailyUpdateAlarm())
        .then(
          () => sendResponse({ ok: true, enabled: message.enabled }),
          (err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) })
        );
      return true;
    }

    if (message?.type === 'POSTMORTEM_CHECK_UPDATE') {
      void checkForGitHubUpdate(message.repo).then(
        (state) => sendResponse({ ok: true, state }),
        (err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) })
      );
      return true;
    }

    if (message?.type === 'POSTMORTEM_DISMISS_UPDATE' && message.version) {
      void dismissUpdateVersion(message.version).then(
        (state) => sendResponse({ ok: true, state }),
        (err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) })
      );
      return true;
    }

    if (message?.type !== 'ARGUS_OPEN_REVIEW') return false;
  (async () => {
    const tabUrl = message.url || message.game?.url || '';
    let finalGame: ExtractedGame | null = message.game ?? null;
    if (tabUrl.includes('chess.com')) {
      const official = await fetchChessComOfficialPgn(tabUrl, finalGame);
      if (official) {
        if (!official.pgn.includes('[%clk') && finalGame?.clocks?.length) {
          official.clocks = finalGame.clocks;
        }
        if (finalGame?.whiteAvatar) official.whiteAvatar = finalGame.whiteAvatar;
        if (finalGame?.blackAvatar) official.blackAvatar = finalGame.blackAvatar;
        finalGame = official;
      }
    }
    await chrome.storage.local.remove([PENDING_KEY, PENDING_ERROR_KEY]);
    if (finalGame) {
      await chrome.storage.local.set({ [PENDING_KEY]: finalGame });
      await openReviewTab(`?game=${encodeURIComponent(finalGame.id)}`);
    } else {
      await chrome.storage.local.set({
        [PENDING_ERROR_KEY]: 'Could not detect a completed game on this page. Paste its PGN or search your username below.',
      });
      await openReviewTab('?mode=home');
    }
    sendResponse({ ok: true });
  })();
  return true;
});
