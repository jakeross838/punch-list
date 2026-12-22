// Walks the console and the account page in a real browser, on a real local database with the
// migrations applied: every number shown and every change made goes through the same functions and
// the same access rules as on the server. Only the sign in codes and Stripe are stood in for.
//
//   pg_ctlcluster 16 main start && npx tsx tools/console-e2e.ts
//
// Screenshots go to local/console-shots.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');
const root = join(import.meta.dirname, '..');
const shots = join(root, 'local', 'console-shots');
mkdirSync(shots, { recursive: true });
const PORT = 4340;
const DB = `punch_console_${process.pid}`;
const OWNER = { email: 'owner@app.example', sub: '55555555-5555-4555-8555-555555555555' };
const ADA = { email: 'ada@guard.example', sub: '44444444-4444-4444-8444-444444444444' };
const USERS: Record<string, { email: string; sub: string }> = { [OWNER.email]: OWNER, [ADA.email]: ADA };

const as = (args: string[], input?: string) => spawnSync('runuser', ['-u', 'postgres', '--', ...args], { input, encoding: 'utf8', maxBuffer: 1e8 });
const sql = (text: string) => {
  const r = as(['psql', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-d', DB], text);
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const lit = (v: unknown) => (v === null || v === undefined ? 'null' : `'${(typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/'/g, "''")}'`);

/** A database function as whoever signed in, the way Supabase runs it: signed in role, their claims. */
function run(who: { email: string; sub: string } | undefined, name: string, args: Record<string, unknown>): { status: number; body: string } {
  if (!who) return { status: 401, body: '{"message":"JWT expired"}' };
  const call = `select set_config('role', 'authenticated', true); select set_config('request.jwt.claims', ${lit(who)}, true); select coalesce(to_jsonb(public.${name}(${Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(', ')}))::text, 'null');`;
  const r = as(['psql', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=terse', '-1', '-d', DB], call);
  if (r.status !== 0) return { status: 403, body: JSON.stringify({ message: /ERROR:\s+(.*)/.exec(r.stderr)?.[1] ?? 'no' }) };
  // A function that answers nothing answers with nothing.
  return { status: 200, body: r.stdout.trim().split('\n').at(-1) ?? 'null' };
}

let stripe: string[] = [];
const server = createServer((req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const send = (status: number, body: string, type = 'application/json') => {
    res.writeHead(status, { ...cors, 'content-type': type });
    res.end(body);
  };
  if (req.method === 'OPTIONS') return send(204, '');
  let text = '';
  req.on('data', (c) => (text += c));
  req.on('end', () => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const who = USERS[(req.headers.authorization ?? '').replace('Bearer token-', '')];
    if (path === '/auth/v1/otp') return USERS[(JSON.parse(text) as { email: string }).email] ? send(200, '{}') : send(422, '{"code":"otp_disabled"}');
    if (path === '/auth/v1/verify') {
      const { email, token } = JSON.parse(text) as { email: string; token: string };
      return token === '123456' && USERS[email] ? send(200, JSON.stringify({ access_token: `token-${email}`, refresh_token: 'r', expires_in: 3600 })) : send(403, '{"code":"otp_expired"}');
    }
    if (path === '/auth/v1/logout') return send(204, '');
    if (path.startsWith('/rest/v1/rpc/')) {
      const out = run(who, path.slice('/rest/v1/rpc/'.length).replace(/\W/g, ''), JSON.parse(text || '{}') as Record<string, unknown>);
      return send(out.status, out.body);
    }
    if (path === '/functions/v1/billing') {
      const b = JSON.parse(run(who, 'my_billing', {}).body) as Record<string, unknown> | null;
      if (!b) return send(403, '{"error":"Sign in as an admin at your company"}');
      const { action } = JSON.parse(text) as { action: string };
      stripe.push(action);
      if (action !== 'account') return send(200, '{"url":"https://checkout.stripe.example/s/1"}');
      return send(200, JSON.stringify({ company: b.company, plan: b.plan, trialEnds: b.trial_ends, paused: b.paused, status: b.status, periodEnd: b.period_end, people: b.people, jobs: b.jobs, aiUsed: b.ai_used, aiLimit: b.ai_limit, ready: true, canManage: b.customer !== null, open: b.status === 'active', price: { cents: 9900, currency: 'usd', every: 'month' } }));
    }
    const page = /^\/(console|account)\/$/.exec(path)?.[1];
    return page ? send(200, readFileSync(join(root, 'apps/company-page/dist', page, 'index.html'), 'utf8'), 'text/html') : send(404, 'not here', 'text/plain');
  });
});

async function main() {
  execFileSync('node', ['tools/build-company-page.mjs'], { cwd: root, env: { ...process.env, OFFICE_URL: `http://localhost:${PORT}`, OFFICE_KEY: 'public-key' } });
  as(['createdb', DB]);
  await new Promise<void>((up) => server.listen(PORT, up));
  const browser = await chromium.launch();
  let steps = 0;
  const problems: string[] = [];
  try {
    sql(readFileSync(join(root, 'supabase/test/local-stub.sql'), 'utf8'));
    for (const f of readdirSync(join(root, 'supabase/migrations')).sort()) sql(readFileSync(join(root, 'supabase/migrations', f), 'utf8'));
    sql(`insert into public.platform_admins values ('${OWNER.email}');
      insert into public.orgs (id, name) values ('guard', 'Guard <b>Homes</b>'), ('harbor', 'Harbor Homes'), ('sound', 'Sound Builders');
      insert into public.people (org, email, name, role, sees) values ('guard', '${ADA.email}', 'Ada Guard', 'admin', 'all'), ('harbor', 'lee@harbor.example', 'Lee Harbor', 'admin', 'all'), ('sound', 'kim@sound.example', 'Kim Sound', 'admin', 'all');
      insert into public.jobs (org, name, address) values ('guard', 'SECRET HOUSE NAME', '1 Hidden Way');
      insert into public.items (org, job_id, title, ready, unfinished, source) select 'guard', id, 'SECRET ITEM', true, true, 'walk' from public.jobs where org = 'guard';
      update public.orgs set trial_ends = now() + interval '4 days' where id = 'harbor'; update public.orgs set plan = 'paid' where id = 'sound';
      insert into public.org_accounts (org, billing_status, stripe_customer) values ('sound', 'past_due', 'cus_1');
      insert into public.ai_usage (org, task, model, cost_cents, created_at) select 'guard', 'fill-in', 'claude-sonnet-5-6', 1 + (n * 7 % 23), now() - make_interval(days => n % 28) from generate_series(1, 160) n;
      insert into public.platform_problems (kind, org, detail) values ('claude_error', 'guard', 'fill-in: 529 overloaded_error');`);

    const context = await browser.newContext({ viewport: { width: 1180, height: 860 }, deviceScaleFactor: 1, timezoneId: 'America/New_York' });
    const tab = await context.newPage();
    // Fonts are the one thing from outside: not reachable here, and not what is checked.
    await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    tab.on('console', (m) => {
      if (m.type() === 'error' && !/fonts\.|ERR_FAILED|status of 40[13]|status of 422/.test(m.text())) problems.push(m.text());
    });
    tab.on('pageerror', (e) => problems.push(e.message));
    const step = async (name: string, work: () => Promise<void>) => {
      await work().catch(async (e: unknown) => {
        await tab.screenshot({ path: join(shots, 'failed.png') });
        throw new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      });
      steps += 1;
      console.log(`ok  ${name}`);
    };
    const signIn = async (page: string, email: string, code = '123456') => {
      await tab.goto(`http://localhost:${PORT}/${page}/`);
      await tab.getByLabel('Your email').fill(email);
      await tab.getByRole('button', { name: 'Email Me a Code' }).click();
      await tab.getByLabel('The code').fill(code);
      await tab.getByRole('button', { name: 'Sign In' }).click();
    };
    const must = (ok: boolean, said: string) => {
      if (!ok) throw new Error(said);
    };

    await step('an email with no account is told nothing, and a wrong code goes nowhere', async () => {
      await signIn('console', 'nobody@else.example', '000000');
      await tab.getByText('That code did not work', { exact: false }).waitFor();
    });
    await step("a customer's admin is turned away from the console by the database", async () => {
      await signIn('console', ADA.email);
      await tab.getByText('This page is not for this account.').waitFor();
      must(!(await tab.content()).includes('Harbor'), 'A customer saw another company');
      await tab.getByRole('button', { name: 'Sign Out' }).click();
      await tab.getByLabel('Your email').waitFor();
    });
    await step('the owner sees the numbers, the cost each day, and who needs a look', async () => {
      await signIn('console', OWNER.email);
      await tab.getByRole('heading', { name: "Claude's Cost Each Day" }).waitFor();
      must((await tab.locator('.chart g').count()) === 30, 'Not 30 days');
      await tab.getByRole('heading', { name: 'Trials Ending This Week' }).waitFor();
      await tab.getByRole('heading', { name: 'Payment Late' }).waitFor();
      await tab.screenshot({ path: join(shots, '1-overview.png'), fullPage: true });
    });
    await step('companies: found by name, with a name that is code shown as words', async () => {
      await tab.getByRole('tab', { name: 'Companies' }).click();
      must((await tab.locator('#rows tr').count()) >= 3, 'Not every company is there');
      await tab.getByRole('button', { name: 'Guard <b>Homes</b>' }).waitFor();
      await tab.screenshot({ path: join(shots, '2-companies.png'), fullPage: true });
      await tab.getByLabel('Find a company').fill('harb');
      must((await tab.locator('#rows tr').count()) === 1, 'The search did not narrow it');
    });
    await step('a trial made longer, an allowance and a note, saved and there in the database', async () => {
      await tab.getByRole('button', { name: 'Harbor Homes' }).click();
      await tab.getByLabel('The Trial Ends').fill('2027-03-15');
      await tab.getByLabel('Claude Allowance Each Month').fill('$40');
      await tab.getByLabel('Note').fill('Met at the builders show');
      await tab.getByRole('button', { name: 'Save' }).click();
      await tab.getByText('Saved').waitFor();
      must((await tab.getByLabel('The Trial Ends').inputValue()) === '2027-03-15', `The day came back as ${await tab.getByLabel('The Trial Ends').inputValue()}`);
      must(sql("select monthly_cents from public.ai_limits where org = 'harbor'") === '4000', 'The allowance was not kept');
      must(sql("select trial_ends at time zone 'America/New_York' from public.orgs where id = 'harbor'").startsWith('2027-03-15 23:59'), 'The trial does not run through that day');
    });
    await step('a company: its people to help, what it asked Claude, and never its work', async () => {
      await tab.getByRole('button', { name: 'All Companies' }).click();
      await tab.getByLabel('Find a company').fill('');
      await tab.getByRole('button', { name: 'Guard <b>Homes</b>' }).click();
      await tab.getByText('Marking and filling in photos').waitFor();
      await tab.getByText(ADA.email).waitFor();
      must(!(await tab.content()).includes('SECRET'), "The console shows a company's own work");
      await tab.screenshot({ path: join(shots, '3-company.png'), fullPage: true });
    });
    await step('paused only after asking, then started again', async () => {
      await tab.getByRole('button', { name: 'Pause This Company' }).click();
      await tab.getByRole('button', { name: 'Cancel' }).click();
      must(sql("select paused from public.orgs where id = 'guard'") === 'f', 'Cancel paused it');
      await tab.getByRole('button', { name: 'Pause This Company' }).click();
      await tab.getByRole('button', { name: 'Pause', exact: true }).click();
      await tab.getByRole('button', { name: 'Start It Again' }).waitFor();
      must(sql("select paused from public.orgs where id = 'guard'") === 't', 'It was not paused');
      await tab.getByRole('button', { name: 'Start It Again' }).click();
      await tab.locator('dialog').getByRole('button', { name: 'Start It Again' }).click();
      await tab.getByRole('button', { name: 'Pause This Company' }).waitFor();
    });
    await step('Claude off for everyone, said at the top of every tab, and on again', async () => {
      await tab.getByRole('tab', { name: 'Settings' }).click();
      await tab.screenshot({ path: join(shots, '4-settings.png'), fullPage: true });
      await tab.getByRole('button', { name: 'Turn Claude Off Everywhere' }).click();
      await tab.getByRole('button', { name: 'Turn It Off' }).click();
      await tab.getByText('Claude is switched off for everyone.').waitFor();
      must(sql('select ai_on from public.platform_settings') === 'f', 'It is still on');
      await tab.getByRole('button', { name: 'Turn Claude On Again' }).click();
      await tab.getByRole('button', { name: 'Turn Claude Off Everywhere' }).waitFor();
    });
    await step('a cap that makes no sense is turned down, and a good one is kept', async () => {
      await tab.getByLabel('The Whole App, Each Month').fill('lots');
      await tab.getByRole('button', { name: 'Save' }).click();
      await tab.getByText('has to be a number', { exact: false }).waitFor();
      await tab.getByLabel('The Whole App, Each Month').fill('250');
      await tab.getByRole('button', { name: 'Save' }).click();
      await tab.getByText('Saved').waitFor();
      must(sql('select ai_month_cents from public.platform_settings') === '25000', 'The cap was not kept');
    });
    await step('the history says who changed what, and what it was', async () => {
      await tab.getByRole('tab', { name: 'History' }).click();
      await tab.getByText('Most to spend on Claude in a month: $500.00 to $250.00').waitFor();
      await tab.getByText('Claude did not answer').waitFor();
      await tab.screenshot({ path: join(shots, '5-history.png'), fullPage: true });
    });
    await step('on a phone nothing runs off the side', async () => {
      await tab.setViewportSize({ width: 390, height: 844 });
      for (const name of ['Overview', 'Companies', 'Settings', 'History']) {
        await tab.getByRole('tab', { name }).click();
        await tab.waitForTimeout(200);
        must(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} runs off the side`);
      }
      await tab.getByRole('tab', { name: 'Overview' }).click();
      await tab.screenshot({ path: join(shots, '6-phone.png') });
      await tab.getByRole('button', { name: 'Sign Out' }).click();
      await tab.getByLabel('Your email').waitFor();
    });
    await step("the account page: a company's admin sees the plan and what it costs, and goes to Stripe to start it", async () => {
      await context.route('https://checkout.stripe.example/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Stripe</h1>' }));
      await signIn('account', ADA.email);
      await tab.getByText('$99 a month for your whole company.', { exact: false }).waitFor();
      await tab.screenshot({ path: join(shots, '7-account.png'), fullPage: true });
      await tab.getByRole('button', { name: 'Start Your Plan' }).click();
      await tab.getByRole('heading', { name: 'Stripe' }).waitFor();
      must(stripe.at(-1) === 'checkout', 'It did not ask for the checkout');
      sql("select public.billing_apply('guard', 'cus_2', 'sub_2', 'active', now() + interval '1 month')");
      await tab.goto(`http://localhost:${PORT}/account/#paid`);
      await tab.locator('[data-plan]', { hasText: 'Paid' }).waitFor();
      await tab.getByRole('button', { name: 'Card, Receipts and Ending the Plan' }).waitFor();
      must((await tab.getByRole('button', { name: 'Start Your Plan' }).count()) === 0, 'It offers a second plan');
    });
    await step('someone who is no admin at a company is told so', async () => {
      await tab.getByRole('button', { name: 'Sign Out' }).click();
      await tab.getByLabel('Your email').waitFor();
      await signIn('account', OWNER.email);
      await tab.getByText('Sign in as an admin at your company.').waitFor();
    });
    if (problems.length > 0) throw new Error(`The pages had errors:\n${problems.join('\n')}`);
    console.log(`\nThe console and the account page: all ${steps} steps passed. Screenshots in local/console-shots.`);
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
    as(['dropdb', '--if-exists', '--force', DB]);
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
