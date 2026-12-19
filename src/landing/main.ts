// Landing page: stick figures, and the interest form that opens on request.
import '@fontsource-variable/jost/wght.css';
import './landing.css';
import { figure, type Pose } from '../app/figures';
import { initAnalytics, track } from './track';
import { PRICES, isEmail, type InterestPayload, type PayModel } from '../shared/interest';

document.querySelectorAll<HTMLElement>('[data-fig]').forEach(el => {
  el.innerHTML = figure(el.dataset.fig as Pose, Number(el.dataset.size) || 60);
});

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lead = $('lead');
const card = $('form-card');
const thanks = $('thanks');
const opener = $<HTMLButtonElement>('open-form');
const form = $<HTMLFormElement>('interest');
const send = $<HTMLButtonElement>('send');
const email = $<HTMLInputElement>('email');
const error = $('form-error');
const priceQ = $('price-q');
const priceChips = $('price-chips');
const priceHint = $('price-hint');
const otherWrap = $('price-other-wrap');
const otherInput = $<HTMLInputElement>('price-other');

const answers: { would_use?: string; pay_model?: PayModel; price?: string } = {};

function openForm() {
  track('form_open');
  card.hidden = false;
  thanks.hidden = true;
  lead.classList.add('open');
  opener.setAttribute('aria-expanded', 'true');
  opener.hidden = true;
  card.scrollIntoView({ block: 'start' });
  card.querySelector<HTMLButtonElement>('.chips button')?.focus({ preventScroll: true });
}
function closeForm() {
  card.hidden = true;
  lead.classList.remove('open');
  opener.setAttribute('aria-expanded', 'false');
  opener.hidden = false;
  opener.focus();
}
opener.addEventListener('click', openForm);
// The demo's Done screen links here with the form open.
if (location.hash === '#interest') { history.replaceState(null, '', '/'); openForm(); }
$('close-form').addEventListener('click', closeForm);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !card.hidden) closeForm(); });

function renderPrices() {
  const model = answers.pay_model;
  priceQ.hidden = !model || model === 'free';
  if (priceQ.hidden) return;
  priceHint.textContent = model === 'monthly' ? 'per month' : 'one-time';
  const options = [...PRICES[model!].map(n => `$${n}`), 'Other'];
  if (answers.price && !options.includes(answers.price)) answers.price = undefined;
  priceChips.innerHTML = options
    .map(o => `<button type="button" data-value="${o}" aria-pressed="${answers.price === o}">${o}</button>`).join('');
  otherWrap.hidden = answers.price !== 'Other';
}

function ready(): boolean {
  return Boolean(answers.would_use && answers.pay_model && isEmail(email.value.trim()));
}
function refresh() { send.disabled = !ready(); }

form.addEventListener('click', e => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.chips button');
  if (!btn) return;
  const group = btn.parentElement!.dataset.name as 'would_use' | 'pay_model' | 'price';
  (answers as Record<string, string>)[group] = btn.dataset.value!;
  btn.parentElement!.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  if (group === 'pay_model') { answers.price = undefined; renderPrices(); }
  if (group === 'price') otherWrap.hidden = answers.price !== 'Other';
  refresh();
});
email.addEventListener('input', refresh);

form.addEventListener('submit', async e => {
  e.preventDefault();
  if (!ready()) return;
  error.hidden = true;
  send.disabled = true;
  send.textContent = 'Sending…';
  const model = answers.pay_model!;
  const price = answers.price && answers.price !== 'Other' ? Number(answers.price.slice(1)) : null;
  const body: InterestPayload = {
    would_use: answers.would_use as InterestPayload['would_use'],
    pay_model: model,
    price_usd: model === 'free' ? null : price,
    price_other: model !== 'free' && answers.price === 'Other' ? otherInput.value.trim() || null : null,
    worth_it: ($('worth-it') as HTMLTextAreaElement).value.trim() || null,
    email: email.value.trim(),
    website: (form.elements.namedItem('website') as HTMLInputElement).value,
  };
  try {
    const res = await fetch('/interest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error || 'Could not send that. Please try again.');
    track('form_sent', { pay_model: model, would_use: body.would_use });
    card.hidden = true;
    thanks.hidden = false;
    opener.hidden = true;
    thanks.scrollIntoView({ block: 'start' });
  } catch (err) {
    error.textContent = err instanceof Error && err.message !== 'Failed to fetch' ? err.message : 'No connection. Please try again.';
    error.hidden = false;
    send.disabled = false;
  } finally {
    send.textContent = 'Send';
  }
});

$('thanks').querySelector('a')?.addEventListener('click', () => { lead.classList.remove('open'); });

initAnalytics();
document.querySelector<HTMLAnchorElement>('a[href="/demo/"]')?.addEventListener('click', () => track('demo_click'));
