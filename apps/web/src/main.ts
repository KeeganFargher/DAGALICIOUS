import './styles.css';
import {
  ApiError,
  changeAnswer,
  createQuote,
  getNext,
  getSummary,
  submitAnswers,
  type AnswerValue,
  type Next,
  type Quote,
  type Summary,
  type SummaryItem,
} from './api.js';
import { rendererFor, type RenderedForm } from './components.js';
import { clear, el, formatRand } from './dom.js';
import { labelFor } from './labels.js';

const STORAGE_KEY = 'dag-web-quote';

const rail = el('aside', { className: 'rail' });
const stage = el('section', { className: 'stage' });
const toastHost = el('div', { className: 'toast-host' });

function shell(): HTMLElement {
  const logo = el('div', { className: 'logo' }, [
    el('span', { className: 'logo__mark', text: '◆' }),
    el('span', { text: 'Dagalicious Insure' }),
  ]);
  const header = el('header', { className: 'top' }, [
    logo,
    el('span', { className: 'top__note', text: 'Vehicle cover in under five minutes' }),
  ]);
  const layout = el('div', { className: 'layout' }, [rail, stage]);
  const footer = el('footer', {
    className: 'foot',
    text: 'Dagalicious Insure (demo) — a fictional financial services provider.',
  });
  return el('div', { className: 'app' }, [header, layout, footer, toastHost]);
}

function toast(message: string): void {
  const node = el('div', { className: 'toast', text: message });
  toastHost.append(node);
  window.setTimeout(() => {
    node.classList.add('toast--out');
    window.setTimeout(() => {
      node.remove();
    }, 400);
  }, 3600);
}

async function ensureQuoteId(): Promise<string> {
  const existing = window.localStorage.getItem(STORAGE_KEY);
  if (existing !== null) {
    return existing;
  }
  const quoteId = await createQuote();
  window.localStorage.setItem(STORAGE_KEY, quoteId);
  return quoteId;
}

function describeValue(item: SummaryItem): string {
  const parts: string[] = [];
  for (const slot of item.slots) {
    if (slot.value === undefined) {
      continue;
    }
    const options = slot.options;
    if (options !== undefined && options.source === 'static') {
      const match = options.options.find((option) => option.value === slot.value);
      if (match !== undefined) {
        parts.push(match.label);
        continue;
      }
    }
    parts.push(String(slot.value));
  }
  return parts.join(' · ');
}

function renderRail(summary: Summary, quoteId: string): void {
  clear(rail);
  rail.append(el('h2', { className: 'rail__title', text: 'Your quote journey' }));
  const list = el('ol', { className: 'rail__list' });
  for (const item of summary.items) {
    if (item.state === 'skipped') {
      continue;
    }
    const entry = el('li', { className: `rail-item rail-item--${item.state}` });
    entry.append(
      el('div', { className: 'rail-item__row' }, [
        el('span', { className: 'rail-item__dot' }),
        el('span', { className: 'rail-item__prompt', text: item.copy.prompt }),
      ]),
    );
    if (item.state === 'complete') {
      entry.append(el('p', { className: 'rail-item__value', text: describeValue(item) }));
      const edit = el('button', { className: 'rail-item__edit', text: 'Edit' });
      edit.type = 'button';
      edit.addEventListener('click', () => {
        renderEdit(quoteId, item);
      });
      entry.append(edit);
    }
    list.append(entry);
  }
  rail.append(list);
  const fill = el('div', { className: 'meter__fill' });
  fill.style.width = `${String(summary.progress.percent)}%`;
  rail.append(
    el('div', { className: 'meter' }, [fill]),
    el('p', { className: 'rail__pct', text: `${String(summary.progress.percent)}% complete` }),
  );
}

interface ScreenCardParts {
  readonly card: HTMLElement;
  readonly banner: HTMLElement;
}

function screenCard(
  title: string,
  help: string | undefined,
  body: HTMLElement,
  actionLabel: string,
  onAction: () => void,
  onCancel?: () => void,
): ScreenCardParts {
  const banner = el('p', { className: 'card__banner' });
  const action = el('button', { className: 'button button--primary', text: actionLabel });
  action.type = 'button';
  action.addEventListener('click', onAction);
  const actions = el('div', { className: 'card__actions' }, [action]);
  if (onCancel !== undefined) {
    const cancel = el('button', { className: 'button button--ghost', text: 'Cancel' });
    cancel.type = 'button';
    cancel.addEventListener('click', onCancel);
    actions.append(cancel);
  }
  const card = el('div', { className: 'card' }, [
    el('h1', { className: 'card__title', text: title }),
    ...(help !== undefined ? [el('p', { className: 'card__help', text: help })] : []),
    banner,
    body,
    actions,
  ]);
  return { card, banner };
}

function handleSubmitError(error: unknown, form: RenderedForm, banner: HTMLElement): void {
  if (error instanceof ApiError && error.status === 422 && error.issues.length > 0) {
    form.setIssues(error.issues);
    return;
  }
  if (error instanceof ApiError) {
    banner.textContent = `${error.code}: ${error.message}`;
    banner.classList.add('card__banner--visible');
    return;
  }
  throw error;
}

function renderFlowScreen(quoteId: string, next: Next): void {
  const screen = next.screen;
  if (screen === undefined) {
    throw new Error('flow screen requested but payload has none');
  }
  const form = rendererFor(screen.component)(screen);
  clear(stage);
  const { card, banner } = screenCard(
    screen.copy.prompt,
    screen.copy.help,
    form.root,
    'Continue',
    () => {
      const collected = form.collect();
      if (!collected.ok) {
        return;
      }
      void submitAnswers(quoteId, collected.batch)
        .then(() => refresh(quoteId))
        .catch((error: unknown) => {
          handleSubmitError(error, form, banner);
        });
    },
  );
  stage.append(card);
}

// Saving an edited screen: changed-and-still-answered slots go through /changes one at a
// time (each may invalidate downstream answers); anything collected that is no longer
// answered afterwards — invalidated siblings, or a slot newly required by the edit — is
// re-submitted as one /answers batch.
async function saveEdits(
  quoteId: string,
  item: SummaryItem,
  collected: Readonly<Record<string, AnswerValue>>,
): Promise<readonly string[]> {
  const original = new Map<string, AnswerValue>();
  for (const slot of item.slots) {
    if (slot.value !== undefined) {
      original.set(slot.id, slot.value);
    }
  }
  const answered = new Set(original.keys());
  const invalidated = new Set<string>();

  for (const slot of item.slots) {
    const value = collected[slot.id];
    if (value === undefined || !answered.has(slot.id) || original.get(slot.id) === value) {
      continue;
    }
    const result = await changeAnswer(quoteId, slot.id, value);
    for (const dead of result.invalidated) {
      answered.delete(dead);
      invalidated.add(dead);
    }
    answered.add(slot.id);
  }

  const batch: Record<string, AnswerValue> = {};
  for (const slot of item.slots) {
    const value = collected[slot.id];
    if (value !== undefined && !answered.has(slot.id)) {
      batch[slot.id] = value;
      invalidated.delete(slot.id);
    }
  }
  if (Object.keys(batch).length > 0) {
    await submitAnswers(quoteId, batch);
  }
  return [...invalidated];
}

function renderEdit(quoteId: string, item: SummaryItem): void {
  const form = rendererFor(item.component)(item);
  clear(stage);
  const { card, banner } = screenCard(
    item.copy.prompt,
    'You’re editing an earlier answer. Answers that depend on it will be cleared.',
    form.root,
    'Save changes',
    () => {
      const collected = form.collect();
      if (!collected.ok) {
        return;
      }
      void saveEdits(quoteId, item, collected.batch)
        .then((stillInvalid) => {
          if (stillInvalid.length > 0) {
            toast(
              `Cleared because they depended on your edit: ${stillInvalid.map(labelFor).join(', ')}`,
            );
          }
          return refresh(quoteId);
        })
        .catch((error: unknown) => {
          handleSubmitError(error, form, banner);
        });
    },
    () => {
      void refresh(quoteId);
    },
  );
  stage.append(card);
}

function quoteStat(label: string, value: string): HTMLElement {
  return el('div', { className: 'stat' }, [
    el('span', { className: 'stat__label', text: label }),
    el('span', { className: 'stat__value', text: value }),
  ]);
}

function renderQuote(quote: Quote): void {
  clear(stage);
  const breakdown = el('table', { className: 'breakdown' });
  breakdown.append(
    el('tr', {}, [
      el('th', { text: 'Factor' }),
      el('th', { text: 'Detail' }),
      el('th', { text: 'Monthly' }),
    ]),
  );
  for (const line of quote.breakdown) {
    breakdown.append(
      el('tr', {}, [
        el('td', { text: line.label }),
        el('td', { text: line.detail }),
        el('td', {
          className:
            line.amount >= 0 ? 'breakdown__amount' : 'breakdown__amount breakdown__amount--credit',
          text: `${line.amount >= 0 ? '+' : '−'} ${formatRand(Math.abs(line.amount))}`,
        }),
      ]),
    );
  }

  const startOver = el('button', { className: 'button button--ghost', text: 'Start over' });
  startOver.type = 'button';
  startOver.addEventListener('click', () => {
    window.localStorage.removeItem(STORAGE_KEY);
    void boot();
  });

  stage.append(
    el('div', { className: 'card card--quote' }, [
      el('p', { className: 'quote__ref', text: quote.reference }),
      el('h1', { className: 'quote__premium', text: `${formatRand(quote.monthlyPremium)} / month` }),
      el('p', {
        className: 'quote__vehicle',
        text: `${quote.vehicle.description} — insured value ${formatRand(quote.vehicle.estimatedValue)}`,
      }),
      el('span', {
        className: `badge ${quote.vehicle.source === 'enatis' ? 'badge--enatis' : 'badge--declared'}`,
        text: quote.vehicle.source === 'enatis' ? 'Verified via eNaTIS ✓' : 'Declared by you',
      }),
      el('div', { className: 'stats' }, [
        quoteStat('Annual (5% off)', formatRand(quote.annualPremium)),
        quoteStat('Excess', formatRand(quote.excess)),
        quoteStat('Driver age', String(quote.riskProfile.driverAge)),
        quoteStat('Area risk', quote.riskProfile.postalRiskBand),
      ]),
      el('h2', { className: 'quote__breakdown-title', text: 'How we calculated it' }),
      breakdown,
      el('p', {
        className: 'quote__hint',
        text: 'Want to tweak something? Edit any answer on the left — dependent answers are recalculated.',
      }),
      el('div', { className: 'card__actions' }, [startOver]),
    ]),
  );
}

async function refresh(quoteId: string): Promise<void> {
  const [next, summary] = await Promise.all([getNext(quoteId), getSummary(quoteId)]);
  renderRail(summary, quoteId);
  if (next.done) {
    if (next.quote === undefined) {
      throw new Error('done payload without a quote');
    }
    renderQuote(next.quote);
    return;
  }
  renderFlowScreen(quoteId, next);
}

async function boot(): Promise<void> {
  const quoteId = await ensureQuoteId();
  await refresh(quoteId);
}

const root = document.getElementById('root');
if (root === null) {
  throw new Error('missing #root');
}
root.append(shell());
void boot().catch((error: unknown) => {
  clear(stage);
  stage.append(
    el('div', { className: 'card card--error' }, [
      el('h1', { text: 'Something broke, loudly' }),
      el('p', { text: error instanceof Error ? error.message : String(error) }),
    ]),
  );
});
