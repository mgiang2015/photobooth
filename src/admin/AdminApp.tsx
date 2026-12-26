import { useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';
import { getBackend, type Backend, type Role } from '../shared/backend';
import { DEMO } from '../shared/config';
import './admin.css';
import { Backgrounds } from './Backgrounds';
import { Booths } from './Booths';
import { Log } from './Log';
import { Photos } from './Photos';
import { SettingsPage } from './SettingsPage';
import { Templates } from './Templates';
import { Cloud, errorText } from './ui';

export default function AdminApp() {
  const [backend, setBackend] = useState<Backend>();
  const [role, setRole] = useState<Role | null>();
  const [error, setError] = useState('');

  useEffect(() => {
    void getBackend('admin').then(async (b) => {
      setBackend(b);
      try { setRole(await b.role()); } catch (e) { setError(errorText(e)); }
    });
  }, []);
  useEffect(() => { if (backend && role === 'admin') void backend.cleanup().catch((e) => console.warn('cleanup', e)); }, [backend, role]);

  if (error) return <main className="adm-login"><h1>Cannot reach the server</h1><p>{error}</p><button onClick={() => location.reload()}>Try again</button></main>;
  if (!backend || role === undefined) return null;
  if (role !== 'admin') return <Login backend={backend} onIn={setRole} />;
  return (
    <Cloud value={backend}>
      <div className="adm">
        <nav aria-label="Admin">
          <b>Photobooth</b>
          <NavLink to="/admin/booths">Booths</NavLink>
          <NavLink to="/admin/templates">Templates</NavLink>
          <NavLink to="/admin/backgrounds">Backgrounds</NavLink>
          <NavLink to="/admin/photos">Photos</NavLink>
          <NavLink to="/admin/settings">Settings</NavLink>
          <NavLink to="/admin/log">Log</NavLink>
          {!DEMO && <button onClick={() => void backend.signOut().then(() => setRole(null))}>Sign out</button>}
        </nav>
        <main>
          <Routes>
            <Route path="booths" element={<Booths />} />
            <Route path="templates" element={<Templates />} />
            <Route path="backgrounds" element={<Backgrounds />} />
            <Route path="photos" element={<Photos />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="log" element={<Log />} />
            <Route path="*" element={<Navigate to="/admin/booths" replace />} />
          </Routes>
        </main>
      </div>
    </Cloud>
  );
}

function Login({ backend, onIn }: { backend: Backend; onIn: (r: Role) => void }) {
  const [note, setNote] = useState('');
  return (
    <div className="adm" style={{ display: 'block' }}>
      <form className="adm-login" onSubmit={async (e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        setNote('Signing in');
        try {
          const r = await backend.signIn(String(d.get('email')), String(d.get('password')));
          if (r !== 'admin') { await backend.signOut(); throw new Error('This is a booth account. Sign in with an admin account.'); }
          onIn(r);
        } catch (err) { setNote(errorText(err)); }
      }}>
        <h1>Photobooth admin</h1>
        <label className="f">Email<input name="email" type="email" autoComplete="username" required /></label>
        <label className="f">Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="main">Sign in</button>
        <div role="status">{note}</div>
      </form>
    </div>
  );
}
