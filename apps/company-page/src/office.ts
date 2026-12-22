// What the console and the account page share: signing in with a code sent by email, asking the
// database and the billing function as whoever signed in, and small pieces of screen. Who may see or
// change anything is decided by the database, never here: these pages only ask.

import { esc, toast } from './shared';

declare const SUPABASE_URL: string;
declare const SUPABASE_KEY: string;

const KEEP = 'punch.office';
interface Session {
  access: string;
  refresh: string;
  /** When the access runs out, in milliseconds. */
  until: number;
  email: string;
}

/** Kept for this tab only, and gone when it closes: this page can change companies' plans. */
let session: Session | null = (() => {
  try {
    return JSON.parse(sessionStorage.getItem(KEEP) ?? 'null') as Session | null;
  } catch {
    return null;
  }
})();
function keep(s: Session | null) {
  session = s;
  try {
    if (s) sessionStorage.setItem(KEEP, JSON.stringify(s));
    else sessionStorage.removeItem(KEEP);
  } catch {
    // Signed in until the page is left.
  }
}

export class Trouble extends Error {}
const NO_SIGNAL = 'That did not go through. Check the connection and try again.';

async function auth(path: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) throw new Trouble(NO_SIGNAL);
  const out = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Trouble(res.status === 429 ? 'Too many tries. Wait a minute, then try again.' : 'no');
  return out;
}

function take(out: Record<string, unknown>, email: string) {
  keep({ access: String(out.access_token), refresh: String(out.refresh_token), until: Date.now() + (Number(out.expires_in) || 3600) * 1000, email });
}

async function access(): Promise<string> {
  if (!session) throw new Trouble('Sign in again.');
  if (session.until - Date.now() < 60_000) {
    const { email, refresh } = session;
    try {
      take(await auth('token?grant_type=refresh_token', { refresh_token: refresh }), email);
    } catch {
      signOut();
      throw new Trouble('Sign in again.');
    }
  }
  return session!.access;
}

async function ask(url: string, body: unknown): Promise<unknown> {
  const token = await access();
  const res = await fetch(url, { method: 'POST', headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) throw new Trouble(NO_SIGNAL);
  const text = await res.text();
  let out: unknown = null;
  try {
    out = text === '' ? null : (JSON.parse(text) as unknown);
  } catch {
    throw new Trouble(NO_SIGNAL);
  }
  if (!res.ok) {
    if (res.status === 401) {
      signOut();
      throw new Trouble('Sign in again.');
    }
    const said = (out ?? {}) as { message?: string; error?: string };
    throw new Trouble(`${(said.error ?? said.message ?? NO_SIGNAL).replace(/\.$/, '')}.`);
  }
  return out;
}

/** One of the database's functions, as whoever is signed in. */
export const rpc = <T>(name: string, args: Record<string, unknown> = {}) => ask(`${SUPABASE_URL}/rest/v1/rpc/${name}`, args) as Promise<T>;
/** One of the project's functions, the same way. */
export const callFunction = <T>(name: string, body: Record<string, unknown>) => ask(`${SUPABASE_URL}/functions/v1/${name}`, body) as Promise<T>;

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const app = () => $('app');

export function signOut() {
  if (session) {
    void fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: 'POST', headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${session.access}` } }).catch(() => undefined);
  }
  keep(null);
  location.reload();
}

/** Signs in with a code sent by email, then runs the page. title and words say whose page it is. */
export function start(title: string, words: string, run: () => Promise<void>) {
  // Shown inside someone else's page, it could be clicked without being seen.
  if (window.top !== window.self) {
    app().textContent = 'Open this page on its own.';
    return;
  }
  const opened = () => {
    $('who').innerHTML = '<button id="out">Sign Out</button>';
    $('out').addEventListener('click', signOut);
    run().catch((e: unknown) => {
      app().innerHTML = `<h1>${esc(title)}</h1><p class="problem" role="alert">${esc(e instanceof Error ? e.message : NO_SIGNAL)}</p><p class="quiet">Signed in as ${esc(session?.email)}.</p><div class="row"><button class="act" id="again">Try Again</button></div>`;
      $('again').addEventListener('click', () => location.reload());
    });
  };
  if (session) return opened();
  const askEmail = (problem = '', was = '') => {
    app().innerHTML = `<h1>${esc(title)}</h1><p>${esc(words)}</p><form class="card stack" id="in"><div class="field"><label for="email">Your email</label><input id="email" type="email" autocomplete="email" required value="${esc(was)}"></div>${problem ? `<p class="problem" role="alert">${esc(problem)}</p>` : ''}<button class="act main">Email Me a Code</button></form>`;
    $('in').addEventListener('submit', (e) => {
      e.preventDefault();
      const email = $<HTMLInputElement>('email').value.trim().toLowerCase();
      busy(true);
      // The same words whether or not the email has an account: the page tells no one who does.
      auth('otp', { email, create_user: false }).then(
        () => askCode(email),
        (x: Error) => (x.message === 'no' ? askCode(email) : askEmail(x.message, email)),
      );
    });
  };
  const askCode = (email: string, problem = '') => {
    app().innerHTML = `<h1>${esc(title)}</h1><p>If ${esc(email)} has an account, a six digit code is on its way to it.</p><form class="card stack" id="in"><div class="field"><label for="code">The code</label><input id="code" class="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,8}" required></div>${problem ? `<p class="problem" role="alert">${esc(problem)}</p>` : ''}<div class="row"><button class="act main">Sign In</button><button class="act" type="button" id="back">Another Email</button></div></form>`;
    $('code').focus();
    $('back').addEventListener('click', () => askEmail());
    $('in').addEventListener('submit', (e) => {
      e.preventDefault();
      busy(true);
      auth('verify', { type: 'email', email, token: $<HTMLInputElement>('code').value.replace(/\D/g, '') }).then(
        (out) => {
          take(out, email);
          opened();
        },
        (x: Error) => askCode(email, x.message === 'no' ? 'That code did not work. Check it, or go back and send a new one.' : x.message),
      );
    });
  };
  askEmail();
}

/** Every button off while something is on its way, so nothing goes twice. */
export function busy(on: boolean) {
  for (const b of app().querySelectorAll('button')) (b as HTMLButtonElement).disabled = on;
}

/** Does something, then says how it went. */
export async function doing(work: () => Promise<void>, done?: string) {
  busy(true);
  try {
    await work();
    if (done) toast(done);
  } catch (e) {
    toast(e instanceof Error ? e.message : NO_SIGNAL);
  } finally {
    busy(false);
  }
}

/** Asks first, in the page. Answers whether they said yes. */
export function sure(title: string, words: string, yes: string, bad = false): Promise<boolean> {
  return new Promise((done) => {
    const box = document.createElement('dialog');
    box.innerHTML = `<h2>${esc(title)}</h2><p style="margin-top:8px">${esc(words)}</p><div class="row"><button class="act ${bad ? 'bad on' : 'main'}" value="yes">${esc(yes)}</button><button class="act" value="no">Cancel</button></div>`;
    document.body.append(box);
    let said = false;
    box.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      said = b.value === 'yes';
      box.close();
    });
    box.addEventListener('close', () => {
      box.remove();
      done(said);
    });
    box.showModal();
  });
}

export const money = (cents: number, digits = 2) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const LONG = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
export const day = (iso: string | null | undefined) => (iso ? LONG.format(new Date(iso)) : '');
export const when = (iso: string) => new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
