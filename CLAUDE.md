# DAGALICIOUS

Channel-blind quoting engine: a semantic DAG of slots, a binding layer (base + per-channel
overrides), one HTTP API serving every channel, and three demo surfaces (web, app, whatsapp)
that are deliberately separate projects sharing nothing but the HTTP contract.

## Layout

- `engine/` — the quoting engine: `src/domain` (slot DAG, pure), `src/bindings` (channel
  bindings + screen resolution), `src/api` (Hono HTTP layer), `src/store` (QuoteStore port +
  in-memory impl), `src/enatis` (deterministic fake eNaTIS lookups), `src/quote` (premium
  calculation), `config/` (slot + binding config as data), `test/`.
- `apps/web`, `apps/app`, `apps/whatsapp` — three independent surfaces. Each has its own
  component registry and its own Zod parsing of the wire format. They never import the engine.

## Commands

- `npm run dev` — engine (:3000) + all three surfaces (:5173 web, :5174 app, :5175 whatsapp).
- `npm test` — engine test suite (Vitest).
- `npm run typecheck` / `npm run lint` / `npm run build` — all workspaces.

## Non-negotiable invariants

1. The domain layer never imports or mentions channels, components, copy, or bindings.
   Slots know their schema, dependencies, options source, and conditional requirement — nothing else.
2. Channel selects a resolved binding set and does nothing else. `channel` must never appear in
   frontier computation, validation, or requiredness logic.
3. No fallbacks anywhere. A frontier slot with no binding for a channel is a thrown error, not a
   generic component. An unknown component id is a thrown error. Broken config must fail the
   config-check suite, never degrade at runtime.
4. Changing an upstream answer destroys downstream answers. Invalidation is explicit and
   destructive; stale answers must be impossible to retain.
5. Parse at every boundary. Every value entering the engine (HTTP payloads, config files, stored
   state loaded back from persistence) goes through a Zod schema. Internal code never re-checks
   what the boundary already guaranteed.

## House rules

- Guard clauses first; fail fast. Errors are information — invite them, never smother them.
- Functions do not accept null/undefined for domain values. Nullability is resolved once at the
  boundary; everything downstream assumes presence. If `no-unnecessary-condition` flags a check
  as impossible, delete the check — do not weaken the type.
- No fallback code. No backwards-compatibility shims. No preserved dead code. If something is
  wrong, throw with a message that names the thing.
- Comments explain WHY and the tradeoff taken, never WHAT the code does.
- `any`, `as` casts (including `as const` — use `satisfies`), and inline eslint suppressions are
  banned; ESLint enforces all three. If you hit a lint or type error, the fix is to correct the
  design, not to suppress or widen. Treat every red squiggle as a binary fork: either the code is
  wrong or the type is wrong — fix the wrong one.
- Zod for all schemas. Derive static types with `z.infer` — never hand-write a type that a schema
  also defines.
- If a bug is found at any point: first write a failing test that reproduces it, then fix, then
  confirm green.
