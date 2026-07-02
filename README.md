# DAGALICIOUS

A production-shaped stress test of a **channel-blind quoting engine**: one semantic slot DAG,
one binding layer, one HTTP API — and three completely separate front-end surfaces (a
website, a mobile app simulation, and a WhatsApp simulation) driving the same ~20-question
South African motor-insurance flow to a real quote.

The point being proven: **presentation never leaks into the domain.** The web asks
year+make+model on one screen, the app splits it into a year wheel and a search screen,
WhatsApp asks one message at a time — and the engine cannot tell the difference. A quote can
even hop channels mid-flow.

## Run it

```bash
npm install
npm run dev
```

| What | Where |
| --- | --- |
| Quoting engine API | http://localhost:3000 |
| Website surface | http://localhost:5173 |
| App surface (phone mock) | http://localhost:5174 |
| WhatsApp surface | http://localhost:5175 |

Use a demo ID number from [docs/API.md](docs/API.md#demo-data) — e.g. `9001015009086` — and
watch the fake eNaTIS lookup offer that applicant's registered vehicles. Pick **"My vehicle
isn't listed"** to take the manual year/make/model branch instead. Answer *business use* to
unlock the trailer question; every surface supports going back and editing any answer, with
downstream answers destructively invalidated.

```bash
npm test            # engine suite: domain, bindings, config checks, HTTP walkthroughs
npm run typecheck   # all workspaces
npm run lint        # house rules are machine-enforced (no any, no casts, no suppressions)
npm run build       # engine tsc + all three surface builds
```

## What's in here

- `engine/` — the whole backend. `src/domain` (pure slot DAG: frontier / atomic batch
  submit / destructive invalidation), `src/bindings` (per-channel screen resolution),
  `src/api` (Hono; `X-Channel` header selects the binding set and nothing else),
  `src/enatis` (deterministic fake national vehicle/licence registry keyed on SA ID number),
  `src/quote` (ZAR premium with a replayable breakdown), `src/store` (port + in-memory
  adapter), `config/` (the 24 slots and all channel bindings, as data).
- `apps/web`, `apps/app`, `apps/whatsapp` — three independent Vite+TS projects. Each has its
  own Zod parsing of the wire format and its own component registry; none imports engine
  code. An unknown component id is a hard error in every one of them — there is no generic
  fallback renderer anywhere in this system.
- `docs/API.md` — the HTTP contract the surfaces are built against.
- `ARCHITECTURE.md` — the five non-negotiable invariants and where each is enforced.

## The flow (24 slots)

Applicant (SA ID number → everything eNaTIS) → vehicle pick from eNaTIS records (or manual
year/make/model when not listed) → usage (+ trailers if commercial) → finance (+ finance
house if financed) → security & extras → parking & postal code → driver history (licence
codes from eNaTIS) → cover choices → **quote** with premium breakdown.
