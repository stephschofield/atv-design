# ATV Design — Solution Analysis

> Repo: `All-The-Vibes/ATV-Design` (cloned to `./ATV-Design`)
> Analyzed: 2026-06-15 · default branch `main` · 53 commits · last commit 2026-05-22
> Method: read-only source inspection + dependency install + full test run. Every load-bearing
> claim was cross-checked against source by two independent agents; corrections are noted inline.

---

## 1. One-paragraph summary

ATV Design is a **local-first, BYOK desktop AI design agent** built on Electron + TypeScript + React,
a fork of `OpenCoworkAI/open-codesign`. You type a prompt; an AI agent generates a polished design
artifact (HTML/JSX prototype, PPTX deck, or PDF) that lives as real files on your machine. Its
headline differentiator is **GitHub Copilot as a first-class provider via the documented HTTP/SDK
path** (OAuth device-flow → `copilot_internal/v2/token` → `api.githubcopilot.com/chat/completions`),
alongside BYOK for Anthropic, OpenAI, Gemini, DeepSeek, Kimi, GLM, Ollama, and any OpenAI-compatible
endpoint. It is a **mature, well-engineered, heavily-tested monorepo** (~86K LOC TS/TSX, 1,140 unit
tests) whose main gaps are between its **aspirational docs and shipped reality** (storage, tool
surface, permissions) and a **first-run/onboarding** experience that under-delivers on the
Copilot-native pitch.

---

## 2. How it works (end-to-end)

**Two generation runtimes**, selected by env flag `USE_AGENT_RUNTIME` in `apps/desktop/src/main/index.ts`:

1. **Single-turn (default, flag off)** — `generate()` → one `complete()` call → model emits one
   `<artifact>` HTML document → `packages/artifacts` streaming parser writes it to disk. System
   prompt: `packages/templates/src/system/design-generator.md` ("wrap the entire HTML in exactly one
   artifact tag"). No tools.
2. **Agent loop (flag on)** — `generateViaAgent()` in `packages/core/src/agent.ts` drives a multi-turn
   `@mariozechner/pi-agent-core` `Agent` with a real workspace filesystem and the design-tool surface.

Data flow (agent path): renderer chat input → IPC `codesign:v1:generate` → `runGenerate()` →
`generateViaAgent()` composes system prompt + injects skills → builds a pi `Agent` → the loop runs
model turn → tool call (e.g. `str_replace_based_edit_tool create index.html`) → tool writes to the
workspace → emits `fs_updated` → next turn … → `done` tool → **hidden off-screen `BrowserWindow`
runtime verify** captures console/asset errors to gate completion. Every `AgentEvent` is forwarded to
the renderer over `agent:event:v1`, which throttles live `srcdoc` preview updates.

**Relationship to pi:** ATV does **not** build an agent framework. `pi-agent-core` owns the multi-turn
loop, tool dispatch, event stream, and context-transform hook; `pi-ai` owns the model registry and LLM
completion. ATV builds the design tools, prompt composer, skills, brand extraction, provider layer,
context-pruning strategy, and completion assessment.

**Real tool surface (10 tools, verified names):** `str_replace_based_edit_tool`, `set_todos`, `done`,
`list_files`, `read_url`, `read_design_system`, `declare_tweak_schema`, `generate_image_asset`,
`capture_element`, `read_brand`.
⚠️ **Correction to the project's own docs:** there are **no** `ask` / `scaffold` / `skill` / `preview`
*tools*. Skills are **prompt-injected** at request build time (filtered by provider capability), preview
is the renderer iframe, and "ask" is deliberately designed out ("Never ask before producing").

---

## 3. Architecture

**pnpm + Turborepo monorepo**, Node ≥22, TypeScript strict everywhere (`noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `verbatimModuleSyntax`, bundler resolution). Library packages are
**source-only** (no build step); only the desktop app bundles via electron-vite.

| Package | LOC | Role |
|---|---|---|
| `apps/desktop` | ~52.8K | Electron app: main (102 files) + preload + React renderer. The bulk + coupling hotspot. |
| `packages/core` | ~20.4K | Agent orchestration, 10 tools, prompts, 13 builtin skills, brand-token extraction. |
| `packages/providers` | ~10K | LLM layer: pi-ai wrappers, Copilot/Codex OAuth, gateway compat shims, model synthesis. |
| `packages/shared` | ~4.7K | Canonical `Config` zod schema, types, error codes, snapshot/diff, fingerprinting. |
| `packages/runtime` | ~2.3K | Sandbox preview helpers injected into the iframe (overlay, error capture, tweaks bridge). |
| `packages/exporters` | ~1.2K | PDF/PPTX/ZIP/HTML/Markdown — all `await import()` lazy. |
| `packages/templates` | ~0.9K | Example gallery + shipped single-turn system prompt. |
| `packages/ui` | ~0.5K | App-chrome components + Tailwind v4 tokens (styles the app, not artifacts). |
| `packages/artifacts` | ~0.5K | Streaming `<artifact>` tag parser. |
| `packages/i18n` | ~0.3K | i18next (en, zh-CN). |

**Provider integration (the headline):**
- **GitHub Copilot = SDK/HTTP, not CLI.** No `gh copilot`, no subprocess. The desktop app wires the
  **GitHub device-code flow** (`requestDeviceCode` / `pollDeviceAccessToken` in
  `apps/desktop/src/main/copilot-oauth-ipc.ts`), exchanges the GitHub token for a Copilot **session
  token** at the single sanctioned `https://api.github.com/copilot_internal/v2/token`, then calls
  `POST api.githubcopilot.com/chat/completions` (OpenAI-compatible wire) with
  `Copilot-Integration-Id: vscode-chat`. No `client_secret` anywhere (public client only).
- **Codex (ChatGPT)** uses PKCE loopback to `auth.openai.com` with `offline_access` → silent refresh.
- **BYOK** providers registered from `BUILTIN_PROVIDERS` in `packages/shared/src/config.ts`; keys
  resolved at request time. **Battle-tested gateway compat shims** (`claude-code-compat`,
  `gateway-compat`, `gemini-compat`, `wire-policy`, model synthesis for OpenRouter/DeepSeek/Ollama/
  Azure) encode hard-won knowledge of how real relays break. **This is the most reusable code in the repo.**

**Storage (⚠️ doc-vs-reality gap):** The shipped store is **SQLite-primary** —
`<userData>/designs.db` via `better-sqlite3`, 8 tables (`designs`, `design_snapshots`,
`design_messages`, `chat_messages`, `comments`, `design_files`, `diagnostic_events`, `db_meta`). Chat
history is SQLite, **not** pi JSONL. Settings + secrets are **plaintext in
`~/.config/atv-design/config.toml`** (mode 0600; OS keychain deliberately removed because unsigned
macOS builds prompted on every decrypt). Tokens in separate 0600 JSON files. A *partial* "Phase A"
migration moves only diagnostics → `.codesign/diagnostics.jsonl` and comments → `.codesign/comments.json`;
snapshots + chat migration are explicitly deferred. **The CLAUDE.md "no new SQLite / pi JSONL sessions"
rule is not yet implemented.**

**Preview/sandbox:** generated artifacts render in a **null-origin `<iframe sandbox="allow-scripts"
srcdoc>`**; JSX/React is transpiled *inside* the iframe by vendored Babel + React (no build step). Injected
runtime helpers capture `window.onerror`/asset failures via `postMessage`, drive the EDITMODE
element-selection overlay (Comment Mode), and apply live token tweaks without reload. A separate hidden
off-screen `BrowserWindow` (`done-verify.ts`) gives the agent a real runtime self-check before `done`.

**Security posture:** renderer is `sandbox:true` + `contextIsolation:true` + `nodeIntegration:false`;
everything crosses a single preload contextBridge. ⚠️ The **Tier 0–3 permission model in the docs is
aspirational** — the real perimeter is the Electron sandbox + OAuth dialogs, not a runtime tier hook.

---

## 4. UX & visual design

**Information architecture:** three top-level views (`hub | workspace | settings`) switched via a
persistent frameless **TopBar** (not a sidebar). The **Design Hub** has 4 tabs (Recent / Your designs /
Examples / Design Systems) with **live-iframe thumbnails** of each design. The **Workspace** is a
resizable **chat (left) + preview (right)** split. **Settings** has 6 tabs (Models / Images / Appearance /
Storage / Diagnostics / Advanced; `Settings.tsx` alone is ~2,800 lines).

**Visual language — a genuine asset.** An opinionated, "Anthropic-inspired" system in
`packages/ui/src/tokens.css`: warm cream surfaces (`oklch(0.98 0.012 80)`), terracotta accent
(`~#C76D54`), **Fraunces** serif display + **Geist** sans + **JetBrains Mono**, OKLCH tokens, a strict
4px spacing scale, three warm shadow tiers, and a full **warm dark theme** with FOUC-prevention. It does
**not** look like a default Tailwind/shadcn template. Example outputs (e.g. `examples/apple-card-1984`, a
5-scene GSAP animation with CRT scanlines) confirm high-craft intent. App chrome and artifact aesthetics
are cleanly separated.

**Signature interactions (the UX moat):**
- **Tweak panel** (`declare_tweak_schema` + `TweakPanel.tsx`) — the agent declares editable controls
  (color swatches, sliders, segmented enums, switches); edits stream live to the iframe via `postMessage`
  and persist back into the artifact source. "AI-tuned sliders."
- **Comment Mode** — click any element in the preview → anchored comment bubble → staged as a chip in the
  composer → "Apply" batches edits into one enriched prompt (user sees their words; model sees enriched
  instruction).
- **Agentic chat** — WorkingCard tool clusters, inline `set_todos` checklist with progress bar, live
  streaming with stage pills + elapsed timer, defensive stream-vs-persisted dedupe.
- **Preview iframe pool** — LRU of 5 kept-mounted iframes for instant design switching.

**State:** one monolithic **3,039-line Zustand store** — exceptionally race-disciplined and well-tested
at the store level, but past the size where slicing would normally apply.

**UX gaps:** **no first-run onboarding wizard** (provider connection is discover-by-failure inside
Settings, softened by an actionable toast); the documented **`ask()` structured-question UI does not
exist** (agent asks in plain prose); the **"real workspace files" surface is only partially built**
(`useDesignFiles` is an admitted stopgap over the v0.1 snapshot model; no multi-file tree).

---

## 5. Testing & firsthand launch (run this session)

**Automated suite:**
- `pnpm install` → success (5m, including better-sqlite3 prebuilds for Node + Electron).
- `pnpm test` → **1,138 passed / 2 failed (1,140 tests)** across 10 packages; 9/10 turbo tasks green.
- The **2 failures are an environmental flaky test** in `design-workspace.test.ts:133` — it compares two
  `fs.Stats` objects with `toEqual`, and `atime` legitimately changes between the two `stat()` calls
  because the file is read in between. **Not a product defect → effective pass rate 99.8%.**
- Test distribution (151 unit/integration + 14 Playwright E2E): concentrated on the **risky seams**
  (OAuth flows, token stores, config/migration, ~100 IPC handlers, brand extractors, artifact parser).
- **Known blind spot:** the **renderer has no jsdom/RTL component tests**, and the **headline
  generate→preview→tweak/comment/export journey is verified nowhere E2E** (no deterministic fake agent;
  ~45% of E2E specs are `test.skip`). Coverage is unmeasured for the frontend.

**Firsthand launch (Playwright `_electron.launch` under `xvfb`, screenshots in
`analysis/screenshots/atv/`):**
- `pnpm --filter @atv-design/desktop build` → the **electron-vite bundle built cleanly** (`out/main`,
  `out/preload`, `out/renderer` all present). The later `electron-builder` *packaging* step exits 1
  headless, which is irrelevant to launching the app.
- The app **launched and rendered correctly on the first try** — no Mac-specific workaround needed
  (unlike T42). Window title "ATV Design".
- **First run — the Hub:** firsthand-confirmed the **warm-editorial aesthetic** (cream/off-white surface,
  terracotta accent, **Fraunces** serif wordmark) — the polar opposite of T42's dark theme. Top tabs
  **Recent / Your designs / Examples / Design systems** with a serif-underline active state; a large
  dashed **"Start a new design — Blank canvas · AI generated"** tile; EN + theme + settings in the corner.
- **Settings → Models:** confirmed the BYOK/provider UX firsthand — a **GitHub Copilot** card ("Default ·
  OAuth") with **Sign in with GitHub** (the device-flow I traced in source), **ChatGPT (Codex)** sign-in,
  and BYOK API-key rows for **Anthropic / OpenAI / Gemini**, plus a "detected on this machine" import
  banner. Left nav: Models / Images / Appearance / Storage / Diagnostics / Advanced.
- **New design:** opens a modal with a prompt textarea ("Describe what you want to design…") + design-type
  options → the entry to the chat+preview workspace.
- ⚠️ Same external-dependency caveat as T42 for the *generation* step: I did not wire a live provider key,
  so I verified the **shell + provider-config + new-design flow** firsthand but not a real prompt→artifact
  round-trip. The difference vs T42: ATV's flow is gated on a **provider key/OAuth** (user-suppliable in
  seconds), not on an external CLI binary that must be installed and on `$PATH`.

---

## 6. Tooling, licensing, hygiene

- **Turborepo + pnpm 9.15**, **Biome** (strict: `noExplicitAny`, `noConsole` on core/main/providers/
  exporters/shared → dedicated `logger.ts`), Vitest + Playwright, Conventional Commits + Changesets.
- **CI:** `ci.yml` (lint→typecheck→test→build smoke), `codeql`, `scorecard`, `dependency-review`,
  automated PR review, packaging-smoke, cross-platform release. **`forbidden-endpoints.yml`** is the
  security keystone — it mechanically `git grep`s to forbid any `copilot_internal/*` use except the
  anchored `/v2/token` carve-out, blocks hard-coded `client_secret`, and blocks `Bearer ${token}` log
  patterns.
- **Licensing is exemplary:** MIT `LICENSE`, full upstream license text preserved in `NOTICE`,
  per-bundle `ATTRIBUTION.md`, `CITATION.cff`, ADR documenting the BYOK/OAuth posture.

---

## 7. Value proposition

**For** designers/developers who want a **local-first, BYOK, Copilot-native** prompt-to-prototype tool —
positioned as a "privacy-first Figma alternative" that runs on your laptop with no hosted backend, no
telemetry, plain-text local credentials. **Promise:** prompt → polished, production-ready artifact
(HTML/JSX/PPTX/PDF), everything local, using your own model.

- ✅ **Polished artifact / local-first / BYOK** — strongly delivered (opinionated design system, the
  tweak + comment refinement loop, rich provider settings with one-click import of existing Claude
  Code/Codex/Gemini configs).
- ✅ **Copilot via the documented path** — uniquely defensible (CI-enforced, ADR-documented, no
  reverse-engineered endpoints).
- ⚠️ **Copilot-native first-run** — under-delivered (no guided connect-Copilot onboarding).
- ⚠️ **Structured input / real workspace files** — documented but only partially implemented.

---

## 8. Strengths & risks (for the merge)

**Strengths**
1. Clean layering on a real agent framework (pi); design concerns isolated in `core`.
2. **Excellent, battle-tested provider robustness** — the single most reusable asset.
3. Security-first auth: public-client OAuth, 0600 token stores, CI gate enforcing the sanctioned endpoint.
4. Strong test seams on the dangerous code (auth, migration, config, parser).
5. Lazy-loading discipline honors "no bundled runtimes."
6. Genuinely good sandbox posture + hidden-window runtime verifier.

**Risks**
1. **Doc-vs-reality drift is significant** — storage (SQLite, not JSONL), tools (`ask/scaffold/skill/
   preview` don't exist as tools), permissions (no Tier hook). Trusting the docs over the code will
   mislead a merge.
2. **Two generation runtimes; the agent loop is opt-in** (default is the single-turn `<artifact>`
   generator) — a half-migrated state with ongoing dual-path cost.
3. `apps/desktop` (52K LOC / 231 files) is the coupling hotspot — owns SQLite, ~100 IPC channels,
   OAuth glue, migration, the UI, the verifier. Extraction means untangling all of it.
4. **`better-sqlite3` native dependency** is a portability tax (custom postinstall, boot-fallback) and
   contradicts the stated storage direction.
5. Incomplete `open-codesign` → `atv-design` rebrand (mixed `codesign:` / `atv-design` identifiers).
6. Renderer test depth lags its size; the defining product journey is untested E2E.
