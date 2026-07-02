import './styles.css';
import {
  ApiError,
  changeAnswer,
  createQuote,
  getNext,
  getSummary,
  submitAnswers,
  type AnswerValue,
  type Quote,
  type Screen,
  type SummaryItem,
} from './api.js';
import { rendererFor, type RenderedScreen } from './components.js';
import { clear, el, formatRand } from './dom.js';
import { labelFor } from './labels.js';

const STORAGE_KEY = 'dag-app-quote';

type Mode =
  | { readonly kind: 'flow' }
  | { readonly kind: 'edit'; readonly index: number }
  | { readonly kind: 'review' }
  | { readonly kind: 'quote' };

interface State {
  quoteId: string;
  mode: Mode;
  seenReview: boolean;
}

const screenHost = el('main', { className: 'phone__screen' });
const progressFill = el('div', { className: 'pbar__fill' });
const backButton = el('button', { className: 'appbar__back', text: '‹' });
const appTitle = el('span', { className: 'appbar__title', text: 'Dagalicious' });
const sheetHost = el('div', { className: 'sheet-host' });

function phoneShell(): HTMLElement {
  backButton.type = 'button';
  const appbar = el('div', { className: 'appbar' }, [
    backButton,
    appTitle,
    el('span', { className: 'appbar__spacer' }),
  ]);
  const pbar = el('div', { className: 'pbar' }, [progressFill]);
  return el('div', { className: 'stagewrap' }, [
    el('div', { className: 'phone' }, [
      el('div', { className: 'phone__notch' }),
      el('div', { className: 'statusbar' }, [
        el('span', { text: '09:41' }),
        el('span', { text: '▲▮ 5G ▮100%' }),
      ]),
      appbar,
      pbar,
      screenHost,
      sheetHost,
      el('div', { className: 'phone__home' }),
    ]),
  ]);
}

function sheet(message: string): void {
  const node = el('div', { className: 'sheet', text: message });
  sheetHost.append(node);
  window.setTimeout(() => {
    node.classList.add('sheet--out');
    window.setTimeout(() => {
      node.remove();
    }, 350);
  }, 3200);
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

function valueText(item: SummaryItem): string {
  const parts: string[] = [];
  for (const slot of item.slots) {
    if (slot.value === undefined) {
      continue;
    }
    if (slot.options !== undefined && slot.options.source === 'static') {
      const match = slot.options.options.find((option) => option.value === slot.value);
      if (match !== undefined) {
        parts.push(match.label);
        continue;
      }
    }
    parts.push(String(slot.value));
  }
  return parts.join(' · ');
}

function mountScreen(node: HTMLElement): void {
  clear(screenHost);
  node.classList.add('slide-in');
  screenHost.append(node);
}

function screenChrome(
  title: string,
  help: string | undefined,
  body: RenderedScreen,
  ctaLabel: string | undefined,
  onCta: () => void,
): HTMLElement {
  const parts: HTMLElement[] = [
    el('h1', { className: 'screen__title', text: title }),
    ...(help !== undefined ? [el('p', { className: 'screen__help', text: help })] : []),
    body.root,
  ];
  const container = el('div', { className: 'screen' }, parts);
  if (ctaLabel !== undefined) {
    const cta = el('button', { className: 'cta', text: ctaLabel });
    cta.type = 'button';
    cta.addEventListener('click', onCta);
    container.append(el('div', { className: 'cta-row' }, [cta]));
  }
  return container;
}

// Single-tap components call ctx.advance() themselves, so their screens skip the CTA row.
const AUTO_ADVANCE = new Set([
  'enatis-picker',
  'radio-cards',
  'boolean-cards',
  'option-list',
  'cover-cards',
  'postcode-pad',
]);

function submitIssue(error: unknown, body: RenderedScreen): void {
  if (error instanceof ApiError && error.status === 422 && error.issues.length > 0) {
    body.setIssues(error.issues);
    return;
  }
  if (error instanceof ApiError) {
    sheet(`${error.code}: ${error.message}`);
    return;
  }
  throw error;
}

async function completeItems(state: State): Promise<readonly SummaryItem[]> {
  const summary = await getSummary(state.quoteId);
  return summary.items.filter((item) => item.state === 'complete');
}

function renderFlow(state: State, screen: Screen, percent: number): void {
  progressFill.style.width = `${String(percent)}%`;
  appTitle.textContent = 'Dagalicious';
  // `advance` is only ever invoked after `body` is constructed (taps happen post-render),
  // so the hoisted reference is safe and lets body stay const.
  function runAdvance(): void {
    const collected = body.collect();
    if (!collected.ok) {
      return;
    }
    void submitAnswers(state.quoteId, collected.batch)
      .then(() => refresh(state))
      .catch((error: unknown) => {
        submitIssue(error, body);
      });
  }
  const body = rendererFor(screen.component)(screen, {
    advance: () => {
      runAdvance();
    },
  });
  const chrome = screenChrome(
    screen.copy.prompt,
    screen.copy.help,
    body,
    AUTO_ADVANCE.has(screen.component) ? undefined : 'Continue',
    () => {
      runAdvance();
    },
  );
  mountScreen(chrome);
}

// Same edit algorithm as any surface must implement: changed answered slots go through
// /changes (collecting invalidations), then anything collected-but-no-longer-answered is
// re-submitted as one batch.
async function saveEdits(
  state: State,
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
    const result = await changeAnswer(state.quoteId, slot.id, value);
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
    await submitAnswers(state.quoteId, batch);
  }
  return [...invalidated];
}

async function renderEdit(state: State, index: number): Promise<void> {
  const items = await completeItems(state);
  const item = items[index];
  if (item === undefined) {
    state.mode = { kind: 'flow' };
    await refresh(state);
    return;
  }
  appTitle.textContent = 'Edit answer';
  const body = rendererFor(item.component)(item, { advance: () => undefined });
  const chrome = screenChrome(item.copy.prompt, 'Editing — dependent answers will be cleared.', body, 'Save', () => {
    const collected = body.collect();
    if (!collected.ok) {
      return;
    }
    void saveEdits(state, item, collected.batch)
      .then((cleared) => {
        if (cleared.length > 0) {
          sheet(`Cleared: ${cleared.map(labelFor).join(', ')}`);
        }
        state.mode = { kind: 'flow' };
        return refresh(state);
      })
      .catch((error: unknown) => {
        submitIssue(error, body);
      });
  });
  mountScreen(chrome);
}

async function renderReview(state: State): Promise<void> {
  const items = await completeItems(state);
  appTitle.textContent = 'Review';
  const list = el('div', { className: 'review' });
  items.forEach((item, index) => {
    const row = el('button', { className: 'review__row' }, [
      el('span', { className: 'review__prompt', text: item.copy.prompt }),
      el('span', { className: 'review__value', text: valueText(item) }),
      el('span', { className: 'review__chev', text: '›' }),
    ]);
    row.type = 'button';
    row.addEventListener('click', () => {
      state.mode = { kind: 'edit', index };
      void renderEdit(state, index);
    });
    list.append(row);
  });
  const cta = el('button', { className: 'cta', text: 'Get my quote' });
  cta.type = 'button';
  cta.addEventListener('click', () => {
    state.seenReview = true;
    state.mode = { kind: 'quote' };
    void refresh(state);
  });
  mountScreen(
    el('div', { className: 'screen' }, [
      el('h1', { className: 'screen__title', text: 'Everything look right?' }),
      el('p', { className: 'screen__help', text: 'Tap any answer to change it.' }),
      list,
      el('div', { className: 'cta-row' }, [cta]),
    ]),
  );
}

function renderQuote(state: State, quote: Quote): void {
  appTitle.textContent = 'Your quote';
  progressFill.style.width = '100%';
  const breakdown = el('div', { className: 'bd' });
  for (const line of quote.breakdown) {
    breakdown.append(
      el('div', { className: 'bd__row' }, [
        el('div', {}, [
          el('p', { className: 'bd__label', text: line.label }),
          el('p', { className: 'bd__detail', text: line.detail }),
        ]),
        el('span', {
          className: line.amount >= 0 ? 'bd__amt' : 'bd__amt bd__amt--credit',
          text: `${line.amount >= 0 ? '+' : '−'}${formatRand(Math.abs(line.amount))}`,
        }),
      ]),
    );
  }
  const details = el('details', { className: 'bd-wrap' }, [
    el('summary', { text: 'How we calculated it' }),
    breakdown,
  ]);

  const adjust = el('button', { className: 'cta cta--ghost', text: 'Adjust answers' });
  adjust.type = 'button';
  adjust.addEventListener('click', () => {
    state.mode = { kind: 'review' };
    void renderReview(state);
  });
  const restart = el('button', { className: 'cta cta--ghost', text: 'Start over' });
  restart.type = 'button';
  restart.addEventListener('click', () => {
    window.localStorage.removeItem(STORAGE_KEY);
    void boot();
  });

  mountScreen(
    el('div', { className: 'screen screen--quote' }, [
      el('p', { className: 'q__ref', text: quote.reference }),
      el('h1', { className: 'q__premium', text: formatRand(quote.monthlyPremium) }),
      el('p', { className: 'q__per', text: 'per month' }),
      el('div', { className: 'q__vehicle' }, [
        el('p', { text: quote.vehicle.description }),
        el('span', {
          className: 'q__badge',
          text: quote.vehicle.source === 'enatis' ? 'eNaTIS ✓' : 'Declared',
        }),
      ]),
      el('div', { className: 'q__stats' }, [
        el('div', { className: 'q__stat' }, [
          el('span', { text: 'Annual' }),
          el('strong', { text: formatRand(quote.annualPremium) }),
        ]),
        el('div', { className: 'q__stat' }, [
          el('span', { text: 'Excess' }),
          el('strong', { text: formatRand(quote.excess) }),
        ]),
        el('div', { className: 'q__stat' }, [
          el('span', { text: 'Area risk' }),
          el('strong', { text: quote.riskProfile.postalRiskBand }),
        ]),
      ]),
      details,
      el('div', { className: 'cta-row cta-row--stack' }, [adjust, restart]),
    ]),
  );
}

async function refresh(state: State): Promise<void> {
  const next = await getNext(state.quoteId);
  if (!next.done) {
    if (next.screen === undefined) {
      throw new Error('screen payload missing');
    }
    state.mode = { kind: 'flow' };
    renderFlow(state, next.screen, next.progress.percent);
    return;
  }
  if (next.quote === undefined) {
    throw new Error('done payload without quote');
  }
  if (!state.seenReview) {
    state.mode = { kind: 'review' };
    await renderReview(state);
    return;
  }
  state.mode = { kind: 'quote' };
  renderQuote(state, next.quote);
}

const state: State = { quoteId: '', mode: { kind: 'flow' }, seenReview: false };

backButton.addEventListener('click', () => {
  void (async () => {
    const items = await completeItems(state);
    if (items.length === 0) {
      return;
    }
    const currentIndex = state.mode.kind === 'edit' ? state.mode.index : items.length;
    const previous = currentIndex - 1;
    if (previous < 0) {
      state.mode = { kind: 'flow' };
      await refresh(state);
      return;
    }
    state.mode = { kind: 'edit', index: previous };
    await renderEdit(state, previous);
  })();
});

async function boot(): Promise<void> {
  state.quoteId = await ensureQuoteId();
  state.seenReview = false;
  state.mode = { kind: 'flow' };
  await refresh(state);
}

const root = document.getElementById('root');
if (root === null) {
  throw new Error('missing #root');
}
root.append(phoneShell());
void boot().catch((error: unknown) => {
  mountScreen(
    el('div', { className: 'screen' }, [
      el('h1', { className: 'screen__title', text: 'Hard failure' }),
      el('p', { className: 'screen__help', text: error instanceof Error ? error.message : String(error) }),
    ]),
  );
});
