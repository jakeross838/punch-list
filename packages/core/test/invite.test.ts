import { describe, expect, it } from 'vitest';
import { inviteEmail, nameFromEmail, START_PAGE } from '../src';

describe('adding someone by their email', () => {
  it('starts their name from it', () => {
    expect(nameFromEmail(' Bob@RossBuilt.com ')).toBe('Bob');
    expect(nameFromEmail('riley.carter@example.com')).toBe('Riley Carter');
    expect(nameFromEmail('riley_carter+jobs@example.com')).toBe('Riley Carter');
    expect(nameFromEmail('josé2@example.com')).toBe('José');
    expect(nameFromEmail('4417@example.com')).toBe('');
    expect(nameFromEmail('not an email')).toBe('');
  });

  it('sends every step: the app, signing in, the first photo', () => {
    const e = inviteEmail({ person: { name: 'Riley Carter', email: 'riley@example.com' }, from: { name: 'Sam Lee' }, company: 'Bay Homes', app: 'Punch List', link: START_PAGE });
    expect(e.subject).toBe('You are set up on Punch List for Bay Homes');
    expect(e.body).toContain(`1. Get the app\nOn your iPhone, open this page and tap Get the App:\n${START_PAGE}`);
    expect(e.body).toContain('sign in with riley@example.com. It emails you a six digit code');
    expect(e.body).toContain('3. Take your first photo');
    expect(e.body.endsWith('Thanks,\nSam')).toBe(true);
    expect(e.html).toContain(`href="${START_PAGE}"`);
  });

  it('keeps a name or a company from writing into the email', () => {
    const e = inviteEmail({ person: { name: '<b>Riley', email: 'riley@example.com' }, from: null, company: '"A&B" <script>', app: 'Punch List', link: START_PAGE });
    expect(e.html).not.toMatch(/<script|<b>/);
    expect(e.html).toContain('&quot;A&amp;B&quot; &lt;script&gt;');
  });
});
