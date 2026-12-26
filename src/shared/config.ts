import { version } from '../../package.json';

const env = import.meta.env;

export const APP_VERSION = version;
export const SUPABASE_URL: string = env.VITE_SUPABASE_URL ?? '';
export const SUPABASE_KEY: string = env.VITE_SUPABASE_ANON_KEY ?? '';
export const DEMO = !SUPABASE_URL || !SUPABASE_KEY;

/** The address a guest's QR code opens. On the tablet, location.origin is the app itself, so it must be configured. */
export const downloadUrl = (token: string) =>
  `${(env.VITE_PUBLIC_URL || location.origin).replace(/\/$/, '')}/p/${token}`;
