import {
  fetchOptions,
  fetchOptionsByHref,
  type AnswerValue,
  type OptionChoice,
  type Screen,
  type Slot,
} from './api.js';
import { el } from './dom.js';
import { labelFor } from './labels.js';

export interface CollectOk {
  readonly ok: true;
  readonly batch: Readonly<Record<string, AnswerValue>>;
}
export type CollectResult = CollectOk | { readonly ok: false };

export interface RenderedScreen {
  readonly root: HTMLElement;
  collect(): CollectResult;
  setIssues(issues: readonly { slot: string; message: string }[]): void;
}

export interface RenderContext {
  // Wired in flow mode only: single-tap components call this to submit without a CTA press.
  // In edit mode it is a no-op so a tap never saves behind the user's back.
  readonly advance: () => void;
}

export type Renderer = (screen: Screen, ctx: RenderContext) => RenderedScreen;

function slotIn(screen: Screen, id: string): Slot {
  const slot = screen.slots.find((candidate) => candidate.id === id);
  if (slot === undefined) {
    throw new Error(`screen ${screen.intent} is missing expected slot ${id}`);
  }
  return slot;
}

function staticOptions(slot: Slot): readonly OptionChoice[] {
  if (slot.options === undefined || slot.options.source !== 'static') {
    throw new Error(`slot ${slot.id} has no static options in the payload`);
  }
  return slot.options.options;
}

async function endpointOptions(
  slot: Slot,
  local: Readonly<Record<string, AnswerValue>> = {},
): Promise<readonly OptionChoice[]> {
  if (slot.options === undefined || slot.options.source !== 'endpoint') {
    throw new Error(`slot ${slot.id} has no options endpoint in the payload`);
  }
  if (slot.options.href !== undefined) {
    return fetchOptionsByHref(slot.options.href);
  }
  const params: Record<string, AnswerValue> = {};
  for (const param of slot.options.params) {
    const value = param.value ?? local[param.slot];
    if (value === undefined) {
      throw new Error(`options for ${slot.id} need ${param.slot} first`);
    }
    params[param.slot] = value;
  }
  return fetchOptions(slot.options.endpoint, params);
}

interface Field {
  readonly slotId: string;
  readonly root: HTMLElement;
  get(): AnswerValue | undefined;
  setError(message: string): void;
  isVisible(): boolean;
}

function errorLine(): HTMLElement {
  return el('p', { className: 'err' });
}

function wrap(slotId: string, control: HTMLElement, error: HTMLElement, label?: string): HTMLElement {
  return el('div', { className: 'fld' }, [
    el('span', { className: 'fld__label', text: label ?? labelFor(slotId) }),
    control,
    error,
  ]);
}

function textInput(slot: Slot, placeholder: string): Field & { readonly input: HTMLInputElement } {
  const input = el('input', { className: 'tin' });
  input.placeholder = placeholder;
  if (slot.constraints.kind === 'text') {
    input.maxLength = slot.constraints.maxLength;
    switch (slot.constraints.format) {
      case 'email':
        input.type = 'email';
        break;
      case 'phone-za':
        input.type = 'tel';
        break;
      case 'date-iso':
        input.type = 'date';
        break;
      case 'sa-id':
        input.inputMode = 'numeric';
        break;
      case undefined:
        break;
    }
  }
  if (typeof slot.value === 'string') {
    input.value = slot.value;
  }
  const error = errorLine();
  input.addEventListener('input', () => {
    error.textContent = '';
  });
  return {
    slotId: slot.id,
    input,
    root: wrap(slot.id, input, error),
    get: () => (input.value.trim().length > 0 ? input.value.trim() : undefined),
    setError: (message) => {
      error.textContent = message;
    },
    isVisible: () => true,
  };
}

function stepper(slot: Slot): Field {
  if (slot.constraints.kind !== 'int') {
    throw new Error(`stepper needs int constraints for ${slot.id}`);
  }
  const { min, max } = slot.constraints;
  let value = typeof slot.value === 'number' ? slot.value : min;
  const display = el('span', { className: 'step__num', text: String(value) });
  const minus = el('button', { className: 'step__btn', text: '−' });
  const plus = el('button', { className: 'step__btn', text: '+' });
  minus.type = 'button';
  plus.type = 'button';
  minus.addEventListener('click', () => {
    value = Math.max(min, value - 1);
    display.textContent = String(value);
  });
  plus.addEventListener('click', () => {
    value = Math.min(max, value + 1);
    display.textContent = String(value);
  });
  const error = errorLine();
  return {
    slotId: slot.id,
    root: wrap(slot.id, el('div', { className: 'step' }, [minus, display, plus]), error),
    get: () => value,
    setError: (message) => {
      error.textContent = message;
    },
    isVisible: () => true,
  };
}

interface RowListField extends Field {
  onPick(listener: (value: AnswerValue) => void): void;
  setRows(options: readonly OptionChoice[]): void;
}

function rowList(slot: Slot, initial: readonly OptionChoice[], showLabel: boolean): RowListField {
  const list = el('div', { className: 'rows' });
  const error = errorLine();
  let selected: AnswerValue | undefined = slot.value;
  const listeners: ((value: AnswerValue) => void)[] = [];
  const setRows = (options: readonly OptionChoice[]): void => {
    list.replaceChildren();
    for (const option of options) {
      const row = el('button', { className: 'row' }, [
        el('span', { className: 'row__label', text: option.label }),
        ...(option.description !== undefined
          ? [el('span', { className: 'row__sub', text: option.description })]
          : []),
      ]);
      row.type = 'button';
      if (option.value === 'OTHER') {
        row.classList.add('row--other');
      }
      if (selected === option.value) {
        row.classList.add('row--on');
      }
      row.addEventListener('click', () => {
        selected = option.value;
        error.textContent = '';
        for (const sibling of list.children) {
          sibling.classList.remove('row--on');
        }
        row.classList.add('row--on');
        for (const listener of listeners) {
          listener(option.value);
        }
      });
      list.append(row);
    }
  };
  setRows(initial);
  const root = showLabel
    ? wrap(slot.id, list, error)
    : el('div', { className: 'fld' }, [list, error]);
  return {
    slotId: slot.id,
    root,
    get: () => selected,
    setError: (message) => {
      error.textContent = message;
    },
    isVisible: () => true,
    onPick: (listener) => {
      listeners.push(listener);
    },
    setRows,
  };
}

function screenOf(fields: readonly Field[], intro?: HTMLElement): RenderedScreen {
  const root = el('div', { className: 'screen-body' });
  if (intro !== undefined) {
    root.append(intro);
  }
  for (const field of fields) {
    root.append(field.root);
  }
  return {
    root,
    collect: () => {
      const batch: Record<string, AnswerValue> = {};
      let ok = true;
      for (const field of fields) {
        if (!field.isVisible()) {
          continue;
        }
        const value = field.get();
        if (value === undefined) {
          field.setError('Required');
          ok = false;
          continue;
        }
        batch[field.slotId] = value;
      }
      return ok ? { ok: true, batch } : { ok: false };
    },
    setIssues: (issues) => {
      for (const issue of issues) {
        const field = fields.find((candidate) => candidate.slotId === issue.slot);
        if (field === undefined) {
          throw new Error(`server flagged ${issue.slot}, which this screen does not render`);
        }
        field.setError(issue.message);
      }
    },
  };
}

const idCapture: Renderer = (screen) => {
  const slot = slotIn(screen, 'applicant.idNumber');
  const field = textInput(slot, '0000000000000');
  field.input.classList.add('tin--id');
  const scan = el('button', { className: 'scan', text: '⌗ Scan your ID book (demo)' });
  scan.type = 'button';
  scan.addEventListener('click', () => {
    field.input.focus();
  });
  const body = screenOf([field]);
  body.root.append(scan);
  return body;
};

const contactCard: Renderer = (screen) =>
  screenOf([
    textInput(slotIn(screen, 'applicant.fullName'), 'Thandi Mokoena'),
    textInput(slotIn(screen, 'applicant.email'), 'you@example.com'),
    textInput(slotIn(screen, 'applicant.phone'), '082 000 0000'),
  ]);

const enatisPicker: Renderer = (screen, ctx) => {
  const slot = slotIn(screen, 'vehicle.registration');
  const list = rowList(slot, [], false);
  void endpointOptions(slot).then((options) => {
    list.setRows(options);
  });
  list.onPick(() => {
    ctx.advance();
  });
  return screenOf([list]);
};

const yearWheel: Renderer = (screen) => {
  const slot = slotIn(screen, 'vehicle.year');
  if (slot.constraints.kind !== 'int') {
    throw new Error('year-wheel expects int constraints');
  }
  const { min, max } = slot.constraints;
  const years: number[] = [];
  for (let year = max; year >= min; year -= 1) {
    years.push(year);
  }
  let selected = typeof slot.value === 'number' ? slot.value : 2018;
  const drum = el('div', { className: 'wheel' });
  const items = years.map((year) => {
    const item = el('div', { className: 'wheel__item', text: String(year) });
    drum.append(item);
    return { year, item };
  });
  const highlight = (): void => {
    const index = Math.round(drum.scrollTop / 44);
    const entry = items[Math.min(items.length - 1, Math.max(0, index))];
    if (entry === undefined) {
      return;
    }
    selected = entry.year;
    for (const { item } of items) {
      item.classList.remove('wheel__item--on');
    }
    entry.item.classList.add('wheel__item--on');
  };
  drum.addEventListener('scroll', highlight);
  window.setTimeout(() => {
    const index = years.indexOf(selected);
    drum.scrollTop = (index >= 0 ? index : 0) * 44;
    highlight();
  }, 0);
  const error = errorLine();
  const frame = el('div', { className: 'wheel-frame' }, [
    drum,
    el('div', { className: 'wheel__lens' }),
  ]);
  return {
    root: el('div', { className: 'screen-body' }, [frame, error]),
    collect: () => ({ ok: true, batch: { [slot.id]: selected } }),
    setIssues: (issues) => {
      error.textContent = issues.map((issue) => issue.message).join(' ');
    },
  };
};

const makeModelSearch: Renderer = (screen, ctx) => {
  const makeSlot = slotIn(screen, 'vehicle.make');
  const modelSlot = slotIn(screen, 'vehicle.model');
  const search = el('input', { className: 'tin tin--search' });
  search.placeholder = 'Search…';
  const stageTitle = el('p', { className: 'mm__stage', text: 'Pick your make' });
  const list = el('div', { className: 'rows' });
  const error = errorLine();
  let makes: readonly OptionChoice[] = [];
  let models: readonly OptionChoice[] = [];
  let pickedMake: AnswerValue | undefined = makeSlot.value;
  let pickedModel: AnswerValue | undefined = modelSlot.value;

  const renderRows = (options: readonly OptionChoice[], onPick: (value: AnswerValue) => void): void => {
    const query = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const option of options) {
      if (query.length > 0 && !option.label.toLowerCase().includes(query)) {
        continue;
      }
      const row = el('button', { className: 'row' }, [
        el('span', { className: 'row__label', text: option.label }),
      ]);
      row.type = 'button';
      row.addEventListener('click', () => {
        onPick(option.value);
      });
      list.append(row);
    }
  };
  const showModels = (): void => {
    stageTitle.textContent = `Pick your ${String(pickedMake)} model`;
    search.value = '';
    void endpointOptions(modelSlot, pickedMake === undefined ? {} : { 'vehicle.make': pickedMake }).then(
      (options) => {
        models = options;
        renderRows(models, (value) => {
          pickedModel = value;
          ctx.advance();
        });
      },
    );
  };
  const showMakes = (): void => {
    stageTitle.textContent = 'Pick your make';
    void endpointOptions(makeSlot).then((options) => {
      makes = options;
      renderRows(makes, (value) => {
        pickedMake = value;
        pickedModel = undefined;
        showModels();
      });
    });
  };
  search.addEventListener('input', () => {
    if (pickedMake === undefined) {
      renderRows(makes, (value) => {
        pickedMake = value;
        pickedModel = undefined;
        showModels();
      });
    } else {
      renderRows(models, (value) => {
        pickedModel = value;
        ctx.advance();
      });
    }
  });
  showMakes();
  return {
    root: el('div', { className: 'screen-body' }, [stageTitle, search, list, error]),
    collect: () => {
      if (pickedMake === undefined || pickedModel === undefined) {
        error.textContent = 'Pick a make and model';
        return { ok: false };
      }
      return { ok: true, batch: { [makeSlot.id]: pickedMake, [modelSlot.id]: pickedModel } };
    },
    setIssues: (issues) => {
      error.textContent = issues.map((issue) => `${labelFor(issue.slot)}: ${issue.message}`).join(' · ');
    },
  };
};

function singleStaticList(slotId: string): Renderer {
  return (screen, ctx) => {
    const slot = slotIn(screen, slotId);
    const list = rowList(slot, staticOptions(slot), false);
    list.onPick(() => {
      ctx.advance();
    });
    return screenOf([list]);
  };
}

const numberStepper: Renderer = (screen) => screenOf([stepper(slotIn(screen, 'trailer.count'))]);

const financeForm: Renderer = (screen) => {
  const financedSlot = slotIn(screen, 'vehicle.financed');
  const houseSlot = slotIn(screen, 'vehicle.financeHouse');
  const financed = rowList(financedSlot, staticOptions(financedSlot), true);
  const house = rowList(houseSlot, staticOptions(houseSlot), true);
  const syncHouse = (value: AnswerValue | undefined): void => {
    house.root.classList.toggle('fld--hidden', value !== true);
  };
  syncHouse(financedSlot.value);
  financed.onPick(syncHouse);
  const fields: readonly Field[] = [
    financed,
    {
      slotId: house.slotId,
      root: house.root,
      get: () => house.get(),
      setError: (message) => {
        house.setError(message);
      },
      isVisible: () => !house.root.classList.contains('fld--hidden'),
    },
  ];
  return screenOf(fields);
};

const amountSlider: Renderer = (screen) => {
  const slot = slotIn(screen, 'vehicle.accessoriesValue');
  if (slot.constraints.kind !== 'int') {
    throw new Error('amount-slider expects int constraints');
  }
  const { min, max } = slot.constraints;
  let value = typeof slot.value === 'number' ? slot.value : 0;
  const range = el('input', { className: 'slider' });
  range.type = 'range';
  range.min = String(min);
  range.max = String(max);
  range.step = '500';
  range.value = String(value);
  const display = el('p', { className: 'slider__value', text: `R ${value.toLocaleString('en-ZA')}` });
  range.addEventListener('input', () => {
    value = Number(range.value);
    display.textContent = `R ${value.toLocaleString('en-ZA')}`;
  });
  const error = errorLine();
  return {
    root: el('div', { className: 'screen-body' }, [display, range, error]),
    collect: () => ({ ok: true, batch: { [slot.id]: value } }),
    setIssues: (issues) => {
      error.textContent = issues.map((issue) => issue.message).join(' ');
    },
  };
};

const postcodePad: Renderer = (screen, ctx) => {
  const slot = slotIn(screen, 'address.postalCode');
  let digits = typeof slot.value === 'string' ? slot.value : '';
  const cells = [0, 1, 2, 3].map(() => el('span', { className: 'pin__cell' }));
  const pin = el('div', { className: 'pin' }, cells);
  const error = errorLine();
  const paint = (): void => {
    cells.forEach((cell, index) => {
      cell.textContent = digits.charAt(index);
      cell.classList.toggle('pin__cell--full', index < digits.length);
    });
  };
  paint();
  const pad = el('div', { className: 'pad' });
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  for (const key of keys) {
    if (key === '') {
      pad.append(el('span'));
      continue;
    }
    const button = el('button', { className: 'pad__key', text: key });
    button.type = 'button';
    button.addEventListener('click', () => {
      error.textContent = '';
      if (key === '⌫') {
        digits = digits.slice(0, -1);
      } else if (digits.length < 4) {
        digits = `${digits}${key}`;
      }
      paint();
      if (digits.length === 4) {
        window.setTimeout(() => {
          ctx.advance();
        }, 180);
      }
    });
    pad.append(button);
  }
  return {
    root: el('div', { className: 'screen-body' }, [pin, error, pad]),
    collect: () => {
      if (digits.length !== 4) {
        error.textContent = 'Enter your 4-digit postal code';
        return { ok: false };
      }
      return { ok: true, batch: { [slot.id]: digits } };
    },
    setIssues: (issues) => {
      error.textContent = issues.map((issue) => issue.message).join(' ');
    },
  };
};

const driverForm: Renderer = (screen) => {
  const licenceSlot = slotIn(screen, 'driver.licenceCode');
  const convictedSlot = slotIn(screen, 'driver.convicted');
  const licence = rowList(licenceSlot, [], true);
  void endpointOptions(licenceSlot).then((options) => {
    licence.setRows(options);
  });
  const convicted = rowList(convictedSlot, staticOptions(convictedSlot), true);
  return screenOf([
    licence,
    stepper(slotIn(screen, 'driver.yearsLicensed')),
    stepper(slotIn(screen, 'driver.claimsFiveYears')),
    convicted,
  ]);
};

const coverTuner: Renderer = (screen) => {
  const excessSlot = slotIn(screen, 'cover.excess');
  return screenOf([
    rowList(excessSlot, staticOptions(excessSlot), true),
    textInput(slotIn(screen, 'cover.startDate'), 'YYYY-MM-DD'),
  ]);
};

// Exactly the components the app channel declares in its supports list; anything else is a
// contract breach that must explode, not degrade.
export const REGISTRY: ReadonlyMap<string, Renderer> = new Map([
  ['id-capture', idCapture],
  ['contact-card', contactCard],
  ['enatis-picker', enatisPicker],
  ['year-wheel', yearWheel],
  ['make-model-search', makeModelSearch],
  ['radio-cards', singleStaticList('vehicle.usage')],
  ['number-stepper', numberStepper],
  ['finance-form', financeForm],
  ['boolean-cards', singleStaticList('vehicle.trackingDevice')],
  ['amount-slider', amountSlider],
  ['option-list', optionList],
  ['postcode-pad', postcodePad],
  ['driver-form', driverForm],
  ['cover-cards', singleStaticList('cover.type')],
  ['cover-tuner', coverTuner],
]);

// option-list serves two different parking slots, so it reads the slot id from the payload
// instead of assuming one.
function optionList(screen: Screen, ctx: RenderContext): RenderedScreen {
  const slot = screen.slots[0];
  if (slot === undefined) {
    throw new Error('option-list screen has no slots');
  }
  const list = rowList(slot, staticOptions(slot), false);
  list.onPick(() => {
    ctx.advance();
  });
  return screenOf([list]);
}

export function rendererFor(component: string): Renderer {
  const renderer = REGISTRY.get(component);
  if (renderer === undefined) {
    throw new Error(`app surface has no renderer for component "${component}" — refusing to guess`);
  }
  return renderer;
}
