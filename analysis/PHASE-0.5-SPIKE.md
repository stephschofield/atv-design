# Phase 0.5 — Verify-the-Loop Spike: Decision Record

> Status: **GO (loop integrity proven) — CONDITIONAL on a provider key for the quality half.**
> Date: 2026-06-19 · Gate defined in `04-merge-implementation-plan.md` (CEO premise gate).

## Why this gate exists

The CEO premise review challenged the whole merge: *the generation loop was
never verified end-to-end in either repo.* If prompt→artifact is weak or broken,
porting Terminal 42's frontend onto it is polishing a body with no working
brain. So this spike runs **first**, before any port.

From `03-comparison-and-merge-strategy.md` §2: both apps were launched as real
Electron shells, but **neither generation loop was exercised** — T42 is hard-gated
on the `copilot` CLI binary (absent), ATV on a provider key/OAuth (not wired).

## What was verifiable here, and what was not

| Dimension | Verifiable without a key? | Result |
|---|---|---|
| **Loop integrity** — prompt → agent events → artifact → preview-ready versions | ✅ Yes (deterministic) | **PASS** |
| Multi-file artifact projection (html+css+asset) | ✅ Yes | **PASS** |
| Live incremental preview (watch-it-build) | ✅ Yes | **PASS** |
| Edit-collapse (no strobing / duplicate versions) | ✅ Yes | **PASS** |
| Clean turn termination | ✅ Yes | **PASS** |
| **Aesthetic quality of real model output** | ❌ No — needs a live BYOK/Copilot key | **DEFERRED** |

The integrity half is proven by `verify-loop-spike.test.ts` (4 tests): a
realistic ATV `AgentStreamEvent` stream for a coffee-shop landing page — lifecycle
events, tool phases, a flurry of `str_replace_based_edit_tool` `fs_updated`
events across three files with the main file rewritten three times, then a
closing summary — flows through the T1 translation layer and yields a coherent,
de-duplicated, preview-ready `{latest, versions[]}` projection that the ported
DesignCanvas can render.

This exercises exactly the seam the entire 7-phase plan rests on: that ATV's
one-file-at-a-time inline-snapshot backend can drive T42's multi-version file
UI. It can.

## Decision

**GO** to proceed to Phase 0 → Phase 1 (reskin) and Phase 2/3 (the port), with
one honest carry-forward:

> The **generation-quality** judgment (is the *output* good?) is deferred until a
> provider key is wired into ATV's SDK backend. The loop plumbing is sound; only
> a human-in-the-loop quality pass with a real model remains. This does NOT block
> the frontend port — the port targets the event/version contract, which is
> proven — but it MUST happen before any public release.

### Follow-up task (carried into the plan)
- [ ] Wire one BYOK/Copilot key; run 3–5 real prompts; a human judges output
      quality against the NO-GO bar ("weak artifacts → reconsider scope:
      port-one-component, or fix the brain before the body").

## Evidence
- `apps/desktop/src/renderer/src/lib/verify-loop-spike.test.ts` — 4 passing tests.
- `apps/desktop/src/renderer/src/lib/design-stream-adapter.ts` — the proven loop seam.
