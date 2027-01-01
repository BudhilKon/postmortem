import { Chess } from 'chess.js';
import type { ExtractedGame, ExtractionResponse } from '../types/chess';

const FIGURINE_MAP: Array<[RegExp, string]> = [
  [/\bking\b/i, 'K'],
  [/\bqueen\b/i, 'Q'],
  [/\brook\b/i, 'R'],
  [/\bbishop\b/i, 'B'],
  [/\bknight\b/i, 'N'],
  [/\bpawn\b/i, ''],
];

function cleanText(el: Element | null | undefined): string {
  return (el?.textContent || '').replace(/\s+/g, ' ').trim();
}

function parseClockSeconds(str: string): number | undefined {
  const s = str.trim();
  const hms = s.match(/^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (hms) return parseInt(hms[1], 10) * 3600 + parseInt(hms[2], 10) * 60 + parseFloat(hms[3]);
  const ms = s.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
  if (ms) return parseInt(ms[1], 10) * 60 + parseFloat(ms[2]);
  const sec = s.match(/^(\d+(?:\.\d+)?)$/);
  if (sec) return parseFloat(sec[1]);
  return undefined;
}

function formatClkTag(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  const sStr = Number.isInteger(s) ? String(s).padStart(2, '0') : s.toFixed(1).padStart(4, '0');
  return `${h}:${String(m).padStart(2, '0')}:${sStr}`;
}

function parseMoveNodeSan(node: Element): string {
  // Chess.com renders figurine pieces as <span class="icon-font-chess knight-white" data-figurine="N">
  let prefix = '';
  const fig = node.querySelector('[data-figurine]');
  if (fig) {
    const df = fig.getAttribute('data-figurine') || '';
    if (/^[KQRBN]$/.test(df)) prefix = df;
  }
  if (!prefix) {
    const icon = node.querySelector('[class*="icon-font-chess"]');
    if (icon) {
      const cls = icon.getAttribute('class') || '';
      for (const [re, letter] of FIGURINE_MAP) {
        if (re.test(cls)) {
          prefix = letter;
          break;
        }
      }
    }
  }

  // Clone and strip non-move elements (timestamps, eval badges, move numbers, arrows)
  const clone = node.cloneNode(true) as Element;
  clone
    .querySelectorAll('.node-highlight-content, .move-time, .timestamp, [class*="icon-font-chess"], [data-figurine], .move-text-component-icon')
    .forEach((n) => n.remove());

  let raw = (clone.textContent || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, '')
    .replace(/^\d+\.+/, '')
    .replace(/[!?]+$/, '')
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O')
    .trim();

  if (!raw) {
    raw = (node.textContent || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, '')
      .replace(/^\d+\.+/, '')
      .replace(/[!?]+$/, '')
      .replace(/0-0-0/g, 'O-O-O')
      .replace(/0-0/g, 'O-O')
      .trim();
  }

  // Re-attach piece letter if stripped with figurine element
  if (prefix && !/^[KQRBNO]/.test(raw)) {
    raw = prefix + raw;
  }

  // Normalize unicode chess symbols if present
  raw = raw
    .replace(/♔|♚/g, 'K')
    .replace(/♕|♛/g, 'Q')
    .replace(/♖|♜/g, 'R')
    .replace(/♗|♝/g, 'B')
    .replace(/♘|♞/g, 'N')
    .replace(/♙|♟/g, '');

  return raw;
}

function findMoveListRoots(): Element[] {
  const roots: Element[] = [];
  const candidates = Array.from(
    document.querySelectorAll('wc-simple-move-list, wc-move-list, .move-list, .vertical-move-list, #move-list')
  );
  for (const el of candidates) {
    roots.push(el);
    if (el.shadowRoot) roots.push(el.shadowRoot as unknown as Element);
  }
  if (roots.length === 0) roots.push(document.body);
  return roots;
}

function extractChessComMoves(): { sans: string[]; clocks: (number | undefined)[] } {
  const roots = findMoveListRoots();
  for (const root of roots) {
    // Prefer nodes with explicit data-node / data-ply attributes
    let nodes = Array.from(root.querySelectorAll('[data-node]'));
    if (nodes.length === 0) {
      nodes = Array.from(root.querySelectorAll('.node:not(.white-move-number):not(.black-move-number), .main-line-row .node'));
    }
    if (nodes.length === 0) {
      nodes = Array.from(root.querySelectorAll('[data-ply]'));
    }
    if (nodes.length === 0) {
      nodes = Array.from(root.querySelectorAll('.move-text-component'));
    }

    if (nodes.length === 0) continue;

    // Filter out duplicate wrapper nodes or result nodes
    const sans: string[] = [];
    const clocks: (number | undefined)[] = [];
    const seen = new Set<string>();

    for (const node of nodes) {
      const cls = node.className || '';
      if (typeof cls === 'string' && /\b(game-result|move-list-result|result)\b/i.test(cls)) continue;
      // Skip nested duplicates
      const nodeId = node.getAttribute('data-node') || node.getAttribute('data-ply');
      if (nodeId && seen.has(nodeId)) continue;
      if (nodeId) seen.add(nodeId);

      // Skip variation sub-nodes if inside main line extraction
      if (node.closest('.move-variation, .variations, .variation-row')) continue;

      const san = parseMoveNodeSan(node);
      if (!san || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(san)) continue;
      if (!/^([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?$/.test(san)) continue;

      // Attempt to read paired move timestamp right next to this node or inside parent
      let clk: number | undefined;
      const timeEl =
        node.querySelector('.timestamp, .move-time, [data-time]') ||
        node.parentElement?.querySelector('.move-time, .timestamp');
      if (timeEl) {
        const parsed = parseClockSeconds(cleanText(timeEl));
        if (parsed !== undefined) clk = parsed;
      }

      sans.push(san);
      clocks.push(clk);
    }

    if (sans.length >= 2) {
      return { sans, clocks };
    }
  }
  return { sans: [], clocks: [] };
}

function findPgnTextarea(): string | null {
  const textareas = Array.from(document.querySelectorAll('textarea'));
  for (const ta of textareas) {
    const v = ta.value?.trim() || '';
    if (v.includes('[Event ') && (v.includes('1.') || v.includes('1...'))) {
      return v;
    }
  }
  return null;
}

function extractPlayerBlock(selector: string): { name: string; rating?: number; clock?: string; avatar?: string } {
  const el = document.querySelector(selector);
  if (!el) return { name: '' };

  const nameEl =
    el.querySelector('[data-test-element="user-tagline-username"], .user-username-component, .cc-user-username-component, .user-tagline-username, a.user-username-link, .player-name') ||
    el.querySelector('[class*="username"]');
  const ratingEl = el.querySelector(
    '[data-test-element="user-tagline-rating"], .user-tagline-rating, .cc-user-rating-white, .cc-user-rating-black, [class*="user-tagline-rating"], [class*="rating"]'
  );
  const clockEl = el.querySelector('.clock-time-monospace, [class*="clock-time"]');
  const avatarEl = el.querySelector('img.player-avatar, .player-avatar img, img[src*="chesscomfiles.com"], img.avatar') as HTMLImageElement | null;

  const name = cleanText(nameEl) || '';
  const ratingStr = cleanText(ratingEl).replace(/[^\d]/g, '');
  const rating = ratingStr ? parseInt(ratingStr, 10) : undefined;
  const clock = cleanText(clockEl) || undefined;
  const avatar = avatarEl?.src && /^https?:\/\//i.test(avatarEl.src) ? avatarEl.src : undefined;
  return { name, rating: Number.isFinite(rating) ? rating : undefined, clock, avatar };
}

function isBoardFlipped(): boolean {
  const board = document.querySelector('wc-chess-board, chess-board, .board');
  if (!board) return false;
  return board.classList.contains('flipped') || board.hasAttribute('flipped');
}

function detectResult(url: string): { result: string; termination?: string } {
  const modal = document.querySelector(
    '.game-over-modal-content, .game-over-header-component, [class*="game-over-header"], .modal-game-over-component, .result-row, .move-list-result'
  );
  const modalText = cleanText(modal);
  const bodySnippet = modalText || cleanText(document.querySelector('.game-review-buttons-review, .game-over-dialog'));

  if (/1-0/.test(bodySnippet)) return { result: '1-0', termination: modalText || undefined };
  if (/0-1/.test(bodySnippet)) return { result: '0-1', termination: modalText || undefined };
  if (/1\/2-1\/2|draw|stalemate|repetition|insufficient|agreement/i.test(bodySnippet)) {
    return { result: '1/2-1/2', termination: modalText || undefined };
  }
  return { result: '*', termination: modalText || undefined };
}

function buildPgnFromSans(
  sans: string[],
  meta: {
    whiteName: string;
    blackName: string;
    whiteRating?: number;
    blackRating?: number;
    result: string;
    termination?: string;
    url: string;
    clocks: (number | undefined)[];
  }
): { pgn: string; validCount: number } | null {
  const chess = new Chess();
  const validSans: string[] = [];
  for (const san of sans) {
    try {
      const m = chess.move(san);
      if (!m) break;
      validSans.push(m.san);
    } catch {
      // Attempt sloppy matching fallback
      try {
        const m = chess.move(san, { strict: false });
        if (!m) break;
        validSans.push(m.san);
      } catch {
        break;
      }
    }
  }
  if (validSans.length === 0) return null;

  let result = meta.result;
  if (result === '*') {
    if (chess.isCheckmate()) {
      result = chess.turn() === 'w' ? '0-1' : '1-0';
    } else if (chess.isDraw() || chess.isStalemate()) {
      result = '1/2-1/2';
    }
  }

  const today = new Date();
  const dateStr = `${today.getUTCFullYear()}.${String(today.getUTCMonth() + 1).padStart(2, '0')}.${String(today.getUTCDate()).padStart(2, '0')}`;
  const headers: string[] = [
    `[Event "Chess.com Game"]`,
    `[Site "Chess.com"]`,
    `[Date "${dateStr}"]`,
    `[White "${meta.whiteName || 'White'}"]`,
    `[Black "${meta.blackName || 'Black'}"]`,
    `[Result "${result}"]`,
  ];
  if (meta.whiteRating) headers.push(`[WhiteElo "${meta.whiteRating}"]`);
  if (meta.blackRating) headers.push(`[BlackElo "${meta.blackRating}"]`);
  if (meta.termination) headers.push(`[Termination "${meta.termination.replace(/"/g, "'")}"]`);
  if (meta.url) headers.push(`[Link "${meta.url}"]`);

  const moveParts: string[] = [];
  for (let i = 0; i < validSans.length; i++) {
    const moveNum = Math.floor(i / 2) + 1;
    const isWhite = i % 2 === 0;
    const clk = meta.clocks[i];
    const clkStr = clk !== undefined ? ` {[%clk ${formatClkTag(clk)}]}` : '';
    if (isWhite) {
      moveParts.push(`${moveNum}. ${validSans[i]}${clkStr}`);
    } else {
      moveParts.push(`${validSans[i]}${clkStr}`);
    }
  }
  moveParts.push(result);

  return {
    pgn: `${headers.join('\n')}\n\n${moveParts.join(' ')}`,
    validCount: validSans.length,
  };
}

function extractChessComGame(): ExtractionResponse {
  const url = window.location.href;
  const flipped = isBoardFlipped();
  const bottom = extractPlayerBlock('#board-layout-player-bottom, .board-layout-player-bottom, .player-bottom');
  const top = extractPlayerBlock('#board-layout-player-top, .board-layout-player-top, .player-top');

  const white = flipped ? top : bottom;
  const black = flipped ? bottom : top;
  const idMatch = url.match(/\/game\/(?:live|daily)\/(\d+)/i);
  const id = `chess.com:${idMatch ? idMatch[1] : Date.now()}`;

  // 1. Direct PGN textarea if open in Share dialog
  const textareaPgn = findPgnTextarea();
  if (textareaPgn) {
    const headers: Record<string, string> = {};
    const re = /^\[(\w+)\s+"([^"]*)"\]/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(textareaPgn)) !== null) headers[m[1]] = m[2];
    return {
      ok: true,
      game: {
        id,
        source: 'chess.com',
        url,
        pgn: textareaPgn,
        headers,
        whiteName: headers.White || white.name || 'White',
        blackName: headers.Black || black.name || 'Black',
        whiteAvatar: white.avatar,
        blackAvatar: black.avatar,
        whiteRating: headers.WhiteElo ? parseInt(headers.WhiteElo, 10) : white.rating,
        blackRating: headers.BlackElo ? parseInt(headers.BlackElo, 10) : black.rating,
        result: headers.Result || '*',
        termination: headers.Termination,
        timeControl: headers.TimeControl,
        date: headers.Date,
        eco: headers.ECO,
        openingName: headers.Opening,
        flipped,
        extractedAt: Date.now(),
      },
    };
  }

  // 2. DOM move list extraction
  const { sans, clocks } = extractChessComMoves();
  const { result, termination } = detectResult(url);
  if (sans.length >= 1) {
    const built = buildPgnFromSans(sans, {
      whiteName: white.name || 'White',
      blackName: black.name || 'Black',
      whiteRating: white.rating,
      blackRating: black.rating,
      result,
      termination,
      url,
      clocks,
    });
    if (built) {
      return {
        ok: true,
        game: {
          id,
          source: 'chess.com',
          url,
          pgn: built.pgn,
          headers: {
            White: white.name || 'White',
            Black: black.name || 'Black',
            Result: result,
          },
          whiteName: white.name || 'White',
          blackName: black.name || 'Black',
          whiteAvatar: white.avatar,
          blackAvatar: black.avatar,
          whiteRating: white.rating,
          blackRating: black.rating,
          result,
          termination,
          flipped,
          clocks,
          sans,
          extractedAt: Date.now(),
        },
      };
    }
  }

  // 3. Even if DOM move list is virtualized or hidden, return player/URL metadata so background worker can query Chess.com PubAPI
  if (idMatch && (white.name || black.name)) {
    return {
      ok: true,
      game: {
        id,
        source: 'chess.com',
        url,
        pgn: '',
        headers: {},
        whiteName: white.name || 'White',
        blackName: black.name || 'Black',
        whiteRating: white.rating,
        blackRating: black.rating,
        result,
        termination,
        flipped,
        extractedAt: Date.now(),
      },
    };
  }

  return {
    ok: false,
    error: 'No game moves were found on this Chess.com page. Make sure you are on an active or finished game tab.',
  };
}

function extractLichessGame(): ExtractionResponse {
  const url = window.location.href;
  const flipped = !!document.querySelector('.cg-wrap.orientation-black');
  const pgnEl = document.querySelector('.pgn');
  if (pgnEl) {
    const pgnText = cleanText(pgnEl);
    if (pgnText.includes('1.')) {
      return {
        ok: true,
        game: {
          id: `lichess:${url.split('/').pop() || Date.now()}`,
          source: 'lichess',
          url,
          pgn: pgnText,
          headers: {},
          whiteName: 'White',
          blackName: 'Black',
          result: '*',
          flipped,
          extractedAt: Date.now(),
        },
      };
    }
  }
  return {
    ok: true,
    game: {
      id: `lichess:${Date.now()}`,
      source: 'lichess',
      url,
      pgn: '',
      headers: {},
      whiteName: 'White',
      blackName: 'Black',
      result: '*',
      flipped,
      extractedAt: Date.now(),
    },
  };
}

const handler = (
  message: { type?: string },
  _sender: chrome.runtime.MessageSender,
  sendResponse: (resp: ExtractionResponse) => void
) => {
  if (message?.type !== 'ARGUS_EXTRACT_GAME') return false;
  try {
    if (window.location.hostname.includes('lichess.org')) {
      sendResponse(extractLichessGame());
    } else {
      sendResponse(extractChessComGame());
    }
  } catch (err) {
    sendResponse({
      ok: false,
      error: err instanceof Error ? err.message : 'Extraction failed',
    });
  }
  return true;
};

// Avoid duplicate listener registration if injected multiple times
const w = window as unknown as { __argusChessInjected?: boolean };
if (!w.__argusChessInjected) {
  w.__argusChessInjected = true;
  chrome.runtime.onMessage.addListener(handler);

  // Replace Chess.com's green "Game Review" buttons (both inside the game-over modal
  // and right sidebar) with a clean solid white "Postmoterm Report" button with black
  // text using Chess.com's exact font, sizing, and border radius.
  if (window.location.hostname.includes('chess.com')) {
    const REPLACED_ATTR = 'data-argus-postmoterm';

    const styleAsPostmoterm = (el: HTMLElement) => {
      if (el.getAttribute(REPLACED_ATTR) === '1') return;
      el.setAttribute(REPLACED_ATTR, '1');

      const cs = window.getComputedStyle(el);
      const fontFamily = cs.fontFamily;
      const fontSize = cs.fontSize;
      const fontWeight = cs.fontWeight || '700';

      el.textContent = 'Postmortem Report';
      el.style.setProperty('background', '#FFFFFF', 'important');
      el.style.setProperty('background-color', '#FFFFFF', 'important');
      el.style.setProperty('background-image', 'none', 'important');
      el.style.setProperty('color', '#111111', 'important');
      el.style.setProperty('border', '1px solid rgba(0, 0, 0, 0.14)', 'important');
      el.style.setProperty('box-shadow', '0 3px 0 0 #CFCFCC', 'important');
      el.style.setProperty('text-shadow', 'none', 'important');
      el.style.setProperty('font-family', fontFamily, 'important');
      el.style.setProperty('font-size', fontSize, 'important');
      el.style.setProperty('font-weight', fontWeight, 'important');
      el.style.setProperty('cursor', 'pointer', 'important');
      el.style.setProperty('display', 'inline-flex', 'important');
      el.style.setProperty('align-items', 'center', 'important');
      el.style.setProperty('justify-content', 'center', 'important');
      el.style.setProperty('transition', 'background-color 140ms ease, transform 90ms ease', 'important');

      el.addEventListener('mouseenter', () => {
        el.style.setProperty('background', '#EFEFED', 'important');
        el.style.setProperty('background-color', '#EFEFED', 'important');
      });
      el.addEventListener('mouseleave', () => {
        el.style.setProperty('background', '#FFFFFF', 'important');
        el.style.setProperty('background-color', '#FFFFFF', 'important');
      });

      // Remove link navigation if anchor element so Chess.com doesn't open paywall
      if (el.tagName === 'A') {
        el.setAttribute('data-argus-orig-href', el.getAttribute('href') || '');
        el.removeAttribute('href');
      }

      // Intercept click in capture phase so Chess.com's own handler never fires
      el.addEventListener(
        'click',
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          const res = extractChessComGame();
          chrome.runtime.sendMessage({
            type: 'ARGUS_OPEN_REVIEW',
            game: res.ok ? res.game : undefined,
            url: window.location.href,
          });
        },
        true
      );
    };

    const scanGameReviewButtons = () => {
      const candidates = document.querySelectorAll<HTMLElement>(
        'a, button, [role="button"], .game-review-buttons-review, [data-cy*="game-review"]'
      );
      candidates.forEach((el) => {
        if (el.getAttribute(REPLACED_ATTR) === '1') return;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        const isExactReviewBtn =
          /^game review$/i.test(txt) ||
          (el.classList.contains('game-review-buttons-review') && /review/i.test(txt)) ||
          (el.getAttribute('data-cy') === 'game-review-button');
        if (!isExactReviewBtn) return;
        // Skip tiny inline text links if not styled like a primary button
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height < 28) return;
        styleAsPostmoterm(el);
      });
    };

    scanGameReviewButtons();
    let timer: number | undefined;
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(scanGameReviewButtons, 120);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
}
