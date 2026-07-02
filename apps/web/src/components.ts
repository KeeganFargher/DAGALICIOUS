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
export interface CollectFail {
  readonly ok: false;
}
export type CollectResult = CollectOk | CollectFail;

export interface RenderedForm {
  readonly root: HTMLElement;
  collect(): CollectResult;
  setIssues(issues: readonly { slot: string; message: string }[]): void;
}

export type Renderer = (screen: Screen) => RenderedForm;

interface FieldHandle {
  readonly slotId: string;
  readonly root: HTMLElement;
  get(): AnswerValue | undefined;
  setError(message: string): void;
  clearError(): void;
  isVisible(): boolean;
}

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
      throw new Error(`options for ${slot.id} need a value for ${param.slot} first`);
    }
    params[param.slot] = value;
  }
  return fetchOptions(slot.options.endpoint, params);
}

interface FieldChrome {
  readonly root: HTMLElement;
  readonly control: HTMLElement;
  setError(message: string): void;
  clearError(): void;
}

function fieldChrome(slotId: string, control: HTMLElement): FieldChrome {
  const error = el('p', { className: 'field-error' });
  const root = el('div', { className: 'field' }, [
    el('label', { className: 'field-label', text: labelFor(slotId) }),
    control,
    error,
  ]);
  return {
    root,
    control,
    setError: (message) => {
      error.textContent = message;
      root.classList.add('field--invalid');
    },
    clearError: () => {
      error.textContent = '';
      root.classList.remove('field--invalid');
    },
  };
}

function inputTypeFor(slot: Slot): { type: string; inputMode?: string; maxLength?: number } {
  const { constraints } = slot;
  if (constraints.kind === 'text') {
    switch (constraints.format) {
      case 'email':
        return { type: 'email' };
      case 'phone-za':
        return { type: 'tel', maxLength: constraints.maxLength };
      case 'sa-id':
        return { type: 'text', inputMode: 'numeric', maxLength: constraints.maxLength };
      case 'date-iso':
        return { type: 'date' };
      case undefined:
        return { type: 'text', maxLength: constraints.maxLength };
    }
  }
  return { type: 'text' };
}

function textField(slot: Slot): FieldHandle {
  const input = el('input', { className: 'input' });
  const kind = inputTypeFor(slot);
  input.type = kind.type;
  if (kind.inputMode !== undefined) {
    input.inputMode = kind.inputMode;
  }
  if (kind.maxLength !== undefined) {
    input.maxLength = kind.maxLength;
  }
  if (typeof slot.value === 'string') {
    input.value = slot.value;
  }
  const chrome = fieldChrome(slot.id, input);
  input.addEventListener('input', () => {
    chrome.clearError();
  });
  return {
    slotId: slot.id,
    root: chrome.root,
    get: () => (input.value.trim().length > 0 ? input.value.trim() : undefined),
    setError: (message) => {
      chrome.setError(message);
    },
    clearError: () => {
      chrome.clearError();
    },
    isVisible: () => root_isVisible(chrome.root),
  };
}

function root_isVisible(node: HTMLElement): boolean {
  return !node.classList.contains('field--hidden');
}

function intField(slot: Slot): FieldHandle {
  if (slot.constraints.kind !== 'int') {
    throw new Error(`intField expects int constraints for ${slot.id}`);
  }
  const { min, max } = slot.constraints;
  const input = el('input', { className: 'input' });
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  if (typeof slot.value === 'number') {
    input.value = String(slot.value);
  }
  const chrome = fieldChrome(slot.id, input);
  input.addEventListener('input', () => {
    chrome.clearError();
  });
  return {
    slotId: slot.id,
    root: chrome.root,
    get: () => {
      if (input.value.trim().length === 0) {
        return undefined;
      }
      const value = Number(input.value);
      if (!Number.isInteger(value) || value < min || value > max) {
        chrome.setError(`Enter a whole number between ${String(min)} and ${String(max)}`);
        return undefined;
      }
      return value;
    },
    setError: (message) => {
      chrome.setError(message);
    },
    clearError: () => {
      chrome.clearError();
    },
    isVisible: () => root_isVisible(chrome.root),
  };
}

interface SelectField extends FieldHandle {
  setOptions(options: readonly OptionChoice[], keepValue: boolean): void;
  readonly select: HTMLSelectElement;
}

function selectField(slot: Slot, initial: readonly OptionChoice[] | undefined): SelectField {
  const select = el('select', { className: 'input' });
  const chrome = fieldChrome(slot.id, select);
  let byValue = new Map<string, AnswerValue>();

  const setOptions = (options: readonly OptionChoice[], keepValue: boolean): void => {
    const previous = select.value;
    byValue = new Map(options.map((option) => [String(option.value), option.value]));
    select.replaceChildren();
    const placeholder = el('option', { text: 'Select…' });
    placeholder.value = '';
    select.append(placeholder);
    for (const option of options) {
      const node = el('option', { text: option.label });
      node.value = String(option.value);
      select.append(node);
    }
    if (keepValue && byValue.has(previous)) {
      select.value = previous;
    }
  };
  setOptions(initial ?? [], false);
  if (slot.value !== undefined) {
    select.value = String(slot.value);
  }
  select.addEventListener('change', () => {
    chrome.clearError();
  });
  return {
    slotId: slot.id,
    root: chrome.root,
    select,
    setOptions,
    get: () => (select.value.length > 0 ? byValue.get(select.value) : undefined),
    setError: (message) => {
      chrome.setError(message);
    },
    clearError: () => {
      chrome.clearError();
    },
    isVisible: () => root_isVisible(chrome.root),
  };
}

interface CardField extends FieldHandle {
  onChange(listener: (value: AnswerValue) => void): void;
  setChoices(options: readonly OptionChoice[]): void;
}

function cardField(slot: Slot, initial: readonly OptionChoice[] | undefined): CardField {
  const grid = el('div', { className: 'card-grid' });
  const chrome = fieldChrome(slot.id, grid);
  let selected: AnswerValue | undefined = slot.value;
  const listeners: ((value: AnswerValue) => void)[] = [];

  const setChoices = (options: readonly OptionChoice[]): void => {
    grid.replaceChildren();
    for (const option of options) {
      const card = el('button', { className: 'choice-card' }, [
        el('span', { className: 'choice-card__label', text: option.label }),
        ...(option.description !== undefined
          ? [el('span', { className: 'choice-card__description', text: option.description })]
          : []),
      ]);
      card.type = 'button';
      if (option.value === 'OTHER') {
        card.classList.add('choice-card--other');
      }
      if (selected === option.value) {
        card.classList.add('choice-card--selected');
      }
      card.addEventListener('click', () => {
        selected = option.value;
        chrome.clearError();
        for (const sibling of grid.children) {
          sibling.classList.remove('choice-card--selected');
        }
        card.classList.add('choice-card--selected');
        for (const listener of listeners) {
          listener(option.value);
        }
      });
      grid.append(card);
    }
  };
  setChoices(initial ?? []);
  return {
    slotId: slot.id,
    root: chrome.root,
    get: () => selected,
    setError: (message) => {
      chrome.setError(message);
    },
    clearError: () => {
      chrome.clearError();
    },
    isVisible: () => root_isVisible(chrome.root),
    onChange: (listener) => {
      listeners.push(listener);
    },
    setChoices,
  };
}

function stepperField(slot: Slot): FieldHandle {
  if (slot.constraints.kind !== 'int') {
    throw new Error(`stepperField expects int constraints for ${slot.id}`);
  }
  const { min, max } = slot.constraints;
  let value = typeof slot.value === 'number' ? slot.value : min;
  const display = el('span', { className: 'stepper__value', text: String(value) });
  const minus = el('button', { className: 'stepper__button', text: '−' });
  const plus = el('button', { className: 'stepper__button', text: '+' });
  minus.type = 'button';
  plus.type = 'button';
  const update = (next: number): void => {
    value = Math.min(max, Math.max(min, next));
    display.textContent = String(value);
  };
  minus.addEventListener('click', () => {
    update(value - 1);
  });
  plus.addEventListener('click', () => {
    update(value + 1);
  });
  const control = el('div', { className: 'stepper' }, [minus, display, plus]);
  const chrome = fieldChrome(slot.id, control);
  return {
    slotId: slot.id,
    root: chrome.root,
    get: () => value,
    setError: (message) => {
      chrome.setError(message);
    },
    clearError: () => {
      chrome.clearError();
    },
    isVisible: () => root_isVisible(chrome.root),
  };
}

function form(fields: readonly FieldHandle[]): RenderedForm {
  const root = el('div', { className: 'form-grid' });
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
          field.setError('This one’s required');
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
          throw new Error(`server flagged slot ${issue.slot}, which this screen does not render`);
        }
        field.setError(issue.message);
      }
    },
  };
}

const contactForm: Renderer = (screen) =>
  form([
    textField(slotIn(screen, 'applicant.idNumber')),
    textField(slotIn(screen, 'applicant.fullName')),
    textField(slotIn(screen, 'applicant.email')),
    textField(slotIn(screen, 'applicant.phone')),
  ]);

const enatisPicker: Renderer = (screen) => {
  const slot = slotIn(screen, 'vehicle.registration');
  const cards = cardField(slot, []);
  cards.root.classList.add('field--loading');
  void endpointOptions(slot).then((options) => {
    cards.root.classList.remove('field--loading');
    cards.setChoices(options);
  });
  return form([cards]);
};

const vehicleComposite: Renderer = (screen) => {
  const yearSlot = slotIn(screen, 'vehicle.year');
  const makeSlot = slotIn(screen, 'vehicle.make');
  const modelSlot = slotIn(screen, 'vehicle.model');
  const year = intField(yearSlot);
  const make = selectField(makeSlot, []);
  const model = selectField(modelSlot, []);

  const local = (): Record<string, AnswerValue> => {
    const values: Record<string, AnswerValue> = {};
    const yearValue = year.get();
    const makeValue = make.get();
    if (yearValue !== undefined) {
      values['vehicle.year'] = yearValue;
    }
    if (makeValue !== undefined) {
      values['vehicle.make'] = makeValue;
    }
    return values;
  };
  const loadMakes = async (keep: boolean): Promise<void> => {
    if (year.get() === undefined) {
      return;
    }
    make.setOptions(await endpointOptions(makeSlot, local()), keep);
  };
  const loadModels = async (keep: boolean): Promise<void> => {
    if (year.get() === undefined || make.get() === undefined) {
      model.setOptions([], false);
      return;
    }
    model.setOptions(await endpointOptions(modelSlot, local()), keep);
  };

  const yearInput = year.root.querySelector('input');
  if (yearInput instanceof HTMLInputElement) {
    yearInput.addEventListener('change', () => {
      void loadMakes(true).then(() => loadModels(true));
    });
  }
  make.select.addEventListener('change', () => {
    void loadModels(false);
  });

  // Edit mode: values arrive answered, so prime the cascade before the user touches it.
  if (yearSlot.value !== undefined) {
    void loadMakes(false).then(async () => {
      if (makeSlot.value !== undefined) {
        make.select.value = String(makeSlot.value);
        await loadModels(false);
        if (modelSlot.value !== undefined) {
          model.select.value = String(modelSlot.value);
        }
      }
    });
  }
  return form([year, make, model]);
};

const radioCards: Renderer = (screen) => {
  const slot = slotIn(screen, 'vehicle.usage');
  return form([cardField(slot, staticOptions(slot))]);
};

const numberStepper: Renderer = (screen) => form([stepperField(slotIn(screen, 'trailer.count'))]);

const financeForm: Renderer = (screen) => {
  const financedSlot = slotIn(screen, 'vehicle.financed');
  const houseSlot = slotIn(screen, 'vehicle.financeHouse');
  const financed = cardField(financedSlot, staticOptions(financedSlot));
  const house = selectField(houseSlot, staticOptions(houseSlot));
  const syncVisibility = (value: AnswerValue | undefined): void => {
    house.root.classList.toggle('field--hidden', value !== true);
  };
  syncVisibility(financedSlot.value);
  financed.onChange(syncVisibility);
  return form([financed, house]);
};

const securityForm: Renderer = (screen) => {
  const trackingSlot = slotIn(screen, 'vehicle.trackingDevice');
  return form([
    cardField(trackingSlot, staticOptions(trackingSlot)),
    intField(slotIn(screen, 'vehicle.accessoriesValue')),
  ]);
};

const parkingForm: Renderer = (screen) => {
  const nightSlot = slotIn(screen, 'parking.night');
  const daySlot = slotIn(screen, 'parking.day');
  return form([
    selectField(nightSlot, staticOptions(nightSlot)),
    selectField(daySlot, staticOptions(daySlot)),
    textField(slotIn(screen, 'address.postalCode')),
  ]);
};

const driverForm: Renderer = (screen) => {
  const licenceSlot = slotIn(screen, 'driver.licenceCode');
  const convictedSlot = slotIn(screen, 'driver.convicted');
  const licence = selectField(licenceSlot, []);
  licence.root.classList.add('field--loading');
  void endpointOptions(licenceSlot).then((options) => {
    licence.root.classList.remove('field--loading');
    licence.setOptions(options, false);
    if (licenceSlot.value !== undefined) {
      licence.select.value = String(licenceSlot.value);
    }
  });
  return form([
    licence,
    intField(slotIn(screen, 'driver.yearsLicensed')),
    intField(slotIn(screen, 'driver.claimsFiveYears')),
    cardField(convictedSlot, staticOptions(convictedSlot)),
  ]);
};

const coverForm: Renderer = (screen) => {
  const typeSlot = slotIn(screen, 'cover.type');
  const excessSlot = slotIn(screen, 'cover.excess');
  return form([
    cardField(typeSlot, staticOptions(typeSlot)),
    selectField(excessSlot, staticOptions(excessSlot)),
    textField(slotIn(screen, 'cover.startDate')),
  ]);
};

// Exactly the components the web channel declares in its supports list. An id outside this
// map is a contract breach and must explode, not degrade.
export const REGISTRY: ReadonlyMap<string, Renderer> = new Map([
  ['contact-form', contactForm],
  ['enatis-picker', enatisPicker],
  ['vehicle-composite', vehicleComposite],
  ['radio-cards', radioCards],
  ['number-stepper', numberStepper],
  ['finance-form', financeForm],
  ['security-form', securityForm],
  ['parking-form', parkingForm],
  ['driver-form', driverForm],
  ['cover-form', coverForm],
]);

export function rendererFor(component: string): Renderer {
  const renderer = REGISTRY.get(component);
  if (renderer === undefined) {
    throw new Error(`web surface has no renderer for component "${component}" — refusing to guess`);
  }
  return renderer;
}
