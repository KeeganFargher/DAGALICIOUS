# Architecture

A quoting flow rebuilt around a **channel-blind semantic DAG of slots**, a **binding layer**
(base + per-channel overrides) mapping slots to components and copy, and **one HTTP API**
serving every channel. Three deliberately separate surface projects (web, app, whatsapp)
prove the claim: same engine state, radically different chunking and presentation.

```
apps/web ─────┐                                    engine/src/bindings   engine/src/domain
apps/app ─────┼── HTTP (X-Channel) ── engine/src/api ── nextScreen ────── frontier/submit/
apps/whatsapp ┘                            │              summarize        changeAnswer
                                           │                                (pure, channel-blind)
                          engine/src/store (port + memory impl)
                          engine/src/options + src/enatis (fake registry)
                          engine/src/quote (premium calc)
                          engine/config (slots + bindings as data)
```

## The invariants and where each is enforced

### 1. The domain layer never imports or mentions channels, components, copy, or bindings

Slots know their schema (derived from data-only constraints), dependencies, options source,
and conditional requirement — nothing else.

- **Test**: `engine/test/architecture/domain-blindness.test.ts` scans every file in
  `src/domain` — imports must be zod/siblings/shared only, and the presentation vocabulary
  (channel, binding, component, copy, screen, prompt) may not appear anywhere, comments
  included.
- **Type system**: the domain package exposes no type that references bindings; the binding
  layer depends on domain, never the reverse.

### 2. Channel selects a resolved binding set and does nothing else

`channel` appears in exactly one operation: `resolveChannelBindings` (override row if
present, else base binding). Frontier computation, validation and requiredness never see it.

- **Test**: `test/bindings/resolve.test.ts` asserts the same answer state yields different
  screens per channel while `frontier()` output is identical; the API walkthroughs prove
  three channels (and a mid-flow channel hop) converge on byte-identical quotes.

### 3. No fallbacks anywhere

- Frontier slot with no binding → `NoBindingCoverageError` (HTTP 500 — our defect, paged,
  never a generic component). **Code**: `bindings/resolve.ts`; **test**: the
  no-coverage error path in `resolve.test.ts`.
- Unknown component for a channel → thrown `ConfigError` even though the config checks gate
  it earlier (belt and braces). Unknown component id in a surface registry → surface throws.
- Missing option label → thrown, never value-as-label.
- **CI gate**: `test/config-checks/*` runs the pure config-check suite
  (`src/bindings/config-checks.ts`) against production config and against deliberately
  broken variants; `loadQuotingConfig()` runs the same suite at boot, so broken config
  cannot serve a single request.

### 4. Changing an upstream answer destroys downstream answers

`changeAnswer` re-parses, then deletes all transitive dependents — unconditionally, even for
a same-value resubmission (predictability over cleverness). The HTTP layer returns the
`invalidated` list so surfaces can react.

- **Test**: `test/domain/engine.test.ts` (invalidation describe block) and
  `test/api/edit-flows.test.ts` (the change→re-answer→re-quote loop over HTTP).

### 5. Parse at every boundary

- HTTP payloads: Zod schemas in `src/api/app.ts`.
- Config: `buildGraph` and `bindingConfigSchema` parse raw data at load.
- Persistence: `MemoryQuoteStore` keeps rows serialized and re-parses through
  `quoteRecordSchema` on every read — the same trust boundary a MySQL adapter will have.
- Options params: each endpoint owns a Zod schema that coerces query strings.
- Internal code never re-checks what a boundary guaranteed (`mustGet` throws on the
  impossible instead of threading `undefined`).

## Load-bearing design decisions

- **Requiredness is data, not a predicate**: a tiny `equals`/`oneOf` algebra. Opaque
  functions would hide graph structure from the config checks; the checker verifies the
  gate slot is a declared dependency, which is what makes skip-cascades sound.
- **Skipped counts as resolved for dependents**: skipping `vehicle.year` (vehicle came from
  eNaTIS) must skip `vehicle.make`, not block it forever. `isComplete` = every slot
  answered or skipped.
- **Declaration order is the topological order**: dependencies must be declared before
  dependents, which makes cycles unrepresentable rather than merely detected. Presentation
  order is the bindings' job, not the graph's.
- **Batch submission with two phases**: parse everything (a batch with one bad value applies
  nothing), then apply in topo order requiring each slot to be `open` against the draft —
  intra-batch dependencies and intra-batch requiredness (finance-form's
  `{financed, financeHouse}`) fall out of the same rule.
- **Option membership is boundary validation**: slots fed by an options endpoint only accept
  values that endpoint currently returns for this quote's params (no hand-crafted
  registration plates), enforced in the API layer so the engine stays pure.
- **The quote is a pure function** of (answers, quoteId, today) with the clock injected;
  the fake eNaTIS is deterministic per ID number. Both are why the convergence tests can
  demand byte-identical quotes across channels.

## Store

`QuoteStore` port: `create` / `get` / `put`, records `{ id, createdAt, answers }`. The
record is channel-free on purpose — a quote started on web can continue on WhatsApp (tested).
A MySQL adapter implements the same three methods and re-parses rows on read; nothing above
the port changes.

## Out of scope, on purpose

Auth, rate limiting, quote persistence beyond process lifetime, real eNaTIS/valuation
integrations, and channel adapters for real messaging platforms. The WhatsApp surface
simulates the adapter's rendering contract (wa-text / wa-buttons / wa-list) without the
Business API plumbing.
