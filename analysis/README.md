# ATV Design × Terminal 42 — Analysis

Test, review, and documentation pass on two open-source desktop AI design agents, to determine the best
way to merge them. Produced 2026-06-15.

## Documents

1. **[01-atv-design.md](./01-atv-design.md)** — `All-The-Vibes/ATV-Design`: how it works, UX, design,
   architecture, value proposition, empirical test results.
2. **[02-terminal42.md](./02-terminal42.md)** — `akwasijr/terminal42`: same treatment.
3. **[03-comparison-and-merge-strategy.md](./03-comparison-and-merge-strategy.md)** — side-by-side,
   where each wins, the core integration tension, and a phased merge plan with open decisions.

## TL;DR

The hypothesis — **take the full-stack backend from ATV Design, the frontend from Terminal 42** — is the
**right direction**, confirmed by analysis. But it is **a port behind an adapter, not a clean frontend
swap**, because the two apps use fundamentally different Copilot integrations:

- **ATV Design** = client-side **HTTP/SDK** (the app is the Copilot client; tested, secure, BYOK-rich,
  license-clean, shipped prompt intelligence). **Keep as the trunk.**
- **Terminal 42** = **CLI-subprocess** wrapper (the `copilot` binary is the client; superb but
  CLI-coupled frontend, stubbed intelligence, ~3 tests, no license). **Use as a parts donor.**

**Keep from ATV:** providers/agent/skills/storage/security/tests/CI/license.
**Graft from T42:** design system, the **DesignCanvas** (annotate→AI + live token inspector + viewport
registry — the single best UI asset), command palette, chat-queue + PlanChecklist, VizTweak, voice,
starter skills.
**Drop:** T42's Copilot-CLI backend, `~/.copilot/session-state` coupling, Brain-via-PTY mechanism, dead
code, hardcoded personal assets, and the raw terminal surface (unless a terminal is an explicit
requirement).

See doc 03 §6 for the open decisions that need a human call (brand direction, whether a raw terminal is
required, SDK-only vs SDK+CLI, Figma export, and T42 license remediation).

## Empirical test results (run this session)

| | ATV Design | Terminal 42 |
|---|---|---|
| Install | ✅ (pnpm, 5m, sqlite prebuilds) | ✅ (npm) — **14 vulns: 1 critical, 5 high** |
| Unit tests | **1,138 pass / 2 env-flaky (1,140)** | **24 pass (2 files)** |
| Typecheck | (covered by CI) | ✅ clean |
| Test files | 151 unit + 14 E2E | 2 unit + 1 smoke |
| The 2 ATV failures | environmental flaky (`fs.Stats` `atime` race in `design-workspace.test.ts`) — not a product defect | — |
| **Built + launched (xvfb)** | ✅ **first-try on Linux** | ⚠️ **only after force-showing a Mac-shaped hidden window** |
| **Firsthand UX captured** | Hub, Settings→Models (OAuth+BYOK), New-design | First-run, Chat workspace, Terminal, Design studio |
| **Generation exercised E2E** | ❌ no provider key wired | ❌ `copilot` CLI absent (hard gate) |

See **[screenshots/](./screenshots/)** for the real launch captures + reproduction scripts.

## Method

Read-only source inspection (no source files in either repo were modified), dependency install, full
test-suite run, typecheck, and **direct launch of both apps as real Electron processes under `xvfb`** with
the UI navigated and screenshotted. Load-bearing claims (Copilot integration paths, storage model,
licenses, git history) were verified against source. Repos cloned to `../ATV-Design` and `../terminal42`
using the `stephschofield` GitHub login.

**Firsthand launch confirmed two merge-relevant facts the static pass could only infer:** (1) ATV boots
on Linux unmodified while **Terminal 42's window chrome is Mac-shaped** (hidden window on Linux; no Linux
release) — supporting the "T42 is Mac-only" instinct; (2) **neither AI generation loop runs without its
external gate** — T42 needs the `copilot` CLI binary installed, ATV needs a provider key/OAuth. ATV's
gate is a user-suppliable secret; T42's is an external install. The UX *shells* are verified; the
*generation* loops are not.
