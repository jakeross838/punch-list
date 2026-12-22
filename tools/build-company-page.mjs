// Builds the company's page into one file (apps/company-page/dist/index.html, the script inside it),
// the job's station into another (dist/s and dist/tv) and the owner's page into a third (dist/o),
// ready for Expo's hosting. All three talk to the project's company-page function. The Privacy
// Policy, the Terms of Use and Support go beside them (dist/privacy, dist/terms, dist/support), for
// the App Store and the app's Me screen.
//
// The console (dist/console), where the app's owner runs it, and the account page (dist/account),
// where a company pays, sign in with the project's public key from apps/mobile/.env, the same one the
// phones carry; without it they are left out. Each runs only its own script and talks only to the project.
//
//   node tools/build-company-page.mjs            (the live project)
//   COMPANY_PAGE_FUNCTION=http://localhost:9999/fn node tools/build-company-page.mjs   (a test one)

import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'apps', 'company-page');
const PROJECT_URL = 'https://ulwewwyhestgxpxdiwme.supabase.co';
const functionUrl = process.env.COMPANY_PAGE_FUNCTION || `${PROJECT_URL}/functions/v1/company-page`;

/**
 * Where the iPhone app is: TestFlight's public link, then the App Store page once it is there. Start
 * is the one place it is said, so an invitation sent today still works when it moves.
 */
const GET_THE_APP = process.env.GET_THE_APP || '';

/** One page: the shared look in index.html, with the script for it inside. */
async function pageFor(entry, title) {
  const result = await build({
    entryPoints: [join(dir, 'src', entry)],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    target: ['safari15', 'chrome100'],
    define: { FUNCTION_URL: JSON.stringify(functionUrl) },
    legalComments: 'none',
  });
  const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  return readFileSync(join(dir, 'index.html'), 'utf8')
    .replace('<title>Your List</title>', `<title>${title}</title>`)
    .replace('<!--SCRIPT-->', () => `<script>${script}</script>`);
}

const out = join(dir, 'dist');
// From nothing each time: a page made for a check, talking to this computer, never goes out with a release.
rmSync(out, { recursive: true, force: true });
const put = (path, html) => {
  mkdirSync(join(out, path), { recursive: true });
  writeFileSync(join(out, path, 'index.html'), html);
};
// A company's link is /c#token; the same page answers at the top too.
const page = await pageFor('main.ts', 'Your List');
put('', page);
put('c', page);
// The job's station: /s#token on a tablet, /tv#token on a TV.
const station = await pageFor('station.ts', 'Job Station');
put('s', station);
put('tv', station);
// The owner's page: /o#token.
const owner = await pageFor('owner.ts', 'Your House');
put('o', owner);
// The console and the account page.
const env = Object.fromEntries(
  (existsSync(join(root, 'apps/mobile/.env')) ? readFileSync(join(root, 'apps/mobile/.env'), 'utf8') : '')
    .split('\n')
    .flatMap((l) => (/^[A-Z_]+=/.test(l) ? [[l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]] : [])),
);
const officeUrl = process.env.OFFICE_URL || PROJECT_URL;
const officeKey = process.env.OFFICE_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
async function officePage(entry, title) {
  const made = await build({
    entryPoints: [join(dir, 'src', entry)],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    target: ['safari15', 'chrome100'],
    define: { SUPABASE_URL: JSON.stringify(officeUrl), SUPABASE_KEY: JSON.stringify(officeKey) },
    legalComments: 'none',
  });
  const script = made.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const only = `default-src 'none'; script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; connect-src ${officeUrl}; base-uri 'none'; form-action 'none'`;
  return readFileSync(join(dir, 'office.html'), 'utf8')
    .replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${only}">`)
    .replace('<!--TITLE-->', title)
    .replace('<!--SCRIPT-->', () => `<script>${script}</script>`);
}
if (officeKey) {
  put('console', await officePage('console.ts', 'Console · Punch List'));
  put('account', await officePage('account.ts', 'Your Account · Punch List'));
} else console.warn('No EXPO_PUBLIC_SUPABASE_ANON_KEY in apps/mobile/.env: the console and the account page are left out');
// The plain pages: the shared look around each one's words.
const plain = readFileSync(join(dir, 'legal', 'page.html'), 'utf8');
for (const [path, title] of [['privacy', 'Privacy Policy'], ['terms', 'Terms of Use'], ['support', 'Support'], ['start', 'Get Started']]) {
  const body = readFileSync(join(dir, 'legal', `${path}.html`), 'utf8').replace('<!--GET-->', () =>
    GET_THE_APP
      ? `<p><a class="button" href="${GET_THE_APP}">Get the App</a></p>`
      : '<p><b>The app is not open to everyone yet.</b> Reply to your invitation and whoever sent it will get you in.</p>',
  );
  put(path, plain.replace('<!--TITLE-->', title).replace('<!--BODY-->', () => body));
}
// The app asks this before it sends anyone to the page.
writeFileSync(join(out, 'start', 'open.json'), JSON.stringify({ open: GET_THE_APP !== '' }));
console.log(
  `Company page: ${(page.length / 1024).toFixed(1)} KB, station: ${(station.length / 1024).toFixed(1)} KB, owner's page: ${(owner.length / 1024).toFixed(1)} KB, talking to ${functionUrl}`,
);
