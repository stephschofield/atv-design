# ATV Design × Terminal 42 — Comparison & Merge Strategy

> Date: 2026-06-15 · Author: analysis pass for stephschofield
> Companion docs: `01-atv-design.md`, `02-terminal42.md`
> Bottom line up front: **the hypothesis is correct in direction** — keep ATV Design's full-stack
> backend, graft Terminal 42's frontend craft on top — **but it is not a clean "swap the frontend"
> operation.** The two apps have fundamentally different Copilot integration paradigms (HTTP/SDK vs
> CLI-subprocess) and different IPC contracts, so the real work is a **backend-preserving,
> feature-by-feature port of T42's best UI onto ATV's tested core, behind an adapter layer** — not a
> wholesale frontend transplant.

---

## 1. Side-by-side

| Dimension | **ATV Design** | **Terminal 42** |
|---|---|---|
| **Shape** | pnpm + Turborepo **monorepo** (10 packages) | **Single** Electron app |
| **Size** | ~86K LOC TS/TSX; desktop ~52.8K | ~35K LOC src; renderer ~25K, main ~9.2K |
| **Copilot integration** | **HTTP/SDK** — app calls `api.githubcopilot.com/chat/completions`; device-flow OAuth; sanctioned `copilot_internal/v2/token` | **CLI subprocess** — `spawn('copilot', --prompt --output-format json)`; depends on binary on `$PATH` + private `~/.copilot/session-state/*` |
| **Other providers** | BYOK: Anthropic, OpenAI, Gemini, DeepSeek, Kimi, GLM, Ollama, OpenAI-compatible; battle-tested gateway shims | Anthropic/OpenAI **only through the Copilot CLI's** model picker |
| **Agent loop** | `@mariozechner/pi-agent-core` + `pi-ai`; 10 real tools; runtime self-verify | Copilot CLI **is** the agent; app parses its JSON events |
| **Prompt intelligence** | **Present & shipped** (system prompts, 13 skills, brand extraction, anti-slop) | **Stripped from public build** (`AI_RULES=[]`, prompt builders are stubs) |
| **Storage** | SQLite `designs.db` (8 tables) + `config.toml` + workspace files | SQLite `terminal42.db` (20 tables) + on-disk `vNNN.html` + markdown Brain/Memory |
| **Preview sandbox** | Null-origin `<iframe sandbox="allow-scripts" srcdoc>` ✅ | Same-origin `<iframe srcDoc>` **no sandbox** ⚠️ |
| **Security posture** | `sandbox:true`, `contextIsolation:true`, `nodeIntegration:false`, `webSecurity` on | `sandbox:false`, `webSecurity:false`, renderer-supplied `pty:spawn` |
| **Export** | PDF/PPTX/ZIP/HTML/MD (lazy, system Chrome) | PPTX/PDF/PNG/HTML + **Figma via MCP** |
| **Frontend craft** | Polished, opinionated (cream/terracotta, Fraunces serif); chat+preview split; tweak panel; comment mode | **Polished+ (8.5/10)** — dark pro-tool system; **DesignCanvas annotate→AI + token inspector**; voice; command palette; 3 surfaces |
| **State mgmt** | One 3,039-line Zustand store (race-disciplined) | Mostly IPC + localStorage; Zustand barely used |
| **Tests (run this session)** | **1,138 pass / 2 env-flaky (1,140)**; 151 unit + 14 E2E | **24 pass**; only **2 unit + 1 smoke** |
| **CI gates** | lint+typecheck+test+build+CodeQL+forbidden-endpoints | **release-only; no quality gates** |
| **License** | MIT + NOTICE + ATTRIBUTION + ADR ✅ | **No LICENSE file, no license field** ⚠️ (README says MIT) |
| **Vulns (npm/pnpm audit)** | (clean install) | **14 (1 critical, 5 high)** ⚠️ |
| **Onboarding** | No first-run wizard (discover-by-failure) | No marketing onboarding; drops into work |

---

## 2. Where each one wins

> **Firsthand-launch note (this session).** Both apps were built and **launched as real Electron apps
> under `xvfb`**, with screenshots in `analysis/screenshots/`. Two observations that bear on the merge:
> (1) **ATV launched first-try on Linux; T42 did not** — T42 uses macOS-only window options
> (`vibrancy`, `titleBarStyle:'hiddenInset'`) and its window stayed hidden on Linux until I force-showed
> it from the main process (and it ships no Linux release). The "it only works on Mac" instinct is
> well-founded — for *T42*. (2) **Neither app's AI generation could be exercised end-to-end here** — T42
> is hard-gated on the `copilot` CLI binary (absent), ATV on a provider key/OAuth (not wired). The
> asymmetry matters: ATV's gate is a user-suppliable secret; T42's is an external CLI install. I verified
> both **UX shells** firsthand; I did **not** verify either **generation loop**.

**ATV Design wins on everything backend / trust / correctness:**
- The **provider layer** is the crown jewel — Copilot via the *documented* path (CI-enforced, ADR'd, no
  reverse-engineered endpoints), plus 8 BYOK providers with hard-won gateway-compatibility shims. This is
  the most valuable, least-replaceable code across both repos.
- Real **agent runtime** (pi) with 10 tools + a hidden-window runtime verifier.
- **Shipped prompt intelligence** (skills, brand extraction, anti-slop) — exactly what T42 stubbed out.
- **Security posture** (sandboxed iframe, context isolation, no `webSecurity:false`).
- **Test depth** (1,140 tests vs 24) and **CI quality gates**.
- **Cross-platform launch** — boots on Linux unmodified; T42's window chrome is Mac-shaped.
- **License hygiene** (the thing T42 is missing entirely).

**Terminal 42 wins on frontend craft / interaction design:**
- **DesignCanvas** — the **annotate→AI loop + live design-token inspector + kind-aware viewport
  registry** is genuinely novel and the single highest-value UI asset in either repo.
- A more **distinctive, denser visual system** (dark pro-tool idiom, runtime-customizable accent) and
  more **signature micro-interactions** (PencilThinking, auto-preview-on-localhost, per-tab agent status,
  staleness-aware ContextRing).
- **Voice input** (whisper.cpp), a real **command palette**, and the **race-hardened chat queue**.
- The **three-surface model** (Chat / raw Terminal / Design) — though see §4 for why "raw Terminal" may
  not survive the backend switch.

**Net:** the user's instinct — *full-stack from ATV, frontend from T42* — is the right call. ATV is a
strong backend with an adequate-but-incomplete frontend; T42 is a superb frontend with a stubbed,
CLI-coupled backend. They are nearly complementary.

---

## 3. The one hard problem: two incompatible Copilot paradigms

This is the crux the merge must confront, and it's why "just take T42's frontend" is too simple.

- **ATV** is **client-side**: the app *is* the Copilot client. It owns the model list, the streaming
  loop, retries, tool dispatch, and the event stream (`agent:event:v1`). The renderer talks to a
  pi-driven agent over `window.codesign.*`.
- **T42** is **CLI-side**: the Copilot *binary* is the client. The app spawns it, parses its JSON
  events, and reads its private session-state files for tasks/tokens. The renderer talks to a
  PTY/subprocess world over `window.terminal42.*` (26 namespaces).

Several of T42's most-loved features are **artifacts of the CLI paradigm** and do **not** port cleanly to
ATV's SDK backend:
- **Raw xterm Terminal surface** — there's no PTY/Copilot-CLI in ATV. Keeping it means *also* keeping
  node-pty + the CLI dependency that ATV deliberately avoids. **Likely drop** (or make it an optional,
  separate "bring your own terminal" feature), unless a terminal is a product requirement.
- **Brain-applied-by-typing-into-the-PTY** — ATV has no PTY to type into; this becomes "inject Brain
  rules into the system prompt," which ATV's `composeSystemPrompt` already supports natively. **Port the
  concept, drop the mechanism.**
- **Tasks / tokens / Activity from `~/.copilot/session-state`** — ATV produces its own token/cost data
  from the SDK response (`GenerateResult { inputTokens, outputTokens, costUsd }`). **Re-source from ATV's
  own telemetry; drop the CLI-file coupling** (a strict improvement — removes T42's most fragile
  dependency).
- **Auto-preview-on-localhost-URL** — depends on watching PTY output from a dev server. Without the
  terminal, this loses its trigger. **Keep only if the terminal stays.**

Everything else — DesignCanvas, the design system, voice, command palette, PlanChecklist, VizTweak,
wizards — is **paradigm-neutral UI** that talks to a generic "send prompt / receive streamed events /
read workspace files" contract. That contract is exactly what an **adapter layer** can provide on top of
ATV's backend.

---

## 4. Recommended merge strategy

**Strategy: ATV Design is the trunk. Terminal 42 is a parts donor. Port T42's UI onto ATV behind a thin
adapter — do not transplant T42's app shell or backend.**

Rationale: ATV's backend is tested, secure, license-clean, and provider-rich; throwing it away to keep
T42's stubbed CLI backend would be strictly worse. T42's frontend is the asset, but it's wired to a
different contract, so it must be ported feature-by-feature, not copied wholesale.

### Keep from ATV Design (the foundation — do not rewrite)
- ✅ The entire **`packages/providers`** layer (Copilot SDK/device-flow, BYOK, gateway shims, model
  registry) — **the single most valuable asset in the merge.**
- ✅ **`packages/core`** agent runtime (pi integration, the 10 tools, prompt composer, **the 13 skills +
  brand extraction** — i.e. the intelligence T42 lacks).
- ✅ **Storage + config** model (SQLite `designs.db`, `config.toml`), `packages/shared` schema, migration.
- ✅ **Security posture** (sandboxed preview iframe, context isolation), the **`done-verify`** runtime check.
- ✅ **Exporters** (and consider adding T42's **Figma-via-MCP** export as a new lazy exporter — a real
  capability ATV lacks).
- ✅ **Test suite + CI gates + license hygiene** (NOTICE/ATTRIBUTION/forbidden-endpoints).

### Graft from Terminal 42 (the surface — port, don't transplant)
Priority order (highest value / lowest friction first):
1. **The design system** — `globals.css` tokens + `tailwind.config.js` + the 54-icon `make()` factory +
   PencilThinking. Pure CSS/SVG, paradigm-neutral. Decide brand direction: T42's **dark pro-tool** vs
   ATV's **warm editorial** — this is a product call (see Q1 below). Low risk either way.
2. **DesignCanvas** — annotate→AI loop, **live design-token inspector**, **kind-aware viewport
   `PROFILES` registry**. The crown jewel. Rewire its "send annotation as prompt" to ATV's
   `codesign:v1:generate` + Comment-Mode plumbing (ATV already has an EDITMODE overlay + comment→enriched
   prompt loop to merge with). **Add a `sandbox` attribute** during the port (fixes T42's gap).
3. **Chat experience** — port T42's **race-hardened send queue** + **PlanChecklist** ```plan``` protocol;
   reconcile with ATV's existing WorkingCard/`set_todos` rendering. Pick the stronger of each.
4. **Command palette** (`FindAnything`) — paradigm-neutral; high UX value; ATV has nothing equivalent.
5. **VizTweak panel** — reconcile with ATV's existing `declare_tweak_schema` TweakPanel (they're the same
   idea; keep the better control primitives — T42's `SegmentedRow`/`NumberRow`/`BoxRow` are nice).
6. **Voice input** (whisper.cpp) — self-contained; honors "no bundled runtimes" if the model stays a
   user-installed dependency.
7. **starterPack.ts** (61 curated skills) — pure portable content; merge into ATV's skill manifest.
8. **DesignWizard/BriefWizard** — port the **dynamic page-graph engine** but **trim page count**; wire
   the resulting brief into ATV's `composeSystemPrompt`. Optional / later.

### Drop (don't carry forward)
- ❌ T42's **Copilot-CLI backend** (`copilotRunner`, the CLI spawn loops) — replaced by ATV's SDK.
- ❌ T42 dependence on **`~/.copilot/session-state`** for tasks/tokens — replaced by ATV telemetry.
- ❌ T42's **Brain-via-PTY** mechanism — replaced by system-prompt injection (keep the Brain *concept*).
- ❌ T42 **dead/incomplete code**: `looms*` (no handlers), `StatusBar`/`ChipsRow` (unmounted), orphan
  Lottie, unused `useVizTweak` WS path, redundant skill/recipe surfaces.
- ❌ T42 **hardcoded personal assets** (`Studio42Starkit`, `com.akwasifosuhene.*`, whisper path).
- ⚠️ **Raw xterm Terminal surface** — drop unless a terminal is an explicit product requirement (it pulls
  back the node-pty + CLI dependency ATV avoids). See Q2 below.

### The connective tissue you must build
- **An adapter layer** mapping T42 UI's expected calls to ATV's IPC. T42 components call
  `window.terminal42.*` (designs/pty/sessions/chat/git/brain/voice…); ATV exposes `window.codesign.*` +
  `agent:event:v1`. Build a `window.terminal42`-shaped shim over ATV's backend so ported components work
  with minimal edits, then migrate them to ATV's native contract over time. This is the largest single
  piece of net-new work.
- **A unified streaming-event contract** — normalize T42's `design:delta/tool/version` and ATV's
  `agent:event:v1` (`text_delta/tool_call/fs_updated/turn_end`) into one shape the ported UI consumes.

---

## 5. Effort, sequencing, risk

**Phased plan:**
1. **Phase 0 — Foundation lock.** Confirm ATV trunk builds/tests green (it does: 99.8%). Resolve ATV's
   doc-vs-reality gaps you depend on (storage = SQLite, tools = the real 10, no Tier hook). Fix the one
   env-flaky test.
2. **Phase 1 — Design-system reskin.** Port T42 tokens/icons/motion behind a theme switch. Decide brand
   (Q1). Lowest risk, immediate visible payoff, no backend coupling.
3. **Phase 2 — Adapter layer.** Build the `window.terminal42`-shaped shim over ATV's backend + the
   unified event contract. Unblocks everything else.
4. **Phase 3 — DesignCanvas port.** The crown jewel; reconcile with ATV's Comment-Mode/EDITMODE; add
   iframe `sandbox`. Highest value.
5. **Phase 4 — Chat queue + PlanChecklist + command palette + VizTweak reconciliation.**
6. **Phase 5 — Voice, starterPack, wizards (trimmed), Figma-MCP exporter.** Nice-to-haves.
7. **Phase 6 — Test + harden.** Backfill RTL/E2E for the ported UI (both repos are weak here; this is
   where the generate→preview→tweak journey finally gets covered). Run `forbidden-endpoints` + audit.

**Biggest risks**
- **Adapter layer scope creep** — T42's 26 IPC namespaces are a lot of surface; resist shimming all of it,
  shim only what the ported components actually call.
- **Two-paradigm leakage** — porting a CLI-paradigm feature (terminal, auto-preview, Brain-via-PTY)
  without re-rooting it in the SDK world will reintroduce T42's fragile CLI coupling. Be disciplined about
  the Drop list.
- **Visual-identity collision** — ATV (warm editorial) and T42 (dark pro-tool) are *both* good and
  *different*. Shipping both half-applied produces incoherence. Pick one (Q1).
- **Test debt** — neither repo tests the headline journey E2E. The merge is the moment to fix that, or the
  ported UI rides on ATV's untested renderer seams.
- **License remediation** — T42 has no LICENSE; before copying any T42 code into the MIT trunk, get the
  author's explicit MIT grant in writing and add attribution to NOTICE/ATTRIBUTION (ATV's CI/posture
  expects this).

---

## 6. Open decisions — RESOLVED 2026-06-19

> All five were taken by stephschofield on 2026-06-19. Recorded here; the plan above now assumes these,
> not the prior defaults. Where a call changed a default, the downstream effect is noted.

- **Q1 — Brand direction → DECIDED: T42 dark pro-tool ONLY.** Adopt T42's dark system as the single
  identity (`--bg 8 8 10` / `--surface 18 18 22` / `--elevated 28 28 34`, DM Sans + JetBrains Mono, tight
  6/8/12 radii, **user-overridable runtime accent**). **ATV's warm-editorial theme is dropped, not kept
  as an alternate.** *Downstream change:* Phase 1 simplifies — reskin ATV's existing dark-theme infra to
  T42 tokens; **no dual-theme switch to build**. Keep ATV's FOUC-prevention + token plumbing, swap the
  values.
- **Q2 — Raw terminal → DECIDED: DROP.** No raw xterm surface. The product is a design agent, not a
  terminal. node-pty and the Copilot-CLI surface do **not** come along. (Confirms the §4 Drop list.)
- **Q3 — Copilot integration → DECIDED: SDK-ONLY.** ATV's HTTP/SDK path is the sole backend. No CLI
  subprocess, no `~/.copilot/session-state` coupling. Brain-via-PTY → system-prompt injection
  (`composeSystemPrompt`, already supported). Auto-preview-on-localhost loses its PTY trigger and is **not
  carried** (re-root later only if a non-PTY dev-server signal is wired).
- **Q4 — Figma export → DECIDED: ADOPT, lazy-loaded.** Port T42's Figma-via-MCP as a new optional ATV
  exporter that loads its MCP dependency only when invoked. Sits beside ATV's existing lazy
  PDF/PPTX/ZIP/HTML/MD exporters. Phase 5.
- **Q5 — T42 license → DECIDED: TREAT AS MIT, use the source.** Owner direction: the T42 author intended
  MIT and simply omitted the LICENSE file; proceed to copy T42 source. **Action on port:** add a LICENSE
  (MIT, crediting akwasijr) and an attribution entry to ATV's `NOTICE`/`ATTRIBUTION` so the trunk's
  forbidden-endpoints/CI posture stays satisfied. *No longer blocking.*

---

## 7. One-line recommendation

**Build on ATV Design's backend; port Terminal 42's DesignCanvas, design system, and chat/interaction
craft onto it behind an adapter layer; drop Terminal 42's CLI-coupled backend, dead code, and the raw
terminal (unless explicitly required); and use the merge as the moment to fix the test gap and license
hygiene.** The hypothesis holds — with the caveat that this is a *port behind an adapter*, not a
*frontend swap*.
