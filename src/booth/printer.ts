import { encodePrint, readStatus, STATUS_QUERY, type Bitmap } from '../shared/escpos';
import { fromBase64, NativePrinter, toBase64 } from './native';
import type { LocalConfig } from './store';

declare global { interface Window { __printed?: Uint8Array[]; __printerFault?: string } }

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Printers handle one job at a time. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
};

/** Throws with a message a person can act on. */
async function check({ connection: c }: LocalConfig) {
  if (c.type === 'none') throw new Error('No printer is set up. Open the staff panel and choose one.');
  if (c.type === 'simulated') {
    if (window.__printerFault) throw new Error(window.__printerFault);
    return;
  }
  const { reply } = await NativePrinter.write({ ...c, data: toBase64(STATUS_QUERY), replyMs: 700 });
  const problem = readStatus(fromBase64(reply));
  if (problem) throw new Error(problem);
}

export const checkPrinter = (cfg: LocalConfig) => inTurn(() => check(cfg));

export const print = (cfg: LocalConfig, bitmap: Bitmap, copies: number) =>
  inTurn(async () => {
    await check(cfg);
    const bytes = encodePrint(bitmap, cfg.profile, copies);
    if (cfg.connection.type === 'simulated') {
      (window.__printed ??= []).push(bytes);
      return;
    }
    try {
      await NativePrinter.write({ ...cfg.connection, data: toBase64(bytes) });
    } catch (e) {
      throw new Error(`Printing stopped part way: ${message(e)}`);
    }
    // Paper can run out during the job. A printer that does not answer here is still busy, not broken.
    try { await check(cfg); } catch (e) { if (/paper|cover|error/i.test(message(e))) throw e; }
  });
