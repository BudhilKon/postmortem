import React from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  RefreshCw,
  Sun,
  Moon,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { Switch as GlassSwitch } from '@/components/liquid-glass/controls/Switch';
import {
  DEPTH_PRESET_VALUES,
  type DepthPreset,
  type PieceStyle,
  type ReviewSettings,
} from '../types/chess';
import {
  ENGINE_CATALOG,
  formatBytes,
  getEngineSpec,
  getMaxThreads,
  isMultiThreadSupported,
} from '../lib/engineCatalog';
import type { DownloadProgress } from '../lib/engineStore';
import { getCurrentVersion, type UpdateState } from '../lib/updater';

interface SettingsModalProps {
  open: boolean;
  settings: ReviewSettings;
  hasGame: boolean;
  installedEngines: Record<string, { sizeBytes: number; downloadedAt: number }>;
  downloading: Record<string, DownloadProgress>;
  engineError: string | null;
  updateState: UpdateState | null;
  updateRepo: string;
  checkingUpdate: boolean;
  onSaveUpdateRepo: (repo: string) => void;
  onCheckUpdate: (repo?: string) => void;
  onToggleAutoCheck: (enabled: boolean) => void;
  onClose: () => void;
  onChange: (next: Partial<ReviewSettings>) => void;
  onDownloadEngine: (engineId: string) => void;
  onCancelDownload: (engineId: string) => void;
  onDeleteEngine: (engineId: string) => void;
  onReanalyze: () => void;
  onExportAnnotated: () => void;
  onCopyRawPgn: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  hasGame,
  installedEngines,
  downloading,
  engineError,
  updateState,
  updateRepo,
  checkingUpdate,
  onSaveUpdateRepo,
  onCheckUpdate,
  onToggleAutoCheck,
  onClose,
  onChange,
  onDownloadEngine,
  onCancelDownload,
  onDeleteEngine,
  onReanalyze,
  onExportAnnotated,
  onCopyRawPgn,
}) => {
  const [copied, setCopied] = React.useState(false);
  const [repoDraft, setRepoDraft] = React.useState(updateRepo);
  const [enginesOpen, setEnginesOpen] = React.useState(false);

  React.useEffect(() => {
    setRepoDraft(updateRepo);
  }, [updateRepo, open]);

  if (!open) return null;

  const currentVersion = getCurrentVersion();
  const updateStatusText = (() => {
    if (checkingUpdate) return 'Checking GitHub releases…';
    if (!updateState) return 'Checks GitHub once a day.';
    switch (updateState.status) {
      case 'update-available':
        return `Update available: v${updateState.latestVersion} (installed v${currentVersion})`;
      case 'up-to-date':
        return `Up to date (v${currentVersion})`;
      case 'no-releases':
        return `No GitHub releases published yet for ${updateState.repo}.`;
      case 'error':
        return updateState.error || 'Could not reach GitHub.';
      case 'unconfigured':
        return 'Enter your GitHub repo (owner/repo) to enable daily checks.';
      default:
        return 'Checks GitHub once a day.';
    }
  })();

  const activeSpec = getEngineSpec(settings.engineId);
  const mtSupported = isMultiThreadSupported();
  const maxThreads = getMaxThreads();
  const downloadedBytes = Object.values(installedEngines).reduce((s, r) => s + r.sizeBytes, 0);

  const handleCopy = () => {
    onCopyRawPgn();
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="settings-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Preferences">
        <div className="settings-head">
          <h2>Preferences</h2>
          <button type="button" className="icon-btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="settings-body">
          {/* Interface Style: Liquid Glass vs Classic */}
          <div className="setting-group">
            <label className="setting-label">Interface style</label>
            <div className="seg-choice">
              <button
                type="button"
                className={`seg-choice-btn ${settings.uiStyle === 'glass' ? 'is-active' : ''}`}
                onClick={() => onChange({ uiStyle: 'glass' })}
              >
                <Sparkles size={13} /> Liquid Glass
              </button>
              <button
                type="button"
                className={`seg-choice-btn ${settings.uiStyle === 'classic' ? 'is-active' : ''}`}
                onClick={() => onChange({ uiStyle: 'classic' })}
              >
                <Square size={13} /> Classic
              </button>
            </div>
          </div>

          {/* Appearance */}
          <div className="setting-group">
            <label className="setting-label">Appearance</label>
            <div className="seg-choice">
              <button
                type="button"
                className={`seg-choice-btn ${settings.theme === 'dark' ? 'is-active' : ''}`}
                onClick={() => onChange({ theme: 'dark' })}
              >
                <Moon size={13} /> Dark
              </button>
              <button
                type="button"
                className={`seg-choice-btn ${settings.theme === 'light' ? 'is-active' : ''}`}
                onClick={() => onChange({ theme: 'light' })}
              >
                <Sun size={13} /> Paper Light
              </button>
            </div>
          </div>

          {/* Engine Manager (collapsible dropdown) */}
          <div className="setting-group">
            <div className="setting-label-row">
              <label className="setting-label">Chess Engines</label>
              <span className="setting-meta tabular">
                {downloadedBytes > 0 ? `${formatBytes(downloadedBytes)} downloaded` : '1.8 MB built-in'}
              </span>
            </div>

            {engineError && <div className="engine-error-banner">{engineError}</div>}

            <button
              type="button"
              className="engine-dropdown-trigger"
              aria-expanded={enginesOpen}
              onClick={() => setEnginesOpen((v) => !v)}
            >
              <span className="engine-dropdown-left">
                <span className="engine-card-name">{activeSpec.name}</span>
                <span className="engine-card-size tabular">{activeSpec.sizeLabel}</span>
                <span className="engine-active-pill">
                  <Check size={10} /> Active
                </span>
              </span>
              {enginesOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>

            {enginesOpen && (
              <>
                <div className="engine-list">
                  {ENGINE_CATALOG.map((spec) => {
                    const isInstalled = spec.builtin || Boolean(installedEngines[spec.id]);
                    const isActive = settings.engineId === spec.id;
                    const dl = downloading[spec.id];
                    const mtBlocked = spec.multiThreaded && !mtSupported;

                    return (
                      <div key={spec.id} className={`engine-card ${isActive ? 'is-active' : ''}`}>
                        <div className="engine-card-top">
                          <div className="engine-card-info">
                            <div className="engine-card-name-row">
                              <span className="engine-card-name">{spec.name}</span>
                              {spec.multiThreaded && (
                                <span className="engine-tag">Multi-thread</span>
                              )}
                              {spec.builtin && (
                                <span className="engine-tag">Built-in</span>
                              )}
                              <span className="engine-card-size tabular">{spec.sizeLabel}</span>
                            </div>
                            <div className="engine-card-desc">
                              {spec.description}
                              {mtBlocked && ' (Multi-threading requires the installed extension.)'}
                            </div>
                          </div>

                          <div className="engine-card-actions">
                            {dl ? (
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                onClick={() => onCancelDownload(spec.id)}
                              >
                                Cancel
                              </button>
                            ) : isActive ? (
                              <span className="engine-active-pill">
                                <Check size={11} /> Active
                              </span>
                            ) : isInstalled ? (
                              <>
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm"
                                  disabled={mtBlocked}
                                  onClick={() => onChange({ engineId: spec.id })}
                                >
                                  Use
                                </button>
                                {!spec.builtin && (
                                  <button
                                    type="button"
                                    className="icon-btn-sm"
                                    title={`Delete ${spec.name} (${spec.sizeLabel})`}
                                    onClick={() => onDeleteEngine(spec.id)}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn-primary btn-sm"
                                disabled={mtBlocked}
                                onClick={() => onDownloadEngine(spec.id)}
                              >
                                <Download size={12} /> Download
                              </button>
                            )}
                          </div>
                        </div>

                        {dl && (
                          <div className="engine-dl-progress">
                            <div className="progress-track">
                              <div className="progress-bar" style={{ width: `${dl.percent}%` }} />
                            </div>
                            <div className="engine-dl-meta tabular">
                              <span>
                                {formatBytes(dl.loadedBytes)} / {formatBytes(dl.totalBytes)}
                              </span>
                              <span>
                                {dl.percent}% · {dl.speedText}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {activeSpec.multiThreaded && mtSupported && (
                  <div className="threads-row">
                    <span className="threads-label">CPU Threads ({activeSpec.shortName})</span>
                    <div className="seg-mini">
                      {Array.from({ length: maxThreads }, (_, i) => i + 1).map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={`seg-mini-btn tabular ${settings.engineThreads === n ? 'is-active' : ''}`}
                          onClick={() => onChange({ engineThreads: n })}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="engine-note">
                  Optional WASM engines download from unpkg (official Stockfish npm builds) only when you click Download and stay cached locally in IndexedDB.
                </div>
              </>
            )}
          </div>

          {/* Engine Depth */}
          <div className="setting-group">
            <label className="setting-label">Review Engine Depth</label>
            <div className="depth-grid">
              {(Object.keys(DEPTH_PRESET_VALUES) as DepthPreset[]).map((key) => {
                const info = DEPTH_PRESET_VALUES[key];
                return (
                  <button
                    key={key}
                    type="button"
                    className={`depth-btn ${settings.depthPreset === key ? 'is-active' : ''}`}
                    onClick={() => onChange({ depthPreset: key })}
                  >
                    <span className="depth-name">{info.label}</span>
                    <span className="depth-val tabular">D{info.depth}</span>
                  </button>
                );
              })}
            </div>
            {hasGame && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                style={{ marginTop: 8, width: '100%' }}
                onClick={() => {
                  onReanalyze();
                  onClose();
                }}
              >
                <RefreshCw size={13} /> Re-analyze with {activeSpec.shortName} · D{DEPTH_PRESET_VALUES[settings.depthPreset].depth}
              </button>
            )}
          </div>

          {/* Piece Style */}
          <div className="setting-group">
            <label className="setting-label">Piece Style</label>
            <div className="seg-choice">
              {([
                { id: 'light', label: 'Light' },
                { id: 'staunton', label: 'Staunton' },
                { id: 'minimal', label: 'Minimal' },
                { id: 'outline', label: 'Outline' },
              ] as Array<{ id: PieceStyle; label: string }>).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`seg-choice-btn ${settings.pieceStyle === p.id ? 'is-active' : ''}`}
                  onClick={() => onChange({ pieceStyle: p.id })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Board & Audio Toggles */}
          <div className="setting-group">
            <label className="setting-label">Display and sound</label>
            <div className="toggle-list">
              {([
                ['showBestArrow', 'Best move arrow'],
                ['showThreatArrow', 'Threat arrow'],
                ['showMoveBadges', 'Classification badges'],
                ['showEvalBar', 'Evaluation bar'],
                ['showCoordinates', 'Coordinates'],
                ['soundEnabled', 'Sound effects'],
              ] as Array<[keyof ReviewSettings, string]>).map(([key, label]) => (
                <div key={key} className="toggle-row">
                  <span>{label}</span>
                  {settings.uiStyle === 'glass' ? (
                    <GlassSwitch
                      label=""
                      size="sm"
                      checked={Boolean(settings[key])}
                      color={settings.theme === 'dark' ? '#81B64C' : '#141414'}
                      onChange={(next) => onChange({ [key]: next })}
                    />
                  ) : (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settings[key])}
                      className={`apple-switch ${settings[key] ? 'is-on' : ''}`}
                      onClick={() => onChange({ [key]: !settings[key] })}
                    >
                      <span className="apple-switch-knob" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Export */}
          {hasGame && (
            <div className="setting-group">
              <label className="setting-label">Export</label>
              <div className="export-row">
                {settings.uiStyle === 'glass' ? (
                  <>
                    <GlassButton size="sm" onClick={onExportAnnotated}>
                      <Download size={13} /> Annotated PGN
                    </GlassButton>
                    <GlassButton size="sm" onClick={handleCopy}>
                      {copied ? <Check size={13} /> : null}
                      {copied ? 'Copied PGN' : 'Copy PGN'}
                    </GlassButton>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn-secondary btn-sm" onClick={onExportAnnotated}>
                      <Download size={13} /> Annotated PGN
                    </button>
                    <button type="button" className="btn-secondary btn-sm" onClick={handleCopy}>
                      {copied ? <Check size={13} /> : null}
                      {copied ? 'Copied PGN' : 'Copy Raw PGN'}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Updates (Daily GitHub release check) */}
          <div className="setting-group">
            <div className="setting-label-row">
              <label className="setting-label">Updates</label>
              <span className="setting-meta tabular">
                v{currentVersion}{settings.autoCheckUpdates ? ' · daily check' : ' · manual only'}
              </span>
            </div>
            <div className="update-card">
              <div className="toggle-row" style={{ padding: '2px 0' }}>
                <span>Auto-check once a day</span>
                {settings.uiStyle === 'glass' ? (
                  <GlassSwitch
                    label=""
                    size="sm"
                    checked={Boolean(settings.autoCheckUpdates)}
                    color={settings.theme === 'dark' ? '#81B64C' : '#141414'}
                    onChange={(next) => onToggleAutoCheck(next)}
                  />
                ) : (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(settings.autoCheckUpdates)}
                    className={`apple-switch ${settings.autoCheckUpdates ? 'is-on' : ''}`}
                    onClick={() => onToggleAutoCheck(!settings.autoCheckUpdates)}
                  >
                    <span className="apple-switch-knob" />
                  </button>
                )}
              </div>
              <div className="inline-form">
                <input
                  type="text"
                  className="text-input"
                  placeholder="username/postmortem"
                  aria-label="GitHub repository"
                  value={repoDraft}
                  onChange={(e) => setRepoDraft(e.target.value)}
                  onBlur={() => {
                    if (repoDraft.trim() !== updateRepo) onSaveUpdateRepo(repoDraft);
                  }}
                />
                {settings.uiStyle === 'glass' ? (
                  <GlassButton
                    size="sm"
                    disabled={checkingUpdate}
                    onClick={() => onCheckUpdate(repoDraft)}
                  >
                    <RefreshCw size={12} /> {checkingUpdate ? 'Checking' : 'Check'}
                  </GlassButton>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={checkingUpdate}
                    onClick={() => onCheckUpdate(repoDraft)}
                  >
                    <RefreshCw size={12} /> {checkingUpdate ? 'Checking' : 'Check'}
                  </button>
                )}
              </div>
              <div className="update-meta-row">
                <span className="engine-card-desc">{updateStatusText}</span>
                {updateState?.checkedAt && (
                  <span className="setting-meta tabular">
                    {new Date(updateState.checkedAt).toLocaleString()}
                  </span>
                )}
              </div>
              {updateState?.status === 'update-available' && updateState.downloadUrl && (
                <div className="update-actions">
                  <a
                    href={updateState.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-primary btn-sm update-link-btn"
                  >
                    <Download size={12} /> Download v{updateState.latestVersion}
                  </a>
                  {updateState.releaseUrl && (
                    <a
                      href={updateState.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-ghost btn-sm update-link-btn"
                    >
                      Release notes
                    </a>
                  )}
                </div>
              )}
              <div className="engine-note">
                Unpacked extensions cannot overwrite their own files on disk under Chromium MV3; downloading a release zip lets you replace dist/ and click Reload.
              </div>
            </div>
          </div>

          {/* Typography & Attribution */}
          <div className="settings-footer">
            <div>Typography prioritizes local Apple San Francisco (SF Pro) with Inter Variable fallback.</div>
            <div>Engines: Stockfish 17.1 / 18 / 19 WASM (GPLv3) · Openings: Lichess CC0 · Pieces: cburnett (GPLv2+) &amp; Argus Minimal.</div>
          </div>
        </div>
      </div>
    </div>
  );
};
