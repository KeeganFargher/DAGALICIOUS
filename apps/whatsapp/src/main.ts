import './styles.css';
import {
  ApiError,
  changeAnswer,
  createQuote,
  fetchOptionsByHref,
  getNext,
  getSummary,
  submitAnswers,
  type AnswerValue,
  type OptionChoice,
  type Quote,
  type Screen,
  type Slot,
  type SummaryItem,
} from './api.js';
import { clear, el, formatRand } from './dom.js';
import { labelFor } from './labels.js';

const STORAGE_KEY = 'dag-wa-quote';

// The adapter's whole vocabulary. The engine's whatsapp channel config promises to only
// ever resolve these three components; anything else is a contract breach.
const WA_COMPONENTS = new Set(['wa-text', 'wa-buttons', 'wa-list']);

type Pending =
  | {
      readonly kind: 'slot';
      readonly slot: Slot;
      readonly component: string;
      readonly options: readonly OptionChoice[] | undefined;
      readonly change: boolean;
    }
  | { readonly kind: 'edit-pick'; readonly items: readonly SummaryItem[] };

interface ChatState {
  quoteId: string;
  pending: Pending | undefined;
}

const state: ChatState = { quoteId: '', pending: undefined };

const thread = el('div', { className: 'thread' });
const sheetHost = el('div', { className: 'wa-sheet-host' });
const input = el('input', { className: 'bar__input' });
const sendButton = el('button', { className: 'bar__send', text: '➤' });

function chrome(): HTMLElement {
  input.placeholder = 'Type a message';
  sendButton.type = 'button';
  const header = el('header', { className: 'wa-head' }, [
    el('span', { className: 'wa-head__back', text: '‹' }),
    el('div', { className: 'wa-head__avatar', text: '◆' }),
    el('div', { className: 'wa-head__names' }, [
      el('div', { className: 'wa-head__name' }, [
        el('span', { text: 'Dagalicious Insure' }),
        el('span', { className: 'wa-head__badge', text: '✓' }),
      ]),
      el('div', { className: 'wa-head__status', text: 'online' }),
    ]),
    el('span', { className: 'wa-head__icons', text: '📹  📞  ⋮' }),
  ]);
  const bar = el('footer', { className: 'bar' }, [
    el('span', { className: 'bar__emoji', text: '😊' }),
    input,
    sendButton,
  ]);
  return el('div', { className: 'wa' }, [header, thread, sheetHost, bar]);
}

function timeNow(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

// WhatsApp bold: *text* → <strong>, built via DOM nodes (no innerHTML anywhere).
function waFormat(text: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const parts = text.split('*');
  // Odd split-parts are bold only when the asterisks pair up; otherwise render literally.
  const balanced = parts.length % 2 === 1;
  parts.forEach((part, index) => {
    if (part.length === 0) {
      return;
    }
    if (balanced && index % 2 === 1) {
      fragment.append(el('strong', { text: part }));
    } else {
      fragment.append(document.createTextNode(part));
    }
  });
  return fragment;
}

function scrollToEnd(): void {
  thread.scrollTop = thread.scrollHeight;
}

let saidToday = false;
function ensureDayChip(): void {
  if (saidToday) {
    return;
  }
  saidToday = true;
  thread.append(el('div', { className: 'chip' }, [el('span', { text: 'Today' })]));
  thread.append(
    el('div', { className: 'chip chip--notice' }, [
      el('span', { text: '🔒 Messages are end-to-end encrypted (demo)' }),
    ]),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

async function botBubble(build: (bubble: HTMLElement) => void): Promise<HTMLElement> {
  ensureDayChip();
  const typing = el('div', { className: 'msg msg--in' }, [
    el('div', { className: 'bubble bubble--typing' }, [
      el('span', { className: 'dot' }),
      el('span', { className: 'dot' }),
      el('span', { className: 'dot' }),
    ]),
  ]);
  thread.append(typing);
  scrollToEnd();
  await sleep(520);
  typing.remove();
  const bubble = el('div', { className: 'bubble bubble--in' });
  build(bubble);
  bubble.append(el('span', { className: 'stamp', text: timeNow() }));
  thread.append(el('div', { className: 'msg msg--in' }, [bubble]));
  scrollToEnd();
  return bubble;
}

async function botSay(text: string): Promise<void> {
  await botBubble((bubble) => {
    bubble.append(el('p', { className: 'bubble__text' }, [waFormat(text)]));
  });
}

function userSay(text: string): void {
  ensureDayChip();
  const ticks = el('span', { className: 'ticks', text: '✓✓' });
  const bubble = el('div', { className: 'bubble bubble--out' }, [
    el('p', { className: 'bubble__text', text }),
    el('span', { className: 'stamp' }, [el('span', { text: timeNow() }), ticks]),
  ]);
  thread.append(el('div', { className: 'msg msg--out' }, [bubble]));
  window.setTimeout(() => {
    ticks.classList.add('ticks--read');
  }, 750);
  scrollToEnd();
}

function openSheet(
  title: string,
  options: readonly OptionChoice[],
  onPick: (option: OptionChoice) => void,
): void {
  clear(sheetHost);
  let chosen: OptionChoice | undefined;
  const rows = el('div', { className: 'wa-sheet__rows' });
  options.forEach((option) => {
    const radio = el('span', { className: 'wa-sheet__radio' });
    const row = el('button', { className: 'wa-sheet__row' }, [
      el('div', { className: 'wa-sheet__rowtext' }, [
        el('span', { className: 'wa-sheet__label', text: option.label }),
        ...(option.description !== undefined
          ? [el('span', { className: 'wa-sheet__desc', text: option.description })]
          : []),
      ]),
      radio,
    ]);
    row.type = 'button';
    row.addEventListener('click', () => {
      chosen = option;
      for (const sibling of rows.querySelectorAll('.wa-sheet__radio--on')) {
        sibling.classList.remove('wa-sheet__radio--on');
      }
      radio.classList.add('wa-sheet__radio--on');
    });
    rows.append(row);
  });
  const send = el('button', { className: 'wa-sheet__send', text: 'Send' });
  send.type = 'button';
  send.addEventListener('click', () => {
    if (chosen === undefined) {
      return;
    }
    clear(sheetHost);
    onPick(chosen);
  });
  const close = el('button', { className: 'wa-sheet__close', text: '✕' });
  close.type = 'button';
  close.addEventListener('click', () => {
    clear(sheetHost);
  });
  sheetHost.append(
    el('div', { className: 'wa-sheet' }, [
      el('div', { className: 'wa-sheet__grab' }),
      el('div', { className: 'wa-sheet__head' }, [el('span', { text: title }), close]),
      rows,
      send,
    ]),
  );
  scrollToEnd();
}

async function slotOptions(slot: Slot): Promise<readonly OptionChoice[] | undefined> {
  if (slot.options === undefined) {
    return undefined;
  }
  if (slot.options.source === 'static') {
    return slot.options.options;
  }
  // Single-slot sequencing means every param upstream of this slot is already answered, so
  // the engine always hands WhatsApp a fully resolved href.
  if (slot.options.href === undefined) {
    throw new Error(`slot ${slot.id} arrived with an unresolved options endpoint`);
  }
  return fetchOptionsByHref(slot.options.href);
}

async function presentSlot(
  screen: { component: string; copy: { prompt: string; help?: string | undefined } },
  slot: Slot,
  change: boolean,
): Promise<void> {
  if (!WA_COMPONENTS.has(screen.component)) {
    throw new Error(`whatsapp surface has no renderer for component "${screen.component}"`);
  }
  const options = await slotOptions(slot);
  state.pending = { kind: 'slot', slot, component: screen.component, options, change };

  if (screen.component === 'wa-text') {
    const help = screen.copy.help;
    await botSay(help === undefined ? screen.copy.prompt : `${screen.copy.prompt}\n_${help}_`);
    return;
  }
  if (options === undefined) {
    throw new Error(`component ${screen.component} needs options for slot ${slot.id}`);
  }
  if (screen.component === 'wa-buttons') {
    await botBubble((bubble) => {
      bubble.append(el('p', { className: 'bubble__text' }, [waFormat(screen.copy.prompt)]));
      const buttonRow = el('div', { className: 'bubble__buttons' });
      for (const option of options) {
        const button = el('button', { className: 'bubble__button', text: option.label });
        button.type = 'button';
        button.addEventListener('click', () => {
          void answerWith(option.label, option.value);
        });
        buttonRow.append(button);
      }
      bubble.append(buttonRow);
    });
    return;
  }
  await botBubble((bubble) => {
    bubble.append(el('p', { className: 'bubble__text' }, [waFormat(screen.copy.prompt)]));
    const open = el('button', { className: 'bubble__button bubble__button--list', text: '☰ View options' });
    open.type = 'button';
    open.addEventListener('click', () => {
      openSheet(screen.copy.prompt, options, (option) => {
        void answerWith(option.label, option.value);
      });
    });
    bubble.append(open);
  });
}

async function presentScreen(screen: Screen): Promise<void> {
  const slot = screen.slots[0];
  if (slot === undefined || screen.slots.length !== 1) {
    throw new Error('whatsapp channel promises single-slot screens');
  }
  await presentSlot(screen, slot, false);
}

function valueLabel(slot: Slot): string {
  if (slot.options !== undefined && slot.options.source === 'static') {
    const match = slot.options.options.find((option) => option.value === slot.value);
    if (match !== undefined) {
      return match.label;
    }
  }
  return String(slot.value ?? '—');
}

async function presentQuote(quote: Quote): Promise<void> {
  state.pending = undefined;
  await botSay('🎉 *Your quote is ready!*');
  await botBubble((bubble) => {
    bubble.classList.add('bubble--card');
    bubble.append(
      el('p', { className: 'qcard__ref', text: quote.reference }),
      el('p', { className: 'qcard__premium', text: `${formatRand(quote.monthlyPremium)} / month` }),
      el('p', {
        className: 'qcard__line',
        text: `${quote.vehicle.description} ${quote.vehicle.source === 'enatis' ? '(eNaTIS ✓)' : '(declared)'}`,
      }),
      el('p', {
        className: 'qcard__line',
        text: `Annual ${formatRand(quote.annualPremium)} · Excess ${formatRand(quote.excess)}`,
      }),
    );
    const rows = el('div', { className: 'qcard__rows' });
    for (const line of quote.breakdown) {
      rows.append(
        el('div', { className: 'qcard__row' }, [
          el('span', { text: line.label }),
          el('span', {
            className: line.amount >= 0 ? 'qcard__amt' : 'qcard__amt qcard__amt--credit',
            text: `${line.amount >= 0 ? '+' : '−'}${formatRand(Math.abs(line.amount))}`,
          }),
        ]),
      );
    }
    bubble.append(rows);
  });
  await botSay('Reply *edit* to tweak an answer, *summary* to see everything, or *restart* for a new quote.');
}

async function pump(): Promise<void> {
  const next = await getNext(state.quoteId);
  if (next.done) {
    if (next.quote === undefined) {
      throw new Error('done payload without quote');
    }
    await presentQuote(next.quote);
    return;
  }
  if (next.screen === undefined) {
    throw new Error('screen payload missing');
  }
  await presentScreen(next.screen);
}

async function answerWith(display: string, value: AnswerValue): Promise<void> {
  const pending = state.pending;
  if (pending === undefined || pending.kind !== 'slot') {
    return;
  }
  userSay(display);
  try {
    if (pending.change) {
      const result = await changeAnswer(state.quoteId, pending.slot.id, value);
      await botSay('Updated ✓');
      if (result.invalidated.length > 0) {
        await botSay(
          `I've cleared these because they depended on that answer: *${result.invalidated
            .map(labelFor)
            .join(', ')}* — let's redo them.`,
        );
      }
    } else {
      await submitAnswers(state.quoteId, { [pending.slot.id]: value });
    }
    state.pending = undefined;
    await pump();
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) {
      const detail = error.issues[0]?.message ?? error.message;
      await botSay(`Hmm — ${detail}. Please try again.`);
      return;
    }
    if (error instanceof ApiError) {
      await botSay(`Something went wrong (${error.code}): ${error.message}`);
      return;
    }
    throw error;
  }
}

function coerceTyped(slot: Slot, text: string): { ok: true; value: AnswerValue } | { ok: false; message: string } {
  if (slot.constraints.kind === 'int') {
    if (!/^-?\d+$/.test(text)) {
      return { ok: false, message: 'reply with a number' };
    }
    return { ok: true, value: Number(text) };
  }
  if (slot.constraints.kind === 'boolean') {
    const lowered = text.toLowerCase();
    if (['yes', 'y', 'true'].includes(lowered)) {
      return { ok: true, value: true };
    }
    if (['no', 'n', 'false'].includes(lowered)) {
      return { ok: true, value: false };
    }
    return { ok: false, message: 'reply *yes* or *no*' };
  }
  return { ok: true, value: text };
}

function matchOption(options: readonly OptionChoice[], text: string): OptionChoice | undefined {
  const lowered = text.toLowerCase();
  const byIndex = /^\d{1,2}$/.test(text) ? options[Number(text) - 1] : undefined;
  if (byIndex !== undefined) {
    return byIndex;
  }
  return options.find(
    (option) => option.label.toLowerCase() === lowered || String(option.value).toLowerCase() === lowered,
  );
}

async function commandSummary(): Promise<void> {
  const summary = await getSummary(state.quoteId);
  const lines: string[] = [];
  for (const item of summary.items) {
    if (item.state !== 'complete') {
      continue;
    }
    for (const slot of item.slots) {
      if (slot.value === undefined) {
        continue;
      }
      lines.push(`*${labelFor(slot.id)}:* ${valueLabel(slot)}`);
    }
  }
  if (lines.length === 0) {
    await botSay('Nothing answered yet — let’s get going!');
    return;
  }
  const progress = `${String(summary.progress.answered + summary.progress.skipped)} of ${String(summary.progress.total)} done`;
  await botSay(`Here’s what I have (${progress}):\n${lines.join('\n')}`);
}

async function completeItems(): Promise<readonly SummaryItem[]> {
  const summary = await getSummary(state.quoteId);
  return summary.items.filter((item) => item.state === 'complete');
}

async function startChange(item: SummaryItem): Promise<void> {
  const slot = item.slots[0];
  if (slot === undefined) {
    throw new Error('summary item without slots');
  }
  await botSay(`You answered *${valueLabel(slot)}* for “${item.copy.prompt}”. Send a new answer:`);
  await presentSlot(item, slot, true);
}

async function commandBack(): Promise<void> {
  const items = await completeItems();
  const last = items[items.length - 1];
  if (last === undefined) {
    await botSay('Nothing to go back to yet.');
    return;
  }
  await startChange(last);
}

async function commandEdit(): Promise<void> {
  const items = await completeItems();
  if (items.length === 0) {
    await botSay('Nothing to edit yet.');
    return;
  }
  const options: readonly OptionChoice[] = items.map((item, index) => {
    const slot = item.slots[0];
    return {
      value: index,
      label: slot === undefined ? item.copy.prompt : labelFor(slot.id),
      description: slot === undefined ? '' : valueLabel(slot),
    };
  });
  state.pending = { kind: 'edit-pick', items };
  await botBubble((bubble) => {
    bubble.append(el('p', { className: 'bubble__text', text: 'Which answer would you like to change?' }));
    const open = el('button', { className: 'bubble__button bubble__button--list', text: '☰ Pick an answer' });
    open.type = 'button';
    open.addEventListener('click', () => {
      openSheet('Change an answer', options, (option) => {
        const picked = items[Number(option.value)];
        if (picked !== undefined) {
          userSay(option.label);
          void startChange(picked);
        }
      });
    });
    bubble.append(open);
  });
}

async function commandRestart(): Promise<void> {
  window.localStorage.removeItem(STORAGE_KEY);
  await botSay('Starting fresh! 🧼');
  await boot(false);
}

async function handleText(raw: string): Promise<void> {
  const text = raw.trim();
  if (text.length === 0) {
    return;
  }
  const command = text.toLowerCase();
  if (command === 'restart') {
    userSay(text);
    await commandRestart();
    return;
  }
  if (command === 'summary') {
    userSay(text);
    await commandSummary();
    return;
  }
  if (command === 'back') {
    userSay(text);
    await commandBack();
    return;
  }
  if (command === 'edit') {
    userSay(text);
    await commandEdit();
    return;
  }

  const pending = state.pending;
  if (pending === undefined) {
    userSay(text);
    await botSay('Your quote is done — reply *edit*, *summary* or *restart*.');
    return;
  }
  if (pending.kind === 'edit-pick') {
    userSay(text);
    const index = Number(text) - 1;
    const picked = pending.items[index];
    if (picked === undefined) {
      await botSay('Tap *Pick an answer* or reply with the item number.');
      return;
    }
    await startChange(picked);
    return;
  }
  if (pending.options !== undefined) {
    const match = matchOption(pending.options, text);
    if (match === undefined) {
      userSay(text);
      await botSay('I didn’t catch that — tap an option, or reply with its number or exact name.');
      return;
    }
    await answerWith(match.label, match.value);
    return;
  }
  const coerced = coerceTyped(pending.slot, text);
  if (!coerced.ok) {
    userSay(text);
    await botSay(`Hmm — ${coerced.message}.`);
    return;
  }
  await answerWith(text, coerced.value);
}

async function boot(resuming: boolean): Promise<void> {
  const existing = window.localStorage.getItem(STORAGE_KEY);
  if (existing !== null && resuming) {
    state.quoteId = existing;
    await botSay('Welcome back! Picking up where we left off. (You can reply *back*, *edit*, *summary* or *restart* anytime.)');
  } else {
    state.quoteId = await createQuote();
    window.localStorage.setItem(STORAGE_KEY, state.quoteId);
    await botSay('Hi! 👋 I’m the *Dagalicious Insure* assistant. I’ll quote your car right here in the chat.');
    await botSay('Tip: you can reply *back*, *edit*, *summary* or *restart* at any point.');
  }
  await pump();
}

function submitFromBar(): void {
  const value = input.value;
  input.value = '';
  void handleText(value);
}

sendButton.addEventListener('click', submitFromBar);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    submitFromBar();
  }
});

const root = document.getElementById('root');
if (root === null) {
  throw new Error('missing #root');
}
root.append(chrome());
void boot(true).catch((error: unknown) => {
  void botSay(`Hard failure: ${error instanceof Error ? error.message : String(error)}`);
});
