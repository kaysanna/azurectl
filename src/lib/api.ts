// Calls into the Rust back end. Outside Tauri (the vite preview) a small in-memory
// mock answers instead, so the UI can be developed without a server or save.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface Account { id: number; account: string }
export interface Connection { server: string; save: string; accounts: Account[]; live: boolean; settings_saved: boolean }
export interface CtlResult { ok: boolean; output: string; error: string; via: 'live' | 'reader' | 'script' }
export interface UpdateStatus { phase: string; text: string; version: string | null; progress: number }
export interface LaunchInfo { version: string; root: string | null }
export interface Background { path: string; name: string }
export interface LogFile { path: string; name: string; group: string; modified: number }

const real = {
  launchInfo: () => invoke<LaunchInfo>('launch_info'),
  connect: (root: string) => invoke<Connection>('connect', { root }),
  liveStatus: (root: string) => invoke<boolean>('live_status', { root }),
  run: (root: string, player: number, args: string[]) => invoke<CtlResult>('run_ctl', { root, player, args }),
  listLogs: (root: string) => invoke<LogFile[]>('list_logs', { root }),
  readLog: (path: string) => invoke<ArrayBuffer>('read_log', { path }),
  setLogsFolder: (folder: string) => invoke<void>('set_logs_folder', { folder }),
  listBackgrounds: () => invoke<Background[]>('list_backgrounds'),
  openBackgroundsFolder: () => invoke<void>('open_backgrounds_folder'),
  updateStatus: () => invoke<UpdateStatus>('self_update_status'),
  updateCheck: () => invoke<void>('self_update_check'),
  updateRestart: () => invoke<void>('self_update_restart'),
  onUpdate: (fn: (s: UpdateStatus) => void) => listen<UpdateStatus>('self-update', (e) => fn(e.payload)),
};

// ── preview mock ──
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mockLists: Record<string, string> = {
  'hero list': [
    '101003\tHAN_YOUYOU\tLv 100\tAscension 12\tTuning 6',
    '102001\tLILY\tLv 80\tAscension 9\tTuning 2',
    '103002\tRUBY\tLv 60\tAscension 6\tTuning 0',
    '104001\tCHIYO\tLv 100\tAscension 12\tTuning 0',
    '107002\tMETSA\tLv 90\tAscension 10\tTuning 1',
    '101014\tLAN_XIANGZI\tLv 70\tAscension 7\tTuning 3',
  ].join('\n'),
  'catalog heroes': [
    '101003\tHAN_YOUYOU\towned', '101007\tPENGPENG\tnot owned', '101008\tPEIPEI\tnot owned', '102001\tLILY\towned', '107001\tSYMPHORIA\tnot owned',
  ].join('\n'),
  'gear list': ['4294967297001\tconfig 3001001\tLv 15\t★3\tequipped 101003', '4294967297002\tconfig 3001002\tLv 1\t★1'].join('\n'),
  'catalog gear': ['3001001\tweapon\tquality 5', '3001002\tcoat\tquality 4'].join('\n'),
  'soul list': ['4294967298001\tLv 100\tAscension 6\tFusion 5'].join('\n'),
  'catalog souls': ['4294967298001\t5★', '4294967298002\t4★'].join('\n'),
  'pet list': ['4295467297\tconfig 500001\tLv 100\tSSS', '8590434597\tconfig 500005\tLv 40\tA'].join('\n'),
  'world difficulty list': 'map 100: tier 3\nmap 101: tier 1',
};
let mockLive = true;
const mock: typeof real = {
  launchInfo: async () => ({ version: '0.2.0', root: 'D:\\Azurepro' }),
  connect: async () => {
    await wait(250);
    return { server: 'D:\\Azurepro\\server', save: 'D:\\Azurepro\\server\\saves\\active.bin', accounts: [{ id: 10001, account: 'kaysan' }, { id: 10002, account: 'alt' }], live: mockLive, settings_saved: true };
  },
  liveStatus: async () => mockLive,
  run: async (_root, _player, args) => {
    await wait(120);
    const key = args.join(' ');
    if (args[0] === 'loadout') return {ok:true, output:args[1] === 'preview' ? 'Preview mode: sample loadout ready. No save is connected in the browser preview.' : 'Browser preview only. No save was changed.', error:'', via:'live'};
    if (mockLists[key] !== undefined) return { ok: true, output: mockLists[key], error: '', via: 'live' };
    if (args[1] === 'inspect') return { ok: true, output: args[0] === 'pet' ? `Kibo ${args[2]}, config 500056, level 100, evolution rank 1, bond 1\ngene slot 1: 533001\ngene slot 2: 0` : `${args[0]} ${args[2]}\nlevel: 100`, error: '', via: 'live' };
    if (args[0] === 'catalog') return { ok: true, output: '533001\tAgile - Normal\n533004\tFearless - Normal', error: '', via: 'reader' };
    if (args.includes('level') && Number(args.at(-1)) > 100) return { ok: false, output: '', error: 'InvalidArguments: level exceeds the official cap (100).', via: 'live' };
    return { ok: true, output: `OK ${key}`, error: '', via: 'live' };
  },
  listLogs: async () => [],
  readLog: async () => { throw new Error('Use Open a log in the browser preview.'); },
  setLogsFolder: async () => {},
  listBackgrounds: async () => [],
  openBackgroundsFolder: async () => {},
  updateStatus: async () => ({ phase: 'current', text: 'AzureCTL is up to date', version: null, progress: 0 }),
  updateCheck: async () => {},
  updateRestart: async () => {},
  onUpdate: async () => () => {},
};

export const api = inTauri ? real : mock;
