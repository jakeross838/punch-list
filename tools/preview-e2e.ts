// Walks the preview page in Chromium at iPhone size, inside a sandboxed frame under a strict
// content security policy (no eval, scripts inline only), the way the preview link serves it.
// Saves a screenshot of each step to local/preview-shots.
//
//   (cd apps/mobile && npx expo export --platform web) && node tools/build-preview.mjs && npx tsx tools/preview-e2e.ts

import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');

// The parts of the app the page was built with: EXPO_PUBLIC_FEATURES as the build had it. "all" walks
// the whole app; nothing walks the app as it goes out, with Type and Order, Visits and the
// Owner's Page switched off (packages/core/src/features.ts); the time an item takes is on in every build. A step about a part that is off checks
// that the part is not there instead.
const BUILT = (process.env.EXPO_PUBLIC_FEATURES ?? '').split(',').map((s) => s.trim().toLowerCase());
const on = (part: 'types' | 'checklist' | 'hours' | 'visits' | 'ownerPage') => part === 'hours' || BUILT.includes('all') || BUILT.includes(part.toLowerCase());

const root = process.cwd();
const page = readFileSync(join(root, 'local', 'preview', 'index.html'));
const shots = join(root, 'local', 'preview-shots');
mkdirSync(shots, { recursive: true });

const CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self'",
].join('; ');

// A stand-in job photo for the camera: a bathroom vanity wall, drawn, then saved as a JPEG.
const PHOTO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 390 520">
<rect width="390" height="520" fill="#DCD7CF"/><rect y="300" width="390" height="220" fill="#EFECE7"/>
<rect x="40" y="70" width="310" height="190" rx="6" fill="#C9D3D6" stroke="#B7BFC2" stroke-width="3"/>
<rect x="20" y="300" width="350" height="22" fill="#6B6560"/><rect x="40" y="322" width="310" height="198" fill="#F6F4F0"/>
<path d="M195 322v198M40 400h310" stroke="#D5CFC6" stroke-width="2"/><rect x="170" y="284" width="50" height="18" rx="3" fill="#9A958E"/></svg>`;

const server = createServer((req, res) => {
  if (req.url === '/favicon.ico') {
    res.writeHead(204);
    res.end();
  } else if (req.url === '/host.html') {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><iframe src="/artifact/preview/index.html" sandbox="allow-scripts allow-same-origin allow-forms" style="border:0;width:100vw;height:100vh"></iframe></body></html>');
  } else if (req.url === '/artifact/preview/index.html') {
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': CSP });
    res.end(page);
  } else {
    res.writeHead(404);
    res.end('not found');
  }
});

async function main(): Promise<void> {
  await new Promise<void>((r) => server.listen(4319, r));
  const browser = await chromium.launch();

  // Make the camera's photo first.
  const photoPath = join(root, 'local', 'test-photo.jpg');
  {
    const p = await browser.newPage({ viewport: { width: 900, height: 1200 } });
    await p.setContent(`<html><body style="margin:0">${PHOTO_SVG}</body></html>`);
    writeFileSync(photoPath, await p.screenshot({ type: 'jpeg', quality: 85 }));
    await p.close();
  }

  // A floor plan as an architect's PDF: room tags and a title block in its text.
  const plansPath = join(root, 'local', 'test-plans.pdf');
  {
    const p = await browser.newPage();
    const tag = (x: number, y: number, name: string, number: string) =>
      `<div style="position:absolute;left:${x}in;top:${y}in;text-align:center;font:bold 11pt Arial">${name}<br>${number}<br><span style="font:8pt Arial">12'-6" x 14'-0"</span></div>`;
    await p.setContent(
      `<html><body style="margin:0;position:relative;width:36in;height:24in">` +
        tag(4, 4, 'GARAGE', '101') +
        tag(12, 4, 'LIVING', '107') +
        tag(18, 4, 'KITCHEN', '109') +
        tag(22, 4, 'PANTRY', '110') +
        tag(18, 10, 'MUDROOM', '120') +
        `<div style="position:absolute;left:1in;top:21in;font:bold 20pt Arial">FIRST FLOOR PLAN</div>` +
        `<div style="position:absolute;left:28in;top:20in;font:10pt Arial">PREVIEW RESIDENCE<br>412 BAY ISLES ROAD, LONGBOAT KEY, FLORIDA 34228</div>` +
        `</body></html>`,
    );
    writeFileSync(plansPath, await p.pdf({ width: '36in', height: '24in', printBackground: true }));
    await p.close();
  }

  // Three sheets in one file, the way a set comes: a cover and two floor plans.
  const setPath = join(root, 'local', 'test-set.pdf');
  {
    const p = await browser.newPage();
    const sheet = (words: string) => `<div style="width:17in;height:11in;page-break-after:always;border:2px solid black;box-sizing:border-box;padding:1in;font:bold 40pt Arial">${words}</div>`;
    await p.setContent(`<html><body style="margin:0">${sheet('COVER SHEET')}${sheet('SECOND FLOOR PLAN')}${sheet('ROOF PLAN')}</body></html>`);
    writeFileSync(setPath, await p.pdf({ width: '17in', height: '11in', printBackground: true }));
    await p.close();
  }

  // A punch list someone else wrote, as a PDF of text.
  const listPath = join(root, 'local', 'test-list.pdf');
  {
    const p = await browser.newPage();
    await p.setContent(
      `<html><body style="font:12pt Arial;padding:40px"><h2>Owner Walkthrough Punch List</h2><h3>Kitchen 109</h3><p>1. Pantry door sticks at the top.</p><h3>Laundry 119</h3><p>2. Touch up paint by the dryer.</p><p>3. Dryer vent cover is missing. DONE</p></body></html>`,
    );
    writeFileSync(listPath, await p.pdf({ format: 'Letter', printBackground: true }));
    await p.close();
  }

  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  });
  // The preview link can ask Claude about a photo (on the viewer's own account); here a stand-in
  // answers, a little slowly like the real thing, so drafts filling themselves in can be walked
  // without spending anything.
  // Passed as text, so the browser gets it exactly as written.
  await context.addInitScript(`
    (() => {
      const sample = Object.assign(async () => ({ text: '' }), {
        limits: async () => ({ maxPromptBytes: 262144, images: { maxCount: 4, maxInputBytes: 20000000, mediaTypes: ['image/jpeg'] } }),
        json: async (input, options) => {
          await new Promise((done) => setTimeout(done, 2000));
          // Reading the plans: what it was asked is kept, and it answers like Claude reading a set of plans.
          if (typeof input === 'string' && /These are the plans for a house/.test(input)) {
            window.__plansAsked = { input, images: (options && options.images ? options.images.length : 0) };
            return {
              name: 'Preview Residence',
              address: '412 Bay Isles Road, Longboat Key, Florida 34228',
              levels: [
                { name: 'Level 1', rooms: [{ name: 'Garage', number: '101' }, { name: 'Living', number: '107' }, { name: 'Kitchen', number: '109' }, { name: 'Pantry', number: '110' }, { name: 'Mudroom', number: '120' }] },
                // Level 2's floor plan is the one page: it is kept in Plans (Level 1 has its plan already).
                { name: 'Level 2', sheet: 1, rooms: [{ name: 'Master Bedroom', number: '206' }, { name: 'Master Bathroom', number: '207' }, { name: 'Master Closet', number: null }] },
                { name: 'Level 3', rooms: [{ name: 'Bunk Room', number: '303' }] },
              ],
              outside: ['Pool', 'Driveway', 'Dock'],
              notes: 'The third floor sheet was hard to read: check its rooms.',
            };
          }
          // Every other question is kept too, with how many photos went and which model.
          window.__asked = window.__asked || [];
          window.__asked.push({ input, images: options && options.images ? options.images.length : 0, tier: options && options.modelTier });
          // Say It: three things said, one of them on the list already and one with no location.
          if (/said what is left to do/.test(input)) {
            return {
              items: [
                { title: 'Adjust cabinet door', description: 'left of the hood, it rubs.', location: 'Kitchen 109', assignedTo: 'SMS Carpentry', waitingOn: null },
                { title: 'Caulk window sill', description: 'By the sink.', location: 'Kitchen 109', assignedTo: 'Triple H Painting', waitingOn: null },
                { title: 'Install mirror', description: 'Over the vanity, once the owner picks one.', location: null, assignedTo: null, waitingOn: 'Owner' },
              ],
            };
          }
          // The same work as one on the list: the closest one, always.
          if (/Is it the same work as one already on the list/.test(input)) {
            // By their photos, only these show the same spot.
            if (/Go by the pictures/.test(input) && !/^The new item: .*(cabinet door|plaster|towel bar.*Kitchen 109)/im.test(input)) return { same: null };
            const m = input.match(/^- #(\\d+) /m);
            return { same: m ? Number(m[1]) : null };
          }
          // Find Duplicates: the pairs about a cabinet door are the same work; the others are not.
          if (/pairs of items on the running list/.test(input)) {
            return { same: [...input.matchAll(/^Pair (\\d+): (.*)$/gm)].filter((m) => /cabinet door/i.test(m[2])).map((m) => Number(m[1])) };
          }
          // Read a List: the two things on the owner's list that are not done.
          if (/This is a punch list for a house being built/.test(input)) {
            return {
              items: [
                { title: 'Adjust pantry door', description: 'It sticks at the top.', location: 'Kitchen 109', assignedTo: 'SMS Carpentry', waitingOn: null },
                { title: 'Touch up paint', description: 'By the dryer.', location: 'Laundry 119', assignedTo: 'Triple H Painting', waitingOn: null },
              ],
            };
          }
          // A company from an email signature.
          if (/Read a company's details/.test(input)) {
            return { name: 'Island Paint Company', trade: 'Painting', phone: '941-555-0140', email: 'office@islandpaint.example', people: [{ name: 'Rosa Diaz', phone: '941-555-0141', email: 'rosa@islandpaint.example' }] };
          }
          // What a new item waits on: the first open item in the location.
          if (/Does it have to wait for any of the other open items/.test(input)) {
            const m = input.match(/^- #(\\d+) /m);
            return { waits: m ? [Number(m[1])] : [] };
          }
          // The done check: the hinge still looks loose.
          if (/Check the work from two photos/.test(input)) return { done: 'no', left: 'the left hinge still looks loose' };
          // The owner's weekly update, from the week it was given.
          if (/Write this week's update from a home builder to the owner/.test(input)) {
            const to = (input.match(/It is from [^,.]+, to ([^.]+)\./) || [])[1];
            return { subject: 'This week at the house', body: 'Hi ' + (to || 'there') + ',\\n\\nGood week at the house. The bath is nearly done and the painters are back Tuesday.\\n\\nWe need your pick on the vanity tops when you get a chance.\\n\\nJake' };
          }
          // The companies' answers this week: the first company named needs an answer.
          if (/Sum it up for the superintendent, company by company/.test(input)) {
            const names = [...new Set([...input.matchAll(/^- ([^:]+): /gm)].map((m) => m[1]))];
            return { companies: names.map((name, k) => ({ name, summary: k === 0 ? 'Marked two items done from their page and asked about the hood trim.' : 'Confirmed its work.', needsAnswer: k === 0 })) };
          }
          // Ask Claude to find: ready work for the first company named, on Level 1.
          if (/said what they want to see\\. Turn it into the list's filters/.test(input)) {
            const company = ((input.match(/^Companies: ([^;\\n]+)/m) || [])[1] || '').trim();
            return { states: ['ready'], kinds: [], companies: /SMS/.test(input) ? ['SMS Carpentry'] : company ? [company] : [], people: [], levels: ['Level 1'], locations: [], waitingOn: [], photo: null, scheduled: null, estimated: null, groupBy: null, showCompleted: false };
          }
          // The end of day note, from what happened on the list today.
          if (/Write the end of day note for a home builder's daily log/.test(input)) {
            const done = (input.match(/^Finished today \\((\\d+)\\):/m) || [])[1] || '0';
            return { note: 'Work Completed\\n' + done + ' items were finished today, around the house.\\n\\nIssues Found\\nNew items were added in the kitchen.\\n\\nNotes\\nNone.' };
          }
          // Ask Claude how: from the app's own help.
          if (/asked how to do something in it/.test(input)) {
            return { answer: 'In Me, open People and tap Add Person with their name and email. They sign in with that email.', topics: ['people', 'not-a-topic'] };
          }
          // Standard wording: a switch cover is the switch plate.
          if (/list of standard titles/.test(input)) {
            const typed = (input.match(/They typed: "(.*)"/) || [])[1] || '';
            return { title: /switch/i.test(typed) ? 'Install switch plate' : null };
          }
          // Fill In From Photo: one more thing when they mention the tub caulk.
          const others = /tub caulk/i.test(input) ? [{ title: 'Caulk tub surround', description: 'Corner at the valve wall.', trade: 'Tile', company: 'Rangel Custom Tile' }] : [];
          // Asked where the problem is, it says so in the picture's own pixels, as told.
          const size = input.match(/The picture is (\\d+) pixels wide and (\\d+) pixels tall/);
          const mark = size ? { shape: 'circle', box: [size[1] * 0.3, size[2] * 0.3, size[1] * 0.5, size[2] * 0.42].map(Math.round) } : undefined;
          return { title: 'install towel bar', description: 'Left of the vanity, 24 inches.', trade: 'Carpentry', company: 'SMS Carpentry', mark, sure: /- sure:/.test(input), others };
        },
      });
      // The page's host saves files for it, after asking the viewer: here it keeps what it was given.
      const downloads = { save: async ({ filename, data }) => { window.__saved = { filename, data: String(data) }; return { status: 'saved' }; } };
      window.claude = { use: async (name) => (name === 'sample' ? sample : name === 'downloads' ? downloads : null) };
    })();
  `);
  const tab = await context.newPage();
  const steps: string[] = [];
  const problems: string[] = [];
  // Each says which step it came in, so it can be found: the step after the last one that passed.
  const during = () => `during the step after "${(steps.at(-1) ?? 'start').slice(0, 60)}"`;
  tab.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console, ${during()}: ${m.text()}`);
  });
  tab.on('pageerror', (e) => problems.push(`page error, ${during()}: ${e.message}`));
  tab.on('response', (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`);
  });

  const app = tab.frameLocator('iframe');
  const shot = async (name: string) => tab.screenshot({ path: join(shots, `${name}.png`) });
  // E2E_ONLY=new walks only the steps for what is new, on fresh sample data: a quick check.
  // E2E_ONLY=latest walks only the last round's steps (the builder's own walk, 21 December 2026).
  // E2E_ONLY=/words/ walks only the steps whose names match.
  const only = process.env.E2E_ONLY;
  const named = only?.startsWith('/') ? new RegExp(only.slice(1, -1)) : null;
  const LATEST = /^New: (material|damage|Our Checks|one day for everything|a company's record|every certain|two items with a photo each|Claude marks|Claude is off)/;
  const step = async (name: string, fn: () => Promise<void>) => {
    if (only === 'new' && !name.startsWith('New: ') && name !== 'jobs list opens') return;
    if (only === 'latest' && !LATEST.test(name) && name !== 'jobs list opens') return;
    if (named && !named.test(name) && name !== 'jobs list opens') return;
    await fn();
    steps.push(name);
  };

  // Lets a slide or a sheet finish before a screenshot.
  const settle = (ms = 650) => tab.waitForTimeout(ms);
  /** The element with this test name that can be seen: late in the walk, screens behind keep theirs. */
  const seen = (testId: string) => app.getByTestId(testId).filter({ visible: true }).last();
  const menu = async (testId: string) => {
    await seen('more').click();
    await app.getByTestId(testId).waitFor();
    await settle(350);
    await app.getByTestId(testId).click();
    await settle(300);
  };
  /** Undo on the toast that says this: the one before may still be sliding away. */
  const undo = async (message: string | RegExp) => {
    await app.getByRole('status').filter({ hasText: message }).getByRole('button', { name: 'Undo' }).click();
  };
  /** A finger drag on the markup photo, from and to fractions of it. */
  const drag = async (from: [number, number], to: [number, number]) => {
    const box = await app.getByTestId('markup-canvas').boundingBox();
    if (!box) throw new Error('No markup canvas');
    const x = (f: number) => box.x + box.width * f;
    const y = (f: number) => box.y + box.height * f;
    await tab.mouse.move(x(from[0]), y(from[1]));
    await tab.mouse.down();
    await tab.mouse.move(x(to[0]), y(to[1]), { steps: 10 });
    await tab.mouse.up();
    await settle(150);
  };
  const takePhoto = async () => {
    const chooser = tab.waitForEvent('filechooser');
    await app.getByTestId('shutter').click();
    await (await chooser).setFiles(photoPath);
    await app.getByTestId('markup-canvas').waitFor();
    await settle(500);
  };

  try {
    await tab.goto('http://localhost:4319/host.html');
    await step('the app opens on the jobs and nothing else: the search and the jobs, with no Mine chip while it would show the same jobs as All', async () => {
      await app.getByText('Sample Job', { exact: true }).first().waitFor({ timeout: 20_000 });
      await app.getByTestId('job-job-preview').waitFor();
      await settle();
      for (const id of ['today', 'updates', 'my-items', 'starred-recent', 'get-started', 'add-sample-job', 'show-mine']) {
        if ((await app.getByTestId(id).count()) !== 0) throw new Error(`${id} is on the opening screen`);
      }
      await shot('01-jobs');
    });
    await step('Me has what is yours on every job as its first rows: Today, Updates, My Items, and Starred and Recent', async () => {
      await app.getByTestId('account').last().click();
      await seen('your-rows').waitFor();
      for (const id of ['today', 'updates', 'my-items', 'starred-recent']) await seen(id).waitFor();
      // Above the company's setup, so they are the first thing under your name.
      const rows = await seen('your-rows').boundingBox();
      const company = await seen('people').boundingBox();
      if (!rows || !company || rows.y >= company.y) throw new Error('Today, Updates and My Items are not the first rows in Me');
      await settle(500);
      await shot('01b-me');
      await app.getByTestId('tab-jobs').last().click();
      await seen('job-job-preview').waitFor();
      await settle(300);
    });
    await step('the job opens to its levels and locations', async () => {
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      await shot('02-job-rooms');
    });
    await step('a location shows its items, calm', async () => {
      await app.getByTestId('group-room-1').click();
      await app.getByTestId('item-item-16').waitFor();
      await settle();
      await shot('03-room');
    });
    await step('the circle checks an item off, and it goes under Completed, crossed off', async () => {
      await app.getByTestId('check-item-3').click();
      await settle(200);
      await shot('04-checking');
      // A way back from a tap that was a mistake.
      await app.getByText('Completed Touch up paint').waitFor();
      // It goes under Completed at the end, closed, which opens and closes with a tap.
      await app.getByTestId('completed-toggle').waitFor({ timeout: 5_000 });
      await app.getByTestId('item-item-3').waitFor({ state: 'detached' });
      await app.getByTestId('completed-toggle').click();
      await app.getByTestId('item-item-3').waitFor();
      // Checked off and crossed off, with when and by whom.
      await app.getByTestId('done-item-3').getByText(/^[A-Z][a-z]+ \d+ · Jake Ross$/).waitFor();
      const crossed = await app.getByTestId('item-item-3').getByText('Touch up paint', { exact: true }).evaluate((el) => getComputedStyle(el).textDecorationLine);
      if (!crossed.includes('line-through')) throw new Error(`The completed item is not crossed off: ${crossed}`);
      await settle(300);
      await shot('05-completed');
      await app.getByTestId('completed-toggle').click();
      await app.getByTestId('item-item-3').waitFor({ state: 'detached' });
    });
    await step('swipe a row for Remove, then Undo', async () => {
      await app.getByTestId('item-item-2').evaluate((el) => {
        const row = el.closest('.pl-swipe');
        if (row) row.scrollTo({ left: 400, behavior: 'smooth' });
      });
      await settle(400);
      await shot('06-swipe-actions');
      await app.getByTestId('remove-item-2').click();
      await app.getByText('Removed Install pendant lights').waitFor();
      await settle(300);
      await app.getByRole('button', { name: 'Undo' }).click();
      await app.getByTestId('item-item-2').waitFor();
    });
    await step('walk to the next location and back', async () => {
      await app.getByTestId('next-location').click();
      await app.getByText('Guest Bedroom 114').first().waitFor();
      await settle();
      await shot('07-next-room');
      await app.getByTestId('previous-location').click();
      await app.getByTestId('item-item-16').waitFor();
      await settle();
    });
    await step('an item edits in place: Ready is a checkbox, Not Ready asks what it is waiting on', async () => {
      await app.getByTestId('item-item-1').click();
      await app.getByTestId('mark-complete').waitFor();
      // It waits on the range backsplash: the task, and the company doing it.
      await app.getByText('Waiting on Install range backsplash (Volcano Stone)', { exact: true }).last().waitFor();
      await settle();
      await shot('08-item');
      await app.getByTestId('ready-check').click();
      await app.getByText('It can be done now.').waitFor();
      await app.getByTestId('ready-check').click();
      await app.getByTestId('not-ready-box').waitFor();
      await settle(700);
      if ((await app.getByTestId('not-ready-done').last().getAttribute('aria-disabled')) !== 'true') throw new Error('Done should wait for a choice');
      // One question, and the plain answers first.
      await app.getByTestId('not-ready-question').getByText('What is it waiting on?', { exact: true }).waitFor();
      if ((await app.getByText('What has to be done first? Usually one task.').count()) !== 0) throw new Error('Not Ready still asks the old question');
      // Anything else is typed: it is added, ticked, and offered from then on.
      await app.getByTestId('waiting-search').last().fill('tile delivery');
      await app.getByTestId('waiting-add-typed').getByText('Add “Tile delivery”').waitFor();
      await app.getByTestId('waiting-add-typed').click();
      if ((await app.getByTestId('waiting-Tile delivery').getAttribute('aria-checked')) !== 'true') throw new Error('The typed answer was not picked');
      if ((await app.getByTestId('not-ready-done').last().getAttribute('aria-disabled')) === 'true') throw new Error('A typed answer should be enough for Done');
      await app.getByTestId('waiting-Tile delivery').click();
      // The search finds an item anywhere on the job, by its title or its company.
      await app.getByTestId('waiting-search').last().fill('volcano');
      await app.getByTestId('waiting-task-item-25').waitFor();
      if ((await app.getByTestId('not-ready-box').getByText('Install pendant lights').count()) !== 0) throw new Error('The search did not narrow the items');
      await app.getByTestId('waiting-search').last().fill('');
      await app.getByTestId('not-ready-box').getByText('Install pendant lights').waitFor();
      // The other items in this location; the owner is for what is not an item on the list.
      await app.getByTestId('waiting-task-item-25').click();
      await app.getByTestId('waiting-Owner').click();
      // When it should be ready, if known: the company sees it on its list and its page.
      await app.getByTestId('not-ready-by').last().fill('2026-11-20');
      await app.getByText('November 20, 2026').last().waitFor();
      await settle(300);
      await shot('09-not-ready-box');
      await app.getByTestId('not-ready-done').last().click();
      await app.getByTestId('not-ready-box').waitFor({ state: 'detached' });
      await app.getByText('Waiting on Install range backsplash (Volcano Stone) and Owner', { exact: true }).last().waitFor();
      // The type, the order and how long it takes wait under Details.
      await app.getByTestId('item-details').click();
      if (on('hours')) {
        await app.getByTestId('hours-2').last().click();
        await app.getByTestId('item-details').last().getByText(/2 hours/).waitFor();
      } else {
        // Switched off: Details has Priority and the company's own fields, and asks for no time.
        await app.getByTestId('field-priority').last().waitFor();
        if ((await app.getByTestId('hours').count()) !== 0) throw new Error('The form still asks how long it takes');
        if ((await app.getByText('How Long It Takes').count()) !== 0) throw new Error('The form still says How Long It Takes');
      }
      await app.getByTestId('field-description').fill('Range wall, both sides of the hood, after the stone is set.');
      await app.getByTestId('field-description').blur();
      await settle(300);
      await shot('09b-item-edited');
      if (on('types')) {
        // The type: Additional brings up its order, a purchase order, variance purchase order or change order; back to Incomplete.
        await app.getByRole('tab', { name: 'Additional' }).click();
        await app.getByTestId('field-po').waitFor();
        await app.getByText('Extra work, to be quoted. It goes ahead once it has its purchase order, variance purchase order or change order.').waitFor();
        await app.getByTestId('order-co').click();
        await app.getByTestId('order-vpo').waitFor();
        await settle(300);
        await shot('09d-additional');
        await app.getByRole('tab', { name: 'Incomplete' }).click();
        await app.getByTestId('field-po').waitFor({ state: 'detached' });
      } else {
        // Switched off: no type to pick. The order is there on its own, never needed.
        await app.getByText('Purchase or Change Order').last().waitFor();
        await app.getByTestId('order-co').last().click();
        await app.getByTestId('field-po').last().fill('14');
        await app.getByTestId('field-po').last().blur();
        await settle(200);
        if ((await app.getByTestId('kind').count()) !== 0) throw new Error('The form still asks for the type');
        if ((await app.getByRole('tab', { name: 'Additional' }).count()) !== 0) throw new Error('The form still offers Additional');
      }
      // Leave and come back: the changes were saved as they were made, and the row says them.
      await app.getByTestId('back').last().click();
      await app.getByTestId('item-item-16').waitFor();
      if ((await app.getByTestId('time-item-1').count()) !== 0) throw new Error('The row still shows a time');
      // In a location the items go by company; the usual type, Incomplete, is not said on the row.
      if ((await app.getByTestId('item-item-1').getByText(/Additional/).count()) > 0) throw new Error('The row still says Additional');
      await settle();
      await shot('09e-row');
      await app.getByTestId('item-item-1').click();
      await app.getByText('Waiting on Install range backsplash (Volcano Stone) and Owner', { exact: true }).last().waitFor();
      if ((await app.getByTestId('field-description').inputValue()) !== 'Range wall, both sides of the hood, after the stone is set.') {
        throw new Error('The description did not save');
      }
      await app.getByTestId('mark-complete').click();
      await app.getByTestId('reopen').waitFor();
      // Who and when, and how long it was open, with nobody asked.
      await app.getByText(/By Jake Ross on [A-Z][a-z]+ \d+, (\d+ days?|the same day) (after )?it was added/).waitFor();
      await settle(300);
      await shot('09c-item-complete');
      await app.getByTestId('back').last().click();
      await app.getByTestId('item-item-16').waitFor();
      await settle();
    });
    await step('the shutter never asks for anything first: with no location picked, the photo saves to finish later', async () => {
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      // From Jobs, Capture opens on the last job with no location; on a job it carries on the walk.
      await app.getByTestId('back').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle();
      await app.locator('[data-testid="camera"]:visible').last().click();
      await app.getByTestId('shutter').waitFor();
      await app.getByText('Choose Location').waitFor();
      const chooser = tab.waitForEvent('filechooser');
      await app.getByTestId('shutter').click();
      await (await chooser).setFiles(photoPath);
      await app.getByText('Saved, with no location yet').waitFor();
      // No finish date: the schedule is not part of the app for now.
      if ((await app.getByText(/^Done by /).count()) !== 0) throw new Error('The camera still says a finish date');
      await settle(400);
      await shot('09f-no-location');
      await app.getByTestId('camera-close').click();
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await app.getByTestId('group-room-1').click();
      await app.getByTestId('item-item-16').waitFor();
      await settle();
    });
    await step('the camera opens on the location', async () => {
      await app.locator('[data-testid="camera"]:visible').last().click();
      await app.getByTestId('shutter').waitFor();
      await app.getByText('Kitchen 109').last().waitFor();
      await app.getByText('Each photo saves as an item. Claude marks it and fills it in.').waitFor();
      await settle(700);
      await shot('10-camera');
    });
    await step('each photo saves as an item in the location straight away', async () => {
      const chooser = tab.waitForEvent('filechooser');
      await app.getByTestId('shutter').click();
      await (await chooser).setFiles(photoPath);
      await app.getByText('Saved in Kitchen 109').waitFor();
      await app.getByText('1 saved on this walk. Tap the photo to finish it now.').waitFor();
      await app.getByTestId('camera-last').waitFor();
      await settle(400);
      await shot('11-camera-saved');
    });
    await step('tap the last photo to finish it now: Claude filled it in; mark it up with a circle, a measurement, numbered spots, a quick note and a note that points, then change the marks', async () => {
      await app.getByTestId('camera-last').click();
      await app.getByTestId('done-camera').waitFor();
      // The stand-in for Claude answers after a moment.
      await app.getByText('Check it over, then tap Done to put it on the lists.').waitFor({ timeout: 20000 });
      if ((await app.getByTestId('field-title').inputValue()) !== 'Install towel bar') throw new Error('The photo did not fill in its title');
      await app.getByTestId('pick-assigned').last().getByText('SMS Carpentry').waitFor();
      await settle(400);
      await shot('11b-finish-now');
      await app.getByTestId('mark-up').click();
      await app.getByTestId('markup-canvas').waitFor();
      await settle(500);
      await shot('11c-markup');
      await app.getByTestId('tool-circle').click();
      await drag([0.2, 0.12], [0.8, 0.45]);
      // Text is a tool of its own, and a tap anywhere with any tool starts typing there.
      await app.getByTestId('tool-text').getByText('Text', { exact: true }).waitFor();
      await drag([0.1, 0.92], [0.1, 0.92]);
      await app.getByTestId('markup-note').waitFor();
      await app.getByTestId('markup-note-cancel').click();
      await app.getByTestId('markup-note').waitFor({ state: 'detached' });
      await app.getByTestId('tool-pen').click();
      await drag([0.1, 0.7], [0.35, 0.8]);
      await app.getByTestId('markup-undo').click();
      // Redo puts the line back, and Undo takes it off again.
      await app.getByTestId('markup-redo').click();
      await app.getByTestId('markup-undo').click();
      // Every tool is in the row: a rectangle stays picked once drawn, to be dragged by its corner or
      // its line, and the next drag anywhere else draws again.
      await app.getByTestId('tool-box').click();
      await drag([0.1, 0.62], [0.4, 0.74]);
      await app.getByTestId('markup-picked').waitFor();
      await drag([0.4, 0.74], [0.5, 0.8]);
      await app.getByTestId('markup-picked').waitFor();
      await shot('11d-rectangle');
      await app.getByTestId('markup-delete').click();
      await app.getByTestId('tool-line').click();
      await app.getByTestId('color-blue').click();
      await drag([0.6, 0.65], [0.9, 0.65]);
      await app.getByTestId('markup-picked').waitFor();
      await app.getByTestId('tool-highlight').click();
      await app.getByText('Drag over the area to highlight it.').waitFor();
      if ((await app.getByTestId('color-yellow').getAttribute('aria-checked')) !== 'true') throw new Error('Highlight does not start yellow');
      await drag([0.6, 0.72], [0.9, 0.72]);
      if ((await app.getByTestId('markup-picked').count()) !== 0) throw new Error('A highlight stayed picked');
      await settle(200);
      await shot('11e-line-and-highlight');
      await app.getByTestId('markup-undo').click();
      await app.getByTestId('markup-undo').click();
      await app.getByTestId('tool-circle').click();
      await app.getByTestId('color-red').click();
      // A measurement: the size is written out on the photo as it is typed.
      await app.getByTestId('tool-measure').click();
      await app.getByText('Drag from one end to the other, then type the size.').waitFor();
      await drag([0.12, 0.58], [0.88, 0.58]);
      await app.getByTestId('markup-size').fill('24');
      await app.getByText('24 inches').first().waitFor();
      await app.getByTestId('unit-feet').click();
      await app.getByText('24 feet').first().waitFor();
      await app.getByTestId('markup-size').fill(`2'6"`);
      await app.getByText('2 feet 6 inches').first().waitFor();
      await app.getByTestId('markup-size').fill('30');
      await app.getByTestId('unit-inches').click();
      await app.getByText('30 inches').first().waitFor();
      await settle(300);
      await shot('12-measure');
      await app.getByTestId('markup-size-add').click();
      // Numbered spots: one tap each.
      await app.getByTestId('tool-number').click();
      await app.getByText('Tap each spot to number it.').waitFor();
      for (const x of [0.28, 0.5, 0.72]) await drag([x, 0.8], [x, 0.8]);
      await app.getByTestId('markup').getByText('3', { exact: true }).first().waitFor();
      // A note from the standard words.
      await app.getByTestId('tool-text').click();
      await drag([0.62, 0.3], [0.62, 0.3]);
      await app.getByTestId('quick-touch-up').waitFor();
      await settle(300);
      await shot('12b-quick-notes');
      await app.getByTestId('quick-gap').click();
      await app.getByTestId('markup').getByText('Gap', { exact: true }).first().waitFor();
      // A note that points: a drag from where the words go to the spot.
      await drag([0.2, 0.95], [0.42, 0.68]);
      await app.getByTestId('markup-note').fill('chip in the paint');
      await app.getByTestId('markup-note-add').click();
      await app.getByTestId('markup').getByText('Chip in the paint', { exact: true }).first().waitFor();
      // Tap the circle's line to pick it: another color, then dragged by its line.
      await drag([0.5, 0.12], [0.5, 0.12]);
      await app.getByTestId('markup-picked').waitFor();
      await app.getByText('Drag it, or drag a corner.').waitFor();
      await app.getByTestId('color-yellow').click();
      await drag([0.5, 0.12], [0.5, 0.18]);
      await settle(300);
      await shot('12c-picked');
      // Delete takes it off, and Undo puts it back.
      await app.getByTestId('markup-delete').click();
      await app.getByTestId('markup-picked').waitFor({ state: 'detached' });
      await app.getByTestId('markup-undo').click();
      // A tap picks the note, and a second tap opens its words.
      await drag([0.62, 0.3], [0.62, 0.3]);
      await app.getByText('Drag to move it.').waitFor();
      await drag([0.62, 0.3], [0.62, 0.3]);
      await app.getByTestId('markup-note').fill('Gap at the corner');
      await app.getByTestId('markup-note-add').getByText('Save').waitFor();
      await app.getByTestId('markup-note-add').click();
      await app.getByTestId('markup').getByText('Gap at the corner', { exact: true }).first().waitFor();
      await settle(300);
      await shot('12d-marked-up');
      await app.getByTestId('markup-next').click();
      await app.getByTestId('markup-canvas').waitFor({ state: 'detached' });
      await settle(400);
      // Done puts it on the lists and goes back to the camera.
      await app.getByTestId('done-camera').click();
      await app.getByTestId('shutter').waitFor();
      await settle(500);
    });
    await step('Type an Item: the form fills in from the title, the rest under Details', async () => {
      await app.getByTestId('no-photo').click();
      await app.getByTestId('field-title').waitFor();
      await settle(800);
      // The two fields say what they are, and with nothing typed the form offers what is common
      // in this kind of room, each with who it would go to.
      await app.getByText('Title', { exact: true }).last().waitFor();
      await app.getByText('Description', { exact: true }).last().waitFor();
      await app.getByTestId('title-suggestions-heading').getByText('Common in Kitchens', { exact: true }).waitFor();
      await app.getByTestId('title-suggestions').getByText('Install faucet', { exact: true }).waitFor();
      await shot('13-new-item');
      await app.getByTestId('field-title').fill('adj');
      await app.getByTestId('title-suggestions').waitFor();
      if ((await app.getByTestId('title-suggestions-heading').count()) !== 0) throw new Error('The common titles stayed up while typing');
      await settle(300);
      await shot('14-title-suggestions');
      await app.getByTestId('suggestion-0').click();
      await app.getByText('Assigned To filled in from the title.').waitFor();
      await app.getByText('SMS Carpentry').last().waitFor();
      if ((await app.getByTestId('pick-trade').count()) !== 0) throw new Error('The form still asks for the trade');
      if (on('types')) await app.getByTestId('item-details').getByText('Incomplete', { exact: true }).waitFor();
      else if ((await app.getByTestId('item-details').getByText('Incomplete', { exact: true }).count()) !== 0) throw new Error('Details still says the type');
      await app.getByTestId('item-details').click();
      if ((await app.getByTestId(/^estimate-/).count()) !== 0) throw new Error('The title filled in a time');
      await settle(300);
      await shot('15-filled-in');
    });
    await step('Save and Next goes back to the camera', async () => {
      await app.getByTestId('save-next').click();
      await app.getByText('Saved Adjust cabinet door').waitFor();
      await app.getByTestId('shutter').waitFor();
      await settle(700);
      await shot('16-saved-next');
    });
    await step('a new item that is not ready waits on a task added right there, and on the owner', async () => {
      await app.getByTestId('no-photo').click();
      await app.getByTestId('field-title').waitFor();
      await settle(800);
      await app.getByTestId('field-title').fill('Set mirror');
      await app.getByTestId('field-description').click();
      await app.getByTestId('pick-assigned').click();
      // Recent goes first in Assigned To: the company in its own group is the last one.
      await app.getByRole('button', { name: 'Triple H Painting' }).last().click();
      await settle(400);
      await app.getByTestId('ready-check').click();
      await app.getByTestId('not-ready-box').waitFor();
      await settle(700);
      await shot('17-not-ready-box');
      // The wallpaper is not on the list yet: Add a Task puts it there and picks it.
      await app.getByTestId('waiting-add-task').click();
      await app.getByTestId('waiting-task-title').fill('Hang wallpaper');
      await app.getByTestId('waiting-task-assigned').click();
      await settle(600);
      await app.getByRole('button', { name: 'Triple H Painting' }).last().click();
      await settle(600);
      await app.getByTestId('waiting-task-save').click();
      await app.getByTestId('waiting-add-task').waitFor();
      await app.getByTestId('waiting-Owner').click();
      await settle(300);
      await shot('18-waiting-on');
      await app.getByTestId('not-ready-done').last().click();
      await app.getByTestId('not-ready-box').waitFor({ state: 'detached' });
      await app.getByText('Waiting on Hang wallpaper (Triple H Painting) and Owner').last().waitFor();
      await settle(300);
      await app.getByTestId('save').click();
      await app.getByTestId('item-item-16').waitFor();
      await app.getByText('Set mirror').first().waitFor();
      await app.getByText('Adjust cabinet door').nth(1).waitFor();
      await app.getByText('Install towel bar').first().waitFor();
      await settle(700);
      await shot('19-room-after-walk');
    });
    await step('the item from the walk keeps its photo and marks', async () => {
      await app.getByText('Install towel bar').first().click();
      await app.getByTestId('item-photo').waitFor();
      await settle();
      await shot('20-new-item-detail');
      await app.getByTestId('item-photo').click();
      await app.getByTestId('viewer-done').waitFor();
      await settle(500);
      await shot('20b-whole-photo');
      await app.getByTestId('viewer-done').click();
      await app.getByTestId('viewer-done').waitFor({ state: 'detached' });
      await app.getByTestId('back').last().click();
      await settle();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('a walk saves each photo to check over later, and Claude fills each in', async () => {
      await app.getByTestId('group-room-4').click();
      await settle();
      await app.locator('[data-testid="camera"]:visible').last().click();
      await app.getByTestId('shutter').waitFor();
      await settle(400);
      for (let i = 0; i < 2; i += 1) {
        const chooser = tab.waitForEvent('filechooser');
        await app.getByTestId('shutter').click();
        await (await chooser).setFiles(photoPath);
        await app.getByText(`${i + 1} saved on this walk. Tap the photo to finish it now.`).waitFor();
        await settle(500);
      }
      await shot('21-quick-snap');
      // Common Tasks: the usual work for a bathroom, a tap each, with what is on the list here already marked.
      await app.getByTestId('camera-common').click();
      await app.getByTestId('common-tasks').waitFor();
      if ((await app.getByTestId('common-kind-bathroom').getAttribute('aria-checked')) === 'false') throw new Error('The bathroom was not seen as a bathroom');
      await app.getByTestId('common-task-Trim out toilet').click();
      await app.getByTestId('common-task-Install shower trim').click();
      await settle(500);
      await shot('21b-common-tasks');
      await app.getByTestId('common-add').click();
      await app.getByText('Added 2 items to Bathroom 116').waitFor();
      // Done here: the location is walked, and the camera goes on to the next one.
      await app.getByTestId('camera-next').click();
      await app.getByText(/^Bathroom 116 walked\. Now in [A-Z]/).waitFor();
      await app.getByTestId('camera-walked').getByText(/^1 of \d+ walked\.$/).waitFor();
      await settle(400);
      await shot('21c-next-location');
      await app.getByTestId('camera-close').click();
      await settle(700);
      await app.getByTestId('back').last().click();
      await app.getByTestId('open-unfinished').waitFor();
      await settle();
      await shot('22-job-unfinished');
    });
    await step('check them sitting down: one is on the list already, so its photo goes there; Mark Up, then Next puts one on the lists', async () => {
      await app.getByTestId('open-unfinished').click();
      await app.getByText('Claude is filling them in.').waitFor();
      await app.getByText('Filling in from the photo', { exact: true }).first().waitFor();
      await settle(300);
      await shot('23-drafts-filling');
      await app.getByText('Claude is filling them in.').waitFor({ state: 'detached', timeout: 20000 });
      if ((await app.getByTestId(/^item-item-|^item-[0-9a-f-]{36}$/).count()) < 4) throw new Error('Drafts does not list the four drafts');
      if ((await app.getByText('No title yet').count()) !== 0) throw new Error('A draft did not fill in');
      await settle();
      await shot('23b-drafts-filled');
      // The one snapped in the kitchen earlier is the towel bar already on the list there.
      await app.getByText('Install towel bar').first().click();
      await app.getByTestId('duplicate-note').getByText(/^Claude says this is the same as item \d+, Install towel bar\./).waitFor();
      await settle(400);
      await shot('24-draft-twin');
      await app.getByTestId('twin-add').click();
      await app.getByText('Added the photo to Install towel bar').waitFor();
      // On to the next draft: the photo saved with no location, which is picked now.
      await app.getByText('Add a location to put it on the lists.').waitFor();
      await settle(700);
      await shot('24a-draft-no-location');
      await app.getByTestId('pick-room').last().click();
      await settle(500);
      await app.getByRole('button', { name: 'Laundry 119', exact: true }).last().click();
      // With its location it has everything, so it is on the lists now, and Next steps on.
      await app.getByTestId('item-status').waitFor({ state: 'detached' });
      await settle(700);
      if ((await app.getByTestId('field-title').last().inputValue()) !== 'Install towel bar') throw new Error('The draft did not fill in its title');
      await app.getByTestId('pick-assigned').last().getByText('SMS Carpentry').waitFor();
      if ((await app.getByTestId('fill-in').count()) !== 0) throw new Error('Fill In shows with nothing left to fill');
      await settle(400);
      await shot('24b-draft-filled-in');
      await app.getByTestId('mark-up').click();
      await app.getByTestId('markup-canvas').waitFor();
      await settle(500);
      await app.getByTestId('tool-circle').click();
      await drag([0.3, 0.3], [0.6, 0.55]);
      await app.getByTestId('markup-next').click();
      await app.getByTestId('markup-canvas').waitFor({ state: 'detached' });
      await settle(400);
      await shot('26-marked-after');
      await app.getByTestId('next-unfinished').click();
      await settle();
      await app.getByText('Draft', { exact: true }).last().waitFor();
      await settle();
      await app.getByTestId('back').last().click();
      await app.getByRole('heading', { name: 'Drafts', exact: true }).last().waitFor();
      await app.getByTestId('back').last().click();
      // Gone once it has slid away, so only the job's own rows count below.
      await app.getByTestId(/^item-/).first().waitFor({ state: 'detached' });
      await app.getByTestId('group-room-1').waitFor();
      // The one checked over is on the lists now, with the one from the walk; the last draft is not.
      await app.getByTestId('search').last().fill('towel');
      await app.getByText('Install towel bar').first().waitFor();
      if ((await app.getByText('Install towel bar').count()) !== 2) throw new Error('Next did not put the draft on the lists');
      await app.getByTestId('search-clear').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('start with the words: New Item in a location, and Save and Next types the next one', async () => {
      await app.getByTestId('group-room-5').click();
      await app.getByTestId('new-item-row').waitFor();
      await settle();
      await shot('27a-location-new-item');
      await app.getByTestId('new-item-row').click();
      await app.getByTestId('field-title').waitFor();
      await settle(700);
      await app.getByTestId('field-title').fill('patch dry');
      await app.getByTestId('title-suggestions').waitFor();
      await app.getByTestId('suggestion-0').click();
      await app.getByText('Triple H Painting').last().waitFor();
      await app.getByTestId('save-next').click();
      await app.getByTestId('saved-note').getByText('Saved Patch drywall in Laundry 119').waitFor();
      if ((await app.getByTestId('field-title').inputValue()) !== '') throw new Error('Save and Next did not start a new item');
      await settle(400);
      await shot('27b-typed-save-next');
      await app.getByTestId('field-title').fill('touch up p');
      await app.getByTestId('title-suggestions').waitFor();
      await app.getByTestId('suggestion-0').click();
      await app.getByText('Triple H Painting').last().waitFor();
      await app.getByTestId('save').click();
      await app.getByText('Saved Touch up paint in Laundry 119').waitFor();
      await app.getByTestId(/^item-/).filter({ hasText: 'Patch drywall' }).waitFor();
      await settle(500);
      await shot('27c-typed-items');
    });
    await step('add the photo later: the empty photo slot takes it straight onto the item', async () => {
      const row = app.getByTestId(/^item-/).filter({ hasText: 'Patch drywall' });
      await row.getByTestId(/^add-photo-/).click();
      await takePhoto();
      await app.getByTestId('tool-circle').click();
      await drag([0.3, 0.3], [0.65, 0.55]);
      await app.getByTestId('markup-next').getByText('Add', { exact: true }).waitFor();
      await app.getByTestId('markup-next').click();
      await app.getByTestId('markup-canvas').waitFor({ state: 'detached' });
      await row.getByTestId(/^add-photo-/).waitFor({ state: 'detached' });
      await settle(500);
      await shot('27d-photo-added-later');
    });
    await step('photo first for an item typed earlier: the photo goes on that item, from the last photo', async () => {
      await app.locator('[data-testid="camera"]:visible').last().click();
      const chooser = tab.waitForEvent('filechooser');
      await app.getByTestId('shutter').click();
      await (await chooser).setFiles(photoPath);
      await app.getByText('Saved in Laundry 119').waitFor();
      await app.getByTestId('camera-last').click();
      await app.getByTestId('add-to-item').waitFor();
      await settle(700);
      await shot('27e-add-to-item');
      await app.getByTestId('add-to-item').click();
      // In the picker: the draft behind it offers the same title as a common one.
      await app.getByTestId('picker').getByRole('button', { name: 'Touch up paint', exact: true }).click();
      await app.getByText('Added the photo to Touch up paint').waitFor();
      await app.getByTestId('shutter').waitFor();
      if ((await app.getByTestId('camera-last').count()) !== 0) throw new Error('The camera still offers the draft that went on another item');
      await settle(300);
      await shot('27f-added-to-item');
      await app.getByTestId('camera-close').click();
      await settle(700);
      await app.getByTestId(/^item-/).filter({ hasText: 'Touch up paint' }).getByTestId(/^add-photo-/).waitFor({ state: 'detached' });
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      // The plus on the job types one in too, in the last location used.
      await app.getByTestId('new-item').click();
      await app.getByTestId('field-title').waitFor();
      await app.getByText('Laundry 119').last().waitFor();
      await settle(600);
      await app.getByTestId('cancel').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('Activity shows who added or changed what, and each item its History', async () => {
      await menu('activity');
      await app.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
      // The newest first: the sample job has a Patch drywall of its own from days ago.
      await app.getByText('Jake Ross added Patch drywall', { exact: true }).first().waitFor();
      await settle(500);
      await shot('28a-activity');
      await app.getByText('Jake Ross added Patch drywall', { exact: true }).first().click();
      await app.getByTestId('item-history-row').getByText(/^Jake Ross added it, /).waitFor();
      await app.getByTestId('item-history-row').click();
      await app.getByTestId('item-history').getByText('Jake Ross added it', { exact: true }).waitFor();
      await app.getByTestId('item-history').scrollIntoViewIfNeeded();
      await settle(400);
      await shot('28b-item-history');
      await app.getByTestId('back').last().click();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      // The towel bar from the walk has both photos: its own, and the one from the draft Sam snapped of it.
      await app.getByTestId('group-room-1').click();
      await app.getByText('Install towel bar').first().click();
      await app.getByTestId('item-history-row').click();
      const history = app.getByTestId('item-history');
      await history.getByText('Jake Ross added it', { exact: true }).waitFor();
      await history.getByText(/With 2 photos|added a photo to it/).first().waitFor();
      await history.scrollIntoViewIfNeeded();
      await settle(400);
      await shot('28c-draft-history');
      await app.getByTestId('back').last().click();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('finishing a task makes what waited on it ready, with Undo for both', async () => {
      await app.getByTestId('group-room-7').click();
      const waits = /^On Install pocket door hardware \(SMS Carpentry\)/;
      await app.getByText(waits).waitFor();
      await app.getByTestId('check-item-26').click();
      await app.getByText('Completed Install pocket door hardware. Paint pocket doors is ready now.').waitFor();
      if ((await app.getByText(waits).count()) !== 0) throw new Error('Paint pocket doors still waits');
      await settle(300);
      await shot('27-release');
      await app.getByRole('button', { name: 'Undo' }).click();
      await app.getByText(waits).waitFor();
      await app.getByTestId('item-item-26').waitFor();
      await settle(500);
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('View and Filter: by Assigned To, saved as the default', async () => {
      await app.getByTestId('filter').click();
      await app.getByTestId('view-done').waitFor();
      await settle(600);
      await shot('29-view');
      if ((await app.getByRole('tab', { name: 'Trade' }).count()) !== 0) throw new Error('The lists still group by trade');
      if (on('types')) {
        await app.getByTestId('filter-state-needs_price').waitFor();
        await app.getByTestId('filter-kind-deficiency').waitFor();
      } else {
        // Switched off: nothing to filter by type, and nothing set apart to be quoted.
        if ((await app.getByTestId('filter-state-needs_price').count()) !== 0) throw new Error('The filter still offers To Be Quoted');
        if ((await app.getByTestId(/^filter-kind-/).count()) !== 0) throw new Error('The filter still offers the types');
      }
      await app.getByTestId('view-group-company').click();
      await app.getByTestId('filter-state-not_ready').click();
      await settle(300);
      await app.getByTestId('save-default').click();
      await app.getByText('Saved as My Default').waitFor();
      await app.getByTestId('view-done').click();
      await app.getByText('SMS Carpentry', { exact: true }).first().waitFor();
      await app.getByTestId('chip-states:not_ready').waitFor();
      await settle(600);
      await shot('29b-by-company-not-ready');
      await app.getByTestId('filter').click();
      await app.getByTestId('view-standard').click();
      await app.getByTestId('save-default').click();
      await app.getByTestId('view-done').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('filters take several values, show as chips, and come off with a tap', async () => {
      await app.getByTestId('filter').click();
      await app.getByTestId('view-done').waitFor();
      await settle(600);
      await app.getByTestId('filter-state-ready').click();
      await app.getByTestId('filter-company-company-4').click();
      await app.getByTestId('filter-company-company-2').click();
      await app.getByText(/^3 filters, \d+ open items$/).waitFor();
      await settle(300);
      await shot('29c-filters');
      await app.getByTestId('view-done').click();
      await app.getByTestId('chip-companyIds:company-4').waitFor();
      // The job's own count of what is open.
      await app.getByTestId('count-open').filter({ visible: true }).first().waitFor();
      await settle(600);
      await shot('29d-filtered');
      await app.getByTestId('chip-companyIds:company-2').click();
      await app.getByTestId('chip-companyIds:company-2').waitFor({ state: 'detached' });
      // Inside a location the chips still say the list is filtered: the one company's ready work, and nothing that waits.
      await app.getByTestId('group-room-1').click();
      await app.getByTestId('chip-states:ready').last().waitFor();
      if ((await app.getByTestId('item-item-2').count()) !== 0) throw new Error('A filtered location shows another company');
      if ((await app.getByTestId(/^item-item-/).filter({ has: app.getByText('Waiting', { exact: true }) }).count()) !== 0) throw new Error('A filtered location shows work that is not ready');
      await settle(500);
      await shot('29e-filtered-location');
      await app.getByTestId('back').last().click();
      // The location's list slides away first: until then both lists have their filter bar.
      await settle(700);
      await app.getByTestId('filter-clear').last().click();
      await app.getByTestId('filter-bar').first().waitFor({ state: 'detached' });
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('search finds an item', async () => {
      await app.getByTestId('search').last().fill('toilet');
      await app.getByText('Install toilet').first().waitFor();
      await settle(300);
      await shot('30-search');
      await app.getByTestId('search-clear').last().click();
      await app.getByTestId('group-room-1').waitFor();
    });
    await step('group by what items wait on, and clear a holdup for all its items at once', async () => {
      await app.getByTestId('filter').click();
      await app.getByTestId('view-done').waitFor();
      await settle(600);
      await app.getByTestId('view-group-waiting').click();
      await settle(300);
      await app.getByTestId('view-done').click();
      await app.getByTestId('group-ready').waitFor();
      await app.getByTestId('group-waiting:owner').waitFor();
      await settle(600);
      await shot('31-by-waiting');
      await app.getByTestId('group-waiting:owner').click();
      await app.getByText('Waiting on Owner').first().waitFor();
      if ((await app.getByTestId('holdup-ready-by').count()) !== 0) throw new Error('The holdup still asks for a date');
      await settle(300);
      await shot('32-waiting-on-owner');
      await app.getByTestId('holdup-clear').click();
      await app.getByRole('button', { name: /^Mark \d+ items? Ready$/ }).click();
      await app.getByText('No longer waiting on Owner').waitFor();
      await settle(300);
      await app.getByRole('button', { name: 'Undo' }).click();
      await app.getByTestId('group-waiting:owner').waitFor();
      await settle();
      await app.getByTestId('filter').click();
      await app.getByTestId('view-standard').click();
      await app.getByTestId('view-done').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('comments: a back and forth on an item, and an internal note', async () => {
      await app.getByTestId('group-room-1').click();
      // The row says how many comments the item has.
      if (on('types')) await app.getByTestId(/^item-item-/).filter({ hasText: 'Adjust cabinet door' }).getByText(/^Deficiency( · .*)?$/).waitFor();
      else if ((await app.getByTestId(/^item-item-/).filter({ hasText: 'Adjust cabinet door' }).getByText(/Deficiency/).count()) !== 0) throw new Error('The row still says Deficiency');
      await app.getByTestId(/^item-item-/).filter({ hasText: 'Adjust cabinet door' }).getByText('3', { exact: true }).waitFor();
      await app.getByText('Adjust cabinet door').first().click();
      // Comments fold into one row with the latest in it.
      await app.getByTestId('item-comments-row').getByText('3', { exact: true }).waitFor();
      await app.getByTestId('item-comments-row').click();
      const thread = app.getByTestId('item-comments');
      await thread.getByText('Will do. We are bringing new hinges for both.').waitFor();
      await thread.getByText('Mike at SMS Carpentry', { exact: true }).waitFor();
      await thread.getByTestId(/^comment-/).getByText('Internal', { exact: true }).first().waitFor();
      await thread.scrollIntoViewIfNeeded();
      await app.getByTestId('item-comments-input').fill('Bring the hinge jig too.');
      await app.getByTestId('item-comments-post').click();
      await thread.getByText('Bring the hinge jig too.').waitFor();
      await app.getByTestId('item-comments-internal').click();
      await app.getByTestId('item-comments-input').fill('Their last invoice is still open.');
      await app.getByTestId('item-comments-post').click();
      await thread.getByText('Their last invoice is still open.').waitFor();
      if ((await thread.getByTestId(/^comment-/).getByText('Internal', { exact: true }).count()) !== 2) throw new Error('The note is not marked Internal');
      await thread.scrollIntoViewIfNeeded();
      await settle(500);
      await shot('38a-item-comments');
      await app.getByTestId('back').last().click();
      await app.getByTestId(/^item-item-/).filter({ hasText: 'Adjust cabinet door' }).getByText('5', { exact: true }).waitFor();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('Send Lists: a company list and the whole job, ready to send', async () => {
      await app.getByTestId('tab-send').last().click();
      await app.getByTestId('send-job').waitFor();
      if ((await app.getByTestId('send-schedule').count()) + (await app.getByTestId('send-lookahead').count()) !== 0) throw new Error('Send Lists still has the schedule');
      await settle(700);
      await shot('38-send-lists');
      await app.getByTestId('send-company-4').click();
      const doc = app.getByTestId('doc-preview');
      // The company using the app, on top of every list.
      await doc.getByText('ROSS BUILT', { exact: true }).first().waitFor();
      await doc.getByText('Waiting', { exact: true }).first().waitFor();
      await doc.getByText('New', { exact: true }).first().waitFor();
      for (const gone of ['Scheduled Visits', 'How many days']) {
        if ((await doc.getByText(gone, { exact: false }).count()) !== 0) throw new Error(`The list still says ${gone}`);
      }
      // The company's page: its link, and the code to scan for it, at the top of its list.
      await doc.getByText('Your Page', { exact: true }).waitFor();
      await doc.getByText('punch-list.expo.app/c#sample', { exact: false }).first().waitFor();
      if ((await doc.locator('.rb-qr svg').count()) !== 1) throw new Error('The scan code is not on the list');
      // The comments print: on the whole list under the heading, and under each item. Internal notes never do.
      await doc.getByText('Comments', { exact: true }).first().waitFor();
      await doc.getByText('We can do all the trim work Monday and Tuesday next week if that works.', { exact: false }).waitFor();
      await doc.getByText('Will do. We are bringing new hinges for both.', { exact: false }).waitFor();
      for (const note of ['pantry doors', 'last invoice']) {
        if ((await doc.getByText(note, { exact: false }).count()) !== 0) throw new Error(`An internal note printed: ${note}`);
      }
      // The list goes to the company's people.
      await app.getByTestId('message-email').waitFor();
      await app.getByTestId('message-to').getByText('mike@smscarpentry.example').waitFor();
      await app.getByTestId('message-subject').getByText('Completion List', { exact: false }).waitFor();
      await app.getByTestId('message-body').getByText(/^Hi Mike,/).waitFor();
      await app.getByTestId('message-body').getByText(/punch-list\.expo\.app\/c#sample/).waitFor();
      await settle(800);
      await shot('39-company-list');
      await app.getByTestId('mark-sent').click();
      await app.getByText('Marked as sent to SMS Carpentry').waitFor();
      await app.getByText(/Sent [A-Z][a-z]+\s\d+/).first().waitFor();
      await settle(400);
      await app.getByTestId('send-party-owner').click();
      await doc.getByText('Decisions Needed', { exact: true }).first().waitFor();
      if ((await doc.getByText('Needed By', { exact: true }).count()) !== 0) throw new Error('The owner list still asks by when');
      await settle(800);
      await shot('40-owner-list');
      await app.getByTestId('preview-done').click();
      await app.getByTestId('list-preview').waitFor({ state: 'detached' });
      await settle(300);
      await app.getByTestId('send-job').click();
      await doc.getByText('Whole Job', { exact: true }).waitFor();
      await doc.getByText('Set mirror').waitFor();
      if (on('types')) {
        // Additional work says its order in full, or that it is to be quoted.
        await doc.getByText(/Additional, Change Order 14/).first().waitFor();
        await doc.getByText(/Additional, to be quoted/).first().waitFor();
      } else if ((await doc.getByText(/Additional|to be quoted|Change Order|Deficiency/i).count()) !== 0) {
        throw new Error('The whole job list still says a type or an order');
      }
      await settle(800);
      await shot('41-whole-job-list');
      await app.getByTestId('preview-done').click();
      await app.getByTestId('list-preview').waitFor({ state: 'detached' });
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('Make a List: any filters, grouped and laid out as picked', async () => {
      await app.getByTestId('tab-send').last().click();
      await app.getByTestId('make-list').click();
      const sheet = app.getByTestId('export-sheet');
      await sheet.waitFor();
      await settle(700);
      await shot('41b-make-a-list');
      // SMS Carpentry's ready work on Level 1, by location.
      await app.getByTestId('export-filters-toggle').click();
      if (on('types')) await app.getByTestId('export-detail-type').waitFor();
      else {
        // Switched off: a list made to order has no Type to show on each line, and no type to narrow it by.
        if ((await app.getByTestId('export-detail-type').count()) !== 0) throw new Error('Make a List still offers Type on each line');
        if ((await app.getByTestId(/^export-filter-kind-/).count()) !== 0) throw new Error('Make a List still filters by type');
        await app.getByTestId('export-detail-description').waitFor();
      }
      await app.getByTestId('export-filter-state-ready').click();
      await app.getByTestId('export-filter-company-company-4').click();
      await app.getByTestId('export-filter-floor-Level 1').click();
      if ((await app.getByTestId('export-days').count()) !== 0) throw new Error('Make a List still offers a line for the days');
      await app.getByTestId('export-summary').getByText(/^\d+ items?$/).waitFor();
      // Folded again, the filters that are on still show, each one off with a tap.
      await app.getByTestId('export-filters-toggle').click();
      await app.getByTestId('export-chip-floors:Level 1').waitFor();
      await settle(300);
      await shot('41c-make-a-list-filtered');
      await app.getByTestId('export-preview').click();
      const doc = app.getByTestId('doc-preview');
      await doc.getByText('SMS Carpentry', { exact: true }).first().waitFor();
      await doc.getByText('Filters: Ready, SMS Carpentry, Level 1.', { exact: true }).waitFor();
      if ((await doc.getByText('Master Bedroom 206', { exact: false }).count()) !== 0) throw new Error('Level 2 is on a Level 1 list');
      await settle(800);
      await shot('41d-made-list');
      await app.getByTestId('preview-done').click();
      await app.getByTestId('list-preview').waitFor({ state: 'detached' });
      // Everything, by what it waits on, with its own title.
      await app.getByTestId('export-clear').click();
      await sheet.getByRole('tab', { name: 'Waiting' }).click();
      await app.getByTestId('export-title').fill('Open Work by Holdup');
      await app.getByTestId('export-preview').click();
      await doc.getByText('Open Work by Holdup', { exact: true }).first().waitFor();
      await doc.getByText(/^Waiting on Owner · \d+ items?/).first().waitFor();
      if (on('types')) await doc.getByText(/^To Be Quoted · \d+ items?/).first().waitFor();
      else if ((await doc.getByText(/To Be Quoted/).count()) !== 0) throw new Error('The list still sets work apart to be quoted');
      await settle(800);
      await shot('41e-made-list-by-waiting');
      await app.getByTestId('preview-done').click();
      await app.getByTestId('list-preview').waitFor({ state: 'detached' });
      await app.getByTestId('export-cancel').click();
      await sheet.waitFor({ state: 'detached' });
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('Item Form: fields, an added field and a standard title', async () => {
      await menu('item-form');
      await app.getByTestId('form-ready').waitFor();
      if (on('types')) await app.getByTestId('form-kind').waitFor();
      else {
        // Switched off: Type is not a field to show or hide, and a new item starts as nothing but ready or not.
        if ((await app.getByTestId('form-kind').count()) !== 0) throw new Error('Item Form still has Type');
        if ((await app.getByTestId(/^start-(deficiency|completion|added_scope)$/).count()) !== 0) throw new Error('Item Form still asks what type a new item starts as');
        await app.getByTestId('start-ready').waitFor();
      }
      await settle(700);
      await shot('42-item-form');
      await app.getByTestId('add-field').click();
      await app.getByTestId('field-label').fill('Walk');
      await app.getByTestId('field-choices').fill('Owner Walk\nArchitect Walk\nRoss Built Walk');
      await settle(300);
      await shot('43-new-field');
      await app.getByTestId('field-save').click();
      await app.getByTestId(/^custom-field-/).filter({ hasText: 'Walk' }).waitFor();
      // The order the trades come in on every list.
      await app.getByTestId('trade-order').click();
      await app.getByTestId('trade-order-sheet').waitFor();
      await app.getByTestId('trade-order-list').getByText('Electrical', { exact: true }).waitFor();
      await settle(600);
      await shot('43b-trade-order');
      // A trade's name changes where it is; one in use stays.
      const trade = (name: string) => app.getByTestId('trade-order-list').getByText(name, { exact: true });
      await trade('Electrical').click();
      await app.getByTestId('field-trade').waitFor();
      await settle(500);
      await app.getByTestId('field-trade').fill('Electrical and Lighting');
      await shot('43c-trade');
      await app.getByTestId('trade-save').click();
      await trade('Electrical and Lighting').waitFor();
      await settle(500);
      await trade('Electrical and Lighting').click();
      await app.getByTestId('field-trade').waitFor();
      await settle(500);
      await app.getByTestId('trade-remove').click();
      await app.getByText(/open items? uses? it|does this trade/).waitFor();
      await app.getByTestId('field-trade').fill('Electrical');
      await app.getByTestId('trade-save').click();
      await trade('Electrical').waitFor();
      await settle(500);
      await app.getByTestId('trade-order-done').click();
      await app.getByTestId('trade-order-sheet').waitFor({ state: 'detached' });
      await settle(400);
      await app.getByTestId('standard-titles').click();
      await app.getByTestId('title-new').fill('Adjust cabinet hinge');
      await app.getByTestId('title-trade').click();
      await app.getByRole('button', { name: 'Carpentry', exact: true }).click();
      await settle(400);
      if ((await app.getByTestId('title-hours').count()) !== 0) throw new Error('Standard titles still ask for a usual time');
      await app.getByTestId('title-add').click();
      await app.getByText('Adjust cabinet hinge', { exact: true }).waitFor();
      await settle(300);
      await shot('44-standard-titles');
      // One is fixed, then taken off the list and put back.
      await app.getByText('Adjust cabinet hinge', { exact: true }).click();
      await app.getByTestId('field-title-name').waitFor();
      await settle(500);
      await app.getByTestId('field-title-name').fill('Adjust cabinet hinges');
      await shot('44b-standard-title');
      await app.getByTestId('title-save').click();
      await app.getByText('Adjust cabinet hinges', { exact: true }).waitFor();
      await settle(500);
      await app.getByText('Adjust cabinet hinges', { exact: true }).click();
      await app.getByTestId('title-remove').waitFor();
      await settle(500);
      await app.getByTestId('title-remove').click();
      await app.getByText('Adjust cabinet hinges', { exact: true }).waitFor({ state: 'detached' });
      await app.getByRole('button', { name: 'Undo' }).click();
      await app.getByText('Adjust cabinet hinges', { exact: true }).waitFor();
      await settle(400);
      await app.getByTestId('titles-done').click();
      await settle(400);
      await app.getByTestId('form-done').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('paste locations in Job Setup', async () => {
      await menu('job-setup');
      await app.getByTestId('paste-rooms').waitFor();
      await settle();
      await shot('45-setup');
      await app.getByTestId('paste-rooms').click();
      await app.getByTestId('field-rooms').waitFor();
      await settle(600);
      await app.getByTestId('field-rooms').fill('Level 3:\nRoof Deck 301\nOffice 302');
      await app.getByText('2 New', { exact: true }).waitFor();
      await app.getByTestId('paste-add').click();
      await app.getByText('2 locations added').waitFor();
      // The new level comes before the outside areas, so the job behind has it drawn too: the one in Job Setup.
      await app.getByTestId(/^setup-location-/).filter({ hasText: 'Roof Deck 301' }).waitFor();
      await settle(400);
    });
    await step('fix a location in Job Setup: a new name, then remove it and Undo', async () => {
      const row = (name: string) => app.getByTestId(/^setup-location-/).filter({ hasText: name });
      await row('Office 302').click();
      await app.getByTestId('field-location').waitFor();
      await settle(600);
      await app.getByTestId('field-location').fill('kitchen 109');
      await app.getByText('Kitchen 109 is already a location on this job.').waitFor();
      await app.getByTestId('field-location').fill('302 home office');
      await app.getByText('The new name shows on every item and list.').waitFor();
      await settle(300);
      await shot('47-location');
      await app.getByTestId('location-save').click();
      await app.getByText('Saved Home Office 302').waitFor();
      await row('Home Office 302').waitFor();
      await settle(500);
      await row('Home Office 302').click();
      await app.getByTestId('location-remove').waitFor();
      await settle(600);
      await app.getByTestId('location-remove').click();
      await app.getByText('Removed Home Office 302 from the job').waitFor();
      await row('Home Office 302').waitFor({ state: 'detached' });
      await settle(300);
      await app.getByRole('button', { name: 'Undo' }).click();
      await row('Home Office 302').waitFor();
      // A location with open items asks where they go, and Undo brings it and them back. (Living: a move
      // clears a company's confirmation, and a later step needs the Kitchen's.)
      await app.getByTestId('setup-location-room-0').click();
      await app.getByText(/^It has \d+ open items\. You pick where they go first\.$/).waitFor();
      await settle(600);
      await shot('48-location-has-items');
      await app.getByTestId('location-remove').click();
      await app.getByText(/^Move Its \d+ Items To$/).waitFor();
      await settle(500);
      await shot('48b-move-items-to');
      await app.getByRole('button', { name: 'Home Office 302', exact: true }).last().click();
      await app.getByText(/^Removed .+\. \d+ open items moved to Home Office 302$/).waitFor();
      await app.getByTestId('setup-location-room-0').waitFor({ state: 'detached' });
      await settle(300);
      await app.getByRole('button', { name: 'Undo' }).click();
      await app.getByTestId('setup-location-room-0').waitFor();
      await settle(500);
    });
    await step('add a company to the job', async () => {
      await app.getByRole('tab', { name: 'Companies' }).click();
      await app.getByTestId('add-company').click();
      await app.getByTestId('field-new-company').waitFor();
      await settle(600);
      await app.getByTestId('field-new-company').fill('Bayshore Glass');
      await app.getByTestId('pick-company-trade').click();
      await app.getByRole('button', { name: 'Carpentry', exact: true }).click();
      await settle(400);
      await app.getByTestId('company-add').click();
      await app.getByText('Bayshore Glass added to the job').waitFor();
      await settle(400);
      await shot('46-companies');
    });
    await step('fix a company in Job Setup: a new name and trade, then remove it and Undo', async () => {
      const row = (name: string) => app.getByTestId(/^setup-company-/).filter({ hasText: name });
      await row('Bayshore Glass').click();
      await app.getByTestId('field-company-name').waitFor();
      await settle(600);
      await app.getByTestId('field-company-name').fill('sms carpentry');
      await app.getByText('Another company is already named sms carpentry.').waitFor();
      await app.getByTestId('field-company-name').fill('Bayshore Glass and Mirror');
      await app.getByTestId('pick-edit-trade').click();
      await app.getByRole('button', { name: 'Ross Built Crew', exact: true }).click();
      await app.getByText('Its items on this job move to the new trade.').waitFor();
      await settle(400);
      await shot('49-company');
      await app.getByTestId('company-save').click();
      await app.getByText('Saved Bayshore Glass and Mirror').waitFor();
      await row('Bayshore Glass and Mirror').getByText('Ross Built Crew').waitFor();
      await settle(500);
      await row('Bayshore Glass and Mirror').click();
      await app.getByTestId('company-remove').waitFor();
      await settle(600);
      await app.getByTestId('company-remove').click();
      await app.getByText('Removed Bayshore Glass and Mirror from the job').waitFor();
      await row('Bayshore Glass and Mirror').waitFor({ state: 'detached' });
      await app.getByRole('button', { name: 'Undo' }).click();
      await row('Bayshore Glass and Mirror').waitFor();
      // A company with open items stays on the job until they are done or given to another company.
      await row('SMS Carpentry').click();
      await app.getByText(/^It has \d+ open items on this job\. Finish them or pick another company for them first\.$/).waitFor();
      await settle(600);
      await shot('50-company-has-items');
      await app.getByTestId('company-edit-cancel').click();
      await settle(500);
    });
    await step('the job name and address change right where they are', async () => {
      await app.getByTestId('field-job-name').fill('Sample Job North');
      // Leaving a field saves it.
      await app.getByTestId('field-job-address').click();
      await app.getByTestId('field-job-address').fill('715 North Shore Drive');
      await app.getByTestId('field-job-name').click();
      await settle(400);
      await shot('51-job-fields');
      await app.getByTestId('back').last().click();
      await app.getByText('Sample Job North', { exact: true }).first().waitFor();
      await app.getByTestId('back').last().click();
      await app.getByText('715 North Shore Drive', { exact: true }).first().waitFor();
      await settle(500);
      await shot('52-jobs-renamed');
    });
    await step('People: add someone on the team who sees only their jobs, and put them on a job', async () => {
      await app.getByTestId('account').last().click();
      await app.getByTestId('people').waitFor();
      await settle(350);
      await app.getByTestId('people').click();
      await app.getByTestId('person-person-sam').waitFor();
      await settle(600);
      await shot('53-people');
      await app.getByTestId('add-person').click();
      await app.getByTestId('field-person-name').waitFor();
      await settle(600);
      await app.getByTestId('person-add').click();
      await app.getByText('That email does not look right.').waitFor();
      // An email is enough: the name comes out of it, and can be changed.
      await app.getByTestId('field-person-email').fill('Riley@RossBuilt.com ');
      await app.getByTestId('field-person-email').blur();
      if ((await app.getByTestId('field-person-name').inputValue()) !== 'Riley') throw new Error('The name did not come out of the email');
      await app.getByTestId('field-person-name').fill('Riley Carter');
      // The walk needs someone who sees only their own jobs.
      await app.getByTestId('sees-assigned').click();
      await settle(300);
      await shot('54-add-person');
      await app.getByTestId('person-add').click();
      await app.getByText('Added Riley Carter. They sign in with riley@rossbuilt.com.').waitFor();
      // Straight to them, on no job yet.
      await app.getByText('Not on any job yet.').waitFor();
      await app.getByTestId('person-add-job').click();
      await settle(600);
      await app.getByRole('button', { name: /^Sample Job North/ }).click();
      await app.getByRole('button', { name: 'Add as Superintendent' }).click();
      await app.getByTestId('person-job-job-preview').filter({ hasText: 'Superintendent' }).waitFor();
      await settle(500);
      await shot('55-person');
      // There is always an admin: Jake cannot make himself Team while he is the only one.
      await app.getByTestId('back').last().click();
      await app.getByTestId('person-person-jake').click();
      await app.getByTestId('role-team').waitFor();
      await settle(500);
      await app.getByTestId('role-team').click();
      await app.getByText('Your company needs at least one admin. Make someone else an admin first.').waitFor();
      await settle(300);
      await app.getByTestId('back').last().click();
      await settle(400);
      await app.getByTestId('back').last().click();
      // Me is a tab: Jobs goes back to the list of jobs.
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(500);
    });
    await step('assign an item to someone on your team: Assigned To takes a company or a person, it goes on their My Items, and the person goes on the team', async () => {
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      await app.getByTestId('group-room-1').click();
      await settle(700);
      await app.getByTestId(/^item-/).filter({ hasText: 'Install pendant lights' }).first().click();
      await app.getByTestId('pick-assigned').filter({ hasText: 'Metro Electric' }).waitFor();
      await settle(700);
      await app.getByTestId('pick-assigned').click();
      await settle(500);
      await shot('56-assign');
      await app.getByRole('button', { name: 'Taylor Brooks', exact: true }).last().click();
      await app.getByTestId('pick-assigned').filter({ hasText: 'Taylor Brooks' }).waitFor();
      await settle(300);
      await app.getByTestId('pick-assigned').click();
      await settle(500);
      await app.getByRole('button', { name: 'Jake Ross', exact: true }).last().click();
      await app.getByTestId('pick-assigned').filter({ hasText: 'Jake Ross' }).waitFor();
      await settle(400);
      await app.getByTestId('back').last().click();
      await settle(500);
      await app.getByTestId('back').last().click();
      await settle(500);
      await app.getByTestId('back').last().click();
      // Jobs shows the jobs and nothing else: My Items is in Me.
      await seen('job-job-preview').waitFor();
      await settle(400);
      if ((await app.getByTestId('my-items').filter({ visible: true }).count()) !== 0) throw new Error('My Items is still on Jobs');
      await app.getByTestId('account').last().click();
      await seen('my-items').filter({ hasText: '3 open' }).waitFor();
      await settle(400);
      await shot('57-me-my-items');
      await seen('my-items').click();
      await app.getByText('Install pendant lights').waitFor();
      await app.getByText('Hang house numbers').waitFor();
      // It goes back to Me, where it was opened from.
      await seen('back').filter({ hasText: 'Me' }).waitFor();
      await settle(700);
      await shot('58-my-items');
      await seen('back').click();
      await seen('my-items').waitFor();
      await app.getByTestId('tab-jobs').last().click();
      await seen('job-job-preview').waitFor();
      await settle(500);
    });
    await step('the team in Job Setup, and closing a job with Undo', async () => {
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      await menu('job-setup');
      await app.getByText('Team', { exact: true }).click();
      await app.getByTestId('team-person-riley').waitFor({ state: 'detached' }).catch(() => undefined);
      await app.getByTestId(/^team-/).filter({ hasText: 'Riley Carter' }).waitFor();
      await settle(500);
      await shot('59-setup-team');
      await app.getByTestId(/^team-/).filter({ hasText: 'Taylor Brooks' }).click();
      await app.getByRole('button', { name: 'Make Superintendent' }).click();
      await app.getByTestId(/^team-/).filter({ hasText: 'Taylor BrooksSuperintendent' }).waitFor();
      await app.getByTestId('close-job').click();
      await app.getByRole('dialog').getByRole('button', { name: 'Close the Job' }).click();
      await app.getByText('Closed Sample Job').first().waitFor();
      await app.getByTestId('show-closed').waitFor();
      await settle(400);
      await shot('60-job-closed');
      await app.getByRole('button', { name: 'Undo' }).click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
    });
    await step('the preview as Sam: only the jobs he is on, and no setup', async () => {
      await app.getByTestId('account').last().click();
      await app.getByTestId('preview-as-person-sam').waitFor();
      await settle(350);
      await app.getByTestId('preview-as-person-sam').click();
      await app.getByText('Superintendent · Ross Built', { exact: true }).waitFor();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-bay').waitFor({ state: 'detached' });
      await app.getByTestId('new-job').waitFor({ state: 'detached' });
      await settle(500);
      await shot('61-as-sam');
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      await menu('job-setup');
      await app.getByText('Only an admin or a project manager changes this.').waitFor();
      await app.getByTestId('paste-rooms').waitFor({ state: 'detached' });
      await settle(400);
      await shot('62-as-sam-setup');
      await app.getByTestId('back').last().click();
      await settle(400);
      await app.getByTestId('back').last().click();
      await app.getByTestId('account').last().click();
      await app.getByTestId('preview-as-person-jake').waitFor();
      await settle(350);
      await app.getByTestId('preview-as-person-jake').click();
      await app.getByText('Admin · Ross Built', { exact: true }).waitFor();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('new-job').waitFor();
      await settle(400);
    });
    // A row's drag handle held and moved to the top of another row, with the mouse as the finger.
    const dragRow = async (handle: ReturnType<typeof app.getByTestId>, onto: ReturnType<typeof app.getByTestId>) => {
      // A finger can only drag what is on the screen.
      await handle.scrollIntoViewIfNeeded();
      await settle(200);
      const a = await handle.boundingBox();
      const b = await onto.boundingBox();
      if (!a || !b) throw new Error('Nothing to drag');
      await tab.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await tab.mouse.down();
      await tab.mouse.move(a.x + a.width / 2, a.y + a.height / 2 - 12, { steps: 4 });
      await tab.mouse.move(a.x + a.width / 2, b.y + 4, { steps: 14 });
      await settle(300);
      await tab.mouse.up();
      await settle(600);
    };
    const itemRow = (title: string) => app.getByTestId(/^item-/).filter({ hasText: title }).first();
    await step('Select in a location: drag an item into order, then move two with Undo', async () => {
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      await app.getByTestId('group-room-1').click();
      await app.getByTestId('select').waitFor();
      await settle(600);
      await app.getByTestId('select').click();
      await app.getByTestId('selection-bar').waitFor();
      await settle(400);
      // Each trade stays together: the cabinet hardware dragged to the top of the list goes to the
      // top of the carpentry, under the electrical.
      const first = app.getByTestId('drag-list').getByTestId(/^item-/).first();
      await dragRow(itemRow('Install cabinet hardware').getByTestId(/^drag-/), first);
      const at = async (title: string) => (await app.getByTestId('drag-list').getByTestId(/^item-item-/).allTextContents()).findIndex((t) => t.includes(title));
      let kept = false;
      for (let i = 0; i < 20 && !kept; i += 1) {
        kept = (await at('Install pendant lights')) < (await at('Install cabinet hardware')) && (await at('Install cabinet hardware')) < (await at('Adjust cabinet door'));
        if (!kept) await settle(150);
      }
      if (!kept) throw new Error(`The hardware did not stay with the carpentry: ${(await app.getByTestId('drag-list').getByTestId(/^item-item-/).allTextContents()).join(' | ')}`);
      await settle(300);
      await shot('63-dragged');
      await itemRow('Install range backsplash').click();
      await itemRow('Adjust cabinet door').click();
      await app.getByText('2 Selected').waitFor();
      await settle(300);
      await shot('64-picked');
      await app.getByTestId('picked-move').click();
      await settle(600);
      // Every drop down searches: a few letters and the search key pick it.
      await app.getByTestId('picker-search').last().fill('laun');
      await app.getByRole('button', { name: 'Laundry 119', exact: true }).waitFor();
      await settle(300);
      await shot('64b-picker-search');
      await app.getByTestId('picker-search').last().press('Enter');
      await app.getByText('Moved 2 items to Laundry 119').waitFor();
      await itemRow('Install range backsplash').waitFor({ state: 'detached' });
      await settle(300);
      await app.getByRole('button', { name: 'Undo' }).click();
      await itemRow('Install range backsplash').waitFor();
      await settle(500);
    });
    await step('copy two items and paste them in another location; Paste again leaves out what is there', async () => {
      await app.getByTestId('select').click();
      await app.getByTestId('selection-bar').waitFor();
      await settle(400);
      await itemRow('Install range backsplash').click();
      await itemRow('Install cabinet hardware').click();
      await app.getByTestId('picked-copy').click();
      await app.getByText('Copied 2 items. Open any location, on any job, and tap Paste.').waitFor();
      await settle(300);
      await app.getByTestId('next-location').last().click();
      // The location before slides away under it: the one on top is the last.
      await app.getByTestId('paste-banner').last().waitFor();
      await settle(700);
      await shot('65-paste-banner');
      await app.getByTestId('paste-here').last().click();
      await app.getByText('Pasted 2 items').waitFor();
      await itemRow('Install range backsplash').waitFor();
      await settle(400);
      await shot('66-pasted');
      await app.getByTestId('paste-here').last().click();
      await app.getByText('They are all on the list here already.').waitFor();
      await app.getByTestId('paste-clear').last().click();
      await app.getByTestId('paste-banner').first().waitFor({ state: 'detached' });
      await settle(400);
    });
    await step('assign and complete everything picked, with Undo', async () => {
      await app.getByTestId('select').click();
      await app.getByTestId('pick-all').click();
      await settle(300);
      await app.getByTestId('picked-assign').click();
      await settle(600);
      // Assigned To takes a company or someone on the team, for all of them at once; Undo puts each back.
      await app.getByText('Your Team', { exact: true }).first().waitFor();
      await app.getByRole('button', { name: 'Sam Rivera', exact: true }).last().click();
      await app.getByText(/^Assigned \d items to Sam Rivera$/).waitFor();
      await settle(300);
      await undo(/Assigned \d items to Sam Rivera/);
      await settle(400);
      await app.getByTestId('select').click();
      await app.getByTestId('pick-all').click();
      await app.getByTestId('picked-complete').click();
      await app.getByText(/^Completed \d items$/).waitFor();
      await app.getByTestId('completed-toggle').last().click();
      await app.getByTestId('completed-count').last().waitFor();
      await settle(300);
      await shot('67-completed');
      await app.getByRole('button', { name: 'Undo' }).click();
      await app.getByTestId('completed-toggle').last().waitFor({ state: 'detached' });
      await settle(400);
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(500);
    });
    await step('add a template to the job: each task where it fits, and one line in Activity', async () => {
      await menu('add-template');
      await app.getByTestId('add-template-sheet').waitFor();
      await settle(800);
      await shot('68-add-template');
      const adds = (await app.getByTestId('template-add').innerText()).replace(/\D/g, '');
      await app.getByTestId('template-add').click();
      await app.getByText(`Added ${adds} items from End of the House`).waitFor();
      await settle(500);
      await menu('activity');
      await app.getByText(`added ${adds} items from a template`).waitFor();
      await settle(500);
      await shot('69-activity-template');
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(500);
    });
    await step('save picked items as a template, and add a task to it in Templates', async () => {
      await app.getByTestId('group-room-4').click();
      await app.getByTestId('select').waitFor();
      await settle(600);
      await app.getByTestId('select').click();
      await app.getByTestId('pick-all').click();
      await app.getByTestId('picked-template').click();
      await app.getByTestId('field-template-name').waitFor();
      await settle(700);
      await app.getByTestId('field-template-name').fill('Bathroom Finish');
      await settle(300);
      await shot('70-save-template');
      await app.getByTestId('save-template').click();
      await app.getByText(/^Saved Bathroom Finish with \d+ tasks$/).waitFor();
      await settle(400);
      await app.getByTestId('back').last().click();
      await settle(500);
      await app.getByTestId('back').last().click();
      await app.getByTestId('account').last().click();
      await app.getByTestId('templates').waitFor();
      await settle(350);
      await app.getByTestId('templates').click();
      await app.getByRole('button', { name: 'Bathroom Finish', exact: true }).click();
      await app.getByTestId('add-task').waitFor();
      await settle(700);
      await app.getByTestId('add-task').click();
      await app.getByTestId('field-task-title').fill('Install grab bar');
      await app.getByTestId('task-trade').click();
      await settle(500);
      await app.getByRole('button', { name: 'Carpentry', exact: true }).click();
      await settle(400);
      await app.getByTestId('task-save').click();
      await app.getByText('Install grab bar').waitFor();
      await settle(500);
      await shot('71-template');
      await app.getByTestId('back').last().click();
      await settle(400);
      await app.getByTestId('back').last().click();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
    });
    await step('Job Setup: drag a location to change the walk order', async () => {
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      await menu('job-setup');
      await app.getByTestId('reorder-rooms').click();
      await settle(500);
      const level = app.getByTestId('reorder-Level 1');
      await dragRow(level.getByTestId(/^setup-location-/).filter({ hasText: 'Laundry 119' }).getByTestId(/^drag-/), level.getByTestId(/^setup-location-/).first());
      await level.getByTestId(/^setup-location-/).first().filter({ hasText: 'Laundry 119' }).waitFor();
      await settle(400);
      await shot('72-walk-order');
      await app.getByTestId('reorder-rooms').click();
      await settle(300);
    });
    await step("Companies: each company's people, who get its lists by email or by text", async () => {
      await app.getByTestId('back').last().click();
      await settle(500);
      await app.getByTestId('back').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
      await app.getByTestId('account').last().click();
      await app.getByTestId('companies').waitFor();
      await settle(350);
      await app.getByTestId('companies').click();
      await app.getByTestId('company-company-5').getByText(/Nobody gets its lists yet/).waitFor();
      await app.getByTestId('company-company-0').getByText(/Dave Sample/).waitFor();
      await settle(600);
      await shot('73-companies');
      await app.getByTestId('company-company-5').click();
      await app.getByTestId('add-contact').click();
      await app.getByTestId('contact-sheet').waitFor();
      await settle(600);
      // A bad email says so; a good one saves, tidied.
      await app.getByTestId('field-contact-name').fill('Rosa Sample');
      await app.getByTestId('field-contact-email').fill('rosa at volcano');
      await app.getByTestId('contact-save').click();
      await app.getByText('That email does not look right.').waitFor();
      await app.getByTestId('field-contact-email').fill(' Rosa@VolcanoStone.example ');
      await app.getByTestId('field-contact-phone').fill('(941) 555-0110');
      await settle(300);
      await shot('74-add-person');
      await app.getByTestId('contact-save').click();
      await app.getByTestId('contact-sheet').waitFor({ state: 'detached' });
      await app.getByText('rosa@volcanostone.example · (941) 555-0110', { exact: true }).waitFor();
      await settle(500);
      await shot('75-company-people');
      // Its page in Spanish: Claude translates its list.
      await app.getByTestId('company-language').click();
      await app.getByRole('button', { name: /^Spanish/ }).last().click();
      await app.getByText("Volcano Stone's page is in Spanish").waitFor();
      await app.getByTestId('company-language').getByText('Spanish').waitFor();
      await settle(400);
      await shot('75b-company-spanish');
      await app.getByTestId('back').last().click();
      await app.getByTestId('company-company-5').getByText(/Rosa Sample/).waitFor();
      await settle(400);
      // A company on an open job stays; the message names the job.
      await app.getByTestId('company-company-5').click();
      await app.getByTestId('company-remove-all').scrollIntoViewIfNeeded();
      await app.getByTestId('company-remove-all').click();
      await app.getByText(/^It is still on Sample Job.*Take it off in Job Setup first\.$/).waitFor();
      await settle(300);
      await shot('75c-company-stays');
      await app.getByTestId('back').last().click();
      await app.getByTestId('company-company-5').waitFor();
      await settle(400);
      await app.getByTestId('back').last().click();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
    });
    await step('Send Lists: by text for a company with only a phone', async () => {
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      await app.getByTestId('tab-send').last().click();
      await app.getByTestId('send-job').waitFor();
      await app.getByTestId('send-company-5').getByText(/To Rosa Sample/).waitFor();
      await app.getByTestId('send-company-0').getByText(/By text to Dave Sample/).waitFor();
      await settle(500);
      await app.getByTestId('send-company-0').click();
      await app.getByTestId('message-text').waitFor();
      await app.getByTestId('message-phones').getByText(/\(941\) 555-0187/).waitFor();
      await settle(500);
      await shot('76-by-text');
      await app.getByTestId('preview-done').click();
      await app.getByTestId('list-preview').waitFor({ state: 'detached' });
      await settle(300);
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('a priority shows on its row, and a checklist ticks off inside an item while it is switched on', async () => {
      // On the job after the steps before; from the list of jobs on a quick run.
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').click();
      const lights = app.getByTestId('item-item-2');
      const priority = async (on: boolean) => {
        await lights.click();
        await app.getByTestId('item-more').click();
        await app.getByTestId('toggle-priority').waitFor();
        await settle(350);
        await app.getByTestId('toggle-priority').click();
        await settle(300);
        if (!on) return;
      };
      await priority(true);
      if (!on('checklist')) {
        // Put away: What Comes Next and Part Done took its place.
        await app.getByTestId('what-comes-next').last().waitFor();
        if ((await app.getByTestId('step-add').count()) !== 0) throw new Error('An item still has the checklist');
      } else {
      // Two steps, one ticked off.
      const add = app.getByTestId('step-add');
      await add.scrollIntoViewIfNeeded();
      await add.fill('Hang the left pendant');
      await add.press('Enter');
      await app.getByTestId('step-0').waitFor();
      await add.fill('Hang the right pendant');
      await add.press('Enter');
      await app.getByTestId('step-1').waitFor();
      await app.getByTestId('step-0').click();
      await app.getByTestId('checklist').getByText('1 of 2', { exact: true }).waitFor();
      if ((await app.getByTestId('step-0').getAttribute('aria-checked')) !== 'true') throw new Error('The step did not tick off');
      await settle(400);
      await shot('93-checklist');
      }
      await app.getByTestId('back').last().click();
      await lights.getByText('Priority', { exact: true }).waitFor();
      await settle(400);
      await shot('94-priority-row');
      await priority(false);
      await app.getByTestId('back').last().click();
      await lights.getByText('Priority', { exact: true }).waitFor({ state: 'detached' });
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('the whole job goes out as a spreadsheet', async () => {
      await app.getByTestId('tab-send').last().click();
      await app.getByTestId('export-spreadsheet').click();
      // The preview page shows it first, then downloads it; on the iPhone the share sheet opens.
      const table = app.getByTestId('spreadsheet-table');
      await table.getByText('Waiting On', { exact: true }).waitFor();
      if ((await table.getByText('Estimated Hours', { exact: true }).count()) !== 0) throw new Error('The spreadsheet still has Estimated Hours');
      await table.getByText('Adjust cabinet door', { exact: true }).first().waitFor();
      await settle(600);
      await shot('98-spreadsheet');
      // Download hands the file to the page's host, which asks the viewer before it saves.
      await app.getByTestId('spreadsheet-download').click();
      const saved = app.locator('body');
      let file: { filename: string; data: string } | undefined;
      for (let i = 0; i < 20 && !file; i += 1) {
        file = await saved.evaluate(() => (window as unknown as { __saved?: { filename: string; data: string } }).__saved);
        if (!file) await settle(150);
      }
      if (!file) throw new Error('The spreadsheet was not handed over to save');
      if (!/^Sample Job North Items \d{4}-\d{2}-\d{2}[.]csv$|^Sample Job Items \d{4}-\d{2}-\d{2}[.]csv$/.test(file.filename)) throw new Error(`The spreadsheet is named ${file.filename}`);
      if (!/^\uFEFF?Number,Title,/.test(file.data)) throw new Error(`The spreadsheet does not start with its columns: ${file.data.slice(0, 60)}`);
      if (!file.data.includes('Adjust cabinet door')) throw new Error('The spreadsheet is missing an item');
      await app.getByTestId('spreadsheet-close').click();
      await app.getByTestId('spreadsheet-sheet').waitFor({ state: 'detached' });
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: Add the Next Step, New Item From Photo and Part Done on an item, one name for the same work, and what holds up other work is a priority', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').click();
      await settle(400);
      // An open item with a photo, not waiting on anything.
      const first = app.getByTestId('item-item-2');
      const title = 'Drywall repair around right sconce and touchup wall';
      await first.click();
      await seen('field-title').fill(title);
      await seen('field-title').blur();
      await settle(300);
      await seen('add-next-step').scrollIntoViewIfNeeded();
      await settle(200);
      await shot('99n1-what-comes-next');
      await seen('add-next-step').click();
      await app.getByTestId('next-step-sheet').waitFor();
      await settle(500);
      await app.getByTestId('next-step-title').fill('Paint new drywall');
      await app.getByTestId('next-step-assigned').click();
      await app.getByRole('button', { name: /Triple H Painting/ }).last().click();
      await settle(500);
      await shot('99n2-next-step');
      await app.getByTestId('next-step-add').click();
      await app.getByTestId('next-step-sheet').waitFor({ state: 'detached' });
      const follow = seen('what-comes-next').getByText('Paint new drywall');
      await follow.waitFor();
      // What holds it up is a priority now, on its row and in the Priority list, by itself.
      await app.getByTestId('back').last().click();
      await first.getByText('Priority', { exact: true }).waitFor();
      await first.getByText(/· Holds up 1 item|^Holds up 1 item/).waitFor();
      await settle(400);
      await shot('99n3-holds-up');
      await app.getByTestId('back').last().click();
      await app.getByTestId('open-priority').waitFor();
      await settle(300);
      await shot('99n4-priority-on-job');
      await app.getByTestId('open-priority').click();
      await seen('item-item-2').waitFor();
      await settle(300);
      await shot('99n5-priority-list');
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').click();
      await first.click();
      // Part Done: the title's two parts, one checked off, the other stays open.
      await seen('part-done').click();
      await app.getByTestId('part-done-sheet').waitFor();
      await app.getByTestId('part-check-0').click();
      if ((await app.getByTestId('part-left-title').inputValue()) !== 'Touchup wall') throw new Error(`Part Done says ${await app.getByTestId('part-left-title').inputValue()} is left`);
      await settle(400);
      await shot('99n6-part-done');
      await app.getByTestId('part-done-save').click();
      await app.getByTestId('part-done-sheet').waitFor({ state: 'detached' });
      await app.getByText('Drywall repair around right sconce is complete. Touchup wall is still open.').waitFor();
      if ((await seen('field-title').inputValue()) !== 'Touchup wall') throw new Error('The item did not keep what is left');
      await follow.waitFor();
      // The same work written another way takes the name in use, with a way back.
      await seen('field-title').fill('Paint new sheetrock');
      await seen('field-title').blur();
      await app.getByTestId('renamed-note').waitFor();
      if ((await seen('field-title').inputValue()) !== 'Paint new drywall') throw new Error('The title did not take the name in use');
      await settle(300);
      await shot('99n7-one-name');
      await app.getByTestId('renamed-keep').click();
      if ((await seen('field-title').inputValue()) !== 'Paint new sheetrock') throw new Error('Keep Mine did not keep the title');
      await app.getByTestId('back').last().click();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: the same photo marked up again for another item', async () => {
      if ((await app.getByTestId('group-room-5').count()) === 0) await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-5').click();
      await app.getByTestId(/^item-/).filter({ has: app.locator('img') }).first().click();
      await seen('photo-new-item').waitFor();
      await settle(500);
      await shot('99n8-photo-buttons');
      // A wrong photo comes off, and Undo puts it back.
      await seen('remove-photo').click();
      await app.getByRole('button', { name: 'Remove Photo' }).last().click();
      await app.getByText('Photo removed', { exact: true }).waitFor();
      await settle(400);
      await app.getByRole('button', { name: 'Undo' }).click();
      await seen('photo-new-item').waitFor();
      await settle(400);
      await seen('photo-new-item').click();
      await app.getByTestId('markup-canvas').waitFor();
      await settle(500);
      await app.getByTestId('tool-arrow').click();
      const area = await app.getByTestId('markup-canvas').boundingBox();
      if (!area) throw new Error('No photo to mark up');
      await tab.mouse.move(area.x + area.width * 0.2, area.y + area.height * 0.2);
      await tab.mouse.down();
      await tab.mouse.move(area.x + area.width * 0.6, area.y + area.height * 0.6, { steps: 6 });
      await tab.mouse.up();
      await app.getByTestId('markup-next').click();
      await app.getByTestId('markup-canvas').waitFor({ state: 'detached' });
      await settle(900);
      await seen('mark-up').getByText('Edit Marks').waitFor();
      await app.getByText(/^Draft/).last().waitFor();
      await shot('99n9-new-item-from-photo');
      await seen('item-more').click();
      await seen('remove').click();
      await settle(600);
      await app.getByTestId('back').last().click();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-5').waitFor();
      await settle();
    });
    await step('New: a company\'s whole list goes to someone else at once, and a list goes out as a request for pricing', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await app.getByRole('tab', { name: 'Assigned To' }).click();
      await app.getByTestId(/^group-/).filter({ hasText: 'Volcano Stone' }).first().click();
      await seen('list-more').click();
      await app.getByTestId('list-reassign').click();
      await app.getByText(/^Assign .* To$/).waitFor();
      await settle(500);
      await shot('99na-give-all');
      await app.getByRole('button', { name: 'Cancel' }).last().click();
      await settle(400);
      await app.getByTestId('select-done').click();
      await app.getByTestId('back').last().click();
      await app.getByRole('tab', { name: 'Location' }).click();
      await app.getByTestId('tab-send').last().click();
      await app.getByTestId('make-list').last().click();
      await app.getByTestId('export-pricing').scrollIntoViewIfNeeded();
      await app.getByTestId('export-pricing').click();
      await settle(300);
      await shot('99nb-pricing-switch');
      await app.getByTestId('export-preview').click();
      await app.getByTestId('list-preview').waitFor();
      await settle(900);
      await shot('99nc-request-for-pricing');
      await app.getByTestId('preview-done').click();
      await app.getByTestId('list-preview').waitFor({ state: 'detached' });
      await app.getByTestId('export-cancel').click().catch(() => undefined);
      await settle(400);
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: a company says it is done: To Check on the job, and Complete answers it', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      // SMS Carpentry marked two of its items done from its page.
      await app.getByTestId('open-to-check').waitFor();
      await app.getByTestId('open-to-check').getByText('2', { exact: true }).waitFor();
      await settle(400);
      await shot('99-to-check-banner');
      await app.getByTestId('open-to-check').click();
      await app.getByText('To Check', { exact: true }).first().waitFor();
      await settle(400);
      await shot('99a-to-check-list');
      await app.locator('[data-testid^="open-item-"]').first().click();
      await app.getByText(/^SMS Carpentry marked it done on /).waitFor();
      await settle(400);
      await shot('99b-to-check-item');
      await app.getByTestId('mark-complete').click();
      await app.getByText('Complete', { exact: true }).first().waitFor();
      await app.getByTestId('back').last().click();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await app.getByTestId('open-to-check').getByText('1', { exact: true }).waitFor();
      await settle();
    });
    await step('New: a confirmed item shows Confirmed and its time on its row', async () => {
      await app.getByTestId('search').last().fill('cabinet hardware');
      await app.getByText('Install cabinet hardware').first().waitFor();
      await app.getByText('Confirmed', { exact: true }).first().waitFor();
      if (on('hours')) await app.getByText(/2 hours/).first().waitFor();
      else if ((await app.getByText(/\d+(\.\d+)? hours?\b/).count()) !== 0) throw new Error('The row still shows a time');
      await settle(300);
      await shot('99c-confirmed-row');
      await app.getByTestId('search-clear').last().click();
      await app.getByTestId('group-room-1').waitFor();
    });
    await step("New: a company's list is numbered in the order to do it, starting with what holds up the most", async () => {
      await app.getByTestId('filter').click();
      await app.getByTestId('view-done').waitFor();
      await settle(600);
      await app.getByTestId('view-group-company').click();
      await app.getByTestId('view-done').click();
      await app.getByTestId('group-company-4').waitFor();
      await settle(500);
      await app.getByTestId('group-company-4').click();
      await app.locator('[data-testid^="step-"]').first().waitFor();
      const steps = (await app.locator('[data-testid^="step-"]').allTextContents()).map((t) => t.trim());
      if (steps.length === 0 || steps.some((t, i) => t !== String(i + 1))) throw new Error(`SMS Carpentry's list is not numbered 1, 2, 3: ${steps.join(', ')}`);
      // The pocket door hardware holds up the painting after it, so it comes first.
      if ((await app.getByTestId('step-item-26').count()) > 0) {
        if ((await app.getByTestId('step-item-26').textContent())?.trim() !== '1') throw new Error('What holds up the most work is not number 1');
        await app.getByText('Holds up 1 item').first().waitFor();
      }
      await settle(400);
      await shot('99c2-company-work-order');
      // Its report card: what is open, done lately, how long it takes, what is past due, and when it last opened its page.
      await app.getByTestId('report-card').waitFor();
      if (on('visits')) await app.getByTestId('report-past-due').waitFor();
      else {
        // Switched off: nothing is past a visit, so the card says what is not confirmed yet instead.
        if ((await app.getByTestId('report-past-due').count()) !== 0) throw new Error('The report card still counts what is past its visit');
        await app.getByTestId('report-unconfirmed').waitFor();
      }
      if (!/^\d+$/.test(((await app.getByTestId('report-open').textContent()) ?? '').replace(/\D+$/, '').replace(/^\D+/, ''))) throw new Error('The report card does not count the open work');
      await app.getByTestId('report-opened').getByText(/^Opened their page|^Has not opened their page/).waitFor();
      await app.getByTestId('back').last().click();
      await app.getByTestId('filter').click();
      await app.getByTestId('view-done').waitFor();
      await settle(500);
      await app.getByTestId('view-standard').click();
      await app.getByTestId('view-done').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: the photo opens full screen, and pages to the next one', async () => {
      await app.getByTestId('search').last().fill('upper cabinets');
      await app.getByText('Set upper cabinets').first().waitFor();
      await settle(300);
      await app.getByText('Set upper cabinets').first().click();
      await app.getByTestId('item-photo').waitFor();
      await settle(500);
      await app.getByTestId('item-photo').click();
      await app.getByTestId('viewer-done').waitFor();
      await app.getByRole('img', { name: /^Photo/ }).first().waitFor();
      await settle(500);
      await shot('99c3-photo-viewer');
      await app.getByTestId('viewer-done').click();
      await app.getByTestId('viewer-done').waitFor({ state: 'detached' });
      await app.getByTestId('back').last().click();
      await settle(400);
      await app.getByTestId('search-clear').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: a sheet with changes asks before they are thrown away', async () => {
      await app.getByTestId('more').last().click();
      await app.getByTestId('edit-job').waitFor();
      await settle(350);
      await app.getByTestId('edit-job').click();
      await app.getByTestId('edit-job-name').waitFor();
      await settle(600);
      await app.getByTestId('edit-job-name').fill('Sample Job Renamed');
      await app.getByTestId('edit-job-cancel').click();
      await app.getByRole('button', { name: 'Discard Changes' }).waitFor();
      await settle(400);
      await shot('99c4-discard-changes');
      await app.getByRole('button', { name: 'Keep Editing' }).click();
      await settle(400);
      if ((await app.getByTestId('edit-job-name').inputValue()) !== 'Sample Job Renamed') throw new Error('Keep Editing lost what was typed');
      await app.getByTestId('edit-job-cancel').click();
      await app.getByRole('button', { name: 'Discard Changes' }).click();
      await app.getByTestId('edit-job').waitFor({ state: 'detached' });
      await settle(500);
      if ((await app.getByText('Sample Job Renamed').count()) > 0) throw new Error('Discard Changes kept the new name');
    });
    await step('New: every company has its page, and the link goes on its list', async () => {
      await app.getByTestId('tab-send').last().click();
      await app.getByTestId('send-job').waitFor();
      await app.getByText('Company Pages', { exact: true }).waitFor();
      await settle(400);
      await shot('99d-company-pages');
      // Nudge: SMS Carpentry has not opened its page in more than a week.
      await app.getByTestId('nudge-company-4').getByText(/^Has not opened their page in \d+ days$/).waitFor();
      await app.getByTestId('page-company-0').click();
      await app.getByRole('dialog').getByRole('button', { name: 'Text the Link' }).waitFor();
      await app.getByRole('dialog').getByRole('button', { name: 'Copy the Link' }).click();
      await app.getByText(/^Link copied$|^The link did not copy/).first().waitFor();
      // The text that goes with its list carries the link: on the preview, the sample page.
      await app.getByTestId('send-company-0').click();
      await app.getByTestId('message-text').getByText(/punch-list\.expo\.app\/c#sample/).waitFor();
      await settle(400);
      await shot('99e-link-in-text');
      await app.getByTestId('preview-done').click();
      await app.getByTestId('list-preview').waitFor({ state: 'detached' });
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step("New: the job's station puts every company's list on a tablet or a TV, and turns off", async () => {
      await menu('job-station');
      await app.getByTestId('station-sheet').waitFor();
      await app.getByTestId('station-on').waitFor();
      await settle(400);
      await shot('99f-station-off');
      await app.getByTestId('station-on').click();
      await app.getByTestId('station-code').waitFor();
      await settle(400);
      await shot('99g-station-on');
      await app.getByTestId('station-copy').click();
      await app.getByText(/^Link copied$|^The link did not copy/).first().waitFor();
      await app.getByTestId('station-copy-tv').click();
      await app.getByText(/^TV link copied$|^The link did not copy/).first().waitFor();
      // A new link, then off: the station asks first each time.
      await app.getByTestId('station-new').click();
      await app.getByRole('button', { name: 'Make a New Link', exact: true }).last().click();
      await app.getByText('New link made. The old one no longer works.').waitFor();
      await app.getByTestId('station-off').click();
      await app.getByRole('button', { name: 'Turn Off the Station', exact: true }).last().click();
      await app.getByText('The station is off').waitFor();
      await app.getByTestId('station-on').waitFor();
      await app.getByTestId('station-done').click();
      await app.getByTestId('station-sheet').waitFor({ state: 'detached' });
      await settle(500);
    });
    if (on('ownerPage')) {
      await step("New: the owner's page: made for the owner by name, its link copied, this week's update written by Claude, and turned off", async () => {
        await menu('owner-page');
        await app.getByTestId('owner-sheet').waitFor();
        await app.getByTestId('owner-make').waitFor();
        await settle(400);
        await shot('99g2-owner-off');
        await app.getByTestId('owner-name').last().fill('Karen');
        await app.getByTestId('owner-make').click();
        await app.getByTestId('owner-copy').waitFor();
        await app.getByText('They have not opened it yet.').waitFor();
        await settle(400);
        await shot('99g3-owner-on');
        await app.getByTestId('owner-copy').click();
        await app.getByText(/^Link copied$|^The link did not copy/).first().waitFor();
        // A new name is kept on the link.
        await app.getByTestId('owner-name').last().fill('Karen Lee');
        await app.getByTestId('owner-name').last().press('Enter');
        await app.getByText('For Karen Lee').waitFor();
        // This week's update: Claude writes it from the list, to read and change before it goes.
        await app.getByTestId('owner-update').click();
        await app.getByTestId('owner-sheet').waitFor({ state: 'detached' });
        await app.getByTestId('owner-update-body').waitFor({ timeout: 20_000 });
        if (!/^Hi Karen Lee,/.test(await app.getByTestId('owner-update-body').last().inputValue())) throw new Error("The update is not to the owner by name");
        const asked = (await tab.mainFrame().childFrames()[0]?.evaluate(() => (window as unknown as { __asked?: { input: string }[] }).__asked)) ?? [];
        const week = asked.filter((q) => /to the owner of the house/.test(q.input)).pop()?.input ?? '';
        if (!/Name trades, never companies/.test(week) || /SMS Carpentry|Triple H/.test(week)) throw new Error('The update was asked with company names in it');
        await settle(500);
        await shot('99g4-owner-update');
        await app.getByTestId('owner-update-copy').click();
        await app.getByText(/^Update copied$|^It did not copy/).first().waitFor();
        await app.getByTestId('back').last().click();
        await app.getByTestId('group-room-1').waitFor();
        await settle(400);
        await menu('owner-page');
        await app.getByTestId('owner-off').waitFor();
        await settle(400);
        await app.getByTestId('owner-off').click();
        await app.getByRole('button', { name: "Turn Off the Owner's Page", exact: true }).last().click();
        await app.getByText("The owner's page is off").waitFor();
        await app.getByTestId('owner-make').waitFor();
        await app.getByTestId('owner-done').click();
        await app.getByTestId('owner-sheet').waitFor({ state: 'detached' });
        await settle(500);
      });
    } else {
      await step("New: the Owner's Page is switched off: it is not on the job's menu, and the Job Station still is", async () => {
        await seen('more').click();
        await app.getByTestId('job-station').waitFor();
        await settle(350);
        if ((await app.getByTestId('owner-page').count()) !== 0) throw new Error("The job's menu still has the Owner's Page");
        if ((await app.getByText("Owner's Page", { exact: true }).count()) !== 0) throw new Error("The job's menu still says Owner's Page");
        await shot('99g2-menu-without-owner-page');
        // Out of the menu by way of the station, which is still there.
        await app.getByTestId('job-station').click();
        await app.getByTestId('station-sheet').waitFor();
        await settle(300);
        await app.getByTestId('station-done').click();
        await app.getByTestId('station-sheet').waitFor({ state: 'detached' });
        await settle(500);
      });
    }
    await step("New: Activity sums up what the companies did on their pages this week, the ones that need an answer first", async () => {
      await menu('activity');
      await app.getByTestId('company-summary').waitFor();
      await settle(400);
      await app.getByTestId('company-summary-ask').click();
      await app.getByTestId('company-summary-0').waitFor({ timeout: 20_000 });
      await app.getByTestId('company-summary-0').getByText('Needs an Answer').waitFor();
      await settle(400);
      await shot('99g5-company-summary');
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: Job Setup: type locations in at the end of each level, add a level, rename it, move it, and move a location', async () => {
      await menu('job-setup');
      const row = (name: string | RegExp) => app.getByTestId(/^setup-location-/).filter({ hasText: name });
      const level1 = app.getByTestId('add-to-Level 1');
      await level1.waitFor();
      await settle();
      await shot('99h-setup-locations');
      // Typed at the end of a level, like a line of the room list; Return keeps going.
      await level1.fill('mudroom');
      await level1.press('Enter');
      await row(/^Mudroom$/).waitFor();
      await level1.fill('kitchen 109');
      await level1.press('Enter');
      await app.getByTestId('add-to-Level 1-problem').getByText('Kitchen 109 is already a location on this job.').waitFor();
      await level1.fill('');
      // A new level, its first location, then a new name and a place higher up.
      await app.getByTestId('add-level').fill('level 4');
      await app.getByTestId('add-level').press('Enter');
      await app.getByTestId('add-to-Level 4').fill('Loft 401');
      await app.getByTestId('add-to-Level 4').press('Enter');
      await row('Loft 401').waitFor();
      await settle(300);
      await app.getByTestId('level-Level 4').click();
      await app.getByRole('button', { name: 'Rename Level', exact: true }).last().click();
      await app.getByTestId('field-level').waitFor();
      await settle(600);
      await app.getByTestId('field-level').fill('level 2');
      await app.getByText('Level 2 is already a level on this job.').waitFor();
      await app.getByTestId('field-level').fill('roof level');
      await shot('99i-level');
      await app.getByTestId('level-save').click();
      await app.getByText('Renamed Level 4 to Roof Level').waitFor();
      await app.getByTestId('level-Roof Level').waitFor();
      await settle(500);
      const order = async () => (await app.getByTestId(/^add-to-[^-]*$/).evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).filter((t) => t !== 'add-to-Level 1-problem');
      const before = await order();
      await app.getByTestId('level-Roof Level').click();
      await app.getByRole('button', { name: 'Move Up', exact: true }).last().click();
      await settle(500);
      const after = await order();
      const at = (list: (string | null)[]) => list.indexOf('add-to-Roof Level');
      if (at(after) !== at(before) - 1 || after[at(after) + 1] !== before[at(before) - 1]) throw new Error(`Move Up left the levels in this order: ${after.join(', ')}`);
      // A location moved to another level goes to the end of it; the level left empty goes.
      await row('Loft 401').click();
      await app.getByTestId('pick-location-level').waitFor();
      await settle(600);
      await app.getByTestId('pick-location-level').click();
      await app.getByRole('button', { name: 'Level 2', exact: true }).click();
      await settle(400);
      await shot('99j-location-level');
      await app.getByTestId('location-save').click();
      await app.getByText('Moved Loft 401 to Level 2').waitFor();
      await app.getByTestId('add-to-Roof Level').waitFor({ state: 'detached' });
      await settle(500);
      await shot('99k-setup-after');
    });
    await step('New: read the plans from a PDF, check what Claude found, and add it', async () => {
      await app.getByTestId('read-plans').click();
      await app.getByTestId('plans-pdf').waitFor();
      await settle(600);
      await shot('99l-read-plans');
      const chooser = tab.waitForEvent('filechooser');
      await app.getByTestId('plans-pdf').click();
      await (await chooser).setFiles(plansPath);
      await app.getByTestId('plans-working').waitFor();
      await settle(300);
      await shot('99m-reading');
      await app.getByTestId('plans-summary').waitFor({ timeout: 30_000 });
      // Claude was given the PDF's text with where each piece sits, and the job's levels.
      const asked = await tab.mainFrame().childFrames()[0]?.evaluate(() => (window as unknown as { __plansAsked?: { input: string; images: number } }).__plansAsked);
      if (!asked || !/\n\d+,\d+ KITCHEN\n/.test(asked.input) || !asked.input.includes('PANTRY') || asked.images !== 0) throw new Error(`Claude was not given the PDF's text: ${asked?.input.slice(-300)}`);
      if (!asked.input.includes('The job already has these levels: Level 1, Level 2')) throw new Error("Claude was not told the job's levels");
      const plansRow = (label: string) => app.getByTestId(`plans-row-${label}`);
      await plansRow('Garage 101').waitFor();
      await plansRow('Kitchen 109').getByText('On the job already').waitFor();
      await plansRow('Mudroom 120').getByText('Fills in Mudroom, on the job already').waitFor();
      await app.getByText('The third floor sheet was hard to read: check its rooms.').waitFor();
      await app.getByTestId('plans-add').getByText('Add 6').waitFor();
      await settle(400);
      await shot('99n-plans-read');
      // Leave one out, fix a name, and take the address from the title block.
      await plansRow('Bunk Room 303').click();
      await app.getByTestId('plans-add').getByText('Add 5').waitFor();
      await app.getByTestId('plans-row-Master Closet-fix').click();
      await app.getByTestId('field-fix-location').waitFor();
      await settle(600);
      await app.getByTestId('field-fix-location').fill('Kitchen 109');
      await app.getByText('Kitchen 109 is already a location on this job.').waitFor();
      await app.getByTestId('field-fix-location').fill('master closet 208');
      await app.getByTestId('fix-done').click();
      await plansRow('Master Closet 208').waitFor();
      await app.getByTestId('plans-use-address').click();
      await app.getByTestId('plans-add').getByText('Add 6').waitFor();
      await settle(400);
      await shot('99o-plans-checked');
      await app.getByTestId('plans-add').click();
      await app.getByText('4 locations added and 1 filled in from the plans. Level 2 floor plan is in Plans.').waitFor();
      // Then the usual work from the templates for the new locations: the bathroom's tasks and the bedroom's.
      await app.getByTestId('plans-tasks-summary').waitFor();
      await app.locator('[data-testid^="plans-template-"]').first().getByText(/^\d+ tasks in \d+ locations$/).waitFor();
      await settle(400);
      await shot('99o2-usual-work');
      await app.getByTestId('plans-tasks-add').click();
      await app.getByText(/^Added \d+ items from the templates$/).waitFor();
      await settle(400);
      if ((await app.getByTestId('field-job-address').inputValue()) !== '412 Bay Isles Road, Longboat Key, Florida 34228') throw new Error("The job's address did not come from the plans");
      // Among the job's own, in the plans' walk order: the garage just ahead of Living 107, its
      // neighbor on the plans (the job's own order stays as it was), and the outside areas last.
      await app.getByTestId(/^setup-location-/).filter({ hasText: 'Master Closet 208' }).waitFor();
      if ((await app.getByTestId(/^setup-location-/).filter({ hasText: 'Bunk Room 303' }).count()) !== 0) throw new Error('A location left out was added');
      const labels = (await app.getByTestId(/^setup-location-/).allInnerTexts()).map((t) => t.trim());
      const garage = labels.indexOf('Garage 101');
      if (garage < 0 || labels[garage + 1] !== 'Living 107') throw new Error(`The garage is not just ahead of Living 107: ${labels.slice(0, 8).join(', ')}`);
      if (labels[labels.length - 1] !== 'Dock') throw new Error(`The outside areas are not last: ${labels.slice(-3).join(', ')}`);
      await settle(400);
      await shot('99p-plans-added');
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
      await shot('99q-job-from-plans');
    });
    await step('New: the floor plan read from the plans is kept in Plans, and an item is pinned on it', async () => {
      await menu('plans');
      await app.getByTestId('plan-sheets').waitFor();
      await app.getByTestId('plan-sheets').getByText('Level 2', { exact: true }).click();
      await app.getByTestId('plan-image').waitFor();
      await settle(600);
      await shot('99q1-plans-level-2');
      // An item on Level 2 that is not pinned yet: tap it, then the plan where it is.
      await app.locator('[data-testid^="place-"]').first().click();
      await app.getByTestId('placing').waitFor();
      const plan = await app.getByTestId('plan-image').boundingBox();
      if (!plan) throw new Error('No plan to pin on');
      await tab.mouse.click(plan.x + plan.width * 0.4, plan.y + plan.height * 0.5);
      await app.getByText(/^Pinned .+ on Level 2 Floor Plan$/).waitFor();
      await app.getByTestId('pin-open').waitFor();
      await settle(400);
      await shot('99q2-pinned');
      await seen('back').click();
      await seen('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: a plan is added from a PDF file: pick the pages, say each one\'s level, then change a level', async () => {
      await menu('plans');
      await app.getByTestId('plan-sheets').waitFor();
      await seen('add-plan').click();
      const chooser = tab.waitForEvent('filechooser');
      await app.getByRole('button', { name: 'Choose a File (PDF or Picture)' }).click();
      await (await chooser).setFiles(setPath);
      await app.getByTestId('page-3').waitFor({ timeout: 20_000 });
      await app.getByTestId('page-3').locator('img').first().waitFor({ timeout: 20_000 });
      await app.getByTestId('page-2').click();
      await app.getByTestId('page-3').click();
      await settle(500);
      await shot('99q3-pick-the-pages');
      await app.getByTestId('pages-add').click();
      await app.getByText('Which Level Is Page 2?').waitFor({ timeout: 20_000 });
      await settle(500);
      await shot('99q4-which-level');
      await app.getByRole('button', { name: 'Level 2', exact: true }).last().click();
      await app.getByText('Which Level Is Page 3?').waitFor();
      await settle(500);
      await app.getByRole('button', { name: 'Level 1', exact: true }).last().click();
      await app.getByText('Which Level Is Page 3?').waitFor({ state: 'detached' });
      await app.getByTestId('plan-image').waitFor();
      await app.getByTestId('plan-sheets').getByText('Level 2 (2)', { exact: true }).waitFor();
      await settle(900);
      await shot('99q5-plan-from-file');
      await seen('plan-more').click();
      await app.getByTestId('plan-level').click();
      await app.getByText('Which Level Is It?').waitFor();
      await settle(500);
      await app.getByRole('button', { name: 'Level 2', exact: true }).last().click();
      await app.getByText('Moved the plan to Level 2').waitFor();
      await settle(400);
      await seen('back').click();
      await seen('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: a location is renamed from its own list, and from the job by holding it down', async () => {
      await seen('group-room-1').click();
      await seen('list-more').click();
      await app.getByTestId('list-edit-location').click();
      await app.getByTestId('field-location').waitFor();
      await settle(600);
      const was = await app.getByTestId('field-location').inputValue();
      await shot('99q6-edit-location');
      await app.getByTestId('field-location').fill('Test Kitchen 109');
      await app.getByTestId('location-save').click();
      await app.getByText('Saved Test Kitchen 109').waitFor();
      await settle(500);
      await app.getByTestId('back').last().click();
      await seen('group-room-1').getByText('Test Kitchen', { exact: false }).first().waitFor();
      await settle(500);
      const row = await seen('group-room-1').boundingBox();
      if (!row) throw new Error('No location to hold');
      await tab.mouse.move(row.x + row.width / 2, row.y + row.height / 2);
      await tab.mouse.down();
      await tab.waitForTimeout(900);
      await tab.mouse.up();
      await app.getByTestId('field-location').waitFor();
      await settle(600);
      await app.getByTestId('field-location').fill(was);
      await app.getByTestId('location-save').click();
      await app.getByText(`Saved ${was}`).waitFor();
      await settle(500);
    });
    /** What Claude was asked last about a task, found by words in its question. */
    const lastAsked = async (words: string) => {
      const all = (await tab.mainFrame().childFrames()[0]?.evaluate(() => (window as unknown as { __asked?: { input: string; images: number; tier: string }[] }).__asked)) ?? [];
      return [...all].reverse().find((a) => a.input.includes(words)) ?? null;
    };
    await step('New: Say It: what is said becomes items to check, one on the list already is left out, and one with no location goes where it is put', async () => {
      await menu('say-it');
      await app.getByTestId('say-words').waitFor();
      await settle(600);
      await shot('99r-say-it');
      await app.getByTestId('say-words').fill('The cabinet door left of the hood rubs. Caulk the window sill by the sink, Triple H. Hang a mirror over the vanity once the owner picks one.');
      await app.getByTestId('say-make').click();
      await app.getByTestId('say-working').waitFor();
      await app.getByTestId('say-summary').waitFor({ timeout: 30_000 });
      const asked = await lastAsked('said what is left to do');
      if (!asked || !asked.input.includes('What they said: "The cabinet door left of the hood rubs.') || !asked.input.includes('- Kitchen 109') || !asked.input.includes('- SMS Carpentry (Carpentry)') || asked.tier !== 'default' || asked.images !== 0) {
        throw new Error(`Claude was not asked Say It with the job: ${asked?.input.slice(0, 400)}`);
      }
      await app.getByTestId('say-row-0').getByText(/Already on the list: item 16/).waitFor();
      if ((await app.getByTestId('say-row-0').getAttribute('aria-checked')) !== 'false') throw new Error('An item on the list already was not left out');
      await app.getByTestId('say-row-1').getByText('Kitchen 109 · Triple H Painting').waitFor();
      await app.getByTestId('say-row-2').getByText('No location · No one yet · Waiting on Owner').waitFor();
      await app.getByTestId('say-add').getByText('Add 2').waitFor();
      await settle(400);
      await shot('99s-say-review');
      // The mirror goes in Bathroom 116.
      await app.getByTestId('say-row-2-fix').click();
      await app.getByTestId('say-fix-room').waitFor();
      await settle(600);
      await app.getByTestId('say-fix-room').click();
      await app.getByRole('button', { name: 'Bathroom 116', exact: true }).click();
      await settle(400);
      await app.getByTestId('say-fix-done').click();
      await app.getByTestId('say-row-2').getByText('Bathroom 116 · No one yet · Waiting on Owner').waitFor();
      await app.getByTestId('say-add').click();
      await app.getByText('Added 2 items. 1 is a draft to finish.').waitFor();
      await app.getByTestId('group-room-1').waitFor();
      await settle(500);
      // One line in Activity.
      await menu('activity');
      await app.getByText(/said 2 items/).first().waitFor();
      await settle(300);
      await shot('99t-said-activity');
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: a new item: Claude says it repeats one on the list, the standard title is offered, a vague title is pointed out, and Recent leads Assigned To', async () => {
      await app.getByTestId('group-room-1').click();
      await app.getByTestId('new-item-row').waitFor();
      await settle();
      await app.getByTestId('new-item-row').click();
      await app.getByTestId('field-title').waitFor();
      await settle(700);
      await app.getByTestId('pick-assigned').click();
      await app.getByTestId('picker').getByText('Recent', { exact: true }).waitFor();
      await settle(400);
      await shot('99u-recent-assignees');
      await app.getByTestId('picker-cancel').click();
      await settle(500);
      // The same thing said another way.
      await app.getByTestId('field-title').fill('cabinet door rubs');
      await app.getByTestId('field-description').click();
      await app.getByTestId('duplicate-note').getByText(/Claude says this is the same as item 16, Adjust cabinet door\./).waitFor({ timeout: 15_000 });
      const same = await lastAsked('Is it the same work as one already on the list');
      if (!same || !same.input.includes('The new item: Cabinet door rubs') || !same.input.includes('- #16 Adjust cabinet door') || same.tier !== 'quick') throw new Error(`Claude was not asked about the same work: ${same?.input.slice(0, 300)}`);
      await settle(300);
      await shot('99v-same-work');
      // A standard title in other words, at once.
      await app.getByTestId('field-title').fill('cover outlet install');
      await app.getByTestId('field-description').click();
      await app.getByTestId('standard-note').getByText(/The standard title is Install outlet cover\./).waitFor();
      await app.getByTestId('standard-use').click();
      await settle(300);
      if ((await app.getByTestId('field-title').inputValue()) !== 'Install outlet cover') throw new Error('Use It did not put in the standard title');
      // Said another way: Claude knows the standard title.
      await app.getByTestId('field-title').fill('switch cover missing');
      await app.getByTestId('field-description').click();
      await app.getByTestId('standard-note').getByText(/The standard title is Install switch plate\./).waitFor({ timeout: 15_000 });
      // What it waits on: Claude picks from the open items in the location.
      await app.getByTestId('waits-on-note').getByText(/^Claude says it waits on #\d+ /).waitFor({ timeout: 15_000 });
      const waits = await lastAsked('Does it have to wait for any of the other open items');
      if (!waits || !waits.input.includes('Open in the same location:') || waits.tier !== 'quick') throw new Error('Claude was not asked what it waits on');
      await settle(300);
      await shot('99w-standard-title');
      // Too vague to send a company.
      await app.getByTestId('field-title').fill('fix it');
      await app.getByTestId('field-description').click();
      await app.getByTestId('vague-note').waitFor();
      await settle(300);
      await shot('99x-vague');
      // Saved anyway, it repeats item 16: Find Duplicates finds it.
      await app.getByTestId('field-title').fill('cabinet door rubs');
      await app.getByTestId('field-description').click();
      await app.getByTestId('duplicate-note').waitFor();
      await app.getByTestId('save').click();
      await app.getByText(/^Saved (as a draft|Cabinet door rubs) in Kitchen 109$/).waitFor();
      await settle(500);
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: material: ordered waits on the delivery, on site is ready again, with a photo of it', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').click();
      const row = app.getByTestId(/^item-/).filter({ hasText: 'Adjust cabinet door' }).first();
      await row.click();
      await seen('item-details').scrollIntoViewIfNeeded();
      await seen('item-details').click();
      await seen('field-material').scrollIntoViewIfNeeded();
      await settle(300);
      await shot('9a1-details');
      await seen('field-material').click();
      await app.getByTestId('material-sheet').waitFor();
      await app.getByTestId('material-sheet').getByRole('tab', { name: 'Ordered' }).click();
      await app.getByTestId('material-what').fill('Sconce, aged brass');
      await app.getByTestId('material-expected').fill('2027-01-04');
      await app.getByTestId('material-tracking').fill('1Z999AA10123456784');
      await app.getByTestId('material-track').waitFor();
      await settle(400);
      await shot('9a2-material-ordered');
      await app.getByTestId('material-done').click();
      await app.getByTestId('material-sheet').waitFor({ state: 'detached' });
      await seen('field-material').getByText(/Ordered, expected January.4/).waitFor();
      await app.getByTestId('back').last().click();
      await row.getByText(/On Material Delivery · Ready by January.4/).waitFor();
      await settle(400);
      await shot('9a3-material-row');
      // A photo of it on site: the item says so by itself, and is ready.
      await row.click();
      await seen('item-details').click();
      await seen('field-material').click();
      await app.getByTestId('material-sheet').getByRole('tab', { name: 'On Site' }).click();
      await app.getByTestId('material-photo').click();
      await app.getByTestId('shutter').waitFor();
      await app.getByText(/A photo of the material on site/).waitFor();
      await takePhoto();
      await app.getByTestId('markup-next').click();
      await app.getByTestId('markup-canvas').waitFor({ state: 'detached' });
      await seen('item-photo-material').waitFor();
      await settle(500);
      await shot('9a4-material-photo');
      await app.getByTestId('back').last().click();
      await row.getByText(/Material on site/).waitFor();
      await row.getByText('Ready', { exact: true }).waitFor();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: damage: who is responsible and what it costs, then the back charge as a page', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await menu('job-setup');
      await seen('field-supervision').scrollIntoViewIfNeeded();
      await seen('field-supervision').fill('17,333.33');
      await seen('field-supervision').blur();
      await seen('field-specs').fill('Kitchen walls: Sherwin Williams Alabaster SW 7008');
      await seen('field-specs').blur();
      await settle(300);
      await shot('9b1-job-extras');
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').click();
      await app.getByTestId('item-item-2').click();
      await seen('item-details').click();
      await seen('field-damage').scrollIntoViewIfNeeded();
      await seen('field-damage').click();
      await app.getByTestId('damage-sheet').waitFor();
      await app.getByTestId('damage-company').click();
      await app.getByRole('button', { name: /Volcano Stone/ }).last().click();
      await settle(400);
      await app.getByTestId('damage-note').fill('Scratched the wall moving the slab in.');
      await app.getByTestId('damage-cost').fill('abc');
      if (!(await app.getByTestId('damage-done').isDisabled())) throw new Error('A cost that is not a number can be saved');
      await app.getByTestId('damage-cost').fill('$1,200');
      await app.getByTestId('damage-hours').fill('10');
      await app.getByTestId('damage-days').fill('2');
      const total = await app.getByTestId('damage-total').textContent();
      if (total !== '$3,800.00') throw new Error(`The back charge adds up to ${total}`);
      await settle(400);
      await shot('9b2-damage');
      await app.getByTestId('damage-done').click();
      await app.getByTestId('damage-sheet').waitFor({ state: 'detached' });
      await seen('field-damage').getByText('$3,800.00').waitFor();
      await seen('reason-missed').click();
      await settle(300);
      await shot('9b3-damage-on-item');
      await app.getByTestId('back').last().click();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await menu('damages');
      await app.getByText('$3,800.00 in all').waitFor();
      await settle(400);
      await shot('9b4-damages');
      await app.getByTestId(/^back-charge-/).first().click();
      await app.getByTestId('back-charge-sheet').getByTestId('doc-preview').getByText('Scratched the wall moving the slab in.').waitFor();
      await settle(700);
      await shot('9b5-back-charge');
      await app.getByTestId('back-charge-done').click();
      await app.getByTestId('back-charge-sheet').waitFor({ state: 'detached' });
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: Our Checks go on the list once in each location they belong in', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await menu('our-checks');
      await app.getByTestId('check-row-control-line').waitFor();
      await settle(300);
      await shot('9c1-our-checks');
      await app.getByTestId('check-stage').getByRole('tab', { name: 'Final' }).click();
      await app.getByTestId('check-row-dishwasher').click();
      await app.getByTestId('check-row-fixtures').click();
      await settle(300);
      await shot('9c2-final-checks');
      await app.getByTestId('checks-add').click();
      await app.getByRole('status').getByText(/^Added \d+ items?$/).waitFor();
      await app.getByTestId('check-row-dishwasher').getByText('On the list').waitFor();
      await settle(300);
      await shot('9c3-checks-added');
      await undo(/Added \d+ items?/);
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: one day for everything that waits on the same thing', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await app.getByRole('tab', { name: 'Waiting On' }).click();
      await app.getByTestId(/^group-waiting:/).first().click();
      await app.getByTestId('holdup-expected').fill('2027-01-11');
      await app.getByRole('status').getByText(/expected by January.11/).waitFor();
      await app.getByText(/Ready by January.11/).first().waitFor();
      await settle(300);
      await shot('9d1-expected-by');
      await undo(/expected by January.11/);
      await app.getByTestId('back').last().click();
      await app.getByRole('tab', { name: 'Location' }).click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step("New: a company's record comes from what the app kept", async () => {
      await app.getByTestId('back').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
      await app.getByTestId('account').last().click();
      await app.getByTestId('companies').waitFor();
      await settle(350);
      await app.getByTestId('companies').click();
      await settle(500);
      await app.getByText('Volcano Stone').last().click();
      await seen('record-score').scrollIntoViewIfNeeded();
      await seen('record-damages').getByText('$3,800.00').waitFor();
      await settle(300);
      await shot('9e1-company-record');
      await seen('back').click();
      await settle(600);
      await seen('back').click();
      await settle(600);
      await app.getByTestId('tab-jobs').last().click();
      await seen('job-job-preview').waitFor();
      await settle();
    });
    await step('New: every certain duplicate merges with one tap', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      // The same thing typed twice more, as three people walking at once would.
      for (let k = 0; k < 3; k += 1) {
        await app.getByTestId('group-room-1').click();
        await app.getByTestId('new-item-row').click();
        await app.getByTestId('field-title').last().fill('Reset thermostat cover');
        await app.getByTestId('field-title').last().blur();
        await app.getByTestId('pick-assigned').last().click();
        await app.getByRole('button', { name: /SMS Carpentry/ }).last().click();
        await settle(400);
        await app.getByTestId('save').last().click();
        await settle(600);
        await app.getByTestId('back').last().click();
        await app.getByTestId('group-room-1').waitFor();
        await settle(300);
      }
      await app.getByTestId('open-duplicates').waitFor();
      await settle(300);
      await shot('9f1-duplicates-on-job');
      await app.getByTestId('open-duplicates').click();
      await app.getByTestId('dup-merge-all').waitFor();
      await app.getByText('Certain', { exact: true }).first().waitFor();
      await settle(300);
      await shot('9f2-certain');
      await app.getByTestId('dup-merge-all').click();
      await app.getByRole('button', { name: /^Merge (All \d+|It)$/ }).click();
      await app.getByText(/^Merged \d+ duplicates?\. Their photos and comments came along\.$/).waitFor();
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      if ((await app.getByTestId('open-duplicates').count()) !== 0) throw new Error('Certain duplicates are still there');
      await settle();
    });
    await step('New: two items with a photo each are two spots until someone says: their photos show side by side, and Merge All leaves them', async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await app.getByTestId('group-room-1').click();
      for (let k = 0; k < 2; k += 1) {
        await app.getByTestId('new-item-row').click();
        await app.getByTestId('field-title').last().fill('Plaster touch up');
        await app.getByTestId('field-title').last().blur();
        await app.getByTestId('pick-assigned').last().click();
        await app.getByRole('button', { name: /SMS Carpentry/ }).last().click();
        await settle(400);
        await app.getByTestId('save').last().click();
        await settle(600);
        const bare = app.getByTestId(/^item-/).filter({ hasText: 'Plaster touch up' }).filter({ has: app.getByTestId(/^add-photo-/) });
        await bare.first().getByTestId(/^add-photo-/).click();
        await takePhoto();
        await app.getByTestId('markup-next').click();
        await app.getByTestId('markup-canvas').waitFor({ state: 'detached' });
        await settle(500);
      }
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(500);
      if ((await app.getByTestId('open-duplicates').count()) !== 0) throw new Error('Two items with a photo each are called certain duplicates');
      await menu('find-duplicates');
      // The whole walk leaves other pairs with photos on the job: Claude compares one pair after another.
      await app.getByText(/^\d+ {2}Plaster touch up$/).first().waitFor({ timeout: 40_000 });
      const asked = await lastAsked('The new item: Plaster touch up');
      if (!asked || !asked.input.includes('Go by the pictures')) throw new Error('Claude did not compare the photos');
      const numbers = (await app.getByText(/^\d+ {2}Plaster touch up$/).allTextContents()).map((t) => parseInt(t, 10)).sort((x, y) => x - y);
      const tag = numbers.slice(0, 2).join('-');
      const photos = app.getByTestId(`dup-photos-${tag}`);
      await photos.waitFor();
      if ((await app.getByTestId('dup-merge-all').count()) !== 0) throw new Error('Merge All offers items with a photo each');
      await photos.scrollIntoViewIfNeeded();
      await settle(400);
      await shot('9f3-photos-side-by-side');
      await app.getByTestId(`dup-apart-${tag}`).click();
      await app.getByTestId(`dup-photos-${tag}`).waitFor({ state: 'detached' });
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
    });
    await step('New: Find Duplicates: Claude picks out the same work written twice, Merge makes it one, and Not the Same puts a pair away', async () => {
      await menu('find-duplicates');
      await app.getByTestId('dup-summary').getByText(/Claude says (one pair is|\d+ pairs are) the same work written twice/).waitFor({ timeout: 20_000 });
      await settle(400);
      await shot('99y-duplicates');
      // Merge each one that repeats item 16 (the whole walk-through typed another cabinet door earlier).
      for (let round = 0; round < 3; round += 1) {
        const merge = app.getByTestId(/^dup-merge-(16-\d+|\d+-16)$/).first();
        if ((await merge.count()) === 0) break;
        await merge.click();
        await app.getByRole('button', { name: 'Keep Item 16', exact: true }).click();
        await app.getByText(/^Merged item \d+ into item 16\.$/).first().waitFor();
        await settle(500);
        if (round === 0) await shot('99z-merged');
        // Claude looks at what is left.
        await app.getByTestId('dup-summary').getByText(/^Claude says/).waitFor({ timeout: 20_000 });
      }
      // The pairs that look alike but are different work, out of the way until asked for.
      await app.getByTestId('dup-summary').getByText(/Claude says none of the items that look alike are the same work\./).waitFor({ timeout: 20_000 });
      await app.getByTestId('dup-show-close').click();
      await app.getByText('These look alike, but Claude says they are different work.').waitFor();
      const before = await app.getByTestId(/^dup-apart-/).count();
      await app.getByTestId(/^dup-apart-/).first().click();
      await settle(400);
      if ((await app.getByTestId(/^dup-apart-/).count()) !== before - 1) throw new Error('Not the Same did not put the pair away');
      await settle(300);
      await shot('99za-not-the-same');
      // The merge is in item 16's History and the job's Activity.
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await menu('activity');
      await app.getByText(/merged #\d+ Cabinet door rubs into #16 Adjust cabinet door/).first().waitFor();
      await settle(300);
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: on a walk, several photos from the library at once, each a draft, and the walk says how it went as the camera closes', async () => {
      await app.getByTestId('group-room-1').click();
      await app.getByTestId('item-item-16').waitFor();
      await settle();
      await app.locator('[data-testid="camera"]:visible').last().click();
      await app.getByTestId('shutter').waitFor();
      await app.getByTestId('camera-say').waitFor();
      await settle(400);
      const chooser = tab.waitForEvent('filechooser');
      await app.getByTestId('camera-library').click();
      await (await chooser).setFiles([photoPath, photoPath, photoPath]);
      await app.getByText('3 photos saved as drafts. Claude fills them in').waitFor();
      await app.getByText('3 saved on this walk. Tap the photo to finish it now.').waitFor();
      await settle(400);
      await shot('99zb-library-batch');
      await app.getByTestId('camera-close').click();
      await app.getByRole('status').filter({ hasText: /^3 saved on this walk\. 3 drafts to check/ }).waitFor();
      await settle(300);
      await shot('99zc-walk-summary');
      await app.getByRole('status').getByRole('button', { name: 'Drafts' }).click();
      await app.getByTestId(/^item-/).first().waitFor();
      await settle(500);
      await app.getByTestId('back').last().click();
      await settle(400);
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: Fill In From Photo with the words: Claude sees one more thing marked on the photo, and it becomes a draft too', async () => {
      await app.getByTestId('group-room-5').click();
      // The location slides in: the camera is tapped once it is still.
      await seen('new-item-row').waitFor();
      await settle(700);
      await seen('camera').click();
      await app.getByTestId('shutter').waitFor();
      await settle(400);
      await app.getByTestId('no-photo').click();
      await app.getByTestId('field-title').waitFor();
      await settle(700);
      await app.getByTestId('add-photo').click();
      await app.getByTestId('shutter').waitFor();
      await settle(400);
      await takePhoto();
      await app.getByTestId('tool-circle').click();
      await drag([0.2, 0.2], [0.4, 0.4]);
      await drag([0.6, 0.6], [0.8, 0.8]);
      await app.getByTestId('markup-next').click();
      await app.getByTestId('field-description').waitFor();
      await settle(700);
      await app.getByTestId('field-description').fill('Door rubs, and the tub caulk is cracked too');
      await app.getByTestId('fill-in').click();
      await app.getByText('Claude sees one more thing marked on this photo').waitFor({ timeout: 15_000 });
      const fill = await lastAsked('They also said or typed: "Door rubs, and the tub caulk is cracked too"');
      if (!fill || fill.images !== 1 || fill.tier !== 'default') throw new Error('Fill In did not send the photo with the words');
      await settle(400);
      await shot('99zd-one-more-thing');
      await app.getByRole('button', { name: 'Add It as a Draft', exact: true }).click();
      await app.getByText('Added a draft to finish in Drafts.').waitFor();
      if ((await app.getByTestId('field-title').inputValue()) !== 'Install towel bar') throw new Error('Fill In did not fill in the title');
      await app.getByTestId('save').click();
      await app.getByText(/^Saved Install towel bar in Laundry 119$/).waitFor();
      await settle(500);
      // The other thing waits in Drafts, with the photo.
      await app.getByTestId('back').last().click();
      await app.getByTestId('open-unfinished').click();
      await app.getByTestId(/^item-/).filter({ hasText: 'Caulk tub surround' }).waitFor();
      await settle(400);
      await shot('99ze-the-other-draft');
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: a done photo: taken on an item, it shows as one, and Claude compares it with the photo of the problem', async () => {
      // The towel bar just saved in Laundry 119, with its marked up photo.
      await app.getByTestId('group-room-5').click();
      await app.getByTestId(/^item-/).filter({ hasText: 'Install towel bar' }).last().click();
      await app.locator('[data-testid="add-done-photo"]:visible').last().waitFor();
      await settle(500);
      await app.locator('[data-testid="add-done-photo"]:visible').last().click();
      await app.getByText('A photo of the finished work, for Install towel bar.').waitFor();
      await takePhoto();
      await app.getByTestId('markup-next').click();
      // Back on the item, the done photo shows, marked as one, and Claude says what it sees.
      await app.locator('[data-testid="item-photo-done"]:visible').waitFor();
      await app.locator('[data-testid="done-check"]:visible').getByText('Claude: The left hinge still looks loose.').waitFor({ timeout: 15_000 });
      const asked = await lastAsked('Check the work from two photos');
      if (!asked || asked.images !== 2 || !asked.input.includes('The item: Install towel bar')) throw new Error('The done check did not send both photos with the item');
      await settle(400);
      await shot('99zf0-done-photo');
      await app.getByTestId('back').last().click();
      await settle(400);
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(300);
    });
    await step('New: crop and straighten in markup: turn the photo, level it, keep a box, and its marks move with it', async () => {
      // The towel bar's photo, upright, with the circle drawn on it.
      await app.getByTestId('group-room-5').click();
      await app.getByTestId(/^item-/).filter({ hasText: 'Install towel bar' }).last().click();
      await seen('mark-up').waitFor();
      await settle(600);
      await seen('mark-up').click();
      await app.getByTestId('markup-canvas').waitFor();
      await settle(500);
      const upright = await app.getByTestId('markup-photo').boundingBox();
      if (!upright || upright.width >= upright.height) throw new Error('The towel bar photo is not upright to start');
      await app.getByTestId('markup-crop').click();
      await app.getByTestId('crop-touch').waitFor();
      await settle(400);
      // A quarter turn to the right, then leveled 3 degrees: a tap a little right of the middle of the line.
      await app.getByTestId('crop-turn').click();
      await settle(300);
      const line = await app.getByTestId('crop-level').boundingBox();
      if (!line) throw new Error('No line to level the photo');
      await tab.mouse.click(line.x + line.width * 0.6, line.y + line.height / 2);
      await app.getByTestId('crop-angle').getByText('3° right', { exact: true }).waitFor();
      // The top left corner of the box dragged in.
      const box = await app.getByTestId('crop-box').boundingBox();
      if (!box || box.width <= box.height) throw new Error('The box did not turn with the photo');
      await tab.mouse.move(box.x + 3, box.y + 3);
      await tab.mouse.down();
      await tab.mouse.move(box.x + 33, box.y + 24, { steps: 8 });
      await tab.mouse.up();
      await settle(300);
      const smaller = await app.getByTestId('crop-box').boundingBox();
      if (!smaller || smaller.width > box.width - 20 || smaller.height > box.height - 15) throw new Error('The corner did not move the box');
      await shot('99zf0b-crop');
      await app.getByTestId('crop-done').click();
      await app.getByTestId('markup-canvas').waitFor();
      await settle(500);
      const turned = await app.getByTestId('markup-photo').boundingBox();
      if (!turned || turned.width <= turned.height) throw new Error('The cropped photo did not turn');
      await shot('99zf0c-cropped');
      await app.getByTestId('markup-next').click();
      await app.getByTestId('markup-canvas').waitFor({ state: 'detached' });
      await settle(600);
      // The cropped photo is on the item in place of the one it was made from, and opens in markup turned.
      await seen('mark-up').click();
      await app.getByTestId('markup-canvas').waitFor();
      await settle(500);
      const again = await app.getByTestId('markup-photo').boundingBox();
      if (!again || again.width <= again.height) throw new Error('The item did not keep the cropped photo');
      await app.getByTestId('markup-retake').click();
      await app.getByTestId('markup-canvas').waitFor({ state: 'detached' });
      await settle(500);
      await shot('99zf0d-cropped-item');
      await app.getByTestId('back').last().click();
      await settle(400);
      await app.getByTestId('back').last().click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(300);
    });
    await step("New: a new job from another job's setup: its companies, its team and its locations", async () => {
      // Back from the job to Jobs, then New Job once Jobs is still.
      await app.getByTestId('back').last().click();
      await settle(900);
      await app.getByTestId('new-job').last().click();
      await app.getByTestId('field-job-name').fill('Guest House');
      await app.getByTestId('field-copy-from').click();
      // Sample Job North once the walk renamed it, Sample Job on fresh sample data.
      await app.getByTestId('picker').getByText(/^Sample Job( North)?$/).first().click();
      await app.getByTestId('copy-companies').waitFor();
      // Companies and the team are on to start; the locations are picked here.
      await app.getByTestId('copy-locations').click();
      await settle(300);
      await shot('99zf1-copy-from');
      await seen('save').click();
      await app.getByText('Kitchen 109').filter({ visible: true }).first().waitFor();
      await app.getByText('Mudroom 120').filter({ visible: true }).first().waitFor();
      // Its companies came too: SMS Carpentry is on it in Job Setup.
      await menu('job-setup');
      await app.getByRole('tab', { name: 'Companies' }).filter({ visible: true }).click();
      await app.getByTestId(/^setup-company-/).filter({ hasText: 'SMS Carpentry', visible: true }).first().waitFor();
      await settle(300);
      await shot('99zf2-copied-setup');
      await seen('back').click();
      await settle(300);
      await seen('back').click();
      await seen('job-job-preview').waitFor();
      await settle(300);
    });
    await step('New: Read a List: Claude reads a punch list someone else wrote, from its PDF, into items to check', async () => {
      if (!(await seen('job-job-preview').isVisible())) await seen('tab-jobs').click();
      await seen('job-job-preview').waitFor();
      await settle(800);
      await seen('job-job-preview').click();
      await seen('group-room-1').waitFor();
      await settle(500);
      await settle(400);
      await menu('read-list');
      await app.getByTestId('list-pdf').waitFor();
      await settle(400);
      await shot('99zf3-read-a-list');
      const chooser = tab.waitForEvent('filechooser');
      await app.getByTestId('list-pdf').click();
      await (await chooser).setFiles(listPath);
      // The pantry door is new; the paint by the dryer is on the list already once the walk added it.
      await app.getByText('Adjust pantry door').filter({ visible: true }).first().waitFor({ timeout: 20_000 });
      const read = await lastAsked('This is a punch list for a house being built');
      if (!read || !read.input.includes('The list:') || !read.input.includes('Pantry door sticks at the top.')) throw new Error('Read a List did not send the text of the PDF');
      await settle(400);
      await shot('99zf4-list-read');
      await app.getByTestId('say-add').last().click();
      await app.getByText(/^Added \d+ items?\./).waitFor();
      await seen('group-room-1').waitFor();
      await settle(1500);
      // Rows copied from a spreadsheet: each row an item, the columns known by their names.
      await menu('read-list');
      await app.getByTestId('say-words').fill('Location\tTask\tSub\nKitchen 109\tCaulk backsplash\tTriple H Painting\nMudroom\tInstall coat hooks\tSMS Carpentry');
      await app.getByTestId('say-make').click();
      await app.getByText('Install coat hooks').filter({ visible: true }).first().waitFor();
      await settle(400);
      await shot('99zf4b-spreadsheet-rows');
      await app.getByTestId('say-add').last().click();
      // On a quick run the list's PDF added two as well, and its toast can still be up.
      await app.getByText('Added 2 items.').last().waitFor();
      await seen('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: a company from an email signature: Claude fills in the company, its trade and its people', async () => {
      await menu('job-setup');
      await app.getByRole('tab', { name: 'Companies' }).filter({ visible: true }).click();
      await seen('add-company').click();
      await app.getByTestId('company-signature').waitFor();
      await settle(500);
      await app.getByTestId('company-signature').click();
      await app.getByTestId('field-signature').fill('Rosa Diaz\nIsland Paint Company\n941-555-0141 | rosa@islandpaint.example');
      await app.getByTestId('company-signature-read').click();
      await app.getByTestId('company-person-0').waitFor({ timeout: 15_000 });
      if ((await app.getByTestId('field-new-company').inputValue()) !== 'Island Paint Company') throw new Error('The company name was not filled in');
      await app.getByText('Painting', { exact: true }).first().waitFor();
      const asked = await lastAsked("Read a company's details");
      if (!asked || !asked.input.includes('Rosa Diaz') || asked.images !== 0) throw new Error('The signature did not go to Claude');
      await settle(400);
      await shot('99zf5-company-from-signature');
      await app.getByTestId('company-add').click();
      await app.getByText('Island Paint Company added to the job, with 2 people to get its lists').waitFor();
      await settle(400);
      await seen('back').click();
      await seen('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: the Sample Job: Add the Sample Job, in Me, adds a whole job to try everything on, with photos, marks and comments, and it deletes like any other job', async () => {
      // To Jobs first, which stays underneath the job, hidden. The preview job is named Sample Job,
      // or Sample Job North by now. Jobs no longer has the button; Me does.
      if (!(await seen('job-job-preview').isVisible())) await app.getByTestId('tab-jobs').last().click();
      await settle(600);
      if (!(await seen('job-job-preview').isVisible())) await app.getByTestId('tab-jobs').last().click();
      await seen('job-job-preview').waitFor();
      if ((await app.getByTestId('add-sample-job').filter({ visible: true }).count()) !== 0) throw new Error('Add the Sample Job is still on Jobs');
      await app.getByTestId('account').last().click();
      await seen('add-sample-job').scrollIntoViewIfNeeded();
      await settle(400);
      await shot('99zf-me-sample-button');
      await seen('add-sample-job').click();
      await app.getByRole('dialog').getByRole('button', { name: 'Add the Sample Job' }).click();
      await app.getByText('The Sample Job is ready. Try anything on it.').waitFor({ timeout: 20_000 });
      await app.getByRole('heading', { name: /^Sample Job( 2)?$/ }).last().waitFor();
      await app.getByTestId('count-open').filter({ visible: true }).first().waitFor();
      await app.getByTestId('open-unfinished').filter({ visible: true }).waitFor();
      await settle(700);
      await shot('99zg-sample-job');
      await app.locator('[data-testid^="group-"]').filter({ hasText: 'Kitchen 109' }).filter({ visible: true }).first().click();
      const door = app.getByTestId(/^item-/).filter({ hasText: 'Adjust cabinet door' });
      await door.waitFor();
      // Its photo is there (no empty slot to take one), and its two comments.
      if ((await door.getByTestId(/^add-photo-/).count()) !== 0) throw new Error('The Sample Job item has no photo');
      await door.getByText('2', { exact: true }).waitFor();
      await settle(600);
      await shot('99zh-sample-kitchen');
      await door.click();
      await app.getByTestId('item-photo').waitFor();
      await settle(600);
      await shot('99zi-sample-item');
      // Work that takes another company too: Copy to Another Company gives that company the same
      // item as its own, photo and all, and neither is called a duplicate of the other.
      await seen('item-more').click();
      await app.getByTestId('item-copy-to').waitFor();
      await settle(350);
      await app.getByTestId('item-copy-to').click();
      await app.getByTestId('picker').waitFor();
      await settle(600);
      await shot('99zi2-copy-to');
      // Sample Cabinets has it already: everyone else is offered.
      if ((await app.getByTestId('picker').getByRole('button', { name: 'Sample Cabinets' }).count()) !== 0) throw new Error('Copy To offers the company that already has it');
      await app.getByTestId('picker').getByRole('button', { name: 'Sample Electric' }).last().click();
      await app.getByText('Copied to Sample Electric. They have it as their own item.').waitFor();
      await app.getByTestId('back').last().click();
      const doors = app.getByTestId(/^item-/).filter({ hasText: 'Adjust cabinet door' }).filter({ visible: true });
      await doors.nth(1).waitFor();
      if ((await doors.count()) !== 2) throw new Error(`The kitchen has ${await doors.count()} of the copied item, not 2`);
      // Each under its own company, each with the photo: the copy has no comments of its own.
      if ((await doors.getByTestId(/^add-photo-/).count()) !== 0) throw new Error('The copy came without its photo');
      const copied = doors.filter({ hasNotText: '2' });
      await copied.waitFor();
      await settle(500);
      await shot('99zi3-copied');
      await copied.click();
      await app.getByTestId('item-photo').last().waitFor();
      await seen('pick-assigned').getByText('Sample Electric').waitFor();
      await settle(700);
      if ((await app.getByTestId('duplicate-note').filter({ visible: true }).count()) !== 0) throw new Error('The copy is called a duplicate');
      await shot('99zi4-the-copy');
      await app.getByTestId('back').last().click();
      await app.getByTestId('back').last().click();
      await settle(500);
      await menu('delete-job');
      await app.getByRole('dialog').getByRole('button', { name: 'Delete the Job' }).click();
      await app.getByText(/^Deleted Sample Job( 2)?$/).waitFor();
      // Back on Jobs, and Me offers the Sample Job again.
      await seen('job-job-preview').waitFor();
      await app.getByTestId('account').last().click();
      await seen('add-sample-job').waitFor();
      await app.getByTestId('tab-jobs').last().click();
      await seen('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
    });
    await step('Me: the company name, Sign Out, and signing in with a code sent by email', async () => {
      await app.getByTestId('back').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
      await app.getByTestId('account').last().click();
      await app.getByTestId('account-email').getByText('jake@rossbuilt.com').waitFor();
      await app.getByTestId('account-job-job-preview').waitFor();
      await app.getByTestId('company-name').getByText('Ross Built', { exact: true }).waitFor();
      await settle(500);
      await shot('81-account');
      // The admin changes the company's name: it goes on every list.
      await app.getByTestId('company-name').click();
      await app.getByTestId('company-name-field').fill('  Ross   Built Custom Homes ');
      await app.getByTestId('company-name-save').click();
      await app.getByTestId('company-name-sheet').waitFor({ state: 'detached' });
      await app.getByTestId('company-name').getByText('Ross Built Custom Homes', { exact: true }).waitFor();
      await settle(400);
      await shot('81b-company-name');
      await app.getByTestId('sign-out').click();
      await app.getByRole('dialog').getByRole('button', { name: 'Sign Out' }).click();
      await app.getByTestId('sign-in-email').waitFor();
      await settle(600);
      await shot('82-sign-in');
      await app.getByTestId('sign-in-email').fill('Sam@RossBuilt.com');
      await app.getByTestId('sign-in-send').click();
      await app.getByTestId('sign-in-code').waitFor();
      await app.getByText('We sent a code to sam@rossbuilt.com.', { exact: true }).waitFor();
      await settle(400);
      await shot('83-sign-in-code');
      await app.getByTestId('sign-in-code').fill('123456');
      // In as Sam: only the jobs he is on, on one Jobs screen.
      await app.getByTestId('job-job-preview').waitFor();
      await settle(800);
      if ((await app.getByTestId('job-job-preview').count()) !== 1) throw new Error('Signing in opened Jobs twice');
      if ((await app.getByText('Bay Drive House').count()) !== 0) throw new Error('Sam sees a job he is not on');
      await settle(600);
      await shot('84-signed-in');
    });
    // ---------- Round 4: finding things, and being told ----------
    /**
     * Back to Jobs from wherever the last step left off: Back while the screen on top has one,
     * then the bottom bar's Jobs, which closes Me and does nothing on Jobs itself.
     */
    const toJobs = async () => {
      for (let i = 0; i < 6; i += 1) {
        const back = app.getByTestId('back').filter({ visible: true });
        if ((await back.count()) === 0) break;
        await back.last().click();
        await settle(600);
      }
      const tabs = app.getByTestId('tab-jobs').filter({ visible: true });
      if ((await tabs.count()) > 0) {
        await tabs.last().click();
        await settle(600);
      }
      // Jobs keeps what was searched for: cleared, the jobs show again.
      const clear = app.getByTestId('search-clear').filter({ visible: true });
      if ((await clear.count()) > 0) await clear.last().click();
      await app.getByTestId('job-job-preview').filter({ visible: true }).first().waitFor();
      await settle(300);
    };
    /** Something in the item's More menu. */
    /** Me, from wherever the step before ended: Today, Updates, My Items, and Starred and Recent are its first rows. */
    const toMe = async () => {
      await toJobs();
      await app.getByTestId('account').filter({ visible: true }).last().click();
      await seen('your-rows').waitFor();
      await app.getByTestId('people').waitFor();
      await settle(400);
    };
    const itemMenu = async (testId: string) => {
      await seen('item-more').click();
      await app.getByTestId(testId).waitFor();
      await settle(350);
      await app.getByTestId(testId).click();
      await settle(300);
    };
    /** The last thing Claude was asked that says this. */
    const askedOf = (said: string) =>
      app.locator('body').evaluate((_, text) => ((window as unknown as { __asked?: { input: string; tier?: string }[] }).__asked ?? []).filter((a) => typeof a.input === 'string' && a.input.includes(text)).pop() ?? null, said);
    await step('New: Search Everything on Jobs: items, comments, companies and people on every job, and a tap opens one', async () => {
      await toJobs();
      const search = app.getByTestId('search').filter({ visible: true }).last();
      await search.fill('hinges');
      await app.getByTestId('found-comment').waitFor();
      await search.fill('Gator');
      await app.getByTestId('found-company').waitFor();
      await search.fill('Rivera');
      await app.getByTestId('found-person').waitFor();
      await search.fill('zzqx');
      await app.getByTestId('search-nothing').waitFor();
      await search.fill('cabinet door');
      await app.getByTestId('found-item').waitFor();
      await settle(500);
      await shot('a1-search-everything');
      await app.getByTestId('found-item').locator('[data-testid^="found-item-"]').first().click();
      await seen('item-more').waitFor();
      await settle(400);
    });
    await step('New: Star an item from its More menu: it stays at the top of its job, and Starred and Recent keeps it with the items opened lately', async () => {
      if ((await app.getByTestId('item-more').count()) === 0) {
        await toJobs();
        await app.getByTestId('search').filter({ visible: true }).last().fill('cabinet door');
        await app.getByTestId('found-item').locator('[data-testid^="found-item-"]').first().click();
        await seen('item-more').waitFor();
      }
      await itemMenu('toggle-star');
      await app.getByText('Starred: it stays at the top of the job').waitFor();
      await toJobs();
      await app.getByTestId('job-job-preview').filter({ visible: true }).first().click();
      await app.getByTestId('starred').waitFor();
      await app.getByTestId('starred').getByText(/cabinet door/i).first().waitFor();
      await settle(500);
      await shot('a2-starred-on-job');
      await toMe();
      await seen('starred-recent').click();
      await app.getByTestId('starred-list').waitFor();
      await app.getByTestId('recent-list').waitFor();
      if ((await app.getByTestId('starred-list').locator('[data-testid^="star-"]').count()) !== 1) throw new Error('Starred does not have the one item starred');
      await settle(400);
      await shot('a2b-starred-and-recent');
      // Taken off again from the item.
      await app.getByTestId('starred-list').locator('[data-testid^="star-"]').first().click();
      await itemMenu('toggle-star');
      await app.getByText('Star taken off').waitFor();
      await toJobs();
    });
    await step("New: Today: what is to check, yours and on site, job by job, and the day's walk in walking order, each item a tap away", async () => {
      await toMe();
      await seen('today').click();
      await app.getByTestId('today-job-preview').waitFor();
      await app.getByTestId('today-job-preview').getByTestId('today-stop-0').waitFor();
      await settle(500);
      await shot('a3-today');
      // Checked off right there: it is finished today.
      const first = app.getByTestId('today-job-preview').locator('[data-testid^="check-"]').first();
      const label = await first.getAttribute('aria-label');
      const id = await first.getAttribute('data-testid');
      if (!label?.startsWith('Complete ')) throw new Error(`The first item on the walk was not open: ${label}`);
      await first.click();
      // Saved a moment after the tap, which a second tap takes back: then it says so.
      await app.getByRole('status').filter({ hasText: `Completed ${label.slice('Complete '.length)}` }).waitFor({ timeout: 10_000 });
      if (!id) throw new Error('The check has no name');
      await settle(400);
    });
    await step('New: End of Day Note: Claude writes what got done and found today for the daily log, to change and copy', async () => {
      if ((await app.getByTestId('today-job-preview').count()) === 0) {
        await toMe();
        await seen('today').click();
      }
      await app.getByTestId('day-note-job-preview').click();
      await app.getByTestId('day-note-body').waitFor({ timeout: 20_000 });
      const note = await app.getByTestId('day-note-body').inputValue();
      if (!/^Work Completed\n/.test(note) || !note.includes('Issues Found') || !note.includes('Notes')) throw new Error(`The note is not in its three parts: ${note.slice(0, 120)}`);
      const asked = await askedOf('Write the end of day note');
      // The sharp model, which the preview's Claude calls its default.
      if (!asked || !/Finished today \(\d+\):/.test(asked.input) || asked.tier !== 'default') throw new Error(`Claude was not asked about today on the sharp model: ${JSON.stringify(asked).slice(0, 300)}`);
      await settle(500);
      await shot('a4-day-note');
      await app.getByTestId('day-note-copy').click();
      await app.getByRole('status').first().waitFor();
      await settle(400);
    });
    await step('New: Updates: every job, newest first, and notifications turned on from there; off again in Me', async () => {
      await toMe();
      await seen('updates').click();
      await app.getByTestId('notify-ask').waitFor();
      // Opened from Me, so that is where its back button goes.
      await seen('back').filter({ hasText: 'Me' }).waitFor();
      await app.locator('[data-testid="update"], [data-testid="update-new"]').first().waitFor();
      await settle(500);
      await shot('a5-updates-notify');
      await app.getByTestId('notify-turn-on').click();
      await app.getByTestId('notify-ask').waitFor({ state: 'detached' });
      await toJobs();
      await app.getByTestId('account').last().click();
      const on = app.getByTestId('notify-switch');
      await on.waitFor();
      if ((await on.getAttribute('aria-checked')) !== 'true') throw new Error('Notifications are not on in Me');
      await on.scrollIntoViewIfNeeded();
      await settle(600);
      await shot('a5b-me-notifications');
      await on.click();
      await app.locator('[data-testid="notify-switch"][aria-checked="false"]').waitFor();
      // Put away on Updates once answered.
      await toMe();
      await seen('updates').click();
      await app.locator('[data-testid="update"], [data-testid="update-new"]').first().waitFor();
      if ((await app.getByTestId('notify-ask').count()) !== 0) throw new Error('Updates asks again after notifications were answered');
      await toJobs();
    });
    await step('New: a view saved with a name: one tap away on the job, back to the default with another, and removed', async () => {
      await toJobs();
      await app.getByTestId('job-job-preview').filter({ visible: true }).first().click();
      await app.getByTestId('group-room-1').waitFor();
      await app.getByTestId('filter').click();
      await app.getByTestId('view-done').waitFor();
      await settle(500);
      await app.getByTestId('filter-state-ready').click();
      await app.getByTestId('filter-company-company-4').click();
      await app.getByTestId('save-named').click();
      await app.getByTestId('named-name').fill('SMS Ready');
      await app.getByTestId('named-save').click();
      await app.getByTestId('named-SMS Ready').waitFor();
      await app.getByTestId('view-standard').click();
      await app.getByTestId('view-done').click();
      await app.getByTestId('named-chip-SMS Ready').click();
      await app.getByTestId('chip-companyIds:company-4').waitFor();
      await app.getByTestId('chip-states:ready').waitFor();
      await settle(500);
      await shot('a6-saved-view');
      await app.getByTestId('named-chip-SMS Ready').click();
      await app.getByTestId('chip-companyIds:company-4').waitFor({ state: 'detached' });
      await app.getByTestId('filter').click();
      await app.getByTestId('named-remove').click();
      await app.getByRole('dialog', { name: 'Remove a Saved View' }).getByRole('button', { name: 'SMS Ready' }).click();
      await app.getByTestId('named-SMS Ready').waitFor({ state: 'detached' });
      await app.getByTestId('view-done').click();
      await app.getByTestId('named-views').waitFor({ state: 'detached' });
      await settle(300);
    });
    await step("New: Ask Claude in View: what to show, said in words, becomes the list's filters from the job's own names", async () => {
      if ((await app.getByTestId('group-room-1').count()) === 0) {
        await toJobs();
        await app.getByTestId('job-job-preview').filter({ visible: true }).first().click();
        await app.getByTestId('group-room-1').waitFor();
      }
      await app.getByTestId('filter').click();
      await app.getByTestId('ask-find').fill('what is ready for SMS on Level 1');
      await settle(300);
      await shot('a7-ask-to-find');
      await app.getByTestId('ask-find-go').click();
      await app.getByText(/^3 filters, \d+ open items?$/).waitFor({ timeout: 15_000 });
      const asked = await askedOf("Turn it into the list's filters");
      if (!asked || !asked.input.includes('They said: "what is ready for SMS on Level 1"') || !/^Companies: .*SMS Carpentry/m.test(asked.input) || asked.tier !== 'quick') {
        throw new Error(`Claude was not asked with the words and the job's names on the quick model: ${JSON.stringify(asked).slice(0, 300)}`);
      }
      await app.getByTestId('view-done').click();
      await app.getByTestId('chip-states:ready').waitFor();
      await app.getByTestId('chip-companyIds:company-4').waitFor();
      await app.getByTestId('chip-floors:Level 1').waitFor();
      await settle(500);
      await shot('a7b-found');
      await app.getByTestId('filter-clear').last().click();
      await app.getByTestId('filter-bar').first().waitFor({ state: 'detached' });
      await settle(300);
    });
    /** Whether anything with this test name can be seen. */
    const showing = async (testId: string) => (await app.getByTestId(testId).filter({ visible: true }).count()) > 0;
    await step('New: Roles: View Only looks and comments, and a project manager sets up jobs but does not delete them', async () => {
      await toMe();
      // As Jake, the admin: the steps before may have signed in as someone else.
      await app.getByTestId('preview-as-person-jake').click();
      await app.getByText('Admin · Ross Built', { exact: true }).waitFor();
      await settle(300);
      await app.getByTestId('people').click();
      await app.getByTestId('person-person-taylor').click();
      await app.getByTestId('role-view_only').waitFor();
      await settle(400);
      await app.getByTestId('role-view_only').click();
      await app.getByText('Saved', { exact: false }).first().waitFor({ timeout: 3000 }).catch(() => undefined);
      await settle(500);
      await shot('89-role-view-only');
      await seen('back').click();
      // People groups everyone by role.
      await app.getByText('View Only', { exact: true }).first().waitFor();
      await app.getByTestId('person-person-taylor').getByText(/^View Only · Sees every job$/).waitFor();
      await app.getByTestId('person-person-taylor').click();
      await app.getByTestId('person-preview-as').click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(600);
      // As View Only: no New Job, and Jobs alone at the bottom.
      if (await showing('new-job')) throw new Error('View Only can make a job');
      if ((await showing('camera')) || (await showing('tab-send'))) throw new Error('View Only has Capture or Send');
      await shot('90-view-only-jobs');
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      if (await showing('new-item')) throw new Error('View Only can add an item');
      await app.getByTestId('group-room-1').click();
      await app.getByTestId('item-item-16').waitFor();
      await settle();
      if ((await showing('new-item-row')) || (await showing('select'))) throw new Error('View Only can add or pick items');
      await app.getByTestId('item-item-16').click();
      await app.getByTestId('item-summary').waitFor();
      await settle();
      if ((await showing('mark-complete')) || (await showing('mark-up'))) throw new Error('View Only can complete an item or mark up its photo');
      // Comments still go.
      await app.getByTestId('item-comments-row').click();
      await app.getByTestId('item-comments-input').fill('Looks good from the office.');
      await app.getByTestId('item-comments-post').click();
      await app.getByTestId('item-comments').getByText('Looks good from the office.').waitFor();
      await settle(500);
      await shot('91-view-only-item');
      await seen('back').click();
      await settle(400);
      await seen('back').click();
      await settle(400);
      await seen('back').click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
      // Back as Jake, Taylor becomes a project manager: every job, made and set up, never deleted.
      await toMe();
      await app.getByTestId('preview-as-person-jake').click();
      await app.getByText('Admin · Ross Built', { exact: true }).waitFor();
      await app.getByTestId('people').click();
      await app.getByTestId('person-person-taylor').click();
      await app.getByTestId('role-project_manager').waitFor();
      await settle(400);
      await app.getByTestId('role-project_manager').click();
      await app.getByText('Project managers see every job.').waitFor();
      await settle(400);
      await shot('92-role-project-manager');
      await app.getByTestId('person-preview-as').click();
      await app.getByTestId('new-job').waitFor();
      // Held down: Edit and Close, and no Delete.
      await app.getByTestId('job-job-preview').click({ delay: 700 });
      await app.getByRole('dialog').getByRole('button', { name: 'Close the Job' }).waitFor();
      if ((await app.getByRole('dialog').getByRole('button', { name: 'Delete the Job' }).count()) !== 0) throw new Error('A project manager can delete a job');
      await settle(400);
      await shot('93-project-manager-job');
      await app.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
      await settle(400);
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle();
      await menu('job-setup');
      await app.getByTestId('setup-tabs').waitFor();
      if ((await app.getByText('Only an admin or a project manager changes this.').count()) !== 0) throw new Error('A project manager cannot change the setup');
      await settle(400);
      await seen('back').click();
      await settle(400);
      await seen('back').click();
      await app.getByTestId('job-job-preview').waitFor();
      // Back as Jake, and Taylor a superintendent again.
      await toMe();
      await app.getByTestId('preview-as-person-jake').click();
      await app.getByText('Admin · Ross Built', { exact: true }).waitFor();
      await app.getByTestId('people').click();
      await app.getByTestId('person-person-taylor').click();
      await app.getByTestId('role-team').waitFor();
      await settle(300);
      await app.getByTestId('role-team').click();
      await settle(400);
      await seen('back').click();
      await app.getByTestId('person-person-taylor').getByText(/^Superintendent · Sees every job$/).waitFor();
      await seen('back').click();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
    });
    const toJob = async () => {
      await toJobs();
      await app.getByTestId('job-job-preview').click();
      await app.getByTestId('group-room-5').waitFor();
      await settle(500);
    };
    await step('New: Claude marks a photo and fills it in with nothing tapped, Not Right clears it, and at a company that allows it a sure one goes on the list by itself', async () => {
      const toCamera = async () => {
        await app.getByTestId('group-room-5').click();
        await seen('new-item-row').waitFor();
        await settle(700);
        await seen('camera').click();
        await app.getByTestId('shutter').waitFor();
        await settle(400);
      };
      const snap = async () => {
        const chooser = tab.waitForEvent('filechooser');
        await app.getByTestId('shutter').click();
        await (await chooser).setFiles(photoPath);
        await app.getByTestId('camera-last').waitFor();
      };
      await toJob();
      await toCamera();
      await snap();
      await app.getByTestId('camera-last').click();
      await app.getByTestId('claude-filled').getByText('Claude marked the photo and filled this in.').waitFor({ timeout: 15_000 });
      if ((await seen('field-title').inputValue()) !== 'Install towel bar') throw new Error('Claude did not fill in the title');
      if ((await app.locator('svg ellipse[stroke="#E0393E"]').count()) === 0) throw new Error('The photo has no mark on it');
      const asked = await lastAsked('The picture is ');
      if (!asked || !asked.input.startsWith('You work inside an app')) throw new Error('The rules did not go with the question');
      await settle(500);
      await shot('99zf-claude-marked');
      await app.getByTestId('claude-wrong').click();
      await app.getByText('Cleared, to fill in by hand').waitFor();
      if ((await seen('field-title').inputValue()) !== '') throw new Error('Not Right left the title');
      await app.getByRole('status').getByRole('button', { name: 'Undo' }).click();
      await settle(500);
      if ((await seen('field-title').inputValue()) !== 'Install towel bar') throw new Error('Undo did not bring it back');
      await seen('back').click();
      await app.getByTestId('shutter').waitFor();
      await app.getByTestId('camera-close').click();
      await settle(500);
      await seen('back').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);

      // An admin lets the ones it is sure of go on the list.
      await toMe();
      await app.getByTestId('claude-finish').scrollIntoViewIfNeeded();
      await settle(300);
      await shot('99zf2-claude-me');
      await app.getByTestId('claude-finish').click();
      await app.getByText('It says Added by Claude until someone looks at it.', { exact: false }).waitFor();
      await toJob();
      await toCamera();
      await snap();
      await settle(2500);
      await app.getByTestId('camera-close').click();
      await settle(500);
      const added = app.getByTestId(/^item-/).filter({ hasText: 'Added by Claude' });
      await added.first().waitFor();
      await shot('99zf3-added-by-claude');
      await added.first().click();
      await app.getByTestId('claude-right').click();
      await settle(500);
      if ((await app.getByTestId('claude-filled').count()) !== 0) throw new Error('Looks Right did not put the line away');
      await seen('back').click();
      await settle(400);
      await seen('back').click();
      await app.getByTestId('group-room-1').waitFor();
      await toMe();
      await app.getByTestId('claude-finish').click();
      await settle(300);
      await toJob();
    });
    await step('New: Claude is off for someone until they allow it: the camera says what is sent, and asks once', async () => {
      await toMe();
      await app.getByTestId('claude-mine').click();
      await settle(300);
      await toJob();
      await app.getByTestId('group-room-5').click();
      await seen('new-item-row').waitFor();
      await settle(700);
      await seen('camera').click();
      await app.getByTestId('claude-allow').waitFor();
      await app.getByText('Anthropic, the company that makes Claude', { exact: false }).waitFor();
      await settle(700);
      await shot('99zf4-claude-consent');
      await app.getByTestId('claude-allow').click();
      await settle(900);
      await app.getByText('Claude marks it and fills it in.', { exact: false }).waitFor();
      await app.getByTestId('camera-close').click();
      await settle(500);
      await seen('back').click();
      await app.getByTestId('group-room-1').waitFor();
      await settle(400);
    });
    await step('New: the free trial: Me says the days left, and once it is over everyone looks and comments', async () => {
      await toMe();
      await app.getByTestId('plan').getByText(/^Free Trial, 2[34] days left$/).waitFor();
      await app.getByText(/^The free trial ends on [A-Z][a-z]+ \d+(, \d{4})?\. Then your company needs a plan/).waitFor();
      await app.getByTestId('preview-trial-over').click();
      await app.getByTestId('plan').getByText('Free Trial Ended').waitFor();
      await settle(400);
      await shot('94-trial-over-me');
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('trial-ended').getByText(/free trial has ended/).waitFor();
      if ((await showing('new-job')) || (await showing('camera'))) throw new Error('A company whose trial is over can still add');
      await settle(400);
      await shot('95-trial-over-jobs');
      await toMe();
      await app.getByTestId('preview-trial-over').click();
      await app.getByTestId('plan').getByText(/^Free Trial, \d+ days left$/).waitFor();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('new-job').waitFor();
      await settle(400);
    });
    await step('New: Help: the common questions, searched, and Ask Claude how; the Privacy Policy and Terms of Use', async () => {
      await toMe();
      await app.getByTestId('privacy-policy').waitFor();
      await app.getByTestId('terms-of-use').waitFor();
      await app.getByTestId('help').click();
      await app.getByTestId('help-people').waitFor();
      await app.getByTestId('help-station').waitFor();
      if (on('ownerPage')) await app.getByTestId('help-owner-page').waitFor();
      else {
        // Switched off: the help says nothing of the owner's page or the update to the owner.
        if ((await app.getByTestId('help-owner-page').count()) !== 0 || (await app.getByTestId('help-owner-update').count()) !== 0) throw new Error("The help still has the owner's page");
        if ((await app.getByText('The Owner', { exact: true }).count()) !== 0) throw new Error('The help still has The Owner as a topic');
      }
      await app.getByTestId('help-people').click();
      await app.getByTestId('help-answer-people').getByText(/^In Me, open People and tap Add Person/).waitFor();
      await settle(400);
      await shot('96-help');
      await app.getByPlaceholder('Search the help').fill('free trial');
      await app.getByTestId('help-plan').waitFor();
      if (await showing('help-walk')) throw new Error('Searching the help did not narrow it');
      await app.getByPlaceholder('Search the help').fill('');
      await app.getByTestId('help-ask').fill('How do I add someone to my company?');
      await app.getByTestId('help-ask-go').click();
      await app.getByTestId('help-claude-answer').getByText(/^In Me, open People and tap Add Person/).waitFor();
      await settle(500);
      await shot('97-help-ask');
      await seen('back').click();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
    });
    await step("New: the builder's logo: picked in Me, then at the top of every printed list", async () => {
      await toMe();
      {
        const chooser = tab.waitForEvent('filechooser');
        await app.getByTestId('logo').click();
        await (await chooser).setFiles(photoPath);
      }
      await app.getByTestId('logo-picture').waitFor();
      await settle(500);
      await shot('98-logo');
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await app.getByTestId('tab-send').last().click();
      await app.getByTestId('send-company-4').click();
      const doc = app.getByTestId('doc-preview');
      await doc.locator('img.rb-logo').waitFor();
      if ((await doc.getByText('ROSS BUILT', { exact: true }).count()) !== 0) throw new Error('The list shows the name where the logo goes');
      await settle(600);
      await shot('99-logo-on-list');
      await app.getByTestId('preview-done').click();
      await settle(400);
      // Taken away again: the name is back.
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await toMe();
      await app.getByTestId('logo').click();
      await app.getByRole('dialog').getByRole('button', { name: 'Take Away the Logo' }).click();
      await app.getByTestId('logo').getByText('None', { exact: true }).waitFor();
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
    });
    await step('New: Export Everything: every job, item, comment and photo in one download', async () => {
      await toMe();
      await app.getByTestId('export-everything').click();
      await app.getByRole('dialog').getByText(/^Every job, item, comment and photo at Ross Built goes into one file/).waitFor();
      await app.getByRole('dialog').getByRole('button', { name: 'Export Everything' }).click();
      const saved = app.locator('body');
      let file: { filename: string; data: string } | undefined;
      for (let i = 0; i < 60 && !file?.filename.endsWith('.zip'); i += 1) {
        file = await saved.evaluate(() => (window as unknown as { __saved?: { filename: string; data: string } }).__saved);
        if (!file?.filename.endsWith('.zip')) await settle(250);
      }
      if (!file || !/^Ross Built Export \d{4}-\d{2}-\d{2}[.]zip$/.test(file.filename)) throw new Error(`Everything was not handed over to save: ${file?.filename ?? 'nothing'}`);
      await settle(400);
      await shot('100-export-everything');
      await app.getByTestId('tab-jobs').last().click();
      await app.getByTestId('job-job-preview').waitFor();
      await settle(400);
    });
    await step('New: Continue with Apple: someone new names their company, with the name Apple gave', async () => {
      if ((await app.getByTestId('sign-in-email').count()) === 0) {
        await toMe();
        await app.getByTestId('sign-out').click();
        await app.getByRole('dialog').getByRole('button', { name: 'Sign Out' }).click();
      }
      await app.getByTestId('sign-in-email').waitFor();
      await app.getByTestId('sign-in-google').waitFor();
      await settle(400);
      await shot('101-sign-in-ways');
      await app.getByTestId('sign-in-apple').click();
      await app.getByTestId('sign-up-company').waitFor();
      if ((await app.getByTestId('sign-up-name').inputValue()) !== 'Alex Morgan') throw new Error('The name Apple gave is not filled in');
      await app.getByText('preview.person@privaterelay.appleid.com', { exact: false }).first().waitFor();
      await settle(400);
      await shot('102-apple-new-company');
      await app.getByTestId('sign-up-other').click();
      await app.getByTestId('sign-in-email').waitFor();
      await settle(400);
    });
    await step('New: someone new signs up, walks their first job right away, manages it, and deletes their account', async () => {
      // Signed out after the steps before; signed in on a quick run.
      if ((await app.getByTestId('sign-in-email').count()) === 0) {
        // On a job: back to Jobs. (Jobs can stay drawn under a job after a sheet, so look for the job.)
        if ((await app.getByTestId('group-room-1').count()) > 0 || (await app.getByTestId('job-job-preview').filter({ visible: true }).count()) === 0) await app.getByTestId('back').last().click();
        await app.getByTestId('job-job-preview').waitFor();
        await settle(400);
        await app.getByTestId('account').last().click();
        await app.getByTestId('sign-out').click();
        await app.getByRole('dialog').getByRole('button', { name: 'Sign Out' }).click();
      }
      await app.getByTestId('sign-in-email').waitFor();
      await app.getByTestId('sign-in-email').fill('Pat@GulfCoastHomes.example');
      await app.getByTestId('sign-in-send').click();
      await app.getByTestId('sign-in-code').fill('123456');
      // New here: a third step to name the company.
      await app.getByTestId('sign-up-company').waitFor();
      await app.getByText('Start Your Company', { exact: true }).first().waitFor();
      await app.getByText('Joining a company that already uses Punch List? Ask its admin to add you under People with pat@gulfcoasthomes.example, then sign in again.').waitFor();
      await settle(500);
      await shot('85-start-company');
      await app.getByTestId('sign-up-company').fill('Gulf Coast  Homes');
      await app.getByTestId('sign-up-name').fill('Pat Lee');
      await app.getByTestId('sign-up-start').click();
      // In, as the admin of an empty company: the first job is one tap away and Jobs has nothing else on it.
      await app.getByTestId('empty-new-job').waitFor();
      if ((await app.getByTestId('get-started').filter({ visible: true }).count()) !== 0) throw new Error('Get Started is still on Jobs');
      if ((await app.getByTestId('job-job-preview').count()) !== 0) throw new Error('A new company sees the sample jobs');
      await settle(600);
      await shot('86-new-company');
      // Get Started is in Me, and says what is next.
      await app.getByTestId('account').last().click();
      await seen('get-started').waitFor();
      await seen('get-started-job').waitFor();
      await settle(500);
      await shot('86a-new-company-me');
      await app.getByTestId('tab-jobs').last().click();
      await seen('empty-new-job').waitFor();
      await settle(300);
      await app.getByTestId('empty-new-job').click();
      await app.getByTestId('field-job-name').fill('Bayview');
      await app.getByTestId('field-address').fill('12 Bay Road');
      await app.getByTestId('save').last().click();
      await app.getByText('Bayview', { exact: true }).first().waitFor();
      await settle(600);
      await shot('86b-first-job');
      // Claude can read the plans for a new job from its first screen.
      await app.getByTestId('empty-read-plans').waitFor();
      // Walked right away: a room typed in on the walk, and a company typed in for the item.
      await app.getByTestId('empty-walk').click();
      await app.getByTestId('shutter').waitFor();
      await app.getByTestId('camera-room').click();
      await app.getByTestId('picker-search').last().fill('Mudroom');
      await app.getByTestId('picker-add').click();
      await app.getByTestId('camera-room').getByText('Mudroom').waitFor();
      {
        const chooser = tab.waitForEvent('filechooser');
        await app.getByTestId('shutter').click();
        await (await chooser).setFiles(photoPath);
      }
      await app.getByText('Saved in Mudroom').waitFor();
      await app.getByTestId('camera-last').click();
      await app.getByTestId('done-camera').waitFor();
      await settle(1500);
      // Details stays closed: the order it belongs to and Priority are under it, for when they are wanted.
      await app.getByTestId('item-details').last().waitFor();
      if ((await app.getByTestId('field-priority').filter({ visible: true }).count()) !== 0) throw new Error('Details is open before it is tapped');
      if (!on('types') && !on('hours')) await shot('86c0-item-form-trimmed');
      await app.getByTestId('pick-assigned').last().click();
      await app.getByTestId('picker-search').last().fill('Harbor Glass');
      await app.getByTestId('picker-add').click();
      await app.getByText('Trade for Harbor Glass').waitFor();
      await settle(400);
      await app.getByRole('button', { name: 'Windows and Doors' }).last().click();
      await app.getByTestId('pick-assigned').last().getByText('Harbor Glass').waitFor();
      await settle(500);
      await shot('86c-walked-right-away');
      await app.getByTestId('done-camera').click();
      await app.getByTestId('shutter').waitFor();
      await app.getByTestId('camera-close').click();
      await app.getByText('Mudroom', { exact: true }).first().waitFor();
      await settle(400);
      await shot('86d-first-location');
      await app.getByTestId('tab-jobs').last().click();
      await app.getByText('Bayview', { exact: true }).first().waitFor();
      await app.getByTestId('account').last().click();
      await app.getByTestId('company-name').getByText('Gulf Coast Homes', { exact: true }).waitFor();
      await app.getByTestId('account-email').getByText('pat@gulfcoasthomes.example').waitFor();
      await app.getByText('Admin · Gulf Coast Homes', { exact: true }).first().waitFor();
      await app.getByTestId('people').click();
      await app.getByText('Pat Lee', { exact: true }).first().waitFor();
      if ((await app.getByText('Jake Ross', { exact: true }).count()) !== 0) throw new Error('A new company sees another company\'s people');
      await settle(500);
      await shot('87-new-company-people');
      await app.getByTestId('back').last().click();
      // The job: hold it down to rename it, swipe it to close it, then delete it from Closed.
      await app.getByTestId('tab-jobs').last().click();
      await app.getByText('Bayview', { exact: true }).first().click({ delay: 700 });
      await app.getByRole('dialog').getByRole('button', { name: 'Edit the Name and Address' }).click();
      await app.getByTestId('edit-job-name').waitFor();
      await settle(500);
      await app.getByTestId('edit-job-name').fill('Bayview House');
      await shot('87b-edit-job');
      await app.getByTestId('edit-job-save').click();
      await app.getByText('Bayview House', { exact: true }).first().waitFor();
      await app.locator('[data-testid^="job-"]').filter({ hasText: 'Bayview House' }).first().evaluate((el) => {
        const row = el.closest('.pl-swipe');
        if (row) row.scrollTo({ left: 400, behavior: 'smooth' });
      });
      await settle(500);
      await shot('87c-swipe-job');
      await app.locator('[data-testid^="close-"]').first().click();
      await app.getByRole('dialog').getByRole('button', { name: 'Close the Job' }).click();
      await app.getByText('Closed Bayview House').waitFor();
      await app.getByTestId('show-closed').click();
      await app.getByText('Bayview House', { exact: true }).first().click({ delay: 700 });
      await app.getByRole('dialog').getByRole('button', { name: 'Delete the Job' }).click();
      await app.getByRole('dialog').getByText(/^Its 1 item and 1 photo, with every comment, go for everyone, for good/).waitFor();
      await settle(400);
      await shot('87d-delete-job');
      await app.getByRole('dialog').getByRole('button', { name: 'Delete the Job' }).click();
      await app.getByText('Deleted Bayview House').waitFor();
      await app.getByTestId('empty-new-job').waitFor();
      await app.getByTestId('account').last().click();
      // The last one at the company: deleting the account deletes the company too.
      await app.getByTestId('delete-account').click();
      await app.getByRole('dialog').getByText(/^You are the only one at Gulf Coast Homes, so the company goes too/).waitFor();
      await settle(400);
      await shot('88-delete-account');
      await app.getByRole('dialog').getByRole('button', { name: 'Delete My Account' }).click();
      await app.getByTestId('sign-in-email').waitFor();
      await settle(400);
    });
  } catch (e) {
    await shot('zz-failure');
    problems.push(`step failed after "${steps.at(-1) ?? 'start'}": ${e instanceof Error ? e.message.split('\n').slice(0, 40).join(' | ') : String(e)}`);
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`Steps passed (${steps.length}): ${steps.join(' > ')}`);
  console.log(problems.length ? `Problems:\n  ${problems.join('\n  ')}` : 'No console errors, no page errors.');
  console.log(`Screenshots: ${shots}`);
  if (problems.length) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e);
  process.exitCode = 1;
});
