import { useState } from 'react';
import { DEFAULT_PIN, type Booth, type CommandKind } from '../shared/types';
import { useAction, useCloud, useLoad, when } from './ui';

export const isOnline = (b: Booth) => !!b.lastSeen && Date.now() - Date.parse(b.lastSeen) < 60_000;

const PRINTER = { ok: 'No problem reported', error: 'Problem', not_set: 'Not set up', unknown: 'Not checked yet' };
const CAMERA = { ok: 'Working', error: 'Problem', unknown: 'Not used since the app started' };
const NAMES: Record<CommandKind, string> = {
  test_print: 'Test print', test_camera: 'Test camera', retry: 'Retry uploads', reload: 'Restart app', reprint: 'Reprint', forget: 'Delete from tablet',
};
const STATES = { queued: 'Waiting for the tablet', running: 'Running', done: 'Done', failed: 'Failed' };

export function Booths() {
  const cloud = useCloud();
  const { data, error, reload } = useLoad(() => cloud.listBooths(), [cloud], 5000);
  const settings = useLoad(() => cloud.getSettings(), [cloud]);
  return (
    <>
      <h1>Booths</h1>
      <p className="lead">Each tablet reports here every 15 seconds.</p>
      {error && <p className="msg bad" role="alert">{error}</p>}
      {settings.data?.pin === DEFAULT_PIN && <p className="msg warn">The staff PIN is still {DEFAULT_PIN}, the one every booth starts with. Change it under Settings.</p>}
      {data?.length === 0 && <div className="card"><h2>No booth yet</h2><p>Open the app on the tablet, hold the top left corner for 3 seconds, enter the staff PIN and sign in with the booth account. It appears here within 15 seconds.</p></div>}
      {data?.map((b) => <BoothCard key={b.id} booth={b} onChange={reload} />)}
    </>
  );
}

function BoothCard({ booth, onChange }: { booth: Booth; onChange: () => void }) {
  const cloud = useCloud();
  const { act, busy, note } = useAction();
  const [name, setName] = useState<string | null>(null);
  const commands = useLoad(() => cloud.listCommands(booth.id), [cloud, booth.id], 3000);
  const s = booth.status;
  const online = isOnline(booth);
  const send = (kind: CommandKind) => act(async () => { await cloud.sendCommand(booth.id, kind); await commands.reload(); });
  const facts: [string, string, boolean?][] = [
    ['Printer', `${PRINTER[s.printer ?? 'unknown']}${s.printerMessage ? `: ${s.printerMessage}` : ''}`, s.printer === 'error' || s.printer === 'not_set'],
    ['Camera', `${CAMERA[s.camera ?? 'unknown']}${s.cameraMessage ? `: ${s.cameraMessage}` : ''}`, s.camera === 'error'],
    ['Uploads waiting', String(s.pendingUploads ?? 0), (s.pendingUploads ?? 0) > 5],
    ['Templates on the tablet', String(s.templates ?? 0), s.templates === 0],
    ['Free storage', s.storageFreeMb === undefined ? 'Unknown' : `${(s.storageFreeMb / 1000).toFixed(1)} GB`, (s.storageFreeMb ?? 9999) < 500],
    ...(s.battery === undefined ? [] : [['Battery', `${s.battery}%${s.charging ? ', charging' : ', not charging'}`, !s.charging && s.battery < 30] as [string, string, boolean]]),
    ...(s.kiosk === undefined ? [] : [['Screen lock', s.kiosk ? 'On' : 'Off: guests can leave the app', !s.kiosk] as [string, string, boolean]]),
    ['App version', s.appVersion ?? 'Unknown'],
    ['Device', s.device ?? 'Unknown'],
  ];
  return (
    <div className="card">
      <div className="top">
        {name === null ? (
          <div className="acts"><h2>{booth.name}</h2><button onClick={() => setName(booth.name)}>Rename</button></div>
        ) : (
          <form className="acts" onSubmit={(e) => { e.preventDefault(); void act(async () => { await cloud.renameBooth(booth.id, name.trim() || 'Booth'); setName(null); onChange(); }); }}>
            <input aria-label="Booth name" value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} style={{ width: 220 }} />
            <button className="main">Save</button><button type="button" onClick={() => setName(null)}>Cancel</button>
          </form>
        )}
        <span className={`state ${online ? 'ok' : 'off'}`}>{online ? 'Online' : booth.lastSeen ? `Offline since ${when(booth.lastSeen)}` : 'Never connected'}</span>
      </div>
      <dl>{facts.map(([k, v, bad]) => <div key={k}><dt>{k}</dt><dd className={bad ? 'bad' : ''}>{v}</dd></div>)}</dl>
      {note}
      <div className="acts">
        {(['test_print', 'test_camera', 'retry', 'reload'] as const).map((k) => <button key={k} disabled={busy} onClick={() => send(k)}>{NAMES[k]}</button>)}
        {!online && <span className="hint">The tablet is offline. Tests older than 10 minutes are skipped when it comes back.</span>}
      </div>
      {!!commands.data?.length && (
        <div className="scroll" style={{ marginTop: 18 }}>
          <table>
            <thead><tr><th>Sent</th><th>Action</th><th>Result</th></tr></thead>
            <tbody>{commands.data.map((c) => (
              <tr key={c.id}><td style={{ whiteSpace: 'nowrap' }}>{when(c.createdAt)}</td><td>{NAMES[c.kind]}</td><td>{STATES[c.status]}{c.result && `: ${c.result}`}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
