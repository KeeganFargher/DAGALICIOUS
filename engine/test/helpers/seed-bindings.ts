import type { BindingConfig } from '../../src/bindings/index.js';

// The spec's seed channels over the five seed slots: web inherits everything, app splits the
// vehicle intent and re-words usage, whatsapp overrides every intent into single-slot
// bindings over its three primitive components.
export const seedBindings = {
  base: [
    {
      intent: 'vehicle',
      component: 'vehicle-composite',
      slots: ['vehicle.year', 'vehicle.make', 'vehicle.model'],
      copy: { prompt: 'Tell us about your vehicle', help: 'Year, make and model' },
    },
    {
      intent: 'usage',
      component: 'radio-cards',
      slots: ['vehicle.usage'],
      copy: { prompt: 'How is the vehicle used?' },
    },
    {
      intent: 'trailers',
      component: 'number-stepper',
      slots: ['trailer.count'],
      copy: { prompt: 'How many trailers do you tow?' },
    },
  ],
  channels: [
    {
      id: 'web',
      supports: ['vehicle-composite', 'radio-cards', 'number-stepper'],
      overrides: {},
    },
    {
      id: 'app',
      supports: ['year-wheel', 'make-model-search', 'radio-cards', 'number-stepper'],
      overrides: {
        vehicle: [
          {
            intent: 'vehicle',
            component: 'year-wheel',
            slots: ['vehicle.year'],
            copy: { prompt: 'What year is your car?' },
          },
          {
            intent: 'vehicle',
            component: 'make-model-search',
            slots: ['vehicle.make', 'vehicle.model'],
            copy: { prompt: 'Find your make and model' },
          },
        ],
        usage: [
          {
            intent: 'usage',
            component: 'radio-cards',
            slots: ['vehicle.usage'],
            copy: { prompt: 'Mostly personal trips, or work?' },
          },
        ],
      },
    },
    {
      id: 'whatsapp',
      supports: ['wa-list', 'wa-buttons', 'wa-text'],
      overrides: {
        vehicle: [
          {
            intent: 'vehicle',
            component: 'wa-text',
            slots: ['vehicle.year'],
            copy: { prompt: 'What year is your vehicle? (e.g. 2021)' },
          },
          {
            intent: 'vehicle',
            component: 'wa-list',
            slots: ['vehicle.make'],
            copy: { prompt: 'Pick your vehicle make' },
          },
          {
            intent: 'vehicle',
            component: 'wa-list',
            slots: ['vehicle.model'],
            copy: { prompt: 'Pick your model' },
          },
        ],
        usage: [
          {
            intent: 'usage',
            component: 'wa-buttons',
            slots: ['vehicle.usage'],
            copy: { prompt: 'Is the vehicle for private or business use?' },
          },
        ],
        trailers: [
          {
            intent: 'trailers',
            component: 'wa-text',
            slots: ['trailer.count'],
            copy: { prompt: 'How many trailers do you tow? Reply with a number.' },
          },
        ],
      },
    },
  ],
  optionLabels: {
    'vehicle.usage': { private: 'Private use', commercial: 'Business use' },
  },
} satisfies BindingConfig;
