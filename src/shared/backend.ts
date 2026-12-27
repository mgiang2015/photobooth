import { DEMO } from './config';
import type {
  Album, AlbumResult, Booth, BoothEvent, BoothStatus, Command, CommandKind, DownloadResult, PrintStatus, Session, Settings, Template,
} from './types';

export type Role = 'admin' | 'booth';

export interface SyncResult { boothName: string; settings: Settings; templates: Template[]; commands: Command[] }

/** Everything the app needs from the cloud. The tablet and the admin site each hold their own sign-in. */
export interface Backend {
  /** The signed-in role, or null. Throws when the server cannot be reached. */
  role(): Promise<Role | null>;
  signIn(email: string, password: string): Promise<Role>;
  signOut(): Promise<void>;
  getAsset(path: string): Promise<Blob>;

  // Tablet
  sync(status: BoothStatus): Promise<SyncResult>;
  startCommand(id: string): Promise<void>;
  finishCommand(id: string, ok: boolean, result: string): Promise<void>;
  /** Safe to repeat after a half-finished upload. */
  uploadSession(s: Session, final: Blob, photos: Blob[]): Promise<void>;
  setPrintStatus(sessionId: string, status: PrintStatus): Promise<void>;
  sendEvents(events: Omit<BoothEvent, 'boothId'>[]): Promise<void>;

  // Admin
  getSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<void>;
  listTemplates(): Promise<Template[]>;
  saveTemplate(t: Template): Promise<void>;
  deleteTemplate(t: Template): Promise<void>;
  putAsset(folder: string, file: Blob): Promise<string>;
  deleteAsset(path: string): Promise<void>;
  listBooths(): Promise<Booth[]>;
  renameBooth(id: string, name: string): Promise<void>;
  listSessions(before?: string): Promise<Session[]>;
  /** Every session that still has its photos, oldest first. */
  allSessions(): Promise<Session[]>;
  photoUrls(paths: string[]): Promise<string[]>;
  deleteSession(s: Session): Promise<void>;
  listAlbums(): Promise<Album[]>;
  addAlbum(a: Omit<Album, 'id' | 'token'>): Promise<Album>;
  deleteAlbum(id: string): Promise<void>;
  listEvents(filter: { boothId?: string; problemsOnly?: boolean }): Promise<BoothEvent[]>;
  sendCommand(boothId: string, kind: CommandKind, payload?: Command['payload']): Promise<void>;
  listCommands(boothId: string): Promise<Command[]>;
  cleanup(): Promise<void>;

  // Guests
  download(token: string): Promise<DownloadResult>;
  album(token: string, page: number): Promise<AlbumResult>;
}

export const PAGE_SIZE = 24;

/** 24 characters that cannot be guessed. */
export const newToken = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, '-').replace(/\//g, '_');

export const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm' };

const made = new Map<string, Promise<Backend>>();

export function getBackend(area: 'booth' | 'admin' | 'guest'): Promise<Backend> {
  let b = made.get(area);
  if (!b) {
    b = DEMO
      ? import('./backend.demo').then((m) => m.demoBackend(area))
      : import('./backend.supabase').then((m) => m.supabaseBackend(area));
    made.set(area, b);
  }
  return b;
}
