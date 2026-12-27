import { getBackend, type Backend, type Role } from '../shared/backend';
import { APP_VERSION, DEMO, downloadUrl } from '../shared/config';
import { compose, methodSample, renderPrint, samplePhoto, testStrip, toBlob } from '../shared/imaging';
import { dither, place, placement, type Bitmap, type PrintMethod } from '../shared/escpos';
import { hasStripSize, STRIP_HEIGHT, STRIP_WIDTH } from '../shared/slots';
import { DEFAULT_SETTINGS, mergeSettings, type BoothStatus, type Command, type Level, type PageKey, type PrintStatus, type Session, type Settings, type Template } from '../shared/types';
import { cameraProblem, testCamera } from './camera';
import { isNative, NativeKiosk } from './native';
import { checkPrinter, print, printComparison } from './printer';
import { DEFAULT_CONFIG, store, type LocalConfig, type LocalSession } from './store';

const SYNC_MS = 15_000;
const KEEP_FOR_REPRINT = 50;
const KEEP_EVENTS = 300;
/** A test print asked for long ago should not surprise anyone when the tablet comes back online. */
const COMMAND_MAX_AGE_MS = 10 * 60_000;

export interface EngineState {
  ready: boolean;
  boothName: string;
  settings: Settings;
  templates: Template[];
  config: LocalConfig;
  role: Role | null;
  online: boolean;
  syncError: string | null;
  lastSync: string | null;
  pendingUploads: number;
  printer: { state: NonNullable<BoothStatus['printer']>; message: string };
  camera: { state: NonNullable<BoothStatus['camera']>; message: string };
}

export interface PrintResult { problem: string | null; printed: number }

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Everything the tablet does behind the screens: sync, uploads, printing, remote commands and the log. */
export class Engine {
  state: EngineState = {
    ready: false, boothName: 'Booth', settings: DEFAULT_SETTINGS, templates: [], config: DEFAULT_CONFIG,
    role: null, online: false, syncError: null, lastSync: null, pendingUploads: 0,
    printer: { state: 'unknown', message: '' }, camera: { state: 'unknown', message: '' },
  };
  /** Set by the screens: true while a guest is using the booth. */
  busy = false;
  private listeners = new Set<() => void>();
  private syncing: Promise<void> | null = null;
  private syncAgain = false;
  /** Problems already logged, so an outage is one log line and not hundreds. */
  private reported = new Set<string>();
  private backend!: Backend;

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.state;
  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((f) => f());
  }

  async start() {
    this.backend = await getBackend('booth');
    const [settings, templates, config, boothName] = await Promise.all([
      store.settings.get(), store.templates.get(), store.config.get(), store.boothName.get(),
    ]);
    this.set({
      settings: mergeSettings(settings), templates: (templates ?? []).filter(hasStripSize), boothName: boothName ?? 'Booth',
      config: config ?? (isNative ? DEFAULT_CONFIG : { ...DEFAULT_CONFIG, connection: { type: 'simulated', address: '', name: 'Simulated printer' } }),
      pendingUploads: (await store.sessions()).filter((s) => !s.uploaded).length,
    });
    // Asks the browser not to clear photos that have not been uploaded yet.
    void navigator.storage?.persist?.();
    if (DEMO) await this.seedDemo();
    this.set({ ready: true });
    void this.log('info', 'APP_START', `App ${APP_VERSION} started`);
    void this.checkPrinter();
    void this.sync();
    setInterval(() => void this.sync(), SYNC_MS);
    setInterval(() => void this.checkPrinter(), 60_000);
    addEventListener('online', () => void this.sync());
  }

  private async seedDemo() {
    const cloud = await getBackend('admin');
    const existing = await cloud.listTemplates();
    const old = existing.filter((t) => !hasStripSize(t)); // samples from an earlier demo version
    for (const t of old) await cloud.deleteTemplate(t);
    if (existing.length > old.length || (!old.length && (await store.templates.get()))) return;
    await (await import('../shared/samples')).addSamples(cloud, 0);
    await this.sync();
  }

  async log(level: Level, code: string, message: string, detail?: unknown) {
    try {
      await store.putEvent({ id: crypto.randomUUID(), at: new Date().toISOString(), level, code, message, detail });
      for (const old of (await store.events()).slice(KEEP_EVENTS)) await store.deleteEvent(old.id);
    } catch (e) {
      console.error('log failed', e); // storage is full or broken; nothing better to do
    }
  }

  // ---- Files -------------------------------------------------------------

  async asset(path: string): Promise<Blob> {
    const cached = await store.asset(path);
    if (cached) return cached;
    const b = await this.backend.getAsset(path);
    await store.putAsset(path, b);
    return b;
  }

  /** The admin's background, or null when the built-in one should show. */
  async background(page: PageKey): Promise<Blob | null> {
    const path = this.state.settings.backgrounds[page];
    if (!path) return null;
    try { return await this.asset(path); } catch { return null; }
  }

  // ---- Sync --------------------------------------------------------------

  /** One pass at a time; a request during a pass runs another right after it. */
  sync(): Promise<void> {
    if (this.syncing) { this.syncAgain = true; return this.syncing; }
    this.syncing = (async () => {
      do {
        this.syncAgain = false;
        await this.syncOnce();
      } while (this.syncAgain);
    })().finally(() => { this.syncing = null; });
    return this.syncing;
  }

  private async syncOnce() {
    try {
      const role = await this.backend.role();
      this.set({ role });
      if (role !== 'booth') {
        this.set({ online: true, syncError: role ? 'This is an admin account. Sign in with the booth account.' : 'The tablet is not signed in.' });
        return;
      }
      const r = await this.backend.sync(await this.status());
      // Artwork is downloaded before a template appears, so every template shown works offline.
      const paths = new Set(r.templates.map((t) => t.artworkPath));
      const usable: Template[] = [];
      for (const t of r.templates) {
        if (!hasStripSize(t)) {
          await this.logOnce('warn', 'TEMPLATE_SIZE', `"${t.name}" is hidden: it is ${t.width} x ${t.height} pixels, not ${STRIP_WIDTH} x ${STRIP_HEIGHT}.`);
          continue;
        }
        try { await this.asset(t.artworkPath); usable.push(t); } catch (e) {
          await this.logOnce('warn', 'TEMPLATE_DOWNLOAD', `Could not download the artwork for "${t.name}": ${text(e)}`);
        }
      }
      for (const [page, p] of Object.entries(r.settings.backgrounds)) {
        if (!p) continue;
        paths.add(p);
        try { await this.asset(p); } catch (e) {
          await this.logOnce('warn', 'BACKGROUND_DOWNLOAD', `Could not download the ${page} background: ${text(e)}`);
        }
      }
      await Promise.all([store.settings.set(r.settings), store.templates.set(usable), store.boothName.set(r.boothName)]);
      this.set({ settings: r.settings, templates: usable, boothName: r.boothName, online: true, syncError: null, lastSync: new Date().toISOString() });
      if (!this.busy) await store.keepAssets(paths);

      for (const k of this.reported) if (k.startsWith('SYNC_FAILED')) this.reported.delete(k);
      await this.upload();
      await this.sendEvents();
      await this.tidy();
      for (const c of r.commands) await this.run(c);
    } catch (e) {
      const msg = text(e);
      this.set({ online: false, syncError: msg });
      await this.logOnce('warn', 'SYNC_FAILED', `Could not reach the server: ${msg}`);
    }
  }

  private async logOnce(level: Level, code: string, message: string) {
    if (this.reported.has(code + message)) return;
    this.reported.add(code + message);
    await this.log(level, code, message);
  }

  private async upload() {
    for (const s of (await store.sessions()).filter((x) => !x.uploaded)) {
      const { printStatus } = s.session;
      try {
        await this.backend.uploadSession(s.session, s.final, s.photos);
      } catch (e) {
        // One bad upload must not hold back the others. It is tried again on the next pass.
        await this.logOnce('error', 'UPLOAD_FAILED', `Session ${s.id.slice(0, 8)}: ${text(e)}`);
        continue;
      }
      let after = s.session.printStatus;
      const kept = await store.patchSession(s.id, (cur) => { after = cur.session.printStatus; return { ...cur, uploaded: 1 }; });
      // Printing may have finished while the photos were uploading.
      if (kept && after !== printStatus) await this.backend.setPrintStatus(s.id, after);
      await this.countPending();
      this.syncAgain = true; // report the new count straight away
    }
  }

  private async countPending() {
    this.set({ pendingUploads: (await store.sessions()).filter((s) => !s.uploaded).length });
  }

  private async sendEvents() {
    const unsent = (await store.events()).filter((e) => !e.sent).slice(0, 100);
    if (!unsent.length) return;
    await this.backend.sendEvents(unsent.map(({ sent: _, ...e }) => e));
    for (const { sent: _, ...e } of unsent) await store.putEvent(e, 1);
  }

  private async tidy() {
    const now = new Date().toISOString();
    const done = (await store.sessions()).filter((s) => s.uploaded);
    const old = done.filter((s, i) => s.session.expiresAt < now || i < done.length - KEEP_FOR_REPRINT);
    for (const s of old) await store.deleteSession(s.id);
  }

  private async status(): Promise<BoothStatus> {
    const { printer, camera, pendingUploads, templates, config } = this.state;
    const s: BoothStatus = {
      appVersion: APP_VERSION, printer: printer.state, printerMessage: printer.message,
      printerConnection: config.connection.type, camera: camera.state, cameraMessage: camera.message,
      pendingUploads, templates: templates.length,
    };
    if (isNative) {
      const { deviceOwner: _, ...info } = await NativeKiosk.info();
      return { ...s, ...info };
    }
    const est = await navigator.storage?.estimate?.();
    return { ...s, device: 'Web browser', storageFreeMb: est?.quota ? Math.round((est.quota - (est.usage ?? 0)) / 1e6) : undefined };
  }

  // ---- Remote commands ---------------------------------------------------

  private async run(c: Command) {
    // A reload waits until no guest is in the middle of something.
    if (c.kind === 'reload' && this.busy) return;
    await this.backend.startCommand(c.id);
    let ok = true, result: string;
    try {
      if (c.kind !== 'forget' && Date.now() - Date.parse(c.createdAt) > COMMAND_MAX_AGE_MS) throw new Error('Skipped: the tablet was offline for too long after this was sent.');
      result = await this.perform(c);
    } catch (e) { ok = false; result = text(e); }
    await this.log(ok ? 'info' : 'warn', 'COMMAND', `${c.kind}: ${result}`);
    await this.backend.finishCommand(c.id, ok, result);
    if (c.kind === 'reload' && ok) location.reload();
  }

  private async perform(c: Command): Promise<string> {
    switch (c.kind) {
      case 'test_print': return this.testPrint(c.payload.templateId);
      case 'test_camera': return this.testCamera();
      case 'reload': return 'Restarting the app.';
      case 'retry': return `Retried. ${this.state.pendingUploads} upload(s) waiting.`; // uploads ran at the start of this sync
      case 'reprint': {
        const s = await store.session(c.payload.sessionId ?? '');
        if (!s) throw new Error('This session is no longer on the tablet, so it cannot be reprinted. Download it and print it another way.');
        const { problem } = await this.printSession(s, 1);
        if (problem) throw new Error(problem);
        return 'Reprinted.';
      }
      case 'forget': await store.deleteSession(c.payload.sessionId ?? ''); await this.countPending(); return 'Removed from the tablet.';
    }
  }

  // ---- Printing and camera ----------------------------------------------

  private printerIs(error: string | null) {
    const none = this.state.config.connection.type === 'none';
    this.set({ printer: { state: none ? 'not_set' : error ? 'error' : 'ok', message: error ?? '' } });
  }

  async checkPrinter() {
    try { await checkPrinter(this.state.config); this.printerIs(null); } catch (e) { this.printerIs(text(e)); }
  }

  /** Prints a stored session. A problem can come after some of the copies. */
  async printSession(s: LocalSession, copies: number): Promise<PrintResult> {
    const { settings, config } = this.state;
    let problem: string | null = null, printed = 0;
    try {
      const img = await createImageBitmap(s.final);
      const bmp = renderPrint(img, placement(config.profile).width, settings, settings.printQr ? downloadUrl(s.session.token) : undefined);
      await print(config, place(bmp, config.profile), copies, () => { printed++; });
    } catch (e) { problem = text(e); }
    this.printerIs(problem);
    if (problem) await this.log('error', 'PRINT_FAILED', problem, { session: s.id, connection: config.connection.type, copies, printed });
    await this.savePrintStatus(s.id, problem ? 'failed' : 'printed');
    return { problem, printed };
  }

  private async savePrintStatus(id: string, status: PrintStatus) {
    let uploaded = false;
    await store.patchSession(id, (cur) => {
      uploaded = !!cur.uploaded;
      return { ...cur, session: { ...cur.session, printStatus: status } };
    });
    if (uploaded) await this.backend.setPrintStatus(id, status).catch(() => {}); // cosmetic; the photos are safe
  }

  /** Prints the test pattern, or a template filled with sample people. */
  async testPrint(templateId?: string): Promise<string> {
    const { config, settings, boothName, templates } = this.state;
    const w = placement(config.profile).width;
    let bitmap: Bitmap, name = 'Test strip';
    if (templateId) {
      const t = templates.find((x) => x.id === templateId);
      if (!t) throw new Error('This template is not on the tablet. Switch it on and wait 15 seconds.');
      const art = await createImageBitmap(await this.asset(t.artworkPath));
      bitmap = renderPrint(compose(t, art, t.slots.map((_, i) => samplePhoto(i))), w, settings);
      name = `"${t.name}" with sample photos`;
    } else {
      const strip = testStrip(w, [
        `${boothName}  v${APP_VERSION}`, new Date().toLocaleString(),
        `${config.profile.widthDots} dots  ${config.connection.type}`, `darkness ${settings.darkness}  contrast ${settings.contrast}`,
      ]);
      bitmap = dither(strip.getContext('2d')!.getImageData(0, 0, strip.width, strip.height).data, strip.width, strip.height, settings);
    }
    try {
      await print(config, place(bitmap, config.profile), 1);
      this.printerIs(null);
      return `${name} sent to the printer.`;
    } catch (e) {
      this.printerIs(text(e));
      await this.log('error', 'PRINT_FAILED', text(e), { test: true, connection: config.connection.type });
      throw e;
    }
  }

  cameraIs(problem: string | null, message = '') {
    this.set({ camera: { state: problem ? 'error' : 'ok', message: problem ?? message } });
    if (problem) void this.log('error', 'CAMERA_FAILED', problem);
  }

  async comparePrintMethods(): Promise<string> {
    const { config, settings } = this.state;
    const sample = (m: PrintMethod) => {
      const el = methodSample(placement(config.profile).width, m.letter, m.label);
      return place(dither(el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data, el.width, el.height, settings), config.profile);
    };
    try {
      await printComparison(config, sample);
      this.printerIs(null);
      return 'Comparison sheet sent. Pick the letter that looks best under Print method. For A, tick the box for one piece.';
    } catch (e) {
      this.printerIs(text(e));
      await this.log('error', 'PRINT_FAILED', text(e), { test: true, connection: config.connection.type });
      throw e;
    }
  }

  async testCamera(): Promise<string> {
    try {
      const m = await testCamera();
      this.cameraIs(null, m);
      return m;
    } catch (e) {
      const m = cameraProblem(e);
      this.cameraIs(m);
      throw new Error(m);
    }
  }

  // ---- Sessions ----------------------------------------------------------

  /** Stores a finished strip on the tablet. From here on the photos survive a restart. */
  async saveSession(t: Template, strip: HTMLCanvasElement, photos: HTMLCanvasElement[]): Promise<LocalSession> {
    const now = Date.now();
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    const session: Session = {
      id: crypto.randomUUID(),
      token: btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_'),
      boothId: null, templateName: t.name, createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + this.state.settings.retentionDays * 864e5).toISOString(),
      printStatus: 'pending', finalPath: null, photoPaths: [],
    };
    const s: LocalSession = {
      id: session.id, session, final: await toBlob(strip), photos: await Promise.all(photos.map((p) => toBlob(p))), uploaded: 0,
    };
    await store.putSession(s);
    await this.countPending();
    void this.log('info', 'SESSION', `Session with "${t.name}" (${photos.length} photo${photos.length > 1 ? 's' : ''})`, { session: s.id });
    void this.sync();
    return s;
  }

  // ---- Staff panel -------------------------------------------------------

  async setConfig(config: LocalConfig) {
    await store.config.set(config);
    this.set({ config });
    await this.checkPrinter();
  }
  async signIn(email: string, password: string) {
    const role = await this.backend.signIn(email, password);
    if (role !== 'booth') {
      await this.backend.signOut();
      throw new Error('This is an admin account. Use the booth account on the tablet.');
    }
    await this.sync();
  }
  async signOut() {
    await this.backend.signOut();
    await this.sync();
  }
}

export const engine = new Engine();
