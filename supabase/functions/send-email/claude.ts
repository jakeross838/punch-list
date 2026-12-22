// Copied by tools/build-functions.mjs from supabase/functions/_shared/claude.ts. Change it there, then run that.
// What the functions that ask Claude share: who is asking and what their company has left of this
// month's allowance, asking Claude on the app's key, counting what each answer cost against the
// company, and keeping the phone's connection open while Claude works. The Claude key stays here,
// as a function secret.
//
// Every question goes through askClaude, whichever function asks it, and there through the
// database's ai_begin: the person has agreed, Claude is on for the company and the whole app, and
// what the answer could cost still fits. So no function can ask around the limits.
//
// tools/build-functions.mjs copies this file into each function's folder as claude.ts, next to the
// core.js it writes there (a function cannot reach other folders once it is deployed).

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { CLAUDE_RULES, costCents, mostCents, THINKING_ROOM } from './core.js';

/** Where Claude is asked: set otherwise only to check a function with a stand-in. */
const CLAUDE = Deno.env.get('ANTHROPIC_BASE_URL') ?? 'https://api.anthropic.com';
/** A space this often keeps the phone's connection open while Claude works. */
const KEEP_OPEN_MS = 10_000;

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

export const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

export const claudeKey = () => Deno.env.get('ANTHROPIC_API_KEY') ?? '';

export const NOT_SIGNED_IN = 'Sign in to your company to use this';
export const USED_UP = "Your company has used this month's allowance for Claude. It starts again on the first of the month";
export const NO_ANSWER = 'Claude did not answer. Try again in a minute';

/** Why Claude may not be asked now, as the database says it, in words for the person. */
export type Why = 'off' | 'paused' | 'ended' | 'company' | 'consent' | 'busy' | 'used_up' | 'app_used_up';
const WHY: Record<Why, string> = {
  off: 'Claude is switched off right now. Everything else works',
  paused: "Your company's account is paused",
  ended: "Your company's free trial has ended",
  company: 'An admin has turned Claude off for your company',
  consent: 'Allow Claude first, under Me',
  busy: 'Too many at once. Try again in a minute',
  used_up: USED_UP,
  app_used_up: 'Claude is busy right now. Try again later',
};
export const whyText = (why: string | null | undefined) => WHY[(why ?? 'off') as Why] ?? WHY.off;

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    return (JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>).default ?? '';
  } catch {
    return '';
  }
}

/** The database as the caller: they see only what the access rules let them. */
export function callerClient(req: Request): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** The database as the service role, for what the app never does itself: counting, and taking files away. */
export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

export interface Allowance {
  org: string;
  personId: string | null;
  /** This month's allowance and what is used of it, in cents. */
  limitCents: number;
  usedCents: number;
  /** Why Claude is off for the company, or null. */
  off: string | null;
  /** Whether the person has agreed that what they ask about goes to Anthropic. */
  agreed: boolean;
  /** Whether the company can change things: not paused, and its trial not over. */
  canChange: boolean;
}

/** The caller's company and its allowance; null for anyone not switched on at a company. */
export async function allowanceOf(caller: SupabaseClient): Promise<Allowance | null> {
  const { data, error } = await caller.rpc('ai_allowance');
  if (error || !data || typeof data !== 'object') return null;
  const a = data as Record<string, unknown>;
  if (typeof a.org !== 'string' || a.org === '') return null;
  return {
    org: a.org,
    personId: typeof a.person_id === 'string' ? a.person_id : null,
    limitCents: Number(a.limit_cents) || 0,
    usedCents: Number(a.used_cents) || 0,
    off: typeof a.off === 'string' ? a.off : null,
    agreed: a.agreed === true,
    canChange: a.can_change !== false,
  };
}

export const usedUp = (a: Allowance) => a.usedCents >= a.limitCents;

export interface ClaudeAnswer {
  text?: string;
  error?: string;
  /** Claude's own status when it turned the request down. */
  status?: number;
  /** Why it was not asked at all. */
  why?: string;
}

/** Something went wrong: written down for the console, with nothing anyone wrote. */
async function problem(kind: string, org: string, detail: string): Promise<void> {
  const { error } = await serviceClient().from('platform_problems').insert({ kind, org, detail: detail.slice(0, 500) });
  if (error) console.error('Writing a problem down', error.message);
}

const charsOf = (content: unknown[]) => content.reduce((n: number, c) => n + String((c as { text?: string }).text ?? '').length, 0);
const picturesIn = (content: unknown[]) => content.filter((c) => (c as { type?: string }).type !== 'text').length;
/** Claude is busy or had trouble of its own: worth one more try. */
const tryAgain = (status: number) => status === 429 || status === 529 || status >= 500;
const AGAIN_MS = 1500;
/** Longer than any answer takes; past it the phone has given up. */
const LONGEST_MS = 140_000;

/**
 * Asks Claude once, when the limits allow it, and counts what the answer cost against the company.
 * An answer cut short, or one Claude would not give, is no answer: nothing half read reaches the app.
 */
export async function askClaude(a: Allowance, task: string, ask: { model: string; maxTokens: number; content: unknown[]; tier?: 'quick' | 'sharp' }): Promise<ClaudeAnswer> {
  const tier = ask.tier ?? 'sharp';
  const maxTokens = ask.maxTokens + (THINKING_ROOM as Record<string, number>)[tier]!;
  const db = serviceClient();
  const most = mostCents(ask.model, { chars: charsOf(ask.content) + CLAUDE_RULES.length, images: picturesIn(ask.content), maxTokens });
  const { data: begun, error: beginning } = await db.rpc('ai_begin', { p_org: a.org, p_person: a.personId, p_task: task, p_most_cents: most });
  const go = begun as { ok?: boolean; hold?: string; why?: string } | null;
  // Not knowing whether it may be asked is a no.
  if (beginning || !go) {
    console.error('Checking the limits', beginning?.message);
    return { error: NO_ANSWER };
  }
  if (go.ok !== true || !go.hold) return { error: whyText(go.why), why: go.why ?? 'off' };

  let used: { model: string; usage: Record<string, number> } | null = null;
  const body = JSON.stringify({
    model: ask.model,
    max_tokens: maxTokens,
    system: CLAUDE_RULES,
    output_config: { effort: tier === 'quick' ? 'low' : 'medium' },
    messages: [{ role: 'user', content: ask.content }],
  });
  const once = () =>
    fetch(`${CLAUDE}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': claudeKey(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(LONGEST_MS),
    });
  try {
    let res = await once();
    if (!res.ok && tryAgain(res.status)) {
      await res.body?.cancel();
      await new Promise((wait) => setTimeout(wait, AGAIN_MS));
      res = await once();
    }
    if (!res.ok) {
      const said = (await res.text()).slice(0, 300);
      console.error('Claude answered', res.status, said);
      // The kind of error alone: the message can repeat what was sent.
      const type = /"type"\s*:\s*"([a-z_]+_error)"/.exec(said)?.[1] ?? '';
      await problem('claude_error', a.org, `${task}: ${res.status} ${type}`.trim());
      return { error: NO_ANSWER, status: res.status };
    }
    const out = (await res.json()) as { model?: string; stop_reason?: string; content?: { type: string; text?: string }[]; usage?: Record<string, number> };
    used = { model: out.model ?? ask.model, usage: out.usage ?? {} };
    if (out.stop_reason && out.stop_reason !== 'end_turn' && out.stop_reason !== 'stop_sequence') {
      await problem('claude_stopped', a.org, `${task}: ${out.stop_reason}`);
      return { error: out.stop_reason === 'refusal' ? 'Claude could not help with that one. Fill it in by hand' : NO_ANSWER };
    }
    return { text: (out.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') };
  } catch (e) {
    console.error('Asking Claude', e);
    await problem('claude_error', a.org, `${task}: no answer in time`);
    return { error: NO_ANSWER };
  } finally {
    const { error } = await db.rpc('ai_end', {
      p_hold: go.hold,
      p_model: used?.model ?? null,
      p_input: Math.floor(used?.usage.input_tokens ?? 0),
      p_output: Math.floor(used?.usage.output_tokens ?? 0),
      p_cost_cents: used ? costCents(used.model, used.usage) : 0,
    });
    if (error) console.error('Counting what Claude cost', error.message);
  }
}

/**
 * The answer, with a space now and then before it so the phone's connection stays open while Claude
 * works. after runs once the answer is written, before the connection closes.
 */
export function keptOpen(work: () => Promise<unknown>, after?: () => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const keepOpen = setInterval(() => controller.enqueue(encoder.encode(' ')), KEEP_OPEN_MS);
      let answer: unknown;
      try {
        answer = await work();
      } catch (e) {
        console.error('Working with Claude', e);
        answer = { error: NO_ANSWER };
      } finally {
        clearInterval(keepOpen);
      }
      controller.enqueue(encoder.encode(JSON.stringify(answer)));
      if (after) await after().catch((e) => console.error('After the answer', e));
      controller.close();
    },
  });
  return new Response(stream, { headers: HEADERS });
}
