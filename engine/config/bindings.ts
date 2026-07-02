import type { BindingConfig } from '../src/bindings/index.js';

// Presentation config for all three channels. Base bindings are the web's composite-screen
// shape; web inherits everything. The app splits the denser composites into thumb-sized
// screens and re-words some prompts. WhatsApp supports exactly three primitive components,
// so every intent is overridden into single-slot bindings — divergence is always an explicit
// override row here, never a conditional inside a binding.
export const quotingBindings = {
  base: [
    {
      intent: 'applicant',
      component: 'contact-form',
      slots: ['applicant.idNumber', 'applicant.fullName', 'applicant.email', 'applicant.phone'],
      copy: {
        prompt: 'Let’s get to know you',
        help: 'We use your SA ID number to look up your registered vehicles at eNaTIS.',
      },
    },
    {
      intent: 'vehicle-lookup',
      component: 'enatis-picker',
      slots: ['vehicle.registration'],
      copy: {
        prompt: 'Which vehicle are we covering?',
        help: 'These are the vehicles eNaTIS has registered to your ID number.',
      },
    },
    {
      intent: 'vehicle-details',
      component: 'vehicle-composite',
      slots: ['vehicle.year', 'vehicle.make', 'vehicle.model'],
      copy: {
        prompt: 'Tell us about your vehicle',
        help: 'Only needed because your vehicle isn’t in the eNaTIS list.',
      },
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
    {
      intent: 'finance',
      component: 'finance-form',
      slots: ['vehicle.financed', 'vehicle.financeHouse'],
      copy: { prompt: 'Is the vehicle financed?' },
    },
    {
      intent: 'security',
      component: 'security-form',
      slots: ['vehicle.trackingDevice', 'vehicle.accessoriesValue'],
      copy: { prompt: 'Security and extras' },
    },
    {
      intent: 'parking',
      component: 'parking-form',
      slots: ['parking.night', 'parking.day', 'address.postalCode'],
      copy: { prompt: 'Where does the vehicle live?' },
    },
    {
      intent: 'driver',
      component: 'driver-form',
      slots: [
        'driver.licenceCode',
        'driver.yearsLicensed',
        'driver.claimsFiveYears',
        'driver.convicted',
      ],
      copy: {
        prompt: 'About the regular driver',
        help: 'Licence codes come from your eNaTIS driving-licence record.',
      },
    },
    {
      intent: 'cover',
      component: 'cover-form',
      slots: ['cover.type', 'cover.excess', 'cover.startDate'],
      copy: { prompt: 'Choose your cover' },
    },
  ],
  channels: [
    {
      id: 'web',
      supports: [
        'contact-form',
        'enatis-picker',
        'vehicle-composite',
        'radio-cards',
        'number-stepper',
        'finance-form',
        'security-form',
        'parking-form',
        'driver-form',
        'cover-form',
      ],
      overrides: {},
    },
    {
      id: 'app',
      supports: [
        'id-capture',
        'contact-card',
        'enatis-picker',
        'year-wheel',
        'make-model-search',
        'radio-cards',
        'number-stepper',
        'finance-form',
        'boolean-cards',
        'amount-slider',
        'option-list',
        'postcode-pad',
        'driver-form',
        'cover-cards',
        'cover-tuner',
      ],
      overrides: {
        applicant: [
          {
            intent: 'applicant',
            component: 'id-capture',
            slots: ['applicant.idNumber'],
            copy: {
              prompt: 'Your SA ID number',
              help: 'We’ll fetch your vehicles from eNaTIS.',
            },
          },
          {
            intent: 'applicant',
            component: 'contact-card',
            slots: ['applicant.fullName', 'applicant.email', 'applicant.phone'],
            copy: { prompt: 'How do we reach you?' },
          },
        ],
        'vehicle-details': [
          {
            intent: 'vehicle-details',
            component: 'year-wheel',
            slots: ['vehicle.year'],
            copy: { prompt: 'What year is your car?' },
          },
          {
            intent: 'vehicle-details',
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
        security: [
          {
            intent: 'security',
            component: 'boolean-cards',
            slots: ['vehicle.trackingDevice'],
            copy: { prompt: 'Is a tracking device installed?' },
          },
          {
            intent: 'security',
            component: 'amount-slider',
            slots: ['vehicle.accessoriesValue'],
            copy: {
              prompt: 'Value of aftermarket extras?',
              help: 'Mags, sound systems, canopies — anything not factory-fitted.',
            },
          },
        ],
        parking: [
          {
            intent: 'parking',
            component: 'option-list',
            slots: ['parking.night'],
            copy: { prompt: 'Where does it sleep at night?' },
          },
          {
            intent: 'parking',
            component: 'option-list',
            slots: ['parking.day'],
            copy: { prompt: 'Where does it park during the day?' },
          },
          {
            intent: 'parking',
            component: 'postcode-pad',
            slots: ['address.postalCode'],
            copy: { prompt: 'Your postal code?' },
          },
        ],
        cover: [
          {
            intent: 'cover',
            component: 'cover-cards',
            slots: ['cover.type'],
            copy: { prompt: 'Pick your cover level' },
          },
          {
            intent: 'cover',
            component: 'cover-tuner',
            slots: ['cover.excess', 'cover.startDate'],
            copy: { prompt: 'Tune your excess and start date' },
          },
        ],
      },
    },
    {
      id: 'whatsapp',
      supports: ['wa-text', 'wa-buttons', 'wa-list'],
      overrides: {
        applicant: [
          {
            intent: 'applicant',
            component: 'wa-text',
            slots: ['applicant.idNumber'],
            copy: {
              prompt: 'Hi! 👋 I can quote you right here. To start, reply with your 13-digit SA ID number.',
            },
          },
          {
            intent: 'applicant',
            component: 'wa-text',
            slots: ['applicant.fullName'],
            copy: { prompt: 'Thanks! What’s your full name?' },
          },
          {
            intent: 'applicant',
            component: 'wa-text',
            slots: ['applicant.email'],
            copy: { prompt: 'What email address should the quote go to?' },
          },
          {
            intent: 'applicant',
            component: 'wa-text',
            slots: ['applicant.phone'],
            copy: { prompt: 'And a mobile number we can reach you on?' },
          },
        ],
        'vehicle-lookup': [
          {
            intent: 'vehicle-lookup',
            component: 'wa-list',
            slots: ['vehicle.registration'],
            copy: { prompt: 'I checked eNaTIS 🚗 — pick the vehicle you want to insure:' },
          },
        ],
        'vehicle-details': [
          {
            intent: 'vehicle-details',
            component: 'wa-text',
            slots: ['vehicle.year'],
            copy: { prompt: 'No problem. What year is the vehicle? (e.g. 2021)' },
          },
          {
            intent: 'vehicle-details',
            component: 'wa-list',
            slots: ['vehicle.make'],
            copy: { prompt: 'Pick the make:' },
          },
          {
            intent: 'vehicle-details',
            component: 'wa-list',
            slots: ['vehicle.model'],
            copy: { prompt: 'And the model:' },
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
            copy: { prompt: 'How many trailers do you tow? Reply with a number (0 if none).' },
          },
        ],
        finance: [
          {
            intent: 'finance',
            component: 'wa-buttons',
            slots: ['vehicle.financed'],
            copy: { prompt: 'Is the vehicle financed?' },
          },
          {
            intent: 'finance',
            component: 'wa-list',
            slots: ['vehicle.financeHouse'],
            copy: { prompt: 'Who finances it?' },
          },
        ],
        security: [
          {
            intent: 'security',
            component: 'wa-buttons',
            slots: ['vehicle.trackingDevice'],
            copy: { prompt: 'Is a tracking device installed?' },
          },
          {
            intent: 'security',
            component: 'wa-text',
            slots: ['vehicle.accessoriesValue'],
            copy: { prompt: 'Value of aftermarket extras in Rand? Reply with a number (0 if none).' },
          },
        ],
        parking: [
          {
            intent: 'parking',
            component: 'wa-list',
            slots: ['parking.night'],
            copy: { prompt: 'Where does the vehicle sleep at night?' },
          },
          {
            intent: 'parking',
            component: 'wa-list',
            slots: ['parking.day'],
            copy: { prompt: 'And during the day?' },
          },
          {
            intent: 'parking',
            component: 'wa-text',
            slots: ['address.postalCode'],
            copy: { prompt: 'What’s your 4-digit postal code?' },
          },
        ],
        driver: [
          {
            intent: 'driver',
            component: 'wa-list',
            slots: ['driver.licenceCode'],
            copy: { prompt: 'Which licence code do you hold? eNaTIS shows these for your ID:' },
          },
          {
            intent: 'driver',
            component: 'wa-text',
            slots: ['driver.yearsLicensed'],
            copy: { prompt: 'How many years have you been licensed?' },
          },
          {
            intent: 'driver',
            component: 'wa-text',
            slots: ['driver.claimsFiveYears'],
            copy: { prompt: 'How many insurance claims in the last 5 years? (0 if none)' },
          },
          {
            intent: 'driver',
            component: 'wa-buttons',
            slots: ['driver.convicted'],
            copy: { prompt: 'Any driving-related convictions?' },
          },
        ],
        cover: [
          {
            intent: 'cover',
            component: 'wa-list',
            slots: ['cover.type'],
            copy: { prompt: 'Almost done! Pick your cover level:' },
          },
          {
            intent: 'cover',
            component: 'wa-buttons',
            slots: ['cover.excess'],
            copy: { prompt: 'Choose your excess:' },
          },
          {
            intent: 'cover',
            component: 'wa-text',
            slots: ['cover.startDate'],
            copy: { prompt: 'When should cover start? Reply YYYY-MM-DD.' },
          },
        ],
      },
    },
  ],
  optionLabels: {
    'vehicle.usage': { private: 'Private use', commercial: 'Business use' },
    'vehicle.financed': { true: 'Yes, it’s financed', false: 'No, it’s paid off' },
    'vehicle.financeHouse': {
      absa: 'Absa Vehicle Finance',
      'mfc-nedbank': 'MFC (Nedbank)',
      'standard-bank': 'Standard Bank Vehicle Finance',
      wesbank: 'WesBank',
      other: 'Another provider',
    },
    'vehicle.trackingDevice': { true: 'Yes, tracker installed', false: 'No tracker' },
    'parking.night': {
      'locked-garage': 'Locked garage',
      carport: 'Carport',
      driveway: 'Driveway',
      street: 'On the street',
    },
    'parking.day': {
      'secure-lot': 'Secure parking lot',
      'office-parking': 'Office parking',
      street: 'Street parking',
      home: 'At home',
    },
    'driver.convicted': { true: 'Yes', false: 'No' },
    'cover.type': {
      comprehensive: 'Comprehensive',
      'third-party-fire-theft': 'Third party, fire & theft',
      'third-party': 'Third party only',
    },
    'cover.excess': {
      low: 'Lower excess (higher premium)',
      standard: 'Standard excess',
      high: 'Higher excess (lower premium)',
    },
  },
} satisfies BindingConfig;
