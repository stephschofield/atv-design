# Terminal 42 — Solution Analysis

> Repo: `akwasijr/terminal42` (cloned to `./terminal42`)
> Analyzed: 2026-06-15 · default branch `main` · 18 commits · last commit 2026-06-02
> Method: read-only source inspection + dependency install + test run + typecheck. Load-bearing claims
> verified against source by two independent agents.

---

## 1. One-paragraph summary

Terminal 42 is a **single-package Electron desktop app** — an AI **terminal + design studio** that wraps
the **GitHub Copilot CLI**. It gives a Copilot-CLI power user three surfaces over one PTY-backed session
model: a structured **Chat** view, a raw **xterm.js Terminal**, and an AI **Design Studio** with a live,
click-to-edit canvas. It adds a markdown-based **Brain** (rules/preferences) and **Memory** (per-persona
knowledge), an **Activity** dashboard, skills/recipes automations, voice input (whisper.cpp), and real
multi-format export (PPTX, PDF, **Figma via MCP**). The **frontend is genuinely polished and
distinctive** (8.5/10) — a coherent design system and several novel interactions, materially beyond a
default template. The catch: the **AI "intelligence" layer is deliberately stripped from this public
build** (prompt builders, AI rules, design foundation are empty stubs), the app is **deeply coupled to
the Copilot CLI's private on-disk session-state**, and it has **~3 tests, no CI quality gates, no LICENSE
file, and 14 npm vulnerabilities**.

---

## 2. How it works (end-to-end)

**The AI is driven by `child_process.spawn('copilot', …)`, NOT a PTY and NOT an SDK.** This is the
central architectural fact. Six modules spawn the `copilot` binary with:

```
copilot --prompt <text> --allow-all-tools --allow-all-paths
        --output-format json --no-color -C <cwd>
        [--no-ask-user] [--model <m>] [--effort low|medium] [--resume <sessionId>]
```

`--output-format json` makes Copilot emit **newline-delimited JSON events** (no TUI), which
`copilotRunner.ts` buffers, splits on `\n`, and `JSON.parse`s per line — dispatching `assistant.message_*`,
`tool.execution_*`, `session.error`, and `result` (which carries the `sessionId` for `--resume`
multi-turn continuity). It owns transparent retry (unknown model → retry без model; rate-limited →
retry `--model auto`).

- **`node-pty` is used only for the interactive xterm terminal and dev-server previews** (`pty.ts`,
  `preview.ts`) — never for the AI. `ansi.ts` strips ANSI only for log persistence.
- **No HTTP / no SDK** for AI — definitively a **CLI-subprocess JSON-streaming wrapper**.
- The `copilot` binary is located via `$PATH` (`spawn('copilot', …)`) — **no configurable/bundled path**.
- ⚠️ `copilotRunner.ts` is the *intended* shared runner, but `chat.ts` and `design.ts` still carry
  **near-duplicate** spawn loops (documented tech debt).

**Design flow:** `createDesign({brief})` → `mkdir userData/designs/<id>/` → `spawn copilot --prompt …
-C <cwd>` → the model **writes `vNNN.html` / `vNNN.pptx` into the design folder** with its file tools →
a debounced `fs.watch` detects the new file → emits `design:version`. Iterating passes the previous
version filename so the model reads and rewrites to `v002.html`. **Artifacts are real files on disk;
versioning is filesystem-derived** (directory scan), not a DB table.

---

## 3. Architecture

**Single Electron app (not a monorepo).** `electron-vite` builds three targets (main / preload /
renderer); native modules (`better-sqlite3`, `node-pty`) are externalized + `asarUnpack`ed + rebuilt via
`electron-rebuild` postinstall.

- **`src/main/`** — 37 modules (~9.2K LOC). Uniform `registerXxxIpc()` registration in `index.ts`.
  Largest: `design.ts` (1,659), `skills.ts` (514), `chat.ts` (481), `tasks.ts` (468), `activity.ts`
  (427), `db.ts` (418), `pty.ts` (399), `designStore.ts` (356), `recipes.ts` (344).
- **`src/preload/index.ts`** — 1,113-line contextBridge exposing a single `window.terminal42` global
  with **~153 `ipcMain.handle` channels + ~30 push channels** across 26 namespaces.
- **`src/renderer/src/`** — React 18 + Vite + Tailwind, 38 components (~25K LOC).

**Storage:** one `better-sqlite3` DB (`userData/terminal42.db`, WAL, **20 tables**, no migration
framework — idempotent `CREATE TABLE IF NOT EXISTS` + guarded `ALTER`). Persists projects/sessions, chat
& design message history, composer drafts, terminal logs (14-day purge), recipes, browser state,
settings.
- ⚠️ **Tasks and token/cost usage are NOT stored** — they are read live from **Copilot's private
  `~/.copilot/session-state/<id>/`** files (`session.db` todos, `events.jsonl` token counts). **This is
  the deepest external coupling: any Copilot CLI format change silently breaks tasks + the activity
  dashboard.**
- ⚠️ A six-table **`looms*` family** exists in the schema + preload API but has **no main handlers** —
  an incomplete/dead-on-arrival feature.

**Brain + Memory** are **markdown-file systems** (not SQLite blobs): Brain = layered rules
(global→project→session) applied by **literally typing `[Terminal42 brain: …]` into the PTY**; Memory =
per-persona accumulated knowledge. Only the active-persona id lives in SQLite.

**Security posture:** `contextIsolation:true`, `nodeIntegration:false`, but **`sandbox:false`** (needed
for node-pty) and **`webSecurity:false`** (needed for `file://` + `https://` design previews). The
renderer supplies arbitrary `pty:spawn` commands → **the renderer is fully trusted.** Fine for a
local single-user tool; a hard blocker for any untrusted/remote content. The **design canvas iframe has
no `sandbox` attribute** — generated HTML runs same-origin in the renderer.

---

## 4. UX & visual design (the asset)

**Three surfaces over one PTY session model**, via a persistent left sidebar (no explicit mode picker;
they're peer nav items):
- **Chat** — structured markdown chat (bubbles, tool summaries, model/mode pickers) over the Copilot CLI.
- **Terminal** — raw xterm.js escape hatch over the *same* session.
- **Design** — the design studio (gallery → wizard → canvas + chat rail).

Secondary surfaces collapse under a "More" dropdown: Automations (skills/recipes), Brain (markdown↔mindmap
rules editor), Activity (dashboard). Plus a `⌘K` **FindAnything** command palette (cmdk + Radix).

**Visual language — real and disciplined (decisively beyond a default template).** `globals.css` +
`tailwind.config.js` define semantic **RGB-channel CSS-var tokens** (enabling Tailwind `<alpha-value>`),
with a documented **3-tier dark elevation ladder** (`--bg 8 8 10` / `--surface 18 18 22` /
`--elevated 28 28 34`), **DM Sans + JetBrains Mono**, tight radii (6/8/12), and a **user-overridable
runtime accent** (`hexToTriplet` rewrites `--accent` live across all 38 components). Density is hand-tuned
(`text-[12.5px]`, `text-[11.5px]`) — the Linear/Raycast/Warp "pro-tool" idiom. Motion is **entirely
hand-rolled CSS keyframes + inline SVG** — **no animation library, no Lottie** (the 40KB
`assets-studio42-lottie.json` is an unimported orphan). 54 custom icons via a `make()` factory.
`prefers-reduced-motion` honored throughout.

**Signature interactions (worth grafting):**
- **DesignCanvas (the crown jewel, 2,249 lines)** — renders versions in a **same-origin `<iframe srcDoc>`**
  for reliable DOM access; a **kind-aware viewport `PROFILES` registry** maps ~35 design kinds to real
  artboard sizes (web/slides/poster/business-card/social/A4/email); **annotate mode** (click any element →
  stable CSS selector + visible text → comment → AI prompt) and **edit mode** (live inline CSS editing +
  a **live design-token inspector** that scrapes `:root` CSS vars from the generated stylesheet and
  buckets them semantically). This **annotate→AI + token-inspector** pairing is **genuinely novel** vs
  v0/Bolt/Lovable/Figma-preview.
- **DesignChatRail / Composer** — auto-growing input, per-session draft persistence, ⌘↑/⌘↓ history,
  `ModePicker` (Interactive/Plan/Autopilot), `ModelDropdown`, `ContextRing`, **whisper.cpp voice input
  with a live waveform**, and a **race-hardened one-at-a-time send queue** with documented bug-fix
  comments ("never silently lose a prompt").
- **PlanChecklist** parses ```plan``` JSON fences into a sticky auto-collapsing checklist;
  **AgentStatusWatcher** tails every PTY and fires a desktop chime when a session needs you and you're
  not looking; **ContextRing** hides itself when data is >5min stale (refuses to mislead).
- **TerminalPane** — xterm v6 with session-restoration (no dropped output), accent-matched ANSI palettes,
  find widget, and **auto-preview-on-localhost-URL** (sniffs PTY output, auto-opens a browser pane).
- **VizTweak** — a `__t42viz` injected bridge + `VizTweakPanel` (682 lines) full CSS editor
  (Layout/Spacing/Size/Typography/Fill/Border/Shadow) operating on the **actual rendered element**,
  collecting a diff that becomes an AI prompt.
- **DesignWizard / BriefWizard** — dynamic page-graph engines (up to 22 pages) with bespoke inline-SVG
  mockups and a "View prompt" transparency modal. Exceptional craft, arguably over-scoped.
- **PencilThinking** — 6 hand-drawn SVG loading animations (draws slides/charts/web frames via
  `stroke-dashoffset`), chosen per design kind. Brand personality, not a spinner.

**State:** Zustand is a dependency but **barely used as a global store** — `store.ts` is two hook
wrappers (`useProjects`, `useSessions`) over IPC; real state is React state + `localStorage` (`t42:*`
keys) + a tiny imperative `terminalActions` registry + the main-process SQLite source of truth. **Every
component reaches directly into `window.terminal42.*` with no abstraction layer** → the single biggest
portability tax for a graft.

---

## 5. Testing & firsthand launch (run this session)

**Automated checks (what actually ran on this Linux box):**
- `npm install` → success; `electron-rebuild` compiled `node-pty` + `better-sqlite3` as **Linux x86-64**
  binaries, **but** `npm audit` reports **14 vulnerabilities (1 critical, 5 high, 7 moderate, 1 low).**
- `npm test` (Vitest) → **24 passed / 0 failed** — but this only exercises **2 pure helper files**
  (`planParser`, `agentStatus`, zero imports, OS-agnostic) + **1 Playwright boot smoke I did not run
  separately**. It proves two utility functions are correct and the TypeScript compiles; it is **not**
  evidence the product works.
- `npm run typecheck` → **clean** (node + web).
- **No main-process, IPC, PTY, DB, or design tests. No lint/typecheck/test gates in CI** (release-only
  workflow on tag). The sophisticated UI is essentially untested.

**Firsthand launch (Playwright `_electron.launch` under `xvfb`, screenshots in
`analysis/screenshots/t42/`):**
- `npm run build` (electron-vite) succeeded in ~8s. The app **does boot and render on Linux** — but only
  after a workaround: T42 sets **macOS-only `BrowserWindow` options** (`vibrancy: 'sidebar'`,
  `titleBarStyle: 'hiddenInset'`, `visualEffectState: 'active'`) with `show:false` until `ready-to-show`,
  and on headless Linux the window stayed **hidden** until I force-called `win.show()` from the main
  process. **This corroborates the "it only works on Mac" instinct: the window chrome is Mac-shaped, and
  there is no Linux release on the Releases page despite an electron-builder Linux target.**
- **First run:** dark near-black (`#0A0A0A`) shell, "42" logo, left-sidebar nav **Chat / Terminal /
  Design / More**, empty state *"No projects yet… A project is just a folder on your computer"* with
  **New project / Open existing folder**. The dark pro-tool aesthetic is confirmed firsthand — polished.
- **Workspace (after creating a project):** three-column layout — sidebar, center chat (*"New session /
  Start a new conversation"*, **Interactive** mode, **Sonnet 4.6** picker, attach/voice/send composer),
  right **inspector** (Status/Actions/Activity → Model `sonnet-4.6`, Persona `Default`, Brain `0 rules`,
  Folder path). The **Terminal** surface renders a real xterm pane; the **Design** surface shows a
  "Designs / New design" gallery empty state.
- ⚠️ **The core flow is inert here:** the `copilot` CLI is **not installed** on this box, so chat sends
  produce no agent response and no design can be generated. I verified the **UX shell** firsthand; I could
  **not** verify the AI generation loop end-to-end (it's hard-gated on the external CLI). This is itself a
  finding — the product is non-functional without the Copilot CLI on `$PATH`.


---

## 6. Tooling, licensing, hygiene

- **electron-vite** build, ESLint flat config (`no-explicit-any` **off**) + Prettier, electron-builder
  (mac/win/linux, **unsigned** by default).
- ⚠️ **No LICENSE file and no `license` field** in `package.json` — only a bare "MIT" line at the bottom
  of the README. A real compliance gap, especially against ATV-Design's strict MIT-hygiene posture.
- **Hardcoded personal assets** that need parameterizing for reuse: starter repo
  `akwasijr/Studio42Starkit`, `appId: com.akwasifosuhene.terminal42`, whisper model path.
- **External-binary sprawl:** features silently depend on `copilot`, `gh`, `git`, `soffice`
  (LibreOffice), `whisper-cli`, and Figma MCP servers being installed.

---

## 7. Value proposition

**For** a developer/maker who **lives in a terminal but also produces visual artifacts** — the Copilot-CLI
power user who wants a calmer structured chat, a raw terminal, and an AI design studio in one shell.
**Promise:** "Your AI terminal *and* your AI design studio in one desktop app, with memory (Brain),
automations, and a live point-and-direct canvas."

For the surfaces present, the UX **delivers convincingly** (auto-preview, per-tab agent status, denoised
activity feed, voice input, annotate-to-iterate canvas). What **doesn't** deliver in this public build is
**design output quality** — because the prompt intelligence is stubbed. **It is a superb shell waiting for
a brain.**

---

## 8. Strengths & risks (for the merge)

**Strengths**
1. **Polished, distinctive frontend (8.5/10)** — coherent design system, novel canvas interactions, real
   scar tissue (race-hardened queues, safe-mode recovery, staleness guards).
2. Clean process discipline (uniform IPC registration, safe-mode crash recovery, thorough teardown).
3. Cohesive module sizing on the main side; types isolated.
4. Smart subprocess design (`--output-format json` sidesteps fragile TUI scraping; detached process
   groups enable clean cancel).
5. File-transparent artifacts (real `vNNN.html`, git-friendly) + markdown Brain/Memory.

**Risks**
1. ⚠️ **The intelligence layer is stripped** (`AI_RULES=[]`, `buildKickoffPrompt` + design prompt builders
   + `designFoundation` are empty stubs) — you'd be grafting a *surface*, not a generator.
2. ⚠️ **Deep coupling to the Copilot CLI binary + its private `~/.copilot/session-state/*`** (tasks,
   tokens, activity). Fragile to upstream CLI changes; no configurable binary path.
3. **Direct-IPC coupling** — every component calls `window.terminal42.*` (26 namespaces) with no
   abstraction layer; a graft needs a full shim layer.
4. **Near-zero tests + no CI gates** despite UI sophistication; **14 npm vulns** unaddressed.
5. **Security gaps:** `sandbox:false`, `webSecurity:false`, renderer-supplied `pty:spawn`, and **no
   `sandbox` on the design-canvas iframe** (same-origin arbitrary HTML).
6. **No LICENSE**, hardcoded personal assets, external-binary sprawl, an incomplete `looms` feature, and
   architectural redundancy (two skill hubs, three recipe surfaces) + dead code (`StatusBar`, `ChipsRow`,
   orphan Lottie, unused `useVizTweak` WS path).

**Top assets to graft (ranked):** (1) the **DesignCanvas** annotate→AI loop + live token inspector;
(2) the **race-hardened chat queue** + planParser/PlanChecklist protocol; (3) the **kind-aware viewport
registry**; (4) the **VizTweak panel** + `__t42viz` bridge; (5) the **design system** (`globals.css` +
`tailwind.config.js` + 54-icon factory); (6) the **whisper voice pipeline**; (7) **starterPack.ts** (61
curated skills, pure portable content); (8) **TerminalPane** + auto-preview.
