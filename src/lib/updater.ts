export const UPDATE_ALARM_NAME = 'postmortem_daily_update_check';
export const UPDATE_PERIOD_MINUTES = 1440; // Once every 24 hours
export const UPDATE_STATE_KEY = 'postmortem_update_state';
export const UPDATE_REPO_KEY = 'postmortem_update_repo';
export const UPDATE_AUTO_CHECK_KEY = 'postmortem_auto_check_updates';
export const DEFAULT_GITHUB_REPO = 'BudhilKon/postmortem';
export const FALLBACK_VERSION = '1.1.3';

export type UpdateStatus =
  | 'idle'
  | 'up-to-date'
  | 'update-available'
  | 'no-releases'
  | 'unconfigured'
  | 'error';

export interface UpdateState {
  status: UpdateStatus;
  repo: string;
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  downloadUrl?: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  checkedAt?: number;
  error?: string;
  dismissedVersion?: string;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export function getCurrentVersion(): string {
  if (typeof chrome !== 'undefined' && chrome.runtime?.getManifest) {
    try {
      const manifestVersion = chrome.runtime.getManifest().version;
      if (manifestVersion) {
        // Prefer the compiled bundle version if Chromium still caches an older manifest.json in memory
        return compareSemver(manifestVersion, FALLBACK_VERSION) > 0
          ? FALLBACK_VERSION
          : manifestVersion;
      }
    } catch {
      // Fallback below
    }
  }
  return FALLBACK_VERSION;
}

/** Normalizes `owner/repo` or a full `https://github.com/owner/repo` URL into `owner/repo`. */
export function normalizeRepoSlug(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/^https?:\/\/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:[/?#]|$)/i);
  if (urlMatch) return `${urlMatch[1]}/${urlMatch[2]}`;
  const slugMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  return slugMatch ? `${slugMatch[1]}/${slugMatch[2]}` : '';
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const m = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.') : [],
  };
}

/** Returns 1 if `latest > current`, -1 if `latest < current`, 0 if equal or unparseable. */
export function compareSemver(current: string, latest: string): number {
  const a = parseSemver(current);
  const b = parseSemver(latest);
  if (!a || !b) return 0;

  if (b.major !== a.major) return b.major > a.major ? 1 : -1;
  if (b.minor !== a.minor) return b.minor > a.minor ? 1 : -1;
  if (b.patch !== a.patch) return b.patch > a.patch ? 1 : -1;

  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return -1;
  if (b.prerelease.length === 0) return 1;

  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i++) {
    const pa = a.prerelease[i];
    const pb = b.prerelease[i];
    if (pa === undefined) return 1;
    if (pb === undefined) return -1;
    if (pa === pb) continue;
    const na = /^\d+$/.test(pa) ? Number(pa) : NaN;
    const nb = /^\d+$/.test(pb) ? Number(pb) : NaN;
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return nb > na ? 1 : -1;
    if (!Number.isNaN(na)) return 1;
    if (!Number.isNaN(nb)) return -1;
    return pb > pa ? 1 : -1;
  }
  return 0;
}

async function readLocal<T>(key: string): Promise<T | null> {
  if (hasChromeStorage()) {
    const out = await chrome.storage.local.get(key);
    return (out[key] as T | undefined) ?? null;
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeLocal<T>(key: string, value: T): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in preview mode
  }
}

export async function loadUpdateRepo(): Promise<string> {
  return DEFAULT_GITHUB_REPO;
}

export function normalizeUpdateState(state: UpdateState): UpdateState {
  const currentVersion = getCurrentVersion();
  if (
    state.status === 'update-available' &&
    state.latestVersion &&
    compareSemver(currentVersion, state.latestVersion) <= 0
  ) {
    return {
      ...state,
      status: 'up-to-date',
      currentVersion,
      repo: DEFAULT_GITHUB_REPO,
      dismissedVersion: undefined,
    };
  }
  return { ...state, currentVersion, repo: DEFAULT_GITHUB_REPO };
}

export async function saveUpdateRepo(repo: string): Promise<string> {
  const normalized = normalizeRepoSlug(repo);
  await writeLocal(UPDATE_REPO_KEY, normalized);
  return normalized;
}

export async function loadAutoCheckUpdates(): Promise<boolean> {
  const stored = await readLocal<boolean>(UPDATE_AUTO_CHECK_KEY);
  return stored !== false; // Defaults to true
}

export async function saveAutoCheckUpdates(enabled: boolean): Promise<boolean> {
  await writeLocal(UPDATE_AUTO_CHECK_KEY, Boolean(enabled));
  return Boolean(enabled);
}

export async function loadUpdateState(): Promise<UpdateState> {
  const stored = await readLocal<UpdateState>(UPDATE_STATE_KEY);
  const currentVersion = getCurrentVersion();
  const repo = await loadUpdateRepo();
  if (!stored) {
    return { status: repo ? 'idle' : 'unconfigured', repo, currentVersion };
  }
  // If the user already reloaded into the latest (or newer) version, clear stale update banner.
  const normalized = normalizeUpdateState(stored);
  if (normalized.status !== stored.status) {
    await writeLocal(UPDATE_STATE_KEY, normalized);
    await syncActionBadge(normalized);
  }
  return normalized;
}

export async function syncActionBadge(state: UpdateState): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.action?.setBadgeText) return;
  try {
    const shouldShow =
      state.status === 'update-available' &&
      Boolean(state.latestVersion) &&
      state.dismissedVersion !== state.latestVersion;
    if (shouldShow) {
      await chrome.action.setBadgeBackgroundColor({ color: '#FFFFFF' });
      await chrome.action.setBadgeTextColor?.({ color: '#141414' });
      await chrome.action.setBadgeText({ text: '1' });
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch {
    // Ignore badge errors in contexts without chrome.action
  }
}

export async function dismissUpdateVersion(version: string): Promise<UpdateState> {
  const current = await loadUpdateState();
  const next: UpdateState = { ...current, dismissedVersion: version };
  await writeLocal(UPDATE_STATE_KEY, next);
  await syncActionBadge(next);
  return next;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

export async function checkForGitHubUpdate(repoOverride?: string): Promise<UpdateState> {
  const currentVersion = getCurrentVersion();
  const prev = await readLocal<UpdateState>(UPDATE_STATE_KEY);
  const repo = repoOverride !== undefined ? normalizeRepoSlug(repoOverride) : await loadUpdateRepo();
  const checkedAt = Date.now();

  if (!repo) {
    const unconfigured: UpdateState = {
      status: 'unconfigured',
      repo: '',
      currentVersion,
      checkedAt,
    };
    await writeLocal(UPDATE_STATE_KEY, unconfigured);
    await syncActionBadge(unconfigured);
    return unconfigured;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.status === 404) {
      const noReleases: UpdateState = {
        status: 'no-releases',
        repo,
        currentVersion,
        checkedAt,
      };
      await writeLocal(UPDATE_STATE_KEY, noReleases);
      await syncActionBadge(noReleases);
      return noReleases;
    }

    if (!res.ok) {
      throw new Error(`GitHub API returned HTTP ${res.status}`);
    }

    const data = (await res.json()) as GitHubReleaseResponse;
    const rawTag = data.tag_name?.trim() || '';
    const latestVersion = rawTag.replace(/^v/i, '');
    const zipAsset = data.assets?.find((a) => /\.zip$/i.test(a.name || ''))?.browser_download_url;
    const releaseUrl = data.html_url || `https://github.com/${repo}/releases/latest`;
    const isNewer = latestVersion ? compareSemver(currentVersion, latestVersion) > 0 : false;

    const next: UpdateState = {
      status: isNewer ? 'update-available' : 'up-to-date',
      repo,
      currentVersion,
      latestVersion: latestVersion || undefined,
      releaseUrl,
      downloadUrl: zipAsset || releaseUrl,
      releaseName: data.name || rawTag || undefined,
      releaseNotes: data.body ? data.body.slice(0, 600) : undefined,
      publishedAt: data.published_at,
      checkedAt,
      dismissedVersion:
        isNewer && prev?.dismissedVersion === latestVersion ? prev.dismissedVersion : undefined,
    };
    await writeLocal(UPDATE_STATE_KEY, next);
    await syncActionBadge(next);
    return next;
  } catch (err) {
    clearTimeout(timeout);
    const failed: UpdateState = {
      status: 'error',
      repo,
      currentVersion,
      checkedAt,
      error: err instanceof Error ? err.message : 'Failed to check GitHub for updates.',
      dismissedVersion: prev?.dismissedVersion,
    };
    await writeLocal(UPDATE_STATE_KEY, failed);
    await syncActionBadge(failed);
    return failed;
  }
}
