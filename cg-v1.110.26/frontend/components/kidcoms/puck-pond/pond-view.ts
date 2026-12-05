/**
 * Draws Puck Pond on a 2D canvas: a frozen pond in the snow, seen from
 * above, turned so the viewer's own end is at the bottom.
 *
 * The still scenery (snow, trees, ice and its cracks) is painted once per
 * size into an offscreen canvas; each frame adds the fish, goals, paddles,
 * the stone and a few short effects.
 */

import {
  FISH_R, POND, POND_TIP, PUCK_R, fishAt, postsOf, rng, sideOf,
  type FishPath, type Mode, type Paddle, type Puck, type Role,
} from './pond-core';

/**
 * Each player keeps one colour on both screens: the host is orange, the
 * guest purple (never "me" vs "them", which would swap between screens).
 */
export const PLAYER_COLOURS = ['#FF8C42', '#7B5CFA'] as const;
export const PLAYER_COLOUR_NAMES = ['orange', 'purple'] as const;
export const colourOf = (role: Role) => PLAYER_COLOURS[role];

interface Fx { kind: 'chips' | 'splash' | 'ring'; x: number; y: number; t: number; seed: number; colour?: string }

export interface FrameState {
  t: number; // seconds since the start (for the fish)
  puck: Puck;
  me: Paddle;
  mate: Paddle | null;
  /** When each fish was last fed (seconds, same clock as t), or -1. */
  fedAt: number[];
  /** Mate's paddle waves (a high five) until this time. */
  waveUntil: number;
}

export class PondView {
  private ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement | null = null;
  private w = 0;
  private h = 0;
  private k = 1;
  private cx = 0;
  private cy = 0;
  private flip: 1 | -1;
  private fx: Fx[] = [];
  private trail: [number, number][] = [];
  private spin = 0;
  private paths: FishPath[];

  constructor(private canvas: HTMLCanvasElement, private o: { role: Role; mode: Mode; seed: number; paths: FishPath[]; reducedMotion: boolean }) {
    this.ctx = canvas.getContext('2d')!;
    this.flip = sideOf(o.role);
    this.paths = o.paths;
  }

  resize(cssW: number, cssH: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = cssW; this.h = cssH;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Fit the pond plus a snowy bank; on phones the pond fills the width.
    this.k = Math.min(cssW / (2 * POND.R + 0.5), cssH / (2 * POND_TIP + 0.8));
    this.cx = cssW / 2; this.cy = cssH / 2;
    this.bg = this.paintScenery(dpr);
  }

  /** Screen (CSS px) → pond units. */
  toWorld(sx: number, sy: number): [number, number] {
    return [((sx - this.cx) / this.k) * this.flip, ((sy - this.cy) / this.k) * this.flip];
  }
  private sx(x: number) { return this.cx + x * this.k * this.flip; }
  private sy(y: number) { return this.cy + y * this.k * this.flip; }

  chips(x: number, y: number) { if (!this.o.reducedMotion) this.fx.push({ kind: 'chips', x, y, t: 0, seed: Math.random() * 1e9 }); }
  splash(end: Role, colour: string) {
    const y = sideOf(end) * (POND_TIP + 0.05);
    this.fx.push({ kind: 'splash', x: 0, y, t: 0, seed: Math.random() * 1e9, colour });
  }
  ring(x: number, y: number, colour: string) { this.fx.push({ kind: 'ring', x, y, t: 0, seed: 0, colour }); }

  // ── Still scenery ──────────────────────────────────────────────────────
  private stadium(c: CanvasRenderingContext2D, grow = 0) {
    const R = (POND.R + grow) * this.k, L = POND.L * this.k;
    c.beginPath();
    c.moveTo(this.cx - R, this.cy - L);
    c.arc(this.cx, this.cy - L, R, Math.PI, 0);
    c.lineTo(this.cx + R, this.cy + L);
    c.arc(this.cx, this.cy + L, R, 0, Math.PI);
    c.closePath();
  }

  private paintScenery(dpr: number): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    cv.width = this.canvas.width; cv.height = this.canvas.height;
    const c = cv.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = rng(this.o.seed ^ 0x5a0);
    const k = this.k;

    // Snow with soft drifts.
    c.fillStyle = '#F3F8FB';
    c.fillRect(0, 0, this.w, this.h);
    for (let i = 0; i < 26; i += 1) {
      const x = r() * this.w, y = r() * this.h, s = (0.25 + r() * 0.5) * k;
      const g = c.createRadialGradient(x - s * 0.3, y - s * 0.3, s * 0.1, x, y, s);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(1, 'rgba(214,230,240,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, s, 0, Math.PI * 2); c.fill();
    }

    // Trees, rocks and reeds on the bank (never on the ice).
    const onIce = (px: number, py: number, pad: number) => {
      const x = (px - this.cx) / k, y = (py - this.cy) / k;
      if (Math.abs(y) <= POND.L) return Math.abs(x) < POND.R + pad;
      return Math.hypot(x, y - Math.sign(y) * POND.L) < POND.R + pad;
    };
    const spots: [number, number, number][] = [];
    for (let i = 0; i < 400 && spots.length < 22; i += 1) {
      const x = r() * this.w, y = r() * this.h, s = (0.1 + r() * 0.12) * k;
      if (onIce(x, y, 0.16 + s / k) || spots.some(([a, b, q]) => Math.hypot(a - x, b - y) < q + s + 4)) continue;
      spots.push([x, y, s]);
    }
    for (const [x, y, s] of spots) {
      const kind = r();
      if (kind < 0.55) {
        // An evergreen from above: layered stars, a little snow on top.
        c.fillStyle = 'rgba(80,110,130,0.18)';
        c.beginPath(); c.ellipse(x + s * 0.25, y + s * 0.3, s, s * 0.9, 0, 0, Math.PI * 2); c.fill();
        const layers = [['#2E6B50', 1], ['#3D8A63', 0.72], ['#55A877', 0.42]] as const;
        for (const [col, f] of layers) {
          c.fillStyle = col;
          c.beginPath();
          for (let j = 0; j < 16; j += 1) {
            const a = (j / 16) * Math.PI * 2 + kind * 3, rr = s * f * (j % 2 ? 0.72 : 1);
            c[j ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr);
          }
          c.closePath(); c.fill();
        }
        c.fillStyle = 'rgba(255,255,255,0.85)';
        for (let j = 0; j < 4; j += 1) { c.beginPath(); c.arc(x + (r() - 0.5) * s, y + (r() - 0.5) * s, s * 0.12, 0, Math.PI * 2); c.fill(); }
      } else if (kind < 0.8) {
        // A rock with a snow cap.
        c.fillStyle = 'rgba(80,110,130,0.18)';
        c.beginPath(); c.ellipse(x + s * 0.15, y + s * 0.2, s * 0.62, s * 0.45, 0.3, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#8C98A4';
        c.beginPath(); c.ellipse(x, y, s * 0.6, s * 0.44, 0.3, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#FFFFFF';
        c.beginPath(); c.ellipse(x - s * 0.08, y - s * 0.12, s * 0.42, s * 0.22, 0.3, 0, Math.PI * 2); c.fill();
      } else {
        // Reeds.
        c.strokeStyle = '#A9855C'; c.lineCap = 'round'; c.lineWidth = Math.max(1.5, k * 0.012);
        for (let j = 0; j < 6; j += 1) {
          const a = -Math.PI / 2 + (r() - 0.5) * 1.2, l = s * (0.6 + r() * 0.6);
          c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
        }
        c.fillStyle = '#7A5636';
        c.beginPath(); c.ellipse(x, y - s * 0.7, s * 0.08, s * 0.2, 0, 0, Math.PI * 2); c.fill();
      }
    }

    // The snowy rim, then the ice.
    c.save();
    c.shadowColor = 'rgba(60,110,140,0.25)'; c.shadowBlur = 0.1 * k; c.shadowOffsetY = 0.02 * k;
    this.stadium(c, 0.09); c.fillStyle = '#FFFFFF'; c.fill();
    c.restore();
    this.stadium(c);
    const ice = c.createRadialGradient(this.cx - 0.3 * k, this.cy - 0.6 * k, 0.2 * k, this.cx, this.cy, POND_TIP * k);
    ice.addColorStop(0, '#E4F4FB');
    ice.addColorStop(0.55, '#BFE3F3');
    ice.addColorStop(1, '#93CBE4');
    c.fillStyle = ice; c.fill();
    c.save();
    this.stadium(c); c.clip();
    // Deep water patches under the ice.
    for (let i = 0; i < 7; i += 1) {
      const x = this.cx + (r() - 0.5) * 1.4 * k, y = this.cy + (r() - 0.5) * 2.6 * k, s = (0.3 + r() * 0.4) * k;
      const g = c.createRadialGradient(x, y, 0, x, y, s);
      g.addColorStop(0, 'rgba(90,160,200,0.22)'); g.addColorStop(1, 'rgba(90,160,200,0)');
      c.fillStyle = g; c.beginPath(); c.arc(x, y, s, 0, Math.PI * 2); c.fill();
    }
    // Cracks and skate scratches.
    c.lineCap = 'round';
    for (let i = 0; i < 9; i += 1) {
      let x = this.cx + (r() - 0.5) * 1.6 * k, y = this.cy + (r() - 0.5) * 3 * k, a = r() * Math.PI * 2;
      c.strokeStyle = `rgba(255,255,255,${0.35 + r() * 0.35})`; c.lineWidth = Math.max(0.8, k * 0.004);
      c.beginPath(); c.moveTo(x, y);
      for (let j = 0; j < 5; j += 1) { a += (r() - 0.5) * 1.1; x += Math.cos(a) * 0.09 * k; y += Math.sin(a) * 0.09 * k; c.lineTo(x, y); }
      c.stroke();
    }
    for (let i = 0; i < 14; i += 1) {
      const x = this.cx + (r() - 0.5) * 1.7 * k, y = this.cy + (r() - 0.5) * 3 * k, a = r() * Math.PI, l = (0.15 + r() * 0.35) * k;
      c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 6, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
    c.restore();
    // Inner edge of the rim.
    this.stadium(c);
    c.strokeStyle = 'rgba(110,170,200,0.55)'; c.lineWidth = Math.max(2, 0.018 * k); c.stroke();
    return cv;
  }

  // ── Each frame ─────────────────────────────────────────────────────────
  frame(dt: number, s: FrameState) {
    const c = this.ctx, k = this.k;
    c.clearRect(0, 0, this.w, this.h);
    if (this.bg) c.drawImage(this.bg, 0, 0, this.w, this.h);

    c.save();
    this.stadium(c); c.clip();
    this.drawFish(s);
    // Middle line and circle, frozen into the ice.
    c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = Math.max(2, 0.012 * k);
    c.setLineDash([0.06 * k, 0.05 * k]);
    c.beginPath(); c.moveTo(this.sx(-POND.R), this.sy(0)); c.lineTo(this.sx(POND.R), this.sy(0)); c.stroke();
    c.setLineDash([]);
    c.beginPath(); c.arc(this.cx, this.cy, 0.26 * k, 0, Math.PI * 2); c.stroke();
    // Each end tinted in its player's colour.
    for (const end of [0, 1] as Role[]) {
      const col = colourOf(end);
      const y = this.sy(sideOf(end) * POND.L);
      c.strokeStyle = col; c.globalAlpha = 0.35; c.lineWidth = Math.max(2, 0.014 * k);
      c.beginPath(); c.arc(this.cx, y, 0.5 * k, 0, Math.PI * 2); c.stroke();
      c.globalAlpha = 1;
    }
    // Scrape marks behind a fast stone.
    if (this.trail.length > 1) {
      c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineCap = 'round';
      for (let i = 1; i < this.trail.length; i += 1) {
        c.lineWidth = (i / this.trail.length) * PUCK_R * k * 0.9;
        c.globalAlpha = (i / this.trail.length) * 0.5;
        c.beginPath(); c.moveTo(this.sx(this.trail[i - 1][0]), this.sy(this.trail[i - 1][1])); c.lineTo(this.sx(this.trail[i][0]), this.sy(this.trail[i][1])); c.stroke();
      }
      c.globalAlpha = 1;
    }
    c.restore();

    for (const end of [0, 1] as Role[]) this.drawEnd(end, s.t);
    if (s.mate) this.drawPaddle(s.mate, colourOf(this.o.role === 0 ? 1 : 0), s.t < s.waveUntil ? Math.sin(s.t * 22) * 0.05 : 0);
    this.drawStone(s.puck, dt);
    this.drawPaddle(s.me, colourOf(this.o.role), 0);
    this.drawFx(dt);
  }

  private drawFish(s: FrameState) {
    if (this.o.mode !== 'keep') return;
    const c = this.ctx, k = this.k;
    this.paths.forEach((f, i) => {
      const p = fishAt(f, s.t);
      const fed = s.fedAt[i] >= 0 && s.t - s.fedAt[i] < 1.6;
      const x = this.sx(p.x), y = this.sy(p.y), a = p.dir + (this.flip < 0 ? Math.PI : 0);
      const L = FISH_R * k * 1.35;
      c.save();
      c.translate(x, y); c.rotate(a + (fed ? (s.t - s.fedAt[i]) * 8 : 0));
      c.globalAlpha = 0.85;
      const body = f.hue < 0.5 ? '#F2913D' : f.hue < 0.8 ? '#F4C152' : '#E9675A';
      const tail = Math.sin(s.t * 9 + i) * 0.35;
      c.fillStyle = body;
      c.beginPath(); c.moveTo(-L * 0.7, 0); c.lineTo(-L * 1.25, -L * 0.42 + tail * L * 0.3); c.lineTo(-L * 1.25, L * 0.42 + tail * L * 0.3); c.closePath(); c.fill();
      c.beginPath(); c.ellipse(0, 0, L * 0.8, L * 0.42, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.6)';
      c.beginPath(); c.ellipse(L * 0.1, -L * 0.12, L * 0.35, L * 0.12, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#1D2B36';
      c.beginPath(); c.arc(L * 0.5, -L * 0.12, L * 0.08, 0, Math.PI * 2); c.fill();
      c.restore();
      if (fed) {
        // Happy bubbles rising.
        const u = s.t - s.fedAt[i];
        c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2;
        for (let j = 0; j < 3; j += 1) {
          const b = (u * 0.6 + j * 0.25) % 1;
          c.globalAlpha = 1 - b;
          c.beginPath(); c.arc(x + (j - 1) * 0.05 * k, y - b * 0.35 * k, (0.02 + j * 0.01) * k, 0, Math.PI * 2); c.stroke();
        }
        c.globalAlpha = 1;
      }
    });
    // A thin frost over the fish, so they look under the ice.
    c.fillStyle = 'rgba(225,243,250,0.22)';
    c.fillRect(0, 0, this.w, this.h);
  }

  private drawEnd(end: Role, t: number) {
    const c = this.ctx, k = this.k, s = sideOf(end);
    const tipY = s * POND_TIP;
    const [[px1, py1], [px2, py2]] = postsOf(end);
    if (this.o.mode === 'match') {
      // A wooden goal frame with a net, just outside the gap in the rim.
      const depth = 0.2;
      c.save();
      c.beginPath();
      c.moveTo(this.sx(px1), this.sy(py1));
      c.bezierCurveTo(this.sx(px1), this.sy(tipY + s * depth), this.sx(px2), this.sy(tipY + s * depth), this.sx(px2), this.sy(py2));
      c.closePath();
      c.fillStyle = 'rgba(255,255,255,0.7)'; c.fill();
      c.clip();
      c.strokeStyle = 'rgba(90,110,125,0.45)'; c.lineWidth = 1;
      const step = 0.045 * k;
      for (let d = -2 * k; d < 2 * k; d += step) {
        c.beginPath(); c.moveTo(this.sx(-1) + d, this.sy(tipY - s * 0.3)); c.lineTo(this.sx(1) + d, this.sy(tipY + s * 0.4)); c.stroke();
        c.beginPath(); c.moveTo(this.sx(1) + d, this.sy(tipY - s * 0.3)); c.lineTo(this.sx(-1) + d, this.sy(tipY + s * 0.4)); c.stroke();
      }
      c.restore();
      c.strokeStyle = colourOf(end);
      c.lineWidth = Math.max(4, 0.035 * k); c.lineCap = 'round';
      c.beginPath();
      c.moveTo(this.sx(px1), this.sy(py1));
      c.bezierCurveTo(this.sx(px1), this.sy(tipY + s * depth), this.sx(px2), this.sy(tipY + s * depth), this.sx(px2), this.sy(py2));
      c.stroke();
    } else {
      // A hole in the ice with dark water and a slow ripple.
      const x = this.sx(0), y = this.sy(tipY - s * 0.03);
      const rx = POND.mouth * k * 1.05, ry = 0.13 * k;
      c.fillStyle = '#FFFFFF';
      c.beginPath(); c.ellipse(x, y, rx + 0.025 * k, ry + 0.025 * k, 0, 0, Math.PI * 2); c.fill();
      const g = c.createRadialGradient(x, y, 0, x, y, rx);
      g.addColorStop(0, '#163E5C'); g.addColorStop(1, '#2C6E92');
      c.fillStyle = g;
      c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
      const u = this.o.reducedMotion ? 0.5 : (t * 0.5) % 1;
      c.strokeStyle = `rgba(255,255,255,${0.5 * (1 - u)})`; c.lineWidth = 1.5;
      c.beginPath(); c.ellipse(x, y, rx * (0.3 + u * 0.6), ry * (0.3 + u * 0.6), 0, 0, Math.PI * 2); c.stroke();
    }
    // Posts.
    for (const [px, py] of [[px1, py1], [px2, py2]]) {
      c.fillStyle = '#6B4A33';
      c.beginPath(); c.arc(this.sx(px), this.sy(py), Math.max(4, 0.03 * k), 0, Math.PI * 2); c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath(); c.arc(this.sx(px) - 1, this.sy(py) - 1, Math.max(1.5, 0.012 * k), 0, Math.PI * 2); c.fill();
    }
  }

  private drawPaddle(p: Paddle, colour: string, wave: number) {
    const c = this.ctx, k = this.k;
    const x = this.sx(p.x + wave), y = this.sy(p.y), r = p.r * k;
    c.fillStyle = 'rgba(40,80,110,0.22)';
    c.beginPath(); c.ellipse(x + r * 0.12, y + r * 0.2, r * 1.02, r * 0.95, 0, 0, Math.PI * 2); c.fill();
    const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.18, colour); g.addColorStop(1, shade(colour, -0.28));
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = Math.max(2, r * 0.12);
    c.beginPath(); c.arc(x, y, r * 0.68, 0, Math.PI * 2); c.stroke();
    // The knob you hold.
    const kg = c.createRadialGradient(x - r * 0.12, y - r * 0.14, 0, x, y, r * 0.38);
    kg.addColorStop(0, '#FFFFFF'); kg.addColorStop(0.35, shade(colour, 0.15)); kg.addColorStop(1, shade(colour, -0.35));
    c.fillStyle = kg;
    c.beginPath(); c.arc(x, y, r * 0.36, 0, Math.PI * 2); c.fill();
  }

  private drawStone(p: Puck, dt: number) {
    const c = this.ctx, k = this.k;
    const speed = Math.hypot(p.vx, p.vy);
    if (!this.o.reducedMotion) {
      this.spin += speed * dt * 3;
      if (speed > 1.2) { this.trail.push([p.x, p.y]); if (this.trail.length > 10) this.trail.shift(); }
      else if (this.trail.length) this.trail.shift();
    }
    const x = this.sx(p.x), y = this.sy(p.y), r = PUCK_R * k;
    c.fillStyle = 'rgba(40,80,110,0.28)';
    c.beginPath(); c.ellipse(x + r * 0.15, y + r * 0.25, r * 1.05, r * 0.9, 0, 0, Math.PI * 2); c.fill();
    c.save();
    c.translate(x, y); c.rotate(this.spin);
    const g = c.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.1);
    g.addColorStop(0, '#B9C3CC'); g.addColorStop(0.55, '#7E8B98'); g.addColorStop(1, '#55616E');
    c.fillStyle = g;
    c.beginPath(); c.ellipse(0, 0, r, r * 0.86, 0, 0, Math.PI * 2); c.fill();
    // Speckles and a white band, like a real river stone.
    c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = Math.max(1.2, r * 0.1);
    c.beginPath(); c.ellipse(0, 0, r * 0.98, r * 0.3, 0.6, 0.2, Math.PI - 0.2); c.stroke();
    c.fillStyle = 'rgba(40,50,60,0.35)';
    for (const [a, b] of [[0.3, 0.2], [-0.4, 0.35], [0.1, -0.45], [-0.2, -0.1]]) { c.beginPath(); c.arc(a * r, b * r, r * 0.07, 0, Math.PI * 2); c.fill(); }
    c.restore();
  }

  private drawFx(dt: number) {
    const c = this.ctx, k = this.k;
    this.fx = this.fx.filter((f) => (f.t += dt) < (f.kind === 'splash' ? 1.4 : f.kind === 'ring' ? 0.9 : 0.45));
    for (const f of this.fx) {
      const x = this.sx(f.x), y = this.sy(f.y);
      if (f.kind === 'chips') {
        const r = rng(f.seed), u = f.t / 0.45;
        c.fillStyle = `rgba(255,255,255,${1 - u})`;
        for (let i = 0; i < 9; i += 1) {
          const a = r() * Math.PI * 2, d = (0.05 + r() * 0.12) * k * u;
          c.beginPath(); c.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, Math.max(1, 0.012 * k), 0, Math.PI * 2); c.fill();
        }
      } else if (f.kind === 'ring') {
        const u = f.t / 0.9;
        c.strokeStyle = f.colour ?? '#fff'; c.globalAlpha = 1 - u; c.lineWidth = 3;
        c.beginPath(); c.arc(x, y, (0.15 + u * 0.25) * k, 0, Math.PI * 2); c.stroke();
        c.globalAlpha = 1;
      } else {
        const u = f.t / 1.4, r = rng(f.seed);
        for (let i = 0; i < 3; i += 1) {
          const v = Math.max(0, u - i * 0.15);
          c.strokeStyle = `rgba(255,255,255,${0.9 * (1 - v)})`; c.lineWidth = 3;
          c.beginPath(); c.arc(x, y, (0.1 + v * 0.6) * k, 0, Math.PI * 2); c.stroke();
        }
        if (!this.o.reducedMotion) {
          c.fillStyle = f.colour ?? '#fff';
          for (let i = 0; i < 16; i += 1) {
            const a = r() * Math.PI * 2, d = (0.1 + r() * 0.5) * k * Math.min(1, u * 2), lift = Math.sin(Math.min(1, u * 1.6) * Math.PI) * 0.1 * k;
            c.globalAlpha = 1 - u;
            c.beginPath(); c.arc(x + Math.cos(a) * d, y + Math.sin(a) * d - lift, Math.max(2, 0.02 * k), 0, Math.PI * 2); c.fill();
          }
          c.globalAlpha = 1;
        }
      }
    }
  }

  dispose() { this.fx = []; this.bg = null; }
}

/** Lighten (amt > 0) or darken a #rrggbb colour. */
function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)));
  return `rgb(${ch[0]},${ch[1]},${ch[2]})`;
}
