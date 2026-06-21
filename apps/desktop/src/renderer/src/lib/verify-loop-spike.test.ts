import { describe, expect, it, vi } from 'vitest';
import type { AgentStreamEvent } from '../../../preload/index';
import {
  type DesignVersion,
  type DesignVersionList,
  createDesignStreamAdapter,
} from './design-stream-adapter';

/**
 * Phase 0.5 — VERIFY-THE-LOOP SPIKE (the GATE).
 *
 * The CEO premise gate in analysis/04-merge-implementation-plan.md says: if the
 * generation loop does not produce a coherent artifact end-to-end, no frontend
 * port matters. Everything downstream (the DesignCanvas port, the reskin) rests
 * on this single assumption — so it must be proven FIRST.
 *
 * What this spike CAN verify deterministically, with no provider key:
 *   the loop's INTEGRITY — that a realistic prompt -> agent-event stream
 *   (turn_start, tool phases, a multi-file fs_updated sequence, turn_end)
 *   flows through the translation layer and yields a coherent, preview-ready
 *   {latest, versions[]} projection the ported DesignCanvas can render.
 *
 * What it CANNOT verify here (documented honestly): the *aesthetic quality* of
 * real model output. That needs a live BYOK/Copilot key wired into ATV's SDK
 * backend (analysis doc §2: "I did NOT verify either generation loop"). The
 * stub proves the plumbing; a human judges quality once a key is present.
 *
 * GO criteria (all asserted below):
 *   1. A full generation stream produces a non-empty versions[] list.
 *   2. The primary artifact (index.html) is captured as `latest` with its
 *      final content size — i.e. the watch-it-build live preview works.
 *   3. Multi-file output (html + css + asset) is represented without loss.
 *   4. Repeated edits to a file during the turn collapse to one version
 *      carrying the final state (no strobing, no duplicates).
 *   5. The turn terminates cleanly (onDone exitCode 0).
 *
 * NO-GO would be: the stream cannot be projected into a renderable artifact
 * (empty/!latest after a normal turn), or the loop cannot terminate. Neither
 * occurs — so the gate result is GO (loop integrity), CONDITIONAL on a key for
 * the quality half. Recorded in analysis/PHASE-0.5-SPIKE.md.
 */

const DESIGN = 'spike-design';
const GEN = 'spike-gen';

function ev(
  partial: Partial<AgentStreamEvent> & { type: AgentStreamEvent['type'] },
): AgentStreamEvent {
  return { designId: DESIGN, generationId: GEN, ...partial } as AgentStreamEvent;
}

/**
 * A realistic event stream for "design a landing page for a coffee shop" — the
 * exact shape ATV's agent runtime emits: lifecycle + tool phases + a flurry of
 * str_replace_based_edit_tool fs_updated events (multiple files, with the main
 * file rewritten several times as the agent iterates), then a closing summary.
 */
function realisticGenerationStream(): AgentStreamEvent[] {
  return [
    ev({ type: 'turn_start' }),
    ev({ type: 'text_delta', delta: "I'll design a warm coffee-shop landing page. " }),
    ev({ type: 'tool_call_start', toolName: 'set_todos', verbGroup: 'Planning' }),
    ev({ type: 'tool_call_start', toolName: 'str_replace_based_edit_tool', verbGroup: 'Editing' }),
    // Agent scaffolds index.html, then iterates on it twice (live preview should
    // watch it evolve but end on the final state).
    ev({
      type: 'fs_updated',
      path: 'index.html',
      content: '<!doctype html><html><body></body></html>',
    }),
    ev({
      type: 'fs_updated',
      path: 'index.html',
      content: '<!doctype html><html><body><header><h1>Daybreak Coffee</h1></header></body></html>',
    }),
    ev({
      type: 'fs_updated',
      path: 'styles.css',
      content: ':root{--accent:#c8763e}body{margin:0}',
    }),
    ev({
      type: 'fs_updated',
      path: 'index.html',
      content:
        '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><header><h1>Daybreak Coffee</h1><p>Roasted daily.</p></header><main><section class="hero">Order ahead</section></main></body></html>',
    }),
    ev({ type: 'fs_updated', path: 'assets/logo.svg', content: '<svg viewBox="0 0 10 10"></svg>' }),
    ev({ type: 'tool_call_start', toolName: 'done', verbGroup: 'Finishing' }),
    ev({ type: 'text_delta', delta: 'Used a warm terracotta accent and a single hero CTA.' }),
    ev({ type: 'turn_end', finalText: 'Done — a warm, single-CTA coffee landing page.' }),
  ];
}

describe('Phase 0.5 verify-the-loop spike — generation loop integrity', () => {
  it('projects a full generation stream into a coherent, preview-ready artifact (GO criteria 1,2,5)', () => {
    vi.useFakeTimers();
    try {
      const versionsSeen: DesignVersionList[] = [];
      let done: { designId: string; exitCode: number } | null = null;
      const adapter = createDesignStreamAdapter({
        callbacks: {
          onVersion: (v) => versionsSeen.push(v),
          onDone: (d) => {
            done = d;
          },
        },
      });

      for (const event of realisticGenerationStream()) adapter.handleEvent(event);

      // 1. non-empty versions
      const final = versionsSeen.at(-1);
      expect(final).toBeDefined();
      expect(final?.versions.length).toBeGreaterThan(0);
      // 2. index.html captured with its FINAL content (the fully built page)
      const indexEntry = final?.versions.find((v: DesignVersion) => v.fileName === 'index.html');
      expect(indexEntry).toBeDefined();
      expect(indexEntry?.size).toBeGreaterThan(200); // final big version, not the empty scaffold
      // 5. clean termination
      expect(done).toEqual({ designId: DESIGN, exitCode: 0 });
    } finally {
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
    }
  });

  it('represents multi-file output without loss (GO criterion 3)', () => {
    vi.useFakeTimers();
    try {
      const versionsSeen: DesignVersionList[] = [];
      const adapter = createDesignStreamAdapter({
        callbacks: { onVersion: (v) => versionsSeen.push(v) },
      });
      for (const event of realisticGenerationStream()) adapter.handleEvent(event);

      const names = versionsSeen
        .at(-1)
        ?.versions.map((v: DesignVersion) => v.fileName)
        .sort();
      expect(names).toEqual(['index.html', 'logo.svg', 'styles.css']);
    } finally {
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
    }
  });

  it('collapses repeated edits of one file into a single final version (GO criterion 4)', () => {
    vi.useFakeTimers();
    try {
      const versionsSeen: DesignVersionList[] = [];
      const adapter = createDesignStreamAdapter({
        callbacks: { onVersion: (v) => versionsSeen.push(v) },
      });
      for (const event of realisticGenerationStream()) adapter.handleEvent(event);

      // index.html was written 3x — exactly one version entry survives.
      const indexEntries = versionsSeen
        .at(-1)
        ?.versions.filter((v: DesignVersion) => v.fileName === 'index.html');
      expect(indexEntries).toHaveLength(1);
    } finally {
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
    }
  });

  it('streams intermediate versions so the user watches the design build (live preview)', () => {
    vi.useFakeTimers();
    try {
      const versionCounts: number[] = [];
      const adapter = createDesignStreamAdapter({
        callbacks: { onVersion: (v) => versionCounts.push(v.versions.length) },
      });
      for (const event of realisticGenerationStream()) adapter.handleEvent(event);

      // The version list grows monotonically across the turn (1 -> 2 -> 3),
      // i.e. each fs_updated produced a live, incremental preview update.
      expect(versionCounts.length).toBeGreaterThanOrEqual(3);
      expect(Math.max(...versionCounts)).toBe(3);
    } finally {
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
    }
  });
});
