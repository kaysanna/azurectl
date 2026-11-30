// Appearance choices, kept in WebView2 storage under %LOCALAPPDATA%\com.kaysanna.azurectl,
// which survives app updates. Every read and write tolerates storage being unavailable.
import { convertFileSrc } from '@tauri-apps/api/core';
import { api, inTauri } from './api';

export interface Artwork {
  /** /art/azurepro/... for bundled art, an absolute path for the player's own pictures */
  path: string;
  name: string;
  custom: boolean;
}

export type Theme = 'system' | 'dark' | 'light';

interface Saved {
  art: boolean;
  hidden: string[];
  interval: number; // seconds; 0 keeps one picture
  theme: Theme;
}

const KEY = 'azurectl-prefs-v1';

function load(): Saved {
  const fallback: Saved = { art: true, hidden: [], interval: 45, theme: 'system' };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw);
      return {
        art: v.art !== false,
        hidden: Array.isArray(v.hidden) ? v.hidden.filter((x: unknown) => typeof x === 'string') : [],
        interval: Number.isFinite(v.interval) && v.interval >= 0 ? v.interval : 45,
        theme: v.theme === 'dark' || v.theme === 'light' ? v.theme : 'system',
      };
    }
    // 0.2.0 previews stored the theme on its own.
    const t = localStorage.getItem('theme');
    if (t === 'dark' || t === 'light') fallback.theme = t;
  } catch {}
  return fallback;
}

export const prefs = $state<Saved>(load());

export function savePrefs() {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
    localStorage.setItem('theme', prefs.theme);
  } catch {}
}

export function isShown(a: Artwork) {
  return !prefs.hidden.includes(a.path);
}

export function toggleArt(a: Artwork) {
  prefs.hidden = isShown(a) ? [...prefs.hidden, a.path] : prefs.hidden.filter((p) => p !== a.path);
  savePrefs();
}

export function setAll(list: Artwork[], shown: boolean) {
  const paths = new Set(list.map((a) => a.path));
  prefs.hidden = shown ? prefs.hidden.filter((p) => !paths.has(p)) : [...new Set([...prefs.hidden, ...paths])];
  savePrefs();
}

export function applyTheme() {
  const dark = prefs.theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : prefs.theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function artSrc(a: Artwork) {
  return a.custom && inTauri ? convertFileSrc(a.path) : a.path;
}

function artName(file: string) {
  const s = file.replace(/\.[^.]+$/, '');
  const m = s.match(/^\d+_(.+)$/);
  return (m ? m[1] : s).replace(/_/g, ' ');
}

/** Bundled Azurepro art (inside the EXE) followed by the player's own pictures. */
export async function allArtwork(): Promise<Artwork[]> {
  const [bundled, mine] = await Promise.all([
    fetch('/art/manifest.json')
      .then((r) => (r.ok ? r.json() : {}))
      .then((m: Record<string, string[]>) => (m.azurepro ?? []).map((f) => ({ path: `/art/azurepro/${f}`, name: artName(f), custom: false })))
      .catch(() => [] as Artwork[]),
    api.listBackgrounds().then((l) => l.map((b) => ({ path: b.path, name: b.name, custom: true }))).catch(() => [] as Artwork[]),
  ]);
  return [...bundled, ...mine];
}

export const artwork = $state<{ list: Artwork[]; version: number }>({ list: [], version: 0 });

export async function reloadArtwork() {
  artwork.list = await allArtwork();
  artwork.version++;
}
