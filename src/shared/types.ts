/** A photo window in a template, in artwork pixels. */
export interface Slot { x: number; y: number; w: number; h: number }

export interface Template {
  id: string;
  name: string;
  width: number;
  height: number;
  /** One entry per photo, in the order they are taken. */
  slots: Slot[];
  artworkPath: string;
  enabled: boolean;
  sort: number;
  updatedAt: string;
}

export type PageKey = 'home' | 'templates' | 'capture' | 'review' | 'printing' | 'finish';

/** How the app fits on top of an admin's picture. */
export interface PageLayout {
  /** The picture already contains the text and buttons, so the app keeps its own invisible. */
  ownText: boolean;
  /** Moved boxes only, as fractions of the picture. See shared/pages.ts for the defaults. */
  zones: Record<string, Slot>;
}

/** Where the tablet's camera is, seen from the front as the tablet stands in the booth. */
export type CameraSide = 'right' | 'left' | 'top' | 'bottom' | 'none';

export interface Settings {
  eventName: string;
  countdownSeconds: number;
  /** Printed for each session, or the number guests start from when they can choose. */
  copies: number;
  /** Guests set the number of copies on the print page, up to maxCopies. */
  chooseCopies: boolean;
  maxCopies: number;
  idleSeconds: number;
  finishSeconds: number;
  retentionDays: number;
  /** -50 (lighter) to 50 (darker). */
  darkness: number;
  /** -50 to 50. */
  contrast: number;
  /** Adds the code below the picture, which makes the print longer than the template. */
  printQr: boolean;
  mirrorPhotos: boolean;
  /** The side that the "Look here" arrow points to. 'none' hides it. */
  cameraSide: CameraSide;
  pin: string;
  backgrounds: Record<PageKey, string | null>;
  layouts: Partial<Record<PageKey, PageLayout>>;
}

export const DEFAULT_PIN = '2468';

export const DEFAULT_SETTINGS: Settings = {
  eventName: '',
  countdownSeconds: 3,
  copies: 1,
  chooseCopies: true,
  maxCopies: 6,
  idleSeconds: 60,
  finishSeconds: 60,
  retentionDays: 30,
  darkness: 0,
  contrast: 10,
  printQr: false,
  mirrorPhotos: false,
  cameraSide: 'right',
  pin: DEFAULT_PIN,
  backgrounds: { home: null, templates: null, capture: null, review: null, printing: null, finish: null },
  layouts: {},
};

export const mergeSettings = (data: Partial<Settings> | null | undefined): Settings => ({
  ...DEFAULT_SETTINGS,
  ...data,
  backgrounds: { ...DEFAULT_SETTINGS.backgrounds, ...data?.backgrounds },
});

export type PrintStatus = 'pending' | 'printed' | 'failed';

export interface Session {
  id: string;
  token: string;
  boothId: string | null;
  templateName: string;
  createdAt: string;
  expiresAt: string;
  printStatus: PrintStatus;
  finalPath: string | null;
  photoPaths: string[];
}

/** One link for all photos taken between two moments. */
export interface Album { id: string; token: string; name: string; startsAt: string; endsAt: string }

/** One guest's strip and photos, as links that work for an hour. */
export interface Shot { createdAt: string; expiresAt: string; strip: string; photos: string[] }

export type AlbumResult =
  | { status: 'expired' | 'invalid' | 'error' }
  | { status: 'ready'; name: string; total: number; more: boolean; shots: Shot[] };

export type Level = 'info' | 'warn' | 'error';

export interface BoothEvent {
  id: string;
  boothId: string;
  at: string;
  level: Level;
  /** Stable identifier listed in docs/SUPPORT_GUIDE.md. */
  code: string;
  message: string;
  detail?: unknown;
}

export interface BoothStatus {
  appVersion?: string;
  device?: string;
  printer?: 'ok' | 'error' | 'not_set' | 'unknown';
  printerMessage?: string;
  printerConnection?: string;
  camera?: 'ok' | 'error' | 'unknown';
  cameraMessage?: string;
  pendingUploads?: number;
  storageFreeMb?: number;
  battery?: number;
  charging?: boolean;
  kiosk?: boolean;
  templates?: number;
}

export interface Booth { id: string; name: string; lastSeen: string | null; status: BoothStatus }

export type CommandKind = 'test_print' | 'test_camera' | 'reload' | 'retry' | 'reprint' | 'forget';

export interface Command {
  id: string;
  boothId: string;
  kind: CommandKind;
  payload: { sessionId?: string; templateId?: string };
  status: 'queued' | 'running' | 'done' | 'failed';
  result: string | null;
  createdAt: string;
}

export type DownloadResult =
  | { status: 'pending' | 'expired' | 'invalid' | 'error' }
  | { status: 'ready'; expiresAt: string; images: string[] };
