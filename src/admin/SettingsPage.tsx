import { useEffect, useState } from 'react';
import type { CameraSide, Settings } from '../shared/types';
import { useAction, useCloud, useLoad } from './ui';

type NumberKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type FlagKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export function SettingsPage() {
  const cloud = useCloud();
  const { data, error } = useLoad(() => cloud.getSettings(), [cloud]);
  const [s, setS] = useState<Settings>();
  const { act, busy, note } = useAction();
  useEffect(() => { if (data) setS(data); }, [data]);
  if (!s) return <><h1>Settings</h1>{error && <p className="msg bad" role="alert">{error}</p>}</>;

  const num = (k: NumberKey, label: string, help: string, min: number, max: number, disabled = false) => (
    <label className="f">{label}<small>{help}</small>
      <input type="number" required disabled={disabled} min={min} max={max} value={Number.isNaN(s[k]) ? '' : s[k]} onChange={(e) => setS({ ...s, [k]: e.target.valueAsNumber })} />
    </label>
  );
  const slide = (k: NumberKey, label: string, help: string) => (
    <label className="f">{label}: {s[k]}<small>{help}</small>
      <input type="range" min={-50} max={50} step={5} value={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.valueAsNumber })} />
    </label>
  );
  const flag = (k: FlagKey, label: string) => (
    <label className="c"><input type="checkbox" checked={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.checked })} />{label}</label>
  );
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      void act(async () => {
        const { backgrounds, layouts } = await cloud.getSettings(); // edited on another page
        await cloud.saveSettings({ ...s, backgrounds, layouts });
        return 'Settings saved. They reach the tablet within about 15 seconds.';
      });
    }}>
      <h1>Settings</h1>
      <p className="lead">These apply to every booth.</p>
      {note}
      <div className="card"><h2 style={{ marginBottom: 16 }}>Guests</h2><div className="form">
        <label className="f">Event name<small>Shown on the home page. Leave empty to hide it.</small>
          <input value={s.eventName} maxLength={60} onChange={(e) => setS({ ...s, eventName: e.target.value })} />
        </label>
        {num('countdownSeconds', 'Countdown (seconds)', 'Before each photo.', 1, 10)}
        {num('idleSeconds', 'Start over after (seconds)', 'When nobody touches the screen.', 20, 600)}
        {num('finishSeconds', 'Show the QR code for (seconds)', 'Before the booth returns to the home page.', 15, 600)}
        <label className="f">Camera position on the tablet<small>A "Look here" arrow points there before each photo.</small>
          <select value={s.cameraSide} onChange={(e) => setS({ ...s, cameraSide: e.target.value as CameraSide })}>
            <option value="right">Middle of the right side</option>
            <option value="left">Middle of the left side</option>
            <option value="top">Middle of the top</option>
            <option value="bottom">Middle of the bottom</option>
            <option value="none">Do not show the arrow</option>
          </select>
        </label>
        {flag('mirrorPhotos', 'Mirror the photos (writing on clothes reads backwards)')}
      </div></div>
      <div className="card"><h2 style={{ marginBottom: 16 }}>Printing</h2><div className="form">
        {flag('chooseCopies', 'Let guests choose how many copies to print')}
        {num('maxCopies', 'Most copies guests can choose', 'For each strip. Every copy uses about 25 cm of paper.', 2, 10, !s.chooseCopies)}
        {num('copies', 'Copies of each strip', s.chooseCopies ? 'The number guests start from. They can change it.' : 'Printed every time.', 1, 10)}
        {slide('darkness', 'Darkness', 'Raise it if faces look washed out, lower it if they look muddy.')}
        {slide('contrast', 'Contrast', 'Raise it if the strip looks flat and grey.')}
        {flag('printQr', 'Also print the QR code below the picture (makes the strip about 5 cm longer)')}
      </div></div>
      <div className="card"><h2 style={{ marginBottom: 16 }}>Privacy and access</h2><div className="form">
        {num('retentionDays', 'Keep photos for (days)', 'Then they are deleted. Applies to new photos.', 1, 365)}
        <label className="f">Staff PIN<small>4 to 8 digits. Opens the staff panel on the tablet.</small>
          <input value={s.pin} required pattern="\d{4,8}" inputMode="numeric" autoComplete="off" title="4 to 8 digits" onChange={(e) => setS({ ...s, pin: e.target.value })} />
        </label>
      </div></div>
      <button className="main" disabled={busy}>Save settings</button>
    </form>
  );
}
