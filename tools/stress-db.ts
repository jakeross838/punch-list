// The crowd test: twenty people walk one house at the same moment and all save at once, while five
// companies answer on their pages. Each person is their own connection to a fresh local copy of the
// database, through the access rules, exactly as a phone sends its changes. Then: nothing lost,
// nothing turned down, no number given twice, no two answers stuck waiting on each other; and the
// app's own Find Duplicates picks out every item two people wrote down, and merges them to one each.
//
//   npm run test:stress          (PEOPLE=20 EACH=40 to change the crowd)

import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { certainPairs, mergeAllPlan, type Item } from '@punch/core';

const PEOPLE = Number(process.env.PEOPLE ?? 20);
const EACH = Number(process.env.EACH ?? 40);
const COMPANIES = 5;
const ROOMS = 12;
const ORG = 'ross_built';
const DB = `punch_stress_${Date.now()}_${process.pid}`;
const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;

const run = (args: string[], input?: string) => execFileSync('runuser', ['-u', 'postgres', '--', ...args], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 28 }).trim();
const psql = (sql: string) => run(['psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', DB], sql);

run(['createdb', DB]);
process.on('exit', () => {
  try {
    run(['dropdb', '--if-exists', '--force', DB]);
  } catch {
    // Left for the next clean up.
  }
});
run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', 'supabase/test/local-stub.sql']);
for (const f of execFileSync('ls', ['supabase/migrations'], { encoding: 'utf8' }).trim().split('\n')) run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', `supabase/migrations/${f}`]);

/** Many connections at once, each its own script; what each one said that was an error. */
function crowd(scripts: string[]): Promise<{ errors: string[]; ms: number }> {
  const began = Date.now();
  return Promise.all(
    scripts.map(
      (sql) =>
        new Promise<string>((done) => {
          const p = spawn('runuser', ['-u', 'postgres', '--', 'psql', '-X', '-q', '-At', '-d', DB], { stdio: ['pipe', 'ignore', 'pipe'] });
          let err = '';
          p.stderr.on('data', (c: Buffer) => (err += c.toString()));
          p.on('close', () => done(err));
          p.stdin.end(sql);
        }),
    ),
  ).then((all) => ({ errors: all.flatMap((e) => e.split('\n').filter((l) => /ERROR|FATAL|deadlock/i.test(l))), ms: Date.now() - began }));
}

const failures: string[] = [];
function check(ok: boolean, what: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
}

/** The same small mistakes in the same words, the way people write them, and what only one person sees. */
const SHARED = ['Touch up paint', 'Install wall plate', 'Adjust cabinet door', 'Caulk window sill', 'Paint air register', 'Install towel bar', 'Clean window', 'Patch drywall'];
const OTHER_WAY: Record<string, string> = { 'Install wall plate': 'Install wall plates', 'Paint air register': 'Paint air registers', 'Clean window': 'Clean windows' };

async function main(): Promise<void> {
  const job = randomUUID();
  const trade = randomUUID();
  const people = Array.from({ length: PEOPLE }, (_, i) => ({ id: randomUUID(), email: `person${i}@example.com` }));
  const companies = Array.from({ length: COMPANIES }, (_, i) => ({ id: randomUUID(), name: `Company ${i}`, token: Array.from({ length: 64 }, (_, k) => ((i * 7 + k) % 16).toString(16)).join('') }));
  const rooms = Array.from({ length: ROOMS }, () => randomUUID());
  psql(`
    insert into public.people (id, org, email, name, role, sees) values ${people.map((p, i) => `(${lit(p.id)}, '${ORG}', ${lit(p.email)}, 'Person ${i}', '${i === 0 ? 'admin' : 'team'}', 'all')`).join(',')};
    insert into public.jobs (id, org, name, address) values (${lit(job)}, '${ORG}', 'Crowded House', '1 Gulf Drive');
    insert into public.trades (id, org, name, sort_order) values (${lit(trade)}, '${ORG}', 'Everything', 1);
    insert into public.companies (id, org, name, default_trade_id) values ${companies.map((c) => `(${lit(c.id)}, '${ORG}', ${lit(c.name)}, ${lit(trade)})`).join(',')};
    insert into public.job_companies (org, job_id, company_id, trade_id) values ${companies.map((c) => `('${ORG}', ${lit(job)}, ${lit(c.id)}, ${lit(trade)})`).join(',')};
    insert into public.locations (id, org, job_id, name, label, floor, kind, sort_order) values ${rooms.map((r, i) => `(${lit(r)}, '${ORG}', ${lit(job)}, 'Room ${i}', 'Room ${i}', 'Level ${1 + (i % 3)}', 'room', ${i + 1})`).join(',')};
    insert into public.company_links (token, org, job_id, company_id) values ${companies.map((c) => `(${lit(c.token)}, '${ORG}', ${lit(job)}, ${lit(c.id)})`).join(',')};
  `);

  // ---------- everyone walks at once ----------
  const mine: string[][] = people.map(() => [] as string[]);
  const walkScripts = people.map((p, n) => {
    const lines: string[] = [];
    const as = (sql: string) => lines.push(`begin; set local role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify({ email: p.email }))}, true); ${sql} commit;`);
    for (let k = 0; k < EACH; k += 1) {
      const id = randomUUID();
      mine[n]!.push(id);
      const room = (n + k) % ROOMS;
      const seen = k % 2 === 0;
      const name = SHARED[(room + k) % SHARED.length]!;
      const title = seen ? (n % 3 === 0 ? (OTHER_WAY[name] ?? name) : name) : `Only person ${n} saw number ${k}`;
      // What everyone sees in a room is the same company's work.
      const company = companies[SHARED.indexOf(name) % COMPANIES]!;
      as(`insert into public.items (id, org, job_id, location_id, title, company_id, trade_id, kind, ready, source, created_by) values (${lit(id)}, '${ORG}', ${lit(job)}, ${lit(rooms[room]!)}, ${lit(title)}, ${lit(company.id)}, ${lit(trade)}, 'completion', true, 'walk', ${lit(p.id)});`);
      as(`insert into public.photos (id, org, job_id, item_id, storage_path, width, height, marks, sort_order, created_by) values (${lit(randomUUID())}, '${ORG}', ${lit(job)}, ${lit(id)}, ${lit(`${job}/${id}/a.jpg`)}, 3024, 4032, '[]', 1, ${lit(p.id)});`);
      if (k % 5 === 0) as(`update public.items set priority = true, hours = 2 where id = ${lit(id)};`);
      if (k % 7 === 0) as(`insert into public.comments (org, job_id, item_id, company_id, body, person_id) values ('${ORG}', ${lit(job)}, ${lit(id)}, ${lit(company.id)}, 'Look at this', ${lit(p.id)});`);
      // Everyone changing the same few items at the same time too.
      if (k % 4 === 3 && k > 3) as(`update public.items set waiting_on_items = array[${lit(mine[n]![k - 2]!)}]::uuid[], ready = false where id = ${lit(id)};`);
    }
    return lines.join('\n');
  });
  const walk = await crowd(walkScripts);
  const all = PEOPLE * EACH;
  check(walk.errors.length === 0, `${PEOPLE} people saved ${all} items and their photos at once, nothing turned down (${(walk.ms / 1000).toFixed(1)} seconds)${walk.errors[0] ? `: ${walk.errors[0]}` : ''}`);
  const [count, numbers, top, photos] = psql(`select count(*) || ',' || count(distinct number) || ',' || max(number) from public.items where job_id = ${lit(job)}; select count(*) from public.photos where job_id = ${lit(job)};`).split(/[,\n]/).map(Number);
  check(count === all && photos === all, `every item and every photo is there (${count} and ${photos})`);
  check(numbers === all && top === all, 'every item has its own number, 1 to the last with none skipped');

  // ---------- the companies answer while everyone keeps working ----------
  const own = new Map<string, string[]>(companies.map((c) => [c.id, []]));
  for (const row of psql(`select id || ',' || company_id from public.items where job_id = ${lit(job)}`).split('\n')) {
    const [id, company] = row.split(',');
    own.get(company!)!.push(id!);
  }
  const shuffled = (list: string[]) => [...list].sort((a, b) => a.slice(-6).localeCompare(b.slice(-6)));
  const answers = companies.flatMap((c) => {
    const ids = own.get(c.id)!;
    const t = lit(c.token);
    const list = (xs: string[]) => `array[${xs.map(lit).join(',')}]::uuid[]`;
    // Two people at each company, on two phones, both with the same list open, one from the other end.
    return [ids, shuffled(ids)].map((order, phone) =>
      ['set role service_role;', `select public.trade_set_dates(${t}, ${list(order)}, current_date + ${3 + phone}, current_date + ${6 + phone}, 'Phone ${phone}');`]
        .concat(order.slice(0, 60).flatMap((id) => [`select public.trade_set_hours(${t}, ${lit(id)}, 2, 'Phone ${phone}');`, `select public.trade_confirm(${t}, ${lit(id)}, true, 'Phone ${phone}');`, `select public.trade_comment(${t}, ${lit(id)}, 'On it', 'Phone ${phone}');`]))
        .concat([`select length(public.trade_page(${t})::text);`])
        .join('\n'),
    );
  });
  const editing = people.map((p, n) =>
    mine[n]!
      .map((id, k) => `begin; set local role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify({ email: p.email }))}, true); update public.items set ${k % 2 === 0 ? "description = ''" : `material = '{"state":"on_site","what":"Part ${k}"}'::jsonb`} where id = ${lit(id)}; commit;`)
      .join('\n'),
  );
  const both = await crowd([...answers, ...editing]);
  check(both.errors.length === 0, `${COMPANIES * 2} phones at the companies answered while ${PEOPLE} people kept editing, with nothing stuck or turned down (${(both.ms / 1000).toFixed(1)} seconds)${both.errors[0] ? `: ${both.errors[0]}` : ''}`);
  check(psql(`select count(*) from public.items where job_id = ${lit(job)} and (company_start is null or company_end <= company_start)`) === '0', 'every item has its company\'s days, both of them from the same answer');
  check(psql(`select count(*) from public.items where job_id = ${lit(job)} and confirmed_at is not null and hours is null`) === '0', 'nothing is confirmed without a time');
  check(psql(`select count(*) from public.items where job_id = ${lit(job)} and company_end - company_start <> 3`) === '0', "no item has one phone's first day with the other's last day");

  // ---------- the duplicates ----------
  const asItems = () =>
    (JSON.parse(psql(`select coalesce(json_agg(json_build_object('id', id, 'locationId', location_id, 'title', title, 'description', description, 'status', status, 'unfinished', unfinished, 'companyId', company_id, 'assignedTo', assigned_to, 'number', number, 'createdAt', created_at)), '[]') from public.items where job_id = ${lit(job)}`)) as Item[]);
  const before = asItems();
  const wanted = new Set(before.filter((i) => !i.title.startsWith('Only')).map((i) => `${i.locationId}|${i.title.replace(/s$/, '')}`)).size;
  const began = Date.now();
  const plan = mergeAllPlan(certainPairs(before));
  check(Date.now() - began < 2000, `finding every certain duplicate among ${before.length} items took ${Date.now() - began} milliseconds`);
  // Two people tap Merge at the same moment: whoever is second is told it is done, and nothing merges twice.
  const mergeScript = (email: string) => plan.map((m) => `begin; set local role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify({ email }))}, true); select public.merge_items(${lit(m.keep.id)}, ${lit(m.gone.id)}); commit;`).join('\n');
  const merged = await crowd([mergeScript(people[0]!.email), mergeScript(people[1]!.email)]);
  const real = merged.errors.filter((e) => !/removed already/.test(e));
  check(real.length === 0, `two people merged the same ${plan.length} duplicates at once, and nothing broke${real[0] ? `: ${real[0]}` : ''}`);
  const after = asItems().filter((i) => i.status === 'open');
  const shared = after.filter((i) => !i.title.startsWith('Only'));
  check(shared.length === wanted, `one of each is left: ${shared.length} of ${before.length - (after.length - shared.length)} written down`);
  check(after.length - shared.length === before.filter((i) => i.title.startsWith('Only')).length, 'nothing only one person saw was touched');
  check(certainPairs(after).length === 0, 'no certain duplicate is left');
  check(psql(`select count(*) from public.photos p join public.items i on i.id = p.item_id where p.job_id = ${lit(job)} and i.status = 'open'`) === String(all), 'every photo is on an item still on the list');

  // ---------- what should be turned down is ----------
  const bad = (sql: string) => {
    try {
      psql(sql);
      return false;
    } catch {
      return true;
    }
  };
  const t0 = lit(companies[0]!.token);
  const theirs = own.get(companies[1]!.id)![0]!;
  const ours = own.get(companies[0]!.id)![0]!;
  check(bad(`select public.trade_set_dates(${t0}, array[${lit(theirs)}]::uuid[], current_date + 1, current_date + 2, 'x')`), "a company cannot put days on another company's item");
  check(bad(`select public.trade_set_dates('nope', array[${lit(ours)}]::uuid[], current_date + 1, current_date + 2, 'x')`), 'a made up link does nothing');
  check(bad(`set role anon; select public.trade_set_dates(${t0}, array[${lit(ours)}]::uuid[], current_date + 1, current_date + 2, 'x')`), 'nobody calls it without going through the page');
  check(bad(`update public.items set damage = '[]'::jsonb where id = ${lit(ours)}`) && bad(`update public.items set material = '"x"'::jsonb where id = ${lit(ours)}`), 'damage and material that are not well formed are turned down');
  check(bad(`update public.jobs set supervision_month = -1 where id = ${lit(job)}`) && bad(`update public.jobs set specs = repeat('x', 20001) where id = ${lit(job)}`), 'a cost below zero and a book of specs are turned down');
  check(bad(`update public.photos set done = true, material = true where job_id = ${lit(job)}; insert into public.photos (org, job_id, item_id, width, height, sort_order, done, material) values ('${ORG}', ${lit(job)}, ${lit(ours)}, 1, 1, 1, true, true)`), 'a photo is of the finished work or of the material, not both');

  if (failures.length > 0) {
    console.error(`\n${failures.length} checks failed`);
    process.exit(1);
  }
  console.log('\nThe crowd test passed.');
}

void main();
