import { CELL_M, NO_INPUT, SurferState } from '../contracts/types.ts';
import type { SurferInput, WorldState } from '../contracts/types.ts';
import { BREAKING_RATIO_MAX, peelSignAt } from '../sim/ocean.ts';
import { distanceToPeak, findPriorityConflict, sampleOcean, takeoffQuality } from '../sim/world.ts';

/**
 * Rule-based surfer agent (S06). Reads ONLY the current observable ocean
 * field (phase, breaking mask, foam, ratio) — never future teacher results.
 * Loop: paddle to a predicted peak on the takeoff contour -> wait -> take
 * off when the face arrives -> ride (sim-driven) -> kick out -> paddle back.
 */
/** A computed point-break lineup: anchor (takeoff point) + slot positions. */
interface Lineup {
  anchorX: number;
  anchorY: number;
  /** Peel direction sign alongshore (-1 = rides run toward -x). */
  peel: number;
  /** Slot wait positions, front of the queue first. */
  slots: { x: number; y: number }[];
}

/**
 * Lineups are a pure function of the static ocean field (depthEff / amp /
 * tau never change for a given OceanField; rebuildOcean swaps in a new
 * object), so every agent on the same world computes the identical
 * lineup. Cache it per ocean instead of rescanning the grid per agent —
 * at 100 AI on a point break the rescans were ~3.7 ms of decide cost per
 * step, the agent hot path.
 */
const lineupCache = new WeakMap<object, Lineup | null>();

export class RuleAgent {
  private targetX = 0;
  private targetY = 0;
  private retargetIn = 0;
  /** Energy-management state: resting regenerates stamina (see decide). */
  private resting = false;
  private readonly homeFrac: number;
  /** Cached point-break lineup (recomputed on the retarget cadence). */
  private lineup: Lineup | null = null;

  constructor(agentIndex: number, agentCount: number) {
    this.homeFrac = agentCount <= 1 ? 0.5 : 0.22 + 0.56 * (agentIndex / (agentCount - 1));
  }

  decide(world: WorldState, i: number): SurferInput {
    const state = world.surferState[i] as SurferState;
    if (
      state === SurferState.TAKEOFF ||
      state === SurferState.RIDE ||
      state === SurferState.WIPEOUT ||
      state === SurferState.KICKOUT
    ) {
      return NO_INPUT;
    }
    const x = world.surferX[i];
    const y = world.surferY[i];
    const dt = world.config.dt;

    // Priority etiquette: yield the wave completely if taking off here would
    // drop in on another surfer (note: paddling shoreward with moveY > 0.55
    // also triggers takeoff, so returning NO_INPUT avoids any accidental drop-in).
    const blocked =
      takeoffQuality(world, x, y) &&
      findPriorityConflict(world, i, x, y, world.time, true, distanceToPeak(world, x, y)) >= 0;
    // Yield by drifting offshore out of the wash, not by sitting in it.
    if (blocked) return { moveX: 0, moveY: -0.6, takeoff: false };

    this.retargetIn -= dt;
    // Point-break lineup: on a point, the takeoff zone is one diagonal
    // line with a single takeoff point, not a band to spread across.
    // Agents hold queue slots along the line (see computeLineup). The
    // lineup is recomputed on the retarget cadence and cached between
    // ticks for the takeoff gate below.
    if (this.retargetIn <= 0) {
      this.retargetIn = 0.8;
      this.lineup = world.bathy.kind === 'point' ? this.lineupFor(world) : null;
      const lineupMode = this.lineup;
      if (lineupMode) {
        const slot = lineupMode.slots[this.queueRank(world, lineupMode, i)] ?? lineupMode.slots[0];
        this.targetX = slot.x;
        this.targetY = slot.y;
        // Face chase, but don't abandon the queue for a distant face:
        // only intercept faces forming near my slot.
        const faceTarget = this.scanFace(world, x, y);
        if (faceTarget && Math.hypot(faceTarget.x - slot.x, faceTarget.y - slot.y) < 26) {
          this.targetX = faceTarget.x;
          this.targetY = faceTarget.y;
        }
      } else {
        this.pickTarget(world);
        // Face chase: if a real face is forming within reach, intercept it
        // (waiting just upwave of it) instead of only waiting on the static
        // contour. The static contour says where waves CAN break; the face
        // field says where one is breaking NOW.
        const faceTarget = this.scanFace(world, x, y);
        if (faceTarget) {
          this.targetX = faceTarget.x;
          this.targetY = faceTarget.y;
        }
      }
    }

    // Opportunistic takeoff: a face is under us right now AND it continues
    // along the peel. A face that dies within a few metres ends the ride
    // almost immediately (the sim's ride-exit check samples the face ~7 m
    // ahead), so on a dying section keep paddling for a better one instead
    // of popping up into a one-step ride.
    if (takeoffQuality(world, x, y) && this.faceContinues(world, x, y)) {
      // Queue discipline on the point: if a surfer ahead of me in the
      // queue is right here AND has a live face under them too, the wave
      // is theirs — hold position instead of popping up on their section.
      if (this.lineup && this.queueAheadHasFace(world, this.lineup, i)) {
        // hold: fall through to slot-keeping movement below
      } else {
        return { moveX: 0, moveY: 0.8, takeoff: true };
      }
    }

    // Energy management: below the low-stamina threshold paddling runs at
    // half speed, so an agent that never rests is slow everywhere (measured:
    // ~93% of the time below threshold without this). Rest in place to
    // regenerate when tired — unless the wash makes sitting still dangerous
    // or a face is about to arrive here.
    const stamina = world.surferStamina[i];
    if (this.resting && stamina > 55) this.resting = false;
    if (!this.resting && stamina < 16) this.resting = true;
    // In lineup mode, rest only AT the slot: resting wherever the agent
    // happens to be (e.g. washed into the inside channel) parks the
    // queue in the wrong place. Waiting at the slot regenerates stamina
    // just the same.
    if (
      this.resting &&
      this.lineup &&
      Math.hypot(this.targetX - x, this.targetY - y) > 6
    ) {
      this.resting = false;
    }
    if (this.resting) {
      const localR = sampleOcean(world, x, y);
      if (!localR.breaking && localR.foam <= 0.5) {
        const thetaR = (world.swell.directionDeg * Math.PI) / 180;
        const probe = sampleOcean(
          world,
          x - Math.sin(thetaR) * 10,
          y - Math.cos(thetaR) * 10
        );
        if (probe.face < 0.5 && probe.ratio < 0.6) {
          return NO_INPUT;
        }
      }
    }

    const dx = this.targetX - x;
    const dy = this.targetY - y;
    const dist = Math.hypot(dx, dy);
    if (state === SurferState.RETURN) {
      // Paddle straight out only while actually in the wash; once clear of
      // the foam, head for the lineup instead of touring out to deep water
      // (on a shallow reef platform that tour eats the whole cycle).
      const local = sampleOcean(world, x, y);
      if (local.depth < 5.5 && local.foam > 0.35) return { moveX: 0, moveY: -1, takeoff: false };
    }
    if (dist < 3) return NO_INPUT; // at the peak: wait for the wave
    return { moveX: dx / dist, moveY: dy / dist, takeoff: false };
  }

  /**
   * Does the wave face continue ~7 m along the peel (either direction)?
   * Probes the same offsets the sim's ride-exit check uses (ride direction
   * normalized from (±0.9, 0.45), sampled 7 m out), with the same
   * face-ahead expression, using only current observable field values.
   */
  private faceContinues(world: WorldState, x: number, y: number): boolean {
    for (const s of [-1, 1]) {
      const a = sampleOcean(world, x + s * 6.3, y + 3.1);
      if (
        a.breaking ||
        a.face >= 0.18 ||
        (a.ratio >= 0.45 && a.ratio <= BREAKING_RATIO_MAX && a.cosPhase > 0)
      ) {
        return true;
      }
    }
    return false;
  }

  /** The world's point-break lineup, shared via the per-ocean cache. */
  private lineupFor(world: WorldState): Lineup | null {
    const key = world.ocean as object;
    const hit = lineupCache.get(key);
    if (hit !== undefined) return hit;
    const lineup = this.computeLineup(world);
    lineupCache.set(key, lineup);
    return lineup;
  }

  /**
   * Build the point-break lineup from the static field: the takeoff
   * band (set-wave ratio in the pre-breaking band) restricted to the
   * point section, its first-breaking cell (minimum travel time tau) as
   * the anchor / takeoff point, and queue slots marching from the anchor
   * in the peel direction, each offset ~7 m upwave so surfers wait just
   * outside the break. Returns null when no band is found (caller falls
   * back to the generic behaviour).
   */
  private computeLineup(world: WorldState): Lineup | null {
    const { gridW: w, gridH: h } = world.config;
    const o = world.ocean;
    const band: { x: number; y: number; tau: number; ratio: number }[] = [];
    let anchor: { x: number; y: number; tau: number } | null = null;
    for (let cy = 4; cy < h - 4; cy++) {
      for (let cx = 2; cx < w - 2; cx++) {
        const xm = cx * CELL_M + CELL_M / 2;
        if (xm < 0.3 * w * CELL_M) continue; // point section only
        const idx = cy * w + cx;
        const d = o.depthEff[idx];
        if (d < 1.2 || d > 10) continue;
        const setRatio = o.amp[idx] / d;
        if (setRatio < 0.55 || setRatio > 0.95) continue;
        const cell = { x: xm, y: cy * CELL_M + CELL_M / 2, tau: o.tau[idx], ratio: setRatio };
        band.push(cell);
        // The anchor is the first-breaking cell OF THE BREAK LINE
        // (ratio near the breaking threshold), not of the whole band:
        // the band's offshore edge has lower tau but is just deep slope.
        if (setRatio >= 0.72 && (!anchor || cell.tau < anchor.tau)) anchor = cell;
      }
    }
    if (!anchor || band.length < 8) return null;
    const acx = Math.floor(anchor.x / CELL_M);
    const acy = Math.floor(anchor.y / CELL_M);
    let peel = peelSignAt(o, w, acx, acy);
    if (peel === 0) peel = -1;
    // Line height at a given x: the y of the column's band cell whose
    // ratio sits closest to the breaking threshold — the break line
    // itself. (A median over the whole band landed deep in the inside
    // channel: the band extends much further shoreward of the crest
    // than offshore of it, so the median traced the channel, not the
    // line — measured 2026-12-14: wait centroids ~30 m inside the line.)
    const lineY = (x: number): number => {
      let best = anchor!.y;
      let bestScore = Infinity;
      for (const c of band) {
        const dx = Math.abs(c.x - x);
        if (dx > 8) continue;
        const score = Math.abs(c.ratio - 0.8) * 100 + dx * 0.1;
        if (score < bestScore) {
          bestScore = score;
          best = c.y;
        }
      }
      if (bestScore === Infinity) {
        let bd = Infinity;
        for (const c of band) {
          const dd = Math.abs(c.x - x);
          if (dd < bd) {
            bd = dd;
            best = c.y;
          }
        }
      }
      return best;
    };
    const theta = (world.swell.directionDeg * Math.PI) / 180;
    const slots: { x: number; y: number }[] = [];
    for (let k = 0; k < world.numSurfers + 2; k++) {
      const sx = anchor.x + peel * k * 18;
      if (sx < 12 || sx > w * CELL_M - 12) break;
      slots.push({ x: sx - Math.sin(theta) * 7, y: lineY(sx) - Math.cos(theta) * 7 });
    }
    if (slots.length === 0) return null;
    return { anchorX: anchor.x, anchorY: anchor.y, peel, slots };
  }

  /**
   * My rank in the lineup queue: pool = AI surfers currently paddling,
   * waiting or returning (riders are out of the queue until they paddle
   * back), ordered by distance to the anchor, ties by index. Every agent
   * computes the same ranking from the same world snapshot.
   */
  private queueRank(world: WorldState, lineup: Lineup, i: number): number {
    const pool: { idx: number; dist: number }[] = [];
    for (let j = 1; j < world.numSurfers; j++) {
      const st = world.surferState[j] as SurferState;
      if (st !== SurferState.PADDLE && st !== SurferState.WAIT && st !== SurferState.RETURN) {
        continue;
      }
      pool.push({
        idx: j,
        dist: Math.hypot(world.surferX[j] - lineup.anchorX, world.surferY[j] - lineup.anchorY),
      });
    }
    pool.sort((a, b) => a.dist - b.dist || a.idx - b.idx);
    const rank = pool.findIndex((p) => p.idx === i);
    return rank < 0 ? pool.length : rank;
  }

  /**
   * Is a queue-ahead surfer close by with a live takeoff chance right
   * now? "Ahead" = closer to the anchor than me. Only then does queue
   * discipline hold my takeoff; if their spot has no face, the wave is
   * effectively unclaimed and I may go.
   */
  private queueAheadHasFace(world: WorldState, lineup: Lineup, i: number): boolean {
    const myDist = Math.hypot(world.surferX[i] - lineup.anchorX, world.surferY[i] - lineup.anchorY);
    for (let j = 1; j < world.numSurfers; j++) {
      if (j === i) continue;
      const st = world.surferState[j] as SurferState;
      if (st !== SurferState.PADDLE && st !== SurferState.WAIT) continue;
      const dj = Math.hypot(world.surferX[j] - lineup.anchorX, world.surferY[j] - lineup.anchorY);
      if (dj >= myDist - 2) continue; // not clearly ahead of me
      const near = Math.hypot(world.surferX[j] - world.surferX[i], world.surferY[j] - world.surferY[i]);
      if (near > 20) continue;
      if (takeoffQuality(world, world.surferX[j], world.surferY[j])) return true;
    }
    return false;
  }

  /**
   * Scan the field for the best takeoff cell: set-wave ratio near the
   * pre-breaking band, low foam, close to this agent's home alongshore
   * fraction and not too far away.
   */
  private pickTarget(world: WorldState): void {
    const { gridW: w, gridH: h } = world.config;
    const o = world.ocean;
    let bestScore = Infinity;
    let bestX = world.config.gridW * CELL_M * this.homeFrac;
    let bestY = world.config.gridH * CELL_M * 0.45;
    for (let cy = 4; cy < h - 4; cy += 2) {
      for (let cx = 2; cx < w - 2; cx += 2) {
        const idx = cy * w + cx;
        const d = o.depthEff[idx];
        if (d < 1.2 || d > 10) continue;
        const setRatio = o.amp[idx] / d;
        if (setRatio < 0.5 || setRatio > 0.95) continue;
        if (o.foam[idx] > 0.5) continue;
        const xm = cx * CELL_M + CELL_M / 2;
        const ym = cy * CELL_M + CELL_M / 2;
        const homeDist = Math.abs(xm / (w * CELL_M) - this.homeFrac) * 200;
        const score = Math.abs(setRatio - 0.7) * 100 + homeDist;
        if (score < bestScore) {
          bestScore = score;
          bestX = xm;
          bestY = ym;
        }
      }
    }
    this.targetX = bestX;
    this.targetY = bestY;
  }

  /**
   * Find the strongest current wave-face cell within ~32 m of (x, y) on
   * water deep enough to ride. The face band is where takeoffs happen now,
   * so head for it rather than for where waves broke a minute ago.
   */
  private scanFace(world: WorldState, x: number, y: number): { x: number; y: number } | null {
    const { gridW: w, gridH: h } = world.config;
    const o = world.ocean;
    const cxC = Math.floor(x / CELL_M);
    const cyC = Math.floor(y / CELL_M);
    const R = 8; // cells = 32 m
    // Intercept point: wait ~8 m upwave (offshore) of the face cell, so the
    // face arrives at the agent — waiting ON the face cell means waiting in
    // the foam once the crest passes.
    const theta = (world.swell.directionDeg * Math.PI) / 180;
    const backX = Math.sin(theta) * 8;
    const backY = Math.cos(theta) * 8;
    let best: { x: number; y: number } | null = null;
    let bestScore = 0.5;
    for (let cy = Math.max(2, cyC - R); cy <= Math.min(h - 3, cyC + R); cy++) {
      for (let cx = Math.max(2, cxC - R); cx <= Math.min(w - 3, cxC + R); cx++) {
        const idx = cy * w + cx;
        const f = o.face[idx];
        if (f < 0.55) continue;
        if (o.depthEff[idx] < 1.2) continue;
        const xm = cx * CELL_M + CELL_M / 2;
        const ym = cy * CELL_M + CELL_M / 2;
        // Stay near home: four agents chasing the same strongest face just
        // congest one section and yield/wash each other out.
        const homePenalty = Math.abs(xm / (w * CELL_M) - this.homeFrac) * 0.6;
        const score = f - Math.hypot(xm - x, ym - y) * 0.004 - homePenalty;
        if (score > bestScore) {
          bestScore = score;
          best = { x: xm - backX, y: ym - backY };
        }
      }
    }
    return best;
  }
}
