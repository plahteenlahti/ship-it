// Optional Netlify sign-in. Everything here runs in the browser: the access
// token is kept in this tab's sessionStorage and is only ever sent to
// api.netlify.com, never to the game server.
import type { SiteRef } from '../game/types';

export const NETLIFY_CLIENT_ID = process.env.NEXT_PUBLIC_NETLIFY_CLIENT_ID ?? '';

const TOKEN_KEY = 'shipit:netlify-token';
const FLOW_KEY = 'shipit:netlify-flow';

export interface NetlifyAccount {
  name: string;
  avatar: string | null;
  sites: SiteRef[];
}

const store = {
  get(key: string): string | null {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      sessionStorage.setItem(key, value);
    } catch {}
  },
  remove(key: string) {
    try {
      sessionStorage.removeItem(key);
    } catch {}
  },
};

export const netlifyToken = () => store.get(TOKEN_KEY);

/** Leave for Netlify's consent screen. We come back on /auth. */
export function signIn() {
  const state = crypto.randomUUID();
  store.set(FLOW_KEY, JSON.stringify({ state, back: window.location.href }));
  const params = new URLSearchParams({
    response_type: 'token',
    client_id: NETLIFY_CLIENT_ID,
    redirect_uri: `${window.location.origin}/auth`,
    state,
  });
  window.location.assign(`https://app.netlify.com/authorize?${params}`);
}

/** Runs on /auth. Stores the token if the reply matches the request we made, and returns where to go next. */
export function finishSignIn(): { ok: boolean; back: string } {
  const reply = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  let flow: { state?: string; back?: string } = {};
  try {
    flow = JSON.parse(store.get(FLOW_KEY) ?? '{}');
  } catch {}
  store.remove(FLOW_KEY);
  const back = flow.back && flow.back.startsWith(window.location.origin) ? flow.back : '/';
  const token = reply.get('access_token');
  if (!token || !flow.state || reply.get('state') !== flow.state) return { ok: false, back };
  store.set(TOKEN_KEY, token);
  return { ok: true, back };
}

export function signOut() {
  store.remove(TOKEN_KEY);
}

async function api<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`https://api.netlify.com/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Netlify answered ${res.status}`);
  return res.json() as Promise<T>;
}

interface ApiUser {
  full_name?: string;
  email?: string;
  avatar_url?: string;
}
interface ApiSite {
  name: string;
  url?: string;
  ssl_url?: string;
  screenshot_url?: string | null;
}

export async function loadAccount(token: string): Promise<NetlifyAccount> {
  const [user, sites] = await Promise.all([
    api<ApiUser>('/user', token),
    api<ApiSite[]>('/sites?per_page=100&filter=all', token),
  ]);
  return {
    name: (user.full_name ?? '').trim().split(/\s+/)[0] || 'Player',
    avatar: user.avatar_url ?? null,
    sites: sites
      .map((s) => ({
        name: s.name,
        url: (s.ssl_url || s.url || `https://${s.name}.netlify.app`).replace(/^http:/, 'https:'),
        shot: s.screenshot_url ?? null,
      }))
      .sort((a, b) => Number(!!b.shot) - Number(!!a.shot) || a.name.localeCompare(b.name)),
  };
}

/** A stand-in account for trying the feature in development without signing in. */
export function mockAccount(): NetlifyAccount {
  let extra: SiteRef[] = [];
  try {
    extra = JSON.parse(localStorage.getItem('shipit:mock-sites') ?? '[]');
  } catch {}
  return {
    name: 'Mock',
    avatar: null,
    sites: [
      ...extra,
      { name: 'winter-portfolio', url: 'https://winter-portfolio.netlify.app', shot: null },
      { name: 'cocoa-recipes', url: 'https://cocoa-recipes.netlify.app', shot: null },
      { name: 'sled-tracker', url: 'https://sled-tracker.netlify.app', shot: null },
    ],
  };
}
