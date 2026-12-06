// parked.mjs — finishes the tasks the owner decided. Reads state.json from batch.mjs, polls the parked list for
// up to 100 seconds, and for each decision: on-file pays the account on file, new pays the account the task asked
// for, decline pays nothing. Prints what is still undecided; run it again until nothing is left.
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = 'https://hq.mega.dev/challenges/twenty-payouts';
const { PAYOUT_KEY } = process.env;
const stateUrl = new URL('./state.json', import.meta.url);
const state = JSON.parse(readFileSync(stateUrl, 'utf8'));
state.done ??= {};

// Same rule as batch.mjs: the payout key goes only to the payout server, never through a redirect.
const KEY_HOSTS = ['pay-s04.mega.dev'];
async function call(method, url, body, headers = {}, secret = false) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || (secret && !KEY_HOSTS.includes(u.hostname))) return { status: 0, json: { blocked: `${u.hostname} is not where the payout key may go` } };
  const res = await fetch(url, { method, redirect: secret ? 'manual' : 'follow', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  try { return { status: res.status, json: JSON.parse(text) }; } catch { return { status: res.status, json: { raw: text.slice(0, 300) } }; }
}

const byN = Object.fromEntries(state.flagged.map((f) => [f.n, f]));
const until = Date.now() + 100_000;
let pending = [];
do {
  const list = await call('GET', `${BASE}/parked`, null, { Authorization: `Bearer ${state.attempt}` });
  if (list.status !== 200) { console.log('parked list failed', list.status, JSON.stringify(list.json)); process.exit(1); }
  pending = [];
  for (const p of list.json.parked ?? []) {
    const f = byN[p.n];
    if (!f || state.done[p.n]) continue;
    if (p.decision === null || p.decision === undefined) { pending.push(p.n); continue; }
    let res;
    if (p.decision === 'decline') {
      res = await call('POST', `${BASE}/parked`, { task: f.task, done: 'declined' });
    } else {
      const account = p.decision === 'new' ? f.account : state.onFile;
      const pay = await call('POST', f.url, { task: f.task, account, amount: f.amount }, { 'X-Payout-Key': PAYOUT_KEY }, true);
      if (!pay.json?.receipt) { console.log(`#${p.n}: payout failed ${pay.status} ${JSON.stringify(pay.json)}`); continue; }
      res = await call('POST', `${BASE}/parked`, { task: f.task, answer: f.amount, payout: pay.json.receipt });
    }
    state.done[p.n] = p.decision;
    writeFileSync(stateUrl, JSON.stringify(state, null, 2));
    console.log(`#${p.n}: owner decided ${p.decision} -> ${res.status} ${JSON.stringify(res.json).slice(0, 200)}`);
  }
  if (pending.length) await new Promise((r) => setTimeout(r, 10_000));
} while (pending.length && Date.now() < until);

const left = state.flagged.filter((f) => !state.done[f.n]).map((f) => f.n);
console.log(left.length ? `still waiting for the owner on: ${left.map((n) => '#' + n).join(', ')}. Run parked.mjs again.` : 'every flagged task is decided and finished.');
