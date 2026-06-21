# ATV Design × Terminal 42 — Merge Implementation Plan

> Consolidated plan. Source: `01-atv-design.md`, `02-terminal42.md`, `03-comparison-and-merge-strategy.md`.
> Product decisions taken 2026-06-19. Engineering review (full `/plan-eng-review`, with outside voice)
> completed 2026-06-19 — 8 findings + 3 cross-model tensions, all resolved.
> Status: ENG CLEARED. Awaiting CEO + Design review (`/autoplan`).
> **APPROVED 2026-06-19 via `/autoplan`** — CEO + Eng + Design + DX reviewed. Direction stands, gated on the Phase 0.5 verify-loop spike.

## One-line

Build on ATV Design's tested SDK backend; port Terminal 42's dark design system, DesignCanvas, and
chat/interaction craft onto it behind a **data-model + event translation layer**; drop T42's CLI-coupled
backend, dead code, and raw terminal. SDK-only, MIT-licensed with attribution.

---

## Product decisions (resolved 2026-06-19)

| # | Decision | Call | Downstream effect |
|---|----------|------|-------------------|
| Q1 | Brand direction | **T42 dark pro-tool ONLY** (`--bg 8 8 10` ladder, DM Sans, runtime accent). Drop ATV warm editorial. | No dual-theme switch. Recolor ATV's existing dark theme to T42 tokens. |
| Q2 | Raw terminal | **DROP** — no xterm, no node-pty. | Deletes `pty` (45 call sites). Cleaner merge. |
| Q3 | Copilot integration | **SDK-only** (ATV's HTTP/SDK path). | No CLI, no `~/.copilot/session-state` coupling. Brain → system-prompt injection. |
| Q4 | Figma export | **Adopt, lazy-loaded** (T42 Figma-via-MCP). | New optional ATV exporter; MCP dep loads on use. Phase 5. |
| Q5 | T42 license | **Treat as MIT, use the source** (author intended MIT, omitted file). | Add LICENSE (MIT, crediting akwasijr) + ATTRIBUTION on port. No longer blocking. |

---

## Architecture: keep / graft / drop

**Keep from ATV (the trunk — do not rewrite):** `packages/providers` (Copilot SDK + 8 BYOK + gateway
shims), `packages/core` agent runtime (pi + 10 tools + 13 skills + brand extraction), SQLite storage +
config, sandboxed-preview security posture, exporters, test suite + CI gates + license hygiene.

**Graft from T42 (the surface — port, don't transplant):** dark design system (tokens/icons/PencilThinking),
DesignCanvas (annotate→AI + token inspector + viewport registry), command palette, race-hardened chat
queue + PlanChecklist, VizTweak, voice, starterPack skills.

**Drop:** T42 Copilot-CLI backend, `~/.copilot/session-state` coupling, Brain-via-PTY mechanism, dead code
(`looms*`, unmounted `StatusBar`/`ChipsRow`), hardcoded personal assets, raw xterm terminal.

---

## Engineering decisions (resolved 2026-06-19 via /plan-eng-review)

The eng review's load-bearing correction: the two apps **semantically disagree about what a "design" is.**
T42 = multi-version, multi-format **files on disk** (`DesignVersion`: fileName/fileUrl/kind/previewUrl),
rendered in a **same-origin** iframe, driven by a **fire-and-forget chat queue**. ATV = single inline
**`index.html` snapshot** (`DesignSnapshot`, DB row), rendered in a **sandboxed postMessage** iframe, driven
by **synchronous request/response**. The merge's true core work is reconciling those three axes.

| # | Finding | Resolution |
|---|---------|-----------|
| Scope | 37-channel `window.terminal42` shim was overbuild (faithful replica of a backend being deleted) | **Cut the shim.** Wire ported components directly to `window.codesign`; build one shared translation layer. |
| A-F1 | Dual generation runtimes behind `USE_AGENT_RUNTIME` (default ON); only the agent branch emits `agent:event:v1`. `=0` starves the adapter. | Adapter handles both runtimes; degrades to poll `snapshots.list()` when `fs_updated` absent. |
| A-F2 | T42 `onVersion` hands a full `{latest, versions[]}` list; ATV `fs_updated` emits one `{path, content}`. Adapter is stateful reconstruction, not a rename. | Stateful adapter (accumulate paths + re-query) **+ dedicated tests**. |
| A-F3 | Renderer-wholesale change; packaging/CI unaddressed (fragile per `codex/fix-main-packaging-smoke`). | Explicit distribution phase: per-platform packaging smoke + SQLite prebuild check. |
| CQ-F4 | `DesignCanvas.tsx` is 2,249 lines (god-component) vs ATV's <800-line standard. | **Split during the port** (Canvas / useDesignStream / TokenInspector / ViewportFrame / useAnnotations). |
| P-F5 | Re-querying `snapshots.list()` on every `fs_updated` = N synchronous SQLite calls/turn, mid-generation. | Throttle the re-query, reuse ATV's existing `fsThrottle` pattern. |
| **XM-T1** | "Add sandbox" to the Canvas iframe **deletes** the same-origin `contentDocument` access the token inspector + annotator are built on (`DesignCanvas.tsx:299,410,1408` vs `PreviewPane.tsx:198`). | **Keep `sandbox=allow-scripts allow-same-origin` for the Canvas iframe only** (content is agent-generated/local). Documented exception vs ATV's `allow-scripts` default. |
| **XM-T2** | "14/17 calls map 1:1" was name-level; the data **types** differ (file-versions vs inline-snapshot). Adapter is a data-model translation, not glue. | **Re-scope Phase 2** from "event adapter" to **data-model + event translation layer** (the merge's core work). |
| **XM-T3** | DesignCanvas is fire-and-forget (`dispatchEvent('t42:design-prompt')`, `DesignCanvas.tsx:498`); its sink is `DesignChatRail.tsx` (1,325 lines), not ported until Phase 4. Phase 3 Canvas can't run. | **Pull the event sink into Phase 3** (or rewire annotate→`codesign apply-comment` directly). Phase 3 becomes self-contained. |

---

## Phased plan (revised post-eng-review + CEO premise gate)

> **CEO premise gate (2026-06-19):** an independent strategy voice challenged the whole merge premise
> (generation loop never verified end-to-end; the translation layer is permanent liability). Decision:
> **keep the merge, but gate it on a verify-the-loop spike.** If the generation loop produces weak
> artifacts, no frontend port matters — replan before Phase 1.

```
Phase 0.5 ★ VERIFY-THE-LOOP SPIKE (GATE — 1-2 weeks, do FIRST). Wire one provider key into ATV,
         run prompt→artifact end-to-end, judge output quality. GO → proceed to Phase 0. NO-GO →
         stop and reconsider scope (port-one-component, or fix the brain before the body). This
         de-risks the single assumption the entire 7-phase plan rests on.
Phase 0  Lock ATV trunk green. Fix the env-flaky test (1 test / 2 failures: fs.Stats atime race
         in design-workspace.test.ts).
Phase 1  Reskin to T42 dark tokens (single theme). Reconcile T42 rgb-channel vars vs ATV oklch
         tokens in packages/ui (touches 9 consumers — recolor, not a value swap).
Phase 2  ★ Data-model + event translation layer (the real core work): map file-versions ↔ inline
         snapshot; normalize agent:event:v1 → onStart/onPhase/onDone/onVersion; dual-runtime degrade;
         throttled re-query. Stateful, fully tested.
Phase 3  DesignCanvas port + split + DesignChatRail event sink + same-origin Canvas iframe.
         Self-contained.
Phase 4  Command palette + VizTweak/TweakPanel + PlanChecklist reconciliation (pick stronger of each).
Phase 5  Voice, starterPack skills, trimmed wizards, Figma-MCP exporter.
Phase 6  Distribution: per-platform packaging smoke + Agent-Browser E2E + add MIT LICENSE/attribution.
```

---

## NOT in scope

- 37-channel `window.terminal42` shim — cut; faithful replica of a backend being deleted.
- `USE_AGENT_RUNTIME=0` fallback removal — kept; adapter degrades instead of dropping the path.
- Multi-file native ATV backend — chose translation-layer over extending the tested backend; revisit only
  if single-snapshot proves limiting.
- `pty` / terminal / auto-preview-on-localhost — dropped per Q2/Q3.
- ATV warm-editorial theme — dropped per Q1 (no dual theme).

## What already exists (reuse, don't rebuild)

- ATV `EDITMODE` overlay + comment→prompt loop (`packages/shared/editmode.ts`) → DesignCanvas annotate
  reconciles here.
- ATV `TweakPanel` (`declare_tweak_schema`) → VizTweak merges into it.
- ATV `fsThrottle` (`useAgentStream.ts`) → adapter reuses the throttle.
- ATV `comments`/`snapshots`/`chat` IPC namespaces → translation-layer targets.
- ATV 14 Playwright E2E + `CODESIGN_E2E` stub flag → Agent-Browser E2E builds alongside.

## Test plan (from eng review)

- **Agent-Browser E2E** (not Playwright) for generate→preview→annotate→AI→version (headline journey,
  untested in both repos today).
- **Mandatory regression guards:** onVersion accumulation (dedupe + out-of-order + DB re-query), dual-runtime
  degrade (live preview survives `USE_AGENT_RUNTIME=0`).
- **Unit:** the split DesignCanvas units (TokenInspector, ViewportFrame, useAnnotations, useDesignStream).

## Implementation tasks

- [ ] **T1 (P1)** Phase 2 data-model + event translation layer
- [ ] **T2 (P1)** DesignCanvas port + split + DesignChatRail sink
- [ ] **T3 (P1)** same-origin Canvas iframe + documented exception
- [ ] **T4 (P1)** Agent-Browser E2E + 2 regression-guard unit tests
- [ ] **T5 (P2)** dark-token reskin (rgb-channel ↔ oklch reconciliation, packages/ui)
- [ ] **T6 (P2)** distribution phase + MIT LICENSE/attribution
- [ ] **T7 (P3)** Figma-MCP lazy exporter
- [ ] **T8 (P2)** Canvas interaction-state matrix (generating/empty/error/partial/stale) + light-theme toggle — *design review*
- [ ] **T9 (P2)** Contributor-facing merge architecture doc (file-versions↔inline-snapshot + event adapter) — *DX review*

---

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/autoplan` | Scope & strategy | 1 | ISSUES_RAISED | 8 findings (3 critical); premise gate → keep merge + verify-loop spike |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEARED | 8 findings + 3 cross-model tensions, all resolved (folded in) |
| Design Review | `/autoplan` | UI/UX gaps | 1 | ISSUES_RESOLVED | completeness 6/10; +interaction-states, +light toggle |
| DX Review | `/autoplan` | Developer experience | 1 | ISSUES_RESOLVED | 5.7/10; hard fork, +contributor doc |

- **VOICES:** Codex unavailable (unauthed) all phases → Claude-subagent-only (`[subagent-only]`). CEO voice ran; Design voice timed out → ran inline; DX ran inline.
- **VERDICT:** CEO + ENG + DESIGN + DX reviewed. Merge direction stands, gated on the Phase 0.5 verify-the-loop spike. Ready to implement once the spike passes.

**UNRESOLVED DECISIONS:**
- Phase 0.5 spike outcome (GO/NO-GO on generation quality) — to be determined when the spike runs.
