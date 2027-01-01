import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Clock,
  FileUp,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import type { CachedReview, ChessComRecentGame, ExtractedGame, ThemeMode, UiStyle } from '../types/chess';
import { HairlineCenter } from './HairlineCenter';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  fetchChessComPlayerProfile,
  fetchLichessGameByIdOrUrl,
  fetchRecentChessComGames,
  loadKnownUsernames,
  rememberUsernames,
  type ChessComPlayerProfile,
} from '../lib/storage';
import { buildGameFromPgnText } from '../lib/pgn';

interface HistoryImportViewProps {
  history: CachedReview[];
  theme: ThemeMode;
  uiStyle: UiStyle;
  bannerMessage?: string | null;
  compact?: boolean;
  onLoadGame: (game: ExtractedGame, cached?: CachedReview) => void;
  onDeleteHistory: (gameId: string) => void;
}

export const HistoryImportView: React.FC<HistoryImportViewProps> = ({
  history,
  theme,
  uiStyle,
  bannerMessage,
  compact = false,
  onLoadGame,
  onDeleteHistory,
}) => {
  const [pgnText, setPgnText] = useState('');
  const [usernameQuery, setUsernameQuery] = useState('');
  const [knownUsers, setKnownUsers] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<ChessComPlayerProfile[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [selectedUser, setSelectedUser] = useState<ChessComPlayerProfile | null>(null);
  const [lichessUrl, setLichessUrl] = useState('');
  const [recentGames, setRecentGames] = useState<ChessComRecentGame[]>([]);
  const [loadingGames, setLoadingGames] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadKnownUsernames().then(setKnownUsers);
  }, [history]);

  // Suggest matching usernames as user types (local reviewed/searched players + live exact Chess.com PubAPI profile)
  useEffect(() => {
    if (selectedUser) return;
    const q = usernameQuery.trim();
    const ql = q.toLowerCase();

    const localMatches: ChessComPlayerProfile[] = knownUsers
      .filter((u) => !ql || u.toLowerCase().includes(ql))
      .slice(0, 6)
      .map((u) => ({ username: u, source: 'recent' }));

    setSuggestions(localMatches);

    if (ql.length < 2 || /\s/.test(ql)) {
      setSearchingUsers(false);
      return;
    }

    const ac = new AbortController();
    setSearchingUsers(true);
    const timer = window.setTimeout(async () => {
      const profile = await fetchChessComPlayerProfile(q, ac.signal);
      if (ac.signal.aborted) return;
      setSearchingUsers(false);
      if (profile) {
        setSuggestions((prev) => {
          const filtered = prev.filter((p) => p.username.toLowerCase() !== profile.username.toLowerCase());
          return [profile, ...filtered].slice(0, 8);
        });
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [usernameQuery, knownUsers, selectedUser]);

  const handleSelectUsername = async (profile: ChessComPlayerProfile) => {
    setError(null);
    setSelectedUser(profile);
    setRecentGames([]);
    setLoadingGames(true);
    try {
      await rememberUsernames([profile.username]);
      setKnownUsers(await loadKnownUsernames());
      const games = await fetchRecentChessComGames(profile.username, 10);
      setRecentGames(games);
      if (games.length === 0) {
        setError(`No public games found for "${profile.username}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recent games.');
    } finally {
      setLoadingGames(false);
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = usernameQuery.trim();
    if (!q) return;
    setError(null);
    setSearchingUsers(true);
    const profile = await fetchChessComPlayerProfile(q);
    setSearchingUsers(false);
    if (profile) {
      await handleSelectUsername(profile);
    } else {
      const localMatch = knownUsers.find((u) => u.toLowerCase() === q.toLowerCase());
      if (localMatch) {
        await handleSelectUsername({ username: localMatch, source: 'recent' });
      } else {
        setError(`No exact Chess.com account found for "${q}". Pick a suggestion or enter the exact username.`);
      }
    }
  };

  const handleLoadPgn = () => {
    setError(null);
    if (!pgnText.trim()) {
      setError('Paste a PGN first.');
      return;
    }
    try {
      const game = buildGameFromPgnText(pgnText);
      onLoadGame(game);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse PGN.');
    }
  };

  const handleFetchLichess = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!lichessUrl.trim()) return;
    setLoadingGames(true);
    try {
      const pgn = await fetchLichessGameByIdOrUrl(lichessUrl);
      const game = buildGameFromPgnText(pgn);
      game.source = 'lichess';
      game.url = lichessUrl.trim();
      onLoadGame(game);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Lichess game.');
    } finally {
      setLoadingGames(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setPgnText(text);
    const game = buildGameFromPgnText(text);
    onLoadGame(game);
  };

  const selectRecent = (g: ChessComRecentGame) => {
    const idMatch = g.url.match(/\/(\d+)$/);
    const game = buildGameFromPgnText(g.pgn);
    game.id = `chess.com:${idMatch ? idMatch[1] : g.end_time}`;
    game.source = 'chess.com';
    game.url = g.url;
    game.timeClass = g.time_class;
    game.timeControl = g.time_control;
    game.whiteName = g.white.username;
    game.blackName = g.black.username;
    game.whiteRating = g.white.rating;
    game.blackRating = g.black.rating;
    if (selectedUser) {
      game.flipped = g.black.username.toLowerCase() === selectedUser.username.toLowerCase();
    }
    void rememberUsernames([g.white.username, g.black.username]);
    onLoadGame(game);
  };

  return (
    <div className={compact ? 'panel-inner history-stack' : 'home-shell'}>
      {!compact && (
        <div className="home-hero-split">
          <div className="home-hero-copy">
            <div className="home-mark" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                <rect x="3" y="3" width="8.5" height="8.5" rx="2.2" fill="currentColor" />
                <rect x="12.5" y="12.5" width="8.5" height="8.5" rx="2.2" fill="currentColor" />
                <rect x="12.5" y="3" width="8.5" height="8.5" rx="2.2" fill="currentColor" fillOpacity="0.18" />
                <rect x="3" y="12.5" width="8.5" height="8.5" rx="2.2" fill="currentColor" fillOpacity="0.18" />
              </svg>
            </div>
            <h1 className="home-title">Postmortem</h1>
            <p className="home-subtitle">
              Local Stockfish game review and live multi-PV analysis. Finish a match on Chess.com and click Postmortem Report, or load a game below.
            </p>
            {bannerMessage && <div className="home-banner">{bannerMessage}</div>}
          </div>
          <HairlineCenter theme={theme} />
        </div>
      )}

      <div className={compact ? 'history-stack' : 'home-grid'}>
        {/* Chess.com Username Lookup -> Click Username -> Last 10 Games */}
        <div className="section-card">
          <div className="section-head">
            <span>Recent Chess.com Games</span>
            {selectedUser ? (
              <button
                type="button"
                className="text-link-btn"
                onClick={() => {
                  setSelectedUser(null);
                  setRecentGames([]);
                  setError(null);
                }}
              >
                <ArrowLeft size={12} /> Change user
              </button>
            ) : (
              <span className="section-hint">Last 10 games</span>
            )}
          </div>

          {!selectedUser ? (
            <>
              <form className="inline-form" onSubmit={handleSearchSubmit}>
                <div className="input-wrap">
                  <Search size={14} className="input-icon" />
                  <input
                    type="text"
                    className="text-input has-icon"
                    placeholder="Type Chess.com username…"
                    value={usernameQuery}
                    onChange={(e) => {
                      setUsernameQuery(e.target.value);
                      setError(null);
                    }}
                  />
                </div>
                <button type="submit" className="btn-primary btn-sm" disabled={searchingUsers}>
                  {searchingUsers ? 'Finding…' : 'Find'}
                </button>
              </form>

              {suggestions.length > 0 && (
                <div className="username-list">
                  {suggestions.map((u) => (
                    <button
                      key={u.username.toLowerCase()}
                      type="button"
                      className="username-row"
                      onClick={() => void handleSelectUsername(u)}
                    >
                      <span className="username-avatar">
                        {u.avatar ? (
                          <img src={u.avatar} alt="" className="username-avatar-img" />
                        ) : (
                          <User size={13} />
                        )}
                      </span>
                      <span className="username-meta">
                        <span className="username-name">
                          {u.title && <span className="username-title">{u.title}</span>}
                          {u.username}
                        </span>
                        <span className="username-sub">
                          {u.source === 'api'
                            ? [u.country, u.followers !== undefined ? `${u.followers.toLocaleString()} followers` : 'Verified profile']
                                .filter(Boolean)
                                .join(' · ')
                            : 'Recently reviewed'}
                        </span>
                      </span>
                      <ArrowRight size={14} className="recent-arrow" />
                    </button>
                  ))}
                </div>
              )}

              {usernameQuery.trim().length > 0 && suggestions.length === 0 && !searchingUsers && (
                <div className="empty-mini" style={{ marginTop: 8 }}>
                  No matching player found yet. Chess.com’s public API looks up exact usernames — keep typing or click Find.
                </div>
              )}
              {usernameQuery.trim().length === 0 && suggestions.length === 0 && (
                <div className="empty-mini" style={{ marginTop: 8 }}>
                  Enter a Chess.com username to pick the player and browse their last 10 games.
                </div>
              )}
            </>
          ) : (
            <>
              <div className="selected-user-banner">
                <span className="username-avatar">
                  {selectedUser.avatar ? (
                    <img src={selectedUser.avatar} alt="" className="username-avatar-img" />
                  ) : (
                    <User size={13} />
                  )}
                </span>
                <div className="username-meta">
                  <span className="username-name">{selectedUser.username}</span>
                  <span className="username-sub tabular">
                    {loadingGames ? 'Loading last 10 games…' : `${recentGames.length} recent games`}
                  </span>
                </div>
              </div>

              {recentGames.length > 0 && (
                <div className="recent-list">
                  {recentGames.map((g) => (
                    <button
                      key={g.url}
                      type="button"
                      className="recent-row"
                      onClick={() => selectRecent(g)}
                    >
                      <div className="recent-players">
                        <span className="recent-names">
                          {g.white.username} <span className="muted-sep">vs</span> {g.black.username}
                        </span>
                        <span className="recent-meta tabular">
                          {g.time_class} · {g.white.rating} / {g.black.rating} ·{' '}
                          {new Date(g.end_time * 1000).toLocaleDateString()}
                        </span>
                      </div>
                      <ArrowRight size={14} className="recent-arrow" />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* PGN Import & Lichess URL */}
        <div className="section-card">
          <div className="section-head">
            <span>Import PGN or Lichess</span>
            <button
              type="button"
              className="text-link-btn"
              onClick={() => fileRef.current?.click()}
            >
              <FileUp size={12} /> File
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".pgn,.txt"
              hidden
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
          </div>

          <textarea
            className="pgn-textarea mono"
            placeholder="Paste PGN notation here…"
            rows={compact ? 4 : 5}
            value={pgnText}
            onChange={(e) => setPgnText(e.target.value)}
          />
          <div className="import-actions">
            {uiStyle === 'glass' ? (
              <GlassButton size="sm" material="tinted" className="bg-white text-neutral-900" onClick={handleLoadPgn}>
                Analyze PGN
              </GlassButton>
            ) : (
              <button type="button" className="btn-primary btn-sm" onClick={handleLoadPgn}>
                Analyze PGN
              </button>
            )}
          </div>

          <form className="inline-form" style={{ marginTop: 10 }} onSubmit={handleFetchLichess}>
            <input
              type="text"
              className="text-input"
              placeholder="Or Lichess URL / Game ID"
              value={lichessUrl}
              onChange={(e) => setLichessUrl(e.target.value)}
            />
            <button type="submit" className="btn-secondary btn-sm" disabled={loadingGames}>
              Load
            </button>
          </form>

          {error && <div className="form-error">{error}</div>}
        </div>

        {/* Collapsible Reviewed History */}
        <div className="section-card">
          <button
            type="button"
            className="collapsible-head-btn"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
          >
            <span className="inline-icon-head">
              {historyOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <Clock size={13} />
              <span>Reviewed History</span>
            </span>
            <span className="section-hint tabular">{history.length}</span>
          </button>

          {historyOpen && (
            <div style={{ marginTop: 10 }}>
              {history.length === 0 ? (
                <div className="empty-mini">Games you review are cached locally for instant reopening.</div>
              ) : (
                <div className="recent-list" style={{ marginTop: 0 }}>
                  {history.map((item) => (
                    <div key={item.game.id} className="history-item-row">
                      <button
                        type="button"
                        className="history-item-main"
                        onClick={() => onLoadGame(item.game, item)}
                      >
                        <div className="recent-players">
                          <span className="recent-names">
                            {item.game.whiteName} <span className="muted-sep">vs</span> {item.game.blackName}
                          </span>
                          <span className="recent-meta tabular">
                            {item.summary.white.accuracy.toFixed(1)}% / {item.summary.black.accuracy.toFixed(1)}% ·{' '}
                            {item.summary.engineName ? `${item.summary.engineName} ` : ''}D{item.depth} · {item.game.result}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        className="icon-btn-sm"
                        title="Delete from history"
                        onClick={() => onDeleteHistory(item.game.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
