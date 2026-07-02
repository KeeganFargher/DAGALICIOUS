# Quoting engine HTTP contract

One API serves every channel. A surface identifies its channel with the `X-Channel` header
(`web` | `app` | `whatsapp`) on every `/quote/...` call; in production this would derive from
client credentials. All bodies and responses are JSON. In the dev setup each surface proxies
`/api/*` → `http://localhost:3000/*`, so surface code calls `/api/quotes` etc.

A surface never sees the slot graph. It sees **screens**: the engine resolves the channel's
binding set and returns the first renderable screen. A surface maintains a component registry
(component id → renderer) for exactly the components its channel config declares. An unknown
component id must throw — there is deliberately no generic fallback renderer.

## Endpoints

### `POST /quotes` → 201
```json
{ "quoteId": "6f9b…" }
```

### `GET /quote/:id/next` (X-Channel) → 200
Either an active screen:
```json
{
  "done": false,
  "quoteId": "…",
  "screen": {
    "intent": "vehicle-details",
    "component": "vehicle-composite",
    "copy": { "prompt": "Tell us about your vehicle", "help": "optional" },
    "slots": [
      {
        "id": "vehicle.year",
        "status": "open",
        "constraints": { "kind": "int", "min": 1980, "max": 2027 },
        "value": 2021
      }
    ]
  },
  "progress": { "answered": 5, "skipped": 0, "open": 3, "blocked": 16, "total": 24, "percent": 21 }
}
```
or the finished quote:
```json
{
  "done": true,
  "quoteId": "…",
  "quote": {
    "reference": "DAG-6F9B12AB",
    "currency": "ZAR",
    "monthlyPremium": 1234.56,
    "annualPremium": 14074.0,
    "excess": 5200,
    "vehicle": { "description": "2021 Toyota Hilux (White, DK 74 HN GP)", "estimatedValue": 432500, "source": "enatis" },
    "riskProfile": { "driverAge": 36, "postalRiskBand": "high" },
    "breakdown": [ { "label": "Base premium", "detail": "Underwriting and administration", "amount": 285 } ]
  },
  "progress": { "…": 0, "percent": 100 }
}
```

Slot fields:
- `status`: `open` (capture it) | `answered` (prefill `value`) | `skipped` (hide) | `blocked`
  (dependency not met yet — for composites, capture it together with the dependency in one
  batch, e.g. finance-form submits `{vehicle.financed, vehicle.financeHouse}` together).
- `constraints` (discriminated on `kind`):
  - `{ kind: "int", min, max }`
  - `{ kind: "text", minLength, maxLength, pattern?, format? }` — `format` ∈ `email | phone-za | sa-id | date-iso`
  - `{ kind: "enum", values: string[] }`
  - `{ kind: "boolean" }`
- `options` (present when the slot has options):
  - `{ "source": "static", "options": [{ "value": "private", "label": "Private use" }] }`
    (booleans get `value: true/false` rows)
  - `{ "source": "endpoint", "endpoint": "vehicle-makes", "params": [{ "slot": "vehicle.year", "value": 2021 }], "href": "/options/vehicle-makes?vehicle.year=2021" }` —
    `href` only exists once every param is answered. If a param is captured by the same
    screen (`value` absent), re-fetch options yourself as the user fills the param field:
    `GET /options/<endpoint>?<paramSlotId>=<value>&…`.

Booleans are submitted as JSON `true`/`false`, ints as numbers, everything else as strings.

### `POST /quote/:id/answers` (X-Channel) → 200
```json
{ "answers": { "vehicle.year": 2016, "vehicle.make": "Toyota", "vehicle.model": "Hilux" } }
```
Submit one batch per screen: every rendered slot that isn't `answered`/`skipped`. The whole
batch is validated before any of it applies. Responds with the same shape as `/next`.
- `422 { "error": "invalid-values", "issues": [{ "slot", "message" }] }` — show messages on the fields.
- `422 { "error": "unknown-slots", "slots": [...] }`
- `409 { "error": "ineligible", "slot", "reason" }` — out-of-order/duplicate submission (client bug).

### `POST /quote/:id/changes` (X-Channel) → 200 — the edit/back mechanism
```json
{ "id": "vehicle.year", "value": 2005 }
```
Re-parses the value, then **destroys every transitive dependent answer**:
```json
{ "invalidated": ["vehicle.make", "vehicle.model"], "next": { …same shape as /next… } }
```
Clients must treat `invalidated` slots as blank and route the user to `next`. Same error
statuses as `/answers`. Changing a slot that was never answered → 409.

### `GET /quote/:id/summary` (X-Channel) → 200 — powers review/edit/back UIs
```json
{
  "quoteId": "…",
  "done": false,
  "items": [ { "intent", "component", "copy", "slots": [ …with values… ], "state": "complete" } ],
  "progress": { … }
}
```
`state` ∈ `complete` (editable), `active` (what `/next` returns), `upcoming`, `skipped`.
Items are in the channel's own screen order — "go back" means walking to an earlier
`complete` item and issuing `/changes` for whichever slot the user edits.

### `GET /options/:endpoint?slotId=value&…` → 200
```json
{ "options": [ { "value": "DK 74 HN GP", "label": "2021 Toyota Hilux", "description": "White · DK 74 HN GP", "meta": { "year": 2021 } } ] }
```
Endpoints: `enatis-vehicles(applicant.idNumber)` (includes the `OTHER` row),
`enatis-licences(applicant.idNumber)`, `vehicle-makes(vehicle.year)`,
`vehicle-models(vehicle.year, vehicle.make)`.

### Errors
Every error body is `{ "error": string, … }`: 400 bad request/unknown channel/malformed,
404 unknown quote/options endpoint, 409 ineligible, 422 invalid values, 500 config defect.
Surfaces should render 422 messages inline and treat 4xx/5xx anything-else as a hard error
state — no silent retries, no fallbacks.

## Per-channel component vocabulary

- **web** (`X-Channel: web`): `contact-form`, `enatis-picker`, `vehicle-composite`,
  `radio-cards`, `number-stepper`, `finance-form`, `security-form`, `parking-form`,
  `driver-form`, `cover-form`.
- **app**: `id-capture`, `contact-card`, `enatis-picker`, `year-wheel`, `make-model-search`,
  `radio-cards`, `number-stepper`, `finance-form`, `boolean-cards`, `amount-slider`,
  `option-list`, `postcode-pad`, `driver-form`, `cover-cards`, `cover-tuner`.
- **whatsapp**: `wa-text`, `wa-buttons`, `wa-list` only.

Component semantics (which fields appear when, e.g. finance-form revealing the finance house
only after "yes") are presentation logic and live in the surface — the engine only cares that
the batch it eventually receives is valid.

## Demo data

Any structurally valid SA ID number works; eNaTIS results are deterministic per ID (an
invalid checksum is rejected with a 422 whose message names the problem). Known-good demo
IDs and what the fake eNaTIS returns for them:

| ID number | Vehicles | Licence codes |
| --- | --- | --- |
| `9001015009086` | 2025 Toyota Fortuner, 2005 Nissan Navara | EB |
| `8506155123084` | 2000 Ford Fiesta, 2014 Hyundai i20, 1998 Kia Sportage | EB |
| `9503200812083` | 2021 Hyundai Grand i10 | EB |
| `7802124021082` | 2023 Mercedes-Benz C-Class, 2025 Haval H6, 2007 Hyundai Tucson | B |
| `0207145501087` | 2024 VW Amarok, 2014 Hyundai Tucson, 2008 Kia Picanto | B |
| `9111300088081` | 2013 VW Polo Vivo, 2000 Toyota Hilux | EB, C1 |

Every list also carries the `OTHER` row, which routes the flow through the manual
year/make/model screens.
