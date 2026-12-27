import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { isNative } from './booth/native';
import { DEMO } from './shared/config';
import './shared/theme.css';

const Booth = lazy(async () => {
  const [{ BoothApp }, { engine }] = await Promise.all([import('./booth/BoothApp'), import('./booth/engine')]);
  await engine.start();
  return { default: BoothApp };
});
const Admin = lazy(() => import('./admin/AdminApp'));
const Download = lazy(() => import('./download/DownloadPage'));
const Album = lazy(() => import('./download/AlbumPage'));

function DemoIndex() {
  return (
    <main style={{ maxWidth: 520, margin: '12vh auto', padding: 24 }}>
      <h1>Photobooth demo</h1>
      <p>Open both in this browser. Photos and settings stay on this computer.</p>
      <p><a href="/booth">Booth, as guests see it</a></p>
      <p><a href="/admin">Admin site</a></p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense>
        <Routes>
          <Route path="/" element={isNative ? <Booth /> : DEMO ? <DemoIndex /> : <Navigate to="/admin" replace />} />
          <Route path="/booth" element={<Booth />} />
          <Route path="/admin/*" element={<Admin />} />
          <Route path="/p/:token" element={<Download />} />
          <Route path="/e/:token" element={<Album />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);
