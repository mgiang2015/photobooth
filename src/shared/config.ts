import { version } from '../../package.json';

const env = import.meta.env;

export const APP_VERSION = version;
export const SUPABASE_URL: string = env.VITE_SUPABASE_URL ?? '';
export const SUPABASE_KEY: string = env.VITE_SUPABASE_ANON_KEY ?? '';
export const DEMO = !SUPABASE_URL || !SUPABASE_KEY;

/** On the tablet, location.origin is the app itself, so the site's address must be configured. */
const site = () => (env.VITE_PUBLIC_URL || location.origin).replace(/\/$/, '');
/** The address a guest's QR code opens. */
export const downloadUrl = (token: string) => `${site()}/p/${token}`;
/** The address with all photos of an event. */
export const albumUrl = (token: string) => `${site()}/e/${token}`;
