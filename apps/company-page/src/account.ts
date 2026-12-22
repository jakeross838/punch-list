// The account page, /account: a company's admin signs in with their email, sees where the plan
// stands, starts one on Stripe's checkout, and changes the card or ends the plan on Stripe's own
// page. It is on the web and not in the app, which sells nothing.

import { $, callFunction, day, doing, money, start } from './office';
import { esc, plural } from './shared';

interface Account {
  company: string;
  plan: 'trial' | 'paid' | 'free';
  trialEnds: string | null;
  paused: boolean;
  status: string | null;
  periodEnd: string | null;
  people: number;
  jobs: number;
  aiUsed: number;
  aiLimit: number;
  ready: boolean;
  canManage: boolean;
  open: boolean;
  price: { cents: number; currency: string; every: string } | null;
}

/** Where the plan stands, in a word and a sentence. */
function standing(a: Account): { word: string; tone: string; said: string } {
  const left = a.trialEnds ? new Date(a.trialEnds).getTime() - Date.now() : 0;
  if (a.paused) return { word: 'Paused', tone: 'bad', said: 'Everything is still there to look at and download. Write to us to start it again.' };
  if (a.plan === 'free') return { word: 'Free', tone: 'ok', said: 'Your company does not need a plan.' };
  if (a.status === 'past_due') return { word: 'Payment Late', tone: 'bad', said: 'The last payment did not go through. Update the card to keep your plan.' };
  if (a.plan === 'paid') {
    return a.status === 'trialing'
      ? { word: 'Plan Set', tone: 'ok', said: `Your free trial keeps going. The first payment is on ${day(a.periodEnd)}.` }
      : { word: 'Paid', tone: 'ok', said: a.periodEnd ? `The next payment is on ${day(a.periodEnd)}.` : 'Your plan is on.' };
  }
  if (left > 0) return { word: 'Free Trial', tone: 'warn', said: `It ends on ${day(a.trialEnds)}. Start a plan any time before then and you keep the rest of it.` };
  return { word: 'Ended', tone: 'bad', said: 'Everything is still there to look at and download. Start a plan to add and send again.' };
}

async function run() {
  // Back from Stripe's checkout: its word reaches us within a moment.
  const paid = location.hash === '#paid';
  let a = await callFunction<Account>('billing', { action: 'account' });
  for (let i = 0; paid && !a.open && i < 6; i += 1) {
    await new Promise((wait) => setTimeout(wait, 1500));
    a = await callFunction<Account>('billing', { action: 'account' });
  }
  if (paid) history.replaceState(null, '', location.pathname);
  const s = standing(a);
  const canStart = a.ready && !a.open && !a.paused && a.plan !== 'free';
  const price = a.price ? `${money(a.price.cents, a.price.cents % 100 === 0 ? 0 : 2)} a ${a.price.every}` : '';
  $('app').innerHTML = `
    <p class="label" style="margin:14px 0 0">Account</p><h1>${esc(a.company)}</h1>
    <div class="card"><div class="row between"><h2>Plan</h2><span class="pill ${s.tone}" data-plan>${esc(s.word)}</span></div><p>${esc(s.said)}</p>
      ${paid && !a.open ? '<p class="small quiet">Your payment went through. The plan shows here within a few minutes.</p>' : ''}
      ${canStart ? `<p class="small quiet">${price ? `${esc(price)} for your whole company. ` : ''}Paid by card through Stripe. End it any time.</p>` : ''}
      ${!a.ready && a.plan === 'trial' ? '<p class="small quiet">To start a plan, write to <a href="mailto:jake@rossbuilt.com">jake@rossbuilt.com</a>.</p>' : ''}
      <div class="row">${canStart ? '<button class="act main" id="start">Start Your Plan</button>' : ''}${a.canManage ? '<button class="act" id="manage">Card, Receipts and Ending the Plan</button>' : ''}</div></div>
    <div class="tiles"><div class="tile"><span class="label">People</span><b>${a.people}</b><span>${a.people === 1 ? 'signs' : 'sign'} in at your company</span></div>
      <div class="tile"><span class="label">Jobs</span><b>${a.jobs}</b><span>${plural(a.jobs, 'job')} open</span></div>
      <div class="tile"><span class="label">Claude</span><b>${money(a.aiUsed)}</b><span>of ${money(a.aiLimit)} this month, in your plan</span></div></div>
    <p class="foot"><a href="/support/">Support</a><a href="/terms/">Terms of Use</a><a href="/privacy/">Privacy Policy</a></p>`;
  const go = (action: string) => () =>
    void doing(async () => {
      const { url } = await callFunction<{ url: string }>('billing', { action });
      if (!/^https:\/\//.test(url)) throw new Error('That did not open. Try again.');
      location.assign(url);
    });
  $('start')?.addEventListener('click', go('checkout'));
  $('manage')?.addEventListener('click', go('portal'));
}

start('Your Account', 'For the admin at your company: your plan, your card and your receipts. Sign in with the email you use in the app.', run);
