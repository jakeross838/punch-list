// A company's plan, paid through Stripe. An admin starts one on Stripe's own checkout page and
// changes the card or ends it on Stripe's own billing page, so no card ever comes here. Stripe says
// what happened through its webhook: the signature is checked, then the subscription is asked for
// again from Stripe itself, so what is kept is always what Stripe says now, in whatever order its
// messages arrive.
//
//   supabase secrets set STRIPE_SECRET_KEY=... STRIPE_WEBHOOK_SECRET=... STRIPE_PRICE_ID=...
//   Stripe's webhook goes to <project>/functions/v1/billing, for checkout.session.completed and
//   customer.subscription.created, updated and deleted.
//
//   Deployed with verify_jwt off, for the webhook: everything else checks who is signed in itself.
//   { action: 'account' }   where the admin's company stands, and what a plan costs
//   { action: 'checkout' }  the address of Stripe's page to start one
//   { action: 'portal' }    the address of Stripe's page to change the card or end it
//
// Until the secrets are there, account says a plan cannot be paid for here yet.

import { createClient } from 'npm:@supabase/supabase-js@2';

const STRIPE = Deno.env.get('STRIPE_BASE_URL') ?? 'https://api.stripe.com';
const SITE = (Deno.env.get('PAGES_URL') ?? 'https://punch-list.expo.app').replace(/\/+$/, '');
const secret = () => Deno.env.get('STRIPE_SECRET_KEY') ?? '';
const price = () => Deno.env.get('STRIPE_PRICE_ID') ?? '';
const signing = () => Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '';
/** Stripe signs each message with its time; an old one is a copy. */
const SIGNED_WITHIN_S = 300;
/** Stripe starts a plan's first payment later only when that is at least two days off. */
const TRIAL_LEFT_MS = 49 * 60 * 60 * 1000;
const OPEN = new Set(['active', 'trialing', 'past_due']);

const CORS = {
  'access-control-allow-origin': SITE,
  'access-control-allow-headers': 'content-type, apikey, authorization, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
  vary: 'origin',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    return (JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>).default ?? '';
  } catch {
    return '';
  }
}
const quiet = { auth: { persistSession: false, autoRefreshToken: false } };
const service = () => createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceKey(), quiet);

interface Billing {
  org: string;
  company: string;
  email: string;
  plan: 'trial' | 'paid' | 'free';
  trial_ends: string | null;
  paused: boolean;
  customer: string | null;
  subscription: string | null;
  status: string | null;
  period_end: string | null;
  people: number;
  jobs: number;
  ai_used: number;
  ai_limit: number;
}

/** The signed-in admin's company; null for anyone else. */
async function billingOf(req: Request): Promise<Billing | null> {
  const caller = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    ...quiet,
  });
  const { data, error } = await caller.rpc('my_billing');
  return error || !data || typeof data !== 'object' ? null : (data as Billing);
}

class StripeError extends Error {}

/** Asks Stripe. fields go as a form, the way Stripe takes them. */
async function stripe(path: string, fields?: Record<string, string>, once?: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${STRIPE}/v1/${path}`, {
    method: fields ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${secret()}`,
      ...(fields ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      ...(once ? { 'idempotency-key': once } : {}),
    },
    ...(fields ? { body: new URLSearchParams(fields).toString() } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const e = (out.error ?? {}) as { type?: string; code?: string };
    console.error('Stripe answered', res.status, e.type, e.code);
    throw new StripeError(`${res.status} ${e.type ?? ''} ${e.code ?? ''}`.trim());
  }
  return out;
}

let priced: { at: number; cents: number; currency: string; every: string } | null = null;
/** What a plan costs, from Stripe, asked again every ten minutes. */
async function cost(): Promise<typeof priced> {
  if (priced && Date.now() - priced.at < 600_000) return priced;
  const p = await stripe(`prices/${encodeURIComponent(price())}`);
  const recurring = (p.recurring ?? {}) as { interval?: string };
  priced = { at: Date.now(), cents: Number(p.unit_amount) || 0, currency: String(p.currency ?? 'usd'), every: recurring.interval ?? 'month' };
  return priced;
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Whether two are the same, taking as long whichever character differs. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let differ = 0;
  for (let i = 0; i < a.length; i += 1) differ |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return differ === 0;
}

/** Whether Stripe signed this message, and just now. */
async function signedByStripe(raw: string, header: string): Promise<boolean> {
  const parts = header.split(',').map((p) => p.trim().split('=') as [string, string]);
  const at = Number(parts.find(([k]) => k === 't')?.[1]);
  if (!signing() || !Number.isFinite(at) || Math.abs(Date.now() / 1000 - at) > SIGNED_WITHIN_S) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(signing()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${at}.${raw}`)));
  return parts.some(([k, v]) => k === 'v1' && same(v ?? '', expected));
}

/** What Stripe says about a subscription now, kept with its company. */
async function keep(id: string): Promise<void> {
  const sub = await stripe(`subscriptions/${encodeURIComponent(id)}`);
  const org = ((sub.metadata ?? {}) as Record<string, string>).org ?? '';
  // Someone else's subscription on the same Stripe account is no business of ours.
  if (org === '') return;
  const item = ((sub.items as { data?: { current_period_end?: number }[] } | undefined)?.data ?? [])[0];
  const ends = Number(sub.current_period_end ?? item?.current_period_end);
  const { error } = await service().rpc('billing_apply', {
    p_org: org,
    p_customer: typeof sub.customer === 'string' ? sub.customer : null,
    p_subscription: String(sub.id),
    p_status: String(sub.status),
    p_period_end: Number.isFinite(ends) && ends > 0 ? new Date(ends * 1000).toISOString() : null,
  });
  if (error) throw new Error(error.message);
}

async function webhook(req: Request, header: string): Promise<Response> {
  const raw = await req.text();
  if (raw.length > 1_000_000 || !(await signedByStripe(raw, header))) return reply({ error: 'Not signed by Stripe' }, 400);
  const event = JSON.parse(raw) as { type?: string; data?: { object?: Record<string, unknown> } };
  const about = event.data?.object ?? {};
  const id =
    event.type === 'checkout.session.completed' ? about.subscription : (event.type ?? '').startsWith('customer.subscription.') ? about.id : null;
  if (typeof id === 'string' && id !== '') {
    try {
      await keep(id);
    } catch (e) {
      // Stripe sends it again until it is taken.
      console.error('Keeping a plan', e instanceof Error ? e.message : e);
      return reply({ error: 'Try again' }, 500);
    }
  }
  return reply({ received: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return reply({ error: 'Use POST' }, 405);
  const ready = secret() !== '' && price() !== '' && signing() !== '';
  const header = req.headers.get('stripe-signature');
  if (header !== null) return ready ? webhook(req, header) : reply({ error: 'Billing is not set up yet' }, 503);

  const mine = await billingOf(req);
  if (!mine) return reply({ error: 'Sign in as an admin at your company' }, 403);
  const body = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  const open = mine.subscription !== null && OPEN.has(mine.status ?? '');

  try {
    if (body.action === 'account') {
      // The rest of the page does not wait on Stripe's price.
      const c = ready ? await cost().catch(() => null) : null;
      return reply({
        company: mine.company, plan: mine.plan, trialEnds: mine.trial_ends, paused: mine.paused, status: mine.status, periodEnd: mine.period_end,
        people: mine.people, jobs: mine.jobs, aiUsed: mine.ai_used, aiLimit: mine.ai_limit,
        ready, canManage: ready && mine.customer !== null, open, price: c ? { cents: c.cents, currency: c.currency, every: c.every } : null,
      });
    }
    if (!ready) return reply({ error: 'A plan cannot be paid for here yet' }, 503);
    if (body.action === 'checkout') {
      if (mine.plan === 'free') return reply({ error: 'Your company does not need a plan' }, 400);
      if (open) return reply({ error: 'Your company has a plan already' }, 409);
      const left = mine.plan === 'trial' && mine.trial_ends ? new Date(mine.trial_ends).getTime() : 0;
      const session = await stripe(
        'checkout/sessions',
        {
          mode: 'subscription',
          'line_items[0][price]': price(),
          'line_items[0][quantity]': '1',
          client_reference_id: mine.org,
          'subscription_data[metadata][org]': mine.org,
          // Paying early gives up none of the free trial.
          ...(left - Date.now() > TRIAL_LEFT_MS ? { 'subscription_data[trial_end]': String(Math.floor(left / 1000)) } : {}),
          ...(mine.customer ? { customer: mine.customer } : { customer_email: mine.email }),
          allow_promotion_codes: 'true',
          success_url: `${SITE}/account/#paid`,
          cancel_url: `${SITE}/account/`,
        },
        // Two taps in the same minute are one checkout.
        `checkout-${mine.org}-${Math.floor(Date.now() / 60_000)}`,
      );
      return reply({ url: session.url });
    }
    if (body.action === 'portal') {
      if (!mine.customer) return reply({ error: 'Your company has no plan to manage yet' }, 400);
      const session = await stripe('billing_portal/sessions', { customer: mine.customer, return_url: `${SITE}/account/` });
      return reply({ url: session.url });
    }
    return reply({ error: 'Say what you want to do' }, 400);
  } catch (e) {
    if (!(e instanceof StripeError)) console.error('Billing', e);
    await service().from('platform_problems').insert({ kind: 'billing_error', org: mine.org, detail: e instanceof StripeError ? e.message.slice(0, 200) : '' });
    return reply({ error: 'That did not go through. Try again in a minute' }, 502);
  }
});
