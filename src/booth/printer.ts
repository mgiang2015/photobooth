import { encodePrint, joinBytes, PRINT_METHODS, readStatus, STATUS_QUERY, type Bitmap, type PrintMethod } from '../shared/escpos';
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

/** Sends one copy at a time, so a problem part way leaves a count of the copies that did print. */
export const print = (cfg: LocalConfig, bitmap: Bitmap, copies: number, onPrinted?: () => void) =>
  send(cfg, () => encodePrint(bitmap, cfg.profile), copies, onPrinted);

/** Prints one sample for each way of sending a picture, so staff can pick the smoothest on this printer. */
export const printComparison = (cfg: LocalConfig, sample: (m: PrintMethod) => Bitmap) =>
  send(cfg, () => {
    // In one piece goes last: a printer that cannot do it may print letters after it.
    const order = PRINT_METHODS.slice(0, 6).reverse();
    return joinBytes(order.map((m, i) => encodePrint(sample(m), { ...cfg.profile, ...m, onePiece: undefined, feedLines: i < order.length - 1 ? 1 : 4, cut: cfg.profile.cut && i === order.length - 1 })));
  });

const send = (cfg: LocalConfig, build: () => Uint8Array, times = 1, onSent?: () => void) =>
  inTurn(async () => {
    await check(cfg);
    const bytes = build();
    for (let n = 0; n < times; n++) {
      if (cfg.connection.type === 'simulated') {
        await check(cfg);
        (window.__printed ??= []).push(bytes);
      } else {
        try {
          await NativePrinter.write({ ...cfg.connection, data: toBase64(bytes) });
        } catch (e) {
          throw new Error(`Printing stopped part way: ${message(e)}`);
        }
        // Paper can run out during the job. A printer that does not answer here is still busy, not broken.
        try { await check(cfg); } catch (e) { if (/paper|error/i.test(message(e))) throw e; }
      }
      onSent?.();
    }
  });
