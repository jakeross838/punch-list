// What goes out to the companies: short, the attached list carrying the detail. A company's list
// goes to its people by email, or by text to anyone with only a phone, and either can be changed
// before it goes. The Schedule Email is kept for when the schedule comes back.

import { featureOn } from './features';
import type { Contact, Job, Person } from './types';

export interface Email {
  subject: string;
  body: string;
}

/** The job as the companies know it: its address, or its name when it has none. */
export const jobPlace = (job: Pick<Job, 'name' | 'address'>) => job.address.trim() || job.name.trim();

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** Who it is from: the first name of whoever sends it, or their company when they have no name yet. */
const signedBy = (from: Pick<Person, 'name'> | null, company = '') => firstName(from?.name ?? '') || company.trim();

/** The last lines: "Thanks," and who it is from, or only "Thanks." */
const thanks = (from: Pick<Person, 'name'> | null, company?: string) => {
  const who = signedBy(from, company);
  return who ? ['Thanks,', who] : ['Thanks.'];
};

/** "Hi Mike,", "Hi Mike and Dave,", "Hi everyone," or "Hi," with no names. */
export function greeting(contacts: Pick<Contact, 'name'>[]): string {
  const names = [...new Set(contacts.map((c) => firstName(c.name)).filter(Boolean))];
  if (names.length === 0) return 'Hi,';
  if (names.length <= 2) return `Hi ${names.join(' and ')},`;
  return 'Hi everyone,';
}

/** A company's list, to its people. ready: how many of its items can be done any time. company: whose list it is, to sign with when the sender has no name. */
export function companyListEmail(input: {
  job: Pick<Job, 'name' | 'address'>;
  contacts: Pick<Contact, 'name'>[];
  from: Pick<Person, 'name'> | null;
  company?: string;
  ready: number;
  /** The company's own page, where it answers on each item. */
  link?: string | null;
}): Email {
  const place = jobPlace(input.job);
  const lines = [
    greeting(input.contacts),
    '',
    `Here is your current list for ${place}. Take a look and let me know if anything is missing or needs adjusting.${
      input.ready > 0
        ? ' Anything marked ready can be done any time, so if you have an open day I would love to get those cleared out. It is numbered in the order to do it, starting with what holds up the most other work.'
        : ''
    }`,
  ];
  if (input.link) {
    lines.push(
      '',
      featureOn('hours')
        ? 'It is also on your page with the photos, kept up to date. There you can confirm each item, put in how long it takes, mark it done and comment on anything:'
        : 'It is also on your page with the photos, kept up to date. There you can confirm each item, mark it done and comment on anything:',
      input.link,
    );
  }
  lines.push('', ...thanks(input.from, input.company));
  return { subject: `${place} Completion List`, body: lines.join('\n') };
}

/** A company's list as a text, for people with a phone and no email. */
export function companyListText(input: { job: Pick<Job, 'name' | 'address'>; contacts: Pick<Contact, 'name'>[]; from: Pick<Person, 'name'> | null; company?: string; link?: string | null }): string {
  const hi = greeting(input.contacts).replace(/,$/, '');
  const can = featureOn('hours') ? 'confirm each item and put in how long it takes' : 'confirm each item and mark it done';
  const page = input.link ? ` It is on your page with the photos, where you can ${can}: ${input.link}` : '';
  return `${hi}, here is your current list for ${jobPlace(input.job)}.${page} Let me know if anything is missing. ${thanks(input.from, input.company).join(' ')}`;
}

/** The Schedule Email to every company on the job. */
export function scheduleEmail(input: { job: Pick<Job, 'name' | 'address'>; from: Pick<Person, 'name'> | null; company?: string }): Email {
  const place = jobPlace(input.job);
  const body = [
    'Hi everyone,',
    '',
    `Attached are the Three Week Look Ahead and the Whole Schedule for ${place}. Green is confirmed and blue is our best guess, and the goal is to get everything green, earliest first.`,
    '',
    'Please look over your dates and let me know if they work, or if anything is missing or needs to change. You can confirm your dates on your page, from the link on your list.',
    '',
    ...thanks(input.from, input.company),
  ].join('\n');
  return { subject: `${place} Construction Schedule`, body };
}

/** The page that gets someone going: the app, signing in, the first photo. The invitation points at it.
 * With the slash: the hosting answers /start itself with the company's page. */
export const START_PAGE = 'https://punch-list.expo.app/start/';

const forHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The invitation to someone just added under People, with everything they need: where to get the
 * app, the email to sign in with, the code, and the first photo. The same words go from the app's
 * own address (with html, for the button) and from the phone's Mail or a text.
 * app: the app's name; link: the page that gets them started.
 */
export function inviteEmail(input: { person: Pick<Person, 'name' | 'email'>; from: Pick<Person, 'name'> | null; company: string; app: string; link: string }): Email & { html: string } {
  const first = firstName(input.person.name);
  const at = input.company.trim() ? ` for ${input.company.trim()}` : '';
  const hi = first ? `Hi ${first},` : 'Hi,';
  const what = `I set you up on ${input.app}${at}, the app we use for every job's list. It takes about two minutes to get going.`;
  const steps = [
    { title: 'Get the app', text: 'On your iPhone, open this page and tap Get the App:', link: true },
    { title: 'Sign in', text: `Open ${input.app} and sign in with ${input.person.email}. It emails you a six digit code. Type it in. There is no password.` },
    { title: 'Take your first photo', text: 'Pick a job, tap the camera and take a photo of something that needs done.' },
  ];
  const help = 'No code after a few minutes? Look in your junk folder. Stuck on anything else? Reply to this email.';
  const bye = thanks(input.from, input.company);
  const body = [
    hi,
    '',
    what,
    '',
    ...steps.flatMap((s, i) => [`${i + 1}. ${s.title}`, s.text, ...(s.link ? [input.link] : []), '']),
    help,
    '',
    ...bye,
  ].join('\n');
  const para = (t: string) => `<p style="margin:0 0 16px">${forHtml(t)}</p>`;
  const html = [
    '<div style="max-width:520px;font:16px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#1A2830">',
    para(hi),
    para(what),
    ...steps.map((s, i) =>
      [
        `<p style="margin:0 0 4px;font-weight:600">${i + 1}. ${forHtml(s.title)}</p>`,
        s.link
          ? `<p style="margin:0 0 20px">On your iPhone, tap this button.<br><a href="${forHtml(input.link)}" style="display:inline-block;margin-top:10px;padding:13px 22px;background:#1A2830;color:#F7F5EC;font-weight:600;text-decoration:none">Get the App</a></p>`
          : para(s.text),
      ].join(''),
    ),
    para(help),
    `<p style="margin:0">${bye.map(forHtml).join('<br>')}</p>`,
    '</div>',
  ].join('');
  return { subject: `You are set up on ${input.app}${at}`, body, html };
}
