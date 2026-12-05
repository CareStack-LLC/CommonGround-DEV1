/**
 * Draws River Run on a 2D canvas with a simple perspective: the river runs
 * away from the viewer towards the hills, Milo swims in it and Pico flies
 * above him, both seen from behind. Colours follow the Milo & Pico game
 * style (MP in games/milo-pico-art.tsx).
 */

import { MP } from '../games/milo-pico-art';
import { LANE_W, itemsBetween, laneX, rng, type Item, type Level, type Who } from './river-core';

const RW = LANE_W * 1.5 + 1.2; // half the river's width
const CAM_BACK = 6;
const CAM_H = 5.6;
const FAR = 130;
const SKY_Y = 2.7; // Pico's flying height
const SWOOP_Y = 0.9;

export interface CharView { who: Who; x: number; d: number; act: number; wobble: number; name?: string; pulled?: boolean }
export interface RiverFrame {
  t: number;
  me: CharView;
  mate: CharView | null;
  taken: Set<number>;
  delivered: Set<number>; // houses that got letters (window glows green)
  missed: Set<number>; // houses passed without both
}

interface Fx { kind: 'sparkle' | 'splash'; x: number; y: number; z: number; t: number; colour: string }

export class RiverView {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private f = 1;
  private hy = 0;
  private camZ = 0;
  private bendRef = 0;
  private fx: Fx[] = [];
  private hills: HTMLCanvasElement | null = null;

  constructor(private canvas: HTMLCanvasElement, private o: { seed: number; level: Level; reducedMotion: boolean }) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(cssW: number, cssH: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = cssW; this.h = cssH;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Fit the river's width to the screen near the characters.
    this.f = Math.min(cssW / (2 * RW + 1.2) * (CAM_BACK + 1.5), cssH * 1.25);
    this.hy = cssH * 0.3;
    this.hills = this.paintHills(dpr);
  }

  sparkle(x: number, y: number, z: number, colour = '#F7B731') { if (!this.o.reducedMotion) this.fx.push({ kind: 'sparkle', x, y, z, t: 0, colour }); }
  splash(x: number, z: number) { this.fx.push({ kind: 'splash', x, y: 0, z, t: 0, colour: '#FFFFFF' }); }

  // ── Projection ─────────────────────────────────────────────────────────
  private bend(z: number) { return 5 * Math.sin(z / 95) + 2.5 * Math.sin(z / 37 + 1); }
  /** Screen point and pixels per metre for a world point; null if behind the camera. */
  private P(x: number, y: number, z: number): [number, number, number] | null {
    const dz = z - this.camZ;
    if (dz < 0.8) return null;
    const s = this.f / dz;
    const bx = x + this.bend(z) - this.bendRef;
    return [this.w / 2 + bx * s, this.hy + (CAM_H - y) * s, s];
  }

  private paintHills(dpr: number): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    cv.width = Math.round(this.w * dpr); cv.height = Math.round(this.hy * 1.1 * dpr) || 1;
    const c = cv.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = c.createLinearGradient(0, 0, 0, this.hy);
    g.addColorStop(0, '#8FD3EE'); g.addColorStop(0.75, '#CFEFF5'); g.addColorStop(1, '#FCE9C9');
    c.fillStyle = g; c.fillRect(0, 0, this.w, this.hy * 1.1);
    // Sun.
    const sx = this.w * 0.78, sy = this.hy * 0.42;
    const sg = c.createRadialGradient(sx, sy, 0, sx, sy, this.hy * 0.5);
    sg.addColorStop(0, 'rgba(255,240,190,0.95)'); sg.addColorStop(0.18, 'rgba(255,224,150,0.85)'); sg.addColorStop(1, 'rgba(255,224,150,0)');
    c.fillStyle = sg; c.fillRect(0, 0, this.w, this.hy * 1.1);
    // Clouds.
    const r = rng(this.o.seed ^ 0xc10d);
    for (let i = 0; i < 5; i += 1) {
      const x = r() * this.w, y = this.hy * (0.12 + r() * 0.4), s = 16 + r() * 26;
      c.fillStyle = 'rgba(255,255,255,0.85)';
      for (const [dx, dy, k] of [[0, 0, 1], [s * 0.9, 4, 0.8], [-s * 0.9, 5, 0.75], [s * 0.4, -s * 0.45, 0.8]]) {
        c.beginPath(); c.arc(x + dx, y + dy, s * k, 0, Math.PI * 2); c.fill();
      }
    }
    // Rolling hills in three layers, with little houses of Brightwater on the far one.
    const layers: [string, number, number][] = [['#A9D6B0', 0.72, 0.09], ['#8CC79A', 0.84, 0.07], ['#74B886', 0.94, 0.05]];
    layers.forEach(([col, base, amp], li) => {
      c.fillStyle = col;
      c.beginPath(); c.moveTo(0, this.hy * 1.1);
      for (let x = 0; x <= this.w + 10; x += 10) {
        const y = this.hy * base - this.hy * amp * (Math.sin(x / (90 + li * 40) + li * 2) + 0.6 * Math.sin(x / 37 + li));
        c.lineTo(x, y);
      }
      c.lineTo(this.w, this.hy * 1.1); c.closePath(); c.fill();
      if (li === 0) {
        for (let i = 0; i < 9; i += 1) {
          const x = r() * this.w, y = this.hy * base - this.hy * amp * (Math.sin(x / 90) + 0.6 * Math.sin(x / 37)) + 2, s = 5 + r() * 4;
          c.fillStyle = ['#F4E3C3', '#F7C8B6', '#DDEBF7'][i % 3];
          c.fillRect(x - s / 2, y - s, s, s);
          c.fillStyle = ['#C95F45', '#5E7FB8', '#8A5A3B'][i % 3];
          c.beginPath(); c.moveTo(x - s * 0.7, y - s); c.lineTo(x, y - s * 1.7); c.lineTo(x + s * 0.7, y - s); c.closePath(); c.fill();
        }
      }
    });
    return cv;
  }

  // ── A frame ────────────────────────────────────────────────────────────
  frame(dt: number, s: RiverFrame) {
    const c = this.ctx;
    this.camZ = s.me.d - CAM_BACK;
    this.bendRef = this.bend(s.me.d);
    c.clearRect(0, 0, this.w, this.h);
    if (this.hills) c.drawImage(this.hills, 0, 0, this.w, this.hy * 1.1);
    this.drawGround(s.t);

    // Everything standing on the river or banks, far to near.
    type D = { z: number; draw: () => void };
    const list: D[] = [];
    const z0 = this.camZ + 1, z1 = this.camZ + FAR;
    // Trees and reeds along the banks.
    for (let gz = Math.floor(z0 / 7) * 7; gz < z1; gz += 7) {
      const r = rng((this.o.seed ^ Math.imul(gz + 1000, 2654435761)) >>> 0);
      for (const side of [-1, 1]) {
        if (r() < 0.62) {
          const x = side * (RW + 2.2 + r() * 6), z = gz + r() * 6, kind = r(), sz = 0.8 + r() * 0.6;
          list.push({ z, draw: () => this.drawTree(x, z, kind, sz) });
        }
        if (r() < 0.5) {
          const x = side * (RW + 0.35), z = gz + r() * 6;
          list.push({ z, draw: () => this.drawReeds(x, z) });
        }
      }
    }
    for (const it of itemsBetween(this.o.seed, this.o.level, Math.max(0, z0), z1)) {
      if (it.kind === 'letter' && s.taken.has(it.id)) continue;
      list.push({ z: it.z, draw: () => this.drawItem(it, s) });
    }
    for (const ch of [s.mate, s.me]) {
      if (ch) list.push({ z: ch.d + (ch === s.me ? 0.001 : 0), draw: () => this.drawChar(ch, s.t, ch === s.me) });
    }
    list.sort((a, b) => b.z - a.z);
    for (const d of list) d.draw();
    this.drawFx(dt);
  }

  private drawGround(t: number) {
    const c = this.ctx;
    // Grass first, everywhere below the horizon.
    c.fillStyle = '#8CC56E';
    c.fillRect(0, this.hy - 1, this.w, this.h - this.hy + 1);
    const step = 2;
    const zStart = Math.floor((this.camZ + FAR) / step) * step;
    for (let z = zStart; z > this.camZ + 0.8; z -= step) {
      const za = z, zb = Math.max(this.camZ + 0.85, z - step);
      const a = (x: number, zz: number) => this.P(x, 0, zz);
      const band = Math.floor(z / step) % 2 === 0;
      const fade = Math.min(1, (z - this.camZ) / FAR);
      // Grass stripes on both banks.
      for (const side of [-1, 1]) {
        const g1 = a(side * RW, za), g2 = a(side * (RW + 40), za), g3 = a(side * (RW + 40), zb), g4 = a(side * RW, zb);
        if (g1 && g2 && g3 && g4) {
          c.fillStyle = Math.floor(z / 6) % 2 ? '#93CB72' : '#86C066';
          quad(c, g1, g2, g3, g4);
        }
        // Sandy edge.
        const e1 = a(side * RW, za), e2 = a(side * (RW + 0.5), za), e3 = a(side * (RW + 0.5), zb), e4 = a(side * RW, zb);
        if (e1 && e2 && e3 && e4) { c.fillStyle = '#E9D8A6'; quad(c, e1, e2, e3, e4); }
      }
      // Water: lighter far away, with moving bands.
      const w1 = a(-RW, za), w2 = a(RW, za), w3 = a(RW, zb), w4 = a(-RW, zb);
      if (w1 && w2 && w3 && w4) {
        const deep = [63 + 70 * fade, 163 + 40 * fade, 207 + 20 * fade];
        const k = band ? 1 : 0.95;
        c.fillStyle = `rgb(${Math.round(deep[0] * k)},${Math.round(deep[1] * k)},${Math.round(deep[2] * k)})`;
        quad(c, w1, w2, w3, w4);
      }
    }
    // Lane guides and ripples.
    c.lineCap = 'round';
    for (let z = Math.floor((this.camZ + 60) / 3) * 3; z > this.camZ + 4; z -= 3) {
      if (Math.floor(z / 3) % 2) continue;
      for (const x of [-LANE_W / 2, LANE_W / 2]) {
        const p = this.P(x, 0, z), q = this.P(x, 0, z + 1.4);
        if (!p || !q) continue;
        c.strokeStyle = `rgba(255,255,255,${0.35 * Math.min(1, (z - this.camZ - 4) / 10)})`; c.lineWidth = Math.min(4, Math.max(1, p[2] * 0.05));
        c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke();
      }
    }
    for (let z = Math.floor((this.camZ + 70) / 4) * 4; z > this.camZ + 1; z -= 4) {
      const r = rng(Math.floor(z) * 7919);
      for (let i = 0; i < 2; i += 1) {
        const x = (r() - 0.5) * 2 * RW * 0.9, zz = z + r() * 4;
        const p = this.P(x, 0, zz);
        if (!p) continue;
        const wob = this.o.reducedMotion ? 0 : Math.sin(t * 2 + i + z) * 0.08;
        c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = Math.max(1, p[2] * 0.05);
        c.beginPath(); c.ellipse(p[0], p[1], p[2] * (0.45 + wob), p[2] * 0.08, 0, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
      }
    }
  }

  private drawTree(x: number, z: number, kind: number, sz: number) {
    const p = this.P(x, 0, z);
    if (!p) return;
    const c = this.ctx, [sx, sy, s] = p;
    c.fillStyle = 'rgba(40,80,40,0.25)';
    c.beginPath(); c.ellipse(sx, sy, s * 1.2 * sz, s * 0.3 * sz, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#7A5636';
    c.fillRect(sx - s * 0.15 * sz, sy - s * 1.4 * sz, s * 0.3 * sz, s * 1.4 * sz);
    if (kind < 0.5) {
      // Round tree.
      c.fillStyle = '#4E9A5B';
      c.beginPath(); c.arc(sx, sy - s * 2.3 * sz, s * 1.2 * sz, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#66B36F';
      c.beginPath(); c.arc(sx - s * 0.3 * sz, sy - s * 2.6 * sz, s * 0.75 * sz, 0, Math.PI * 2); c.fill();
      if (kind < 0.2) {
        c.fillStyle = '#F26B5B';
        for (const [a, b] of [[0.4, -2.2], [-0.5, -1.9], [0.1, -2.9]]) { c.beginPath(); c.arc(sx + a * s * sz, sy + b * s * sz, s * 0.12 * sz, 0, Math.PI * 2); c.fill(); }
      }
    } else {
      // Tall poplar.
      c.fillStyle = '#3F8C55';
      c.beginPath(); c.ellipse(sx, sy - s * 2.6 * sz, s * 0.65 * sz, s * 1.7 * sz, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#5AA769';
      c.beginPath(); c.ellipse(sx - s * 0.2 * sz, sy - s * 2.9 * sz, s * 0.35 * sz, s * 1.1 * sz, 0, 0, Math.PI * 2); c.fill();
    }
  }

  private drawReeds(x: number, z: number) {
    const p = this.P(x, 0, z);
    if (!p) return;
    const c = this.ctx, [sx, sy, s] = p;
    c.strokeStyle = '#5E9B4A'; c.lineWidth = Math.max(1, s * 0.05); c.lineCap = 'round';
    for (let i = -2; i <= 2; i += 1) { c.beginPath(); c.moveTo(sx + i * s * 0.08, sy); c.lineTo(sx + i * s * 0.18, sy - s * (0.7 + Math.abs(i) * 0.1)); c.stroke(); }
    c.fillStyle = '#7A5636';
    c.beginPath(); c.ellipse(sx + s * 0.18, sy - s * 0.75, s * 0.05, s * 0.14, 0.2, 0, Math.PI * 2); c.fill();
  }

  private drawItem(it: Item, s: RiverFrame) {
    const c = this.ctx;
    switch (it.kind) {
      case 'letter': {
        const sky = it.layer === 'sky';
        const bob = this.o.reducedMotion ? 0 : Math.sin(s.t * 3 + it.id) * 0.08;
        const p = this.P(laneX(it.lane), (sky ? SKY_Y : 0.35) + bob, it.z);
        if (!p) return;
        const [sx, sy, k] = p;
        const mine = (s.me.who === 'milo') === !sky;
        if (!sky) {
          c.fillStyle = '#5DAA57';
          c.beginPath(); c.ellipse(sx, sy + k * 0.32, k * 0.6, k * 0.18, 0, 0.25, Math.PI * 2 - 0.25); c.lineTo(sx, sy + k * 0.32); c.fill();
        } else {
          // Paper wings.
          const flap = this.o.reducedMotion ? 0.5 : (Math.sin(s.t * 10 + it.id) + 1) / 2;
          c.fillStyle = '#FFFFFF'; c.strokeStyle = '#C9D3DE'; c.lineWidth = 1;
          for (const dir of [-1, 1]) {
            c.beginPath(); c.moveTo(sx + dir * k * 0.3, sy - k * 0.1);
            c.lineTo(sx + dir * k * 0.75, sy - k * (0.25 + flap * 0.35)); c.lineTo(sx + dir * k * 0.55, sy + k * 0.05); c.closePath(); c.fill(); c.stroke();
          }
        }
        if (mine) {
          const g = c.createRadialGradient(sx, sy, 0, sx, sy, k * 0.8);
          g.addColorStop(0, 'rgba(247,183,49,0.55)'); g.addColorStop(1, 'rgba(247,183,49,0)');
          c.fillStyle = g; c.beginPath(); c.arc(sx, sy, k * 0.8, 0, Math.PI * 2); c.fill();
        }
        envelope(c, sx, sy, k * 0.7, it.look);
        return;
      }
      case 'log': {
        const p = this.P(laneX(it.lane), 0.15, it.z);
        if (!p) return;
        const [sx, sy, k] = p, w = k * 1.9, h = k * 0.45;
        c.fillStyle = 'rgba(255,255,255,0.6)';
        c.beginPath(); c.ellipse(sx, sy + h * 0.45, w * 0.6, h * 0.35, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#8A5A3B'; roundRect(c, sx - w / 2, sy - h / 2, w, h, h / 2); c.fill();
        c.fillStyle = '#A8754F'; roundRect(c, sx - w / 2, sy - h / 2, w, h * 0.4, h * 0.2); c.fill();
        for (const e of [-1, 1]) {
          c.fillStyle = '#E3C08C'; c.beginPath(); c.ellipse(sx + e * w / 2, sy, h * 0.25, h / 2, 0, 0, Math.PI * 2); c.fill();
          c.strokeStyle = '#B78B5A'; c.lineWidth = 1; c.beginPath(); c.ellipse(sx + e * w / 2, sy, h * 0.12, h * 0.25, 0, 0, Math.PI * 2); c.stroke();
        }
        return;
      }
      case 'rock': {
        const p = this.P(laneX(it.lane), 0, it.z);
        if (!p) return;
        const [sx, sy, k] = p;
        c.fillStyle = 'rgba(255,255,255,0.7)';
        c.beginPath(); c.ellipse(sx, sy, k * 1.0, k * 0.22, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#8C98A4';
        c.beginPath(); c.moveTo(sx - k * 0.8, sy); c.quadraticCurveTo(sx - k * 0.7, sy - k * 0.95, sx - k * 0.05, sy - k * 1.0);
        c.quadraticCurveTo(sx + k * 0.75, sy - k * 0.85, sx + k * 0.8, sy); c.closePath(); c.fill();
        c.fillStyle = '#A9B4BE';
        c.beginPath(); c.ellipse(sx - k * 0.2, sy - k * 0.68, k * 0.3, k * 0.16, -0.3, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#6FAE5E';
        c.beginPath(); c.ellipse(sx + k * 0.25, sy - k * 0.92, k * 0.22, k * 0.08, 0.2, 0, Math.PI * 2); c.fill();
        return;
      }
      case 'gull': {
        const glide = this.o.reducedMotion ? 0 : Math.sin(s.t * 1.7 + it.id) * 0.15;
        const p = this.P(laneX(it.lane), SKY_Y + 0.2 + glide, it.z);
        const sh = this.P(laneX(it.lane), 0, it.z);
        if (!p) return;
        const [sx, sy, k] = p;
        if (sh) { c.fillStyle = 'rgba(20,60,90,0.18)'; c.beginPath(); c.ellipse(sh[0], sh[1], k * 0.6, k * 0.12, 0, 0, Math.PI * 2); c.fill(); }
        const flap = this.o.reducedMotion ? 0.3 : Math.sin(s.t * 8 + it.id) * 0.35;
        c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(2, k * 0.14); c.lineCap = 'round'; c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(sx - k * 0.75, sy - k * (0.1 + flap)); c.quadraticCurveTo(sx - k * 0.35, sy - k * (0.35 + flap), sx, sy);
        c.quadraticCurveTo(sx + k * 0.35, sy - k * (0.35 + flap), sx + k * 0.75, sy - k * (0.1 + flap)); c.stroke();
        c.strokeStyle = '#4A5561'; c.lineWidth = Math.max(1, k * 0.04); c.stroke();
        c.fillStyle = '#FFFFFF'; c.beginPath(); c.ellipse(sx, sy, k * 0.16, k * 0.11, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#F2A33A'; c.beginPath(); c.moveTo(sx - k * 0.04, sy + k * 0.05); c.lineTo(sx, sy + k * 0.16); c.lineTo(sx + k * 0.04, sy + k * 0.05); c.fill();
        return;
      }
      case 'bridge': {
        const L = this.P(-RW - 1.5, 2.3, it.z), R = this.P(RW + 1.5, 2.3, it.z);
        const Lb = this.P(-RW - 1.5, 0, it.z), Rb = this.P(RW + 1.5, 0, it.z);
        if (!L || !R || !Lb || !Rb) return;
        const k = L[2];
        // Stone piers on the banks, a wooden deck across, and an arch.
        c.fillStyle = '#B9A88E';
        c.fillRect(Lb[0] - k * 0.6, L[1], k * 1.2, Lb[1] - L[1]);
        c.fillRect(Rb[0] - k * 0.6, R[1], k * 1.2, Rb[1] - R[1]);
        c.fillStyle = '#9A6B47';
        c.fillRect(L[0], L[1] - k * 0.55, R[0] - L[0], k * 0.55);
        c.fillStyle = '#B98458';
        c.fillRect(L[0], L[1] - k * 0.55, R[0] - L[0], k * 0.14);
        c.strokeStyle = '#7A5636'; c.lineWidth = Math.max(1.5, k * 0.08);
        c.beginPath(); c.moveTo(L[0], L[1]); c.quadraticCurveTo((L[0] + R[0]) / 2, L[1] - k * 0.1 + k * 1.3, R[0], R[1]); c.stroke();
        // Railing.
        c.strokeStyle = '#6B4A33'; c.lineWidth = Math.max(1, k * 0.05);
        c.beginPath(); c.moveTo(L[0], L[1] - k * 1.1); c.lineTo(R[0], R[1] - k * 1.1); c.stroke();
        for (let i = 0; i <= 10; i += 1) { const x = L[0] + ((R[0] - L[0]) * i) / 10; c.beginPath(); c.moveTo(x, L[1] - k * 0.55); c.lineTo(x, L[1] - k * 1.1); c.stroke(); }
        return;
      }
      case 'rapids': {
        c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineCap = 'round';
        for (let i = 0; i < 4; i += 1) {
          const z = it.z + i * 1.2;
          const a = this.P(-RW + 0.3, 0, z), b = this.P(RW - 0.3, 0, z);
          if (!a || !b) continue;
          c.lineWidth = Math.max(1.5, a[2] * 0.12);
          c.setLineDash([a[2] * 0.5, a[2] * 0.35]);
          c.lineDashOffset = this.o.reducedMotion ? 0 : -s.t * a[2] * 2;
          c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
        }
        c.setLineDash([]);
        return;
      }
      case 'house': {
        const side = it.side ?? 1;
        const hx = side * (RW + 3.4);
        const base = this.P(hx, 0, it.z);
        if (!base) return;
        const [bx, by, k] = base;
        const walls = ['#F4E3C3', '#F7C8B6', '#DDEBF7', '#FFF1B8'][Math.floor(it.look * 4)];
        const roof = ['#C95F45', '#5E7FB8', '#8A5A3B', '#4E9A5B'][Math.floor(it.look * 4)];
        const W = k * 3.4, H = k * 2.5;
        c.fillStyle = 'rgba(40,80,40,0.25)'; c.beginPath(); c.ellipse(bx, by, W * 0.65, k * 0.4, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = walls; c.fillRect(bx - W / 2, by - H, W, H);
        c.fillStyle = roof;
        c.beginPath(); c.moveTo(bx - W * 0.62, by - H); c.lineTo(bx, by - H - k * 1.8); c.lineTo(bx + W * 0.62, by - H); c.closePath(); c.fill();
        c.fillStyle = '#8A5A3B'; c.fillRect(bx - k * 0.4, by - k * 1.4, k * 0.8, k * 1.4);
        c.fillStyle = '#FFE9A8'; c.fillRect(bx + side * -k * 1.05 - k * 0.35, by - k * 1.9, k * 0.7, k * 0.6);
        // A mailbox with a flag on the river side.
        const mx = bx - side * W * 0.62;
        c.fillStyle = '#6B4A33'; c.fillRect(mx - k * 0.05, by - k * 1.0, k * 0.1, k * 1.0);
        c.fillStyle = '#E2412E'; roundRect(c, mx - k * 0.3, by - k * 1.35, k * 0.6, k * 0.38, k * 0.15); c.fill();
        // The window you deliver through: a glowing frame over its lane(s).
        const lanes = it.lanes ?? [];
        const x0 = Math.min(...lanes.map(laneX)) - LANE_W / 2 + 0.15, x1 = Math.max(...lanes.map(laneX)) + LANE_W / 2 - 0.15;
        const tl = this.P(x0, 3.6, it.z), br = this.P(x1, -0.1, it.z);
        if (!tl || !br) return;
        const done = s.delivered.has(it.id), missed = s.missed.has(it.id);
        const col = done ? '#3FB56A' : missed ? '#9AA6B2' : MP.glow;
        const pulse = this.o.reducedMotion || done || missed ? 0.4 : 0.3 + 0.25 * Math.sin(s.t * 5);
        c.fillStyle = hexA(col, pulse * 0.5); c.fillRect(tl[0], tl[1], br[0] - tl[0], br[1] - tl[1]);
        c.strokeStyle = col; c.lineWidth = Math.max(3, k * 0.22);
        roundRect(c, tl[0], tl[1], br[0] - tl[0], br[1] - tl[1], k * 0.35); c.stroke();
        // A little envelope sign on top.
        envelope(c, (tl[0] + br[0]) / 2, tl[1] - k * 0.35, k * 0.8, it.look);
        // A rope from the window to the house.
        c.strokeStyle = '#8A5A3B'; c.lineWidth = Math.max(1, k * 0.05);
        c.beginPath(); c.moveTo(side > 0 ? br[0] : tl[0], tl[1]); c.quadraticCurveTo((bx + (side > 0 ? br[0] : tl[0])) / 2, tl[1] + k * 0.6, bx - side * W * 0.5, by - H * 0.9); c.stroke();
        return;
      }
    }
  }

  private drawChar(ch: CharView, t: number, mine: boolean) {
    const c = this.ctx;
    const milo = ch.who === 'milo';
    const actK = ch.act > 0 ? Math.sin(((0.75 - ch.act) / 0.75) * Math.PI) : 0;
    const y = milo ? actK * 1.3 : SKY_Y - actK * (SKY_Y - SWOOP_Y);
    const p = this.P(ch.x, y, ch.d), sh = this.P(ch.x, 0, ch.d);
    if (!p || !sh) return;
    const [sx, sy, k] = p;
    const tilt = ch.wobble > 0 && !this.o.reducedMotion ? Math.sin(t * 25) * 0.25 : 0;
    // Shadow / wake on the water.
    if (milo && actK < 0.1) {
      c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = Math.max(1.5, k * 0.07);
      for (const dir of [-1, 1]) {
        c.beginPath(); c.moveTo(sh[0] + dir * k * 0.25, sh[1]); c.lineTo(sh[0] + dir * k * 0.95, sh[1] + k * 0.55); c.stroke();
      }
    } else {
      c.fillStyle = 'rgba(20,60,90,0.22)';
      c.beginPath(); c.ellipse(sh[0], sh[1], k * (milo ? 0.5 : 0.45), k * 0.12, 0, 0, Math.PI * 2); c.fill();
    }
    c.save();
    c.translate(sx, sy); c.rotate(tilt);
    if (milo) drawMiloBack(c, k * 1.4, t, actK > 0.1, this.o.reducedMotion);
    else drawPicoBack(c, k * 1.85, t, this.o.reducedMotion);
    c.restore();
    if (ch.pulled && !this.o.reducedMotion && Math.random() < 0.3) this.sparkle(ch.x + (Math.random() - 0.5), y + 0.5, ch.d, '#FFFFFF');
    if (!mine && ch.name) {
      const tag = ch.name.length > 14 ? `${ch.name.slice(0, 13)}…` : ch.name;
      c.font = `bold ${Math.max(11, Math.min(15, k * 0.32))}px system-ui, sans-serif`;
      const tw = c.measureText(tag).width;
      const ty = sy - k * (milo ? 1.7 : 1.9);
      c.fillStyle = 'rgba(255,255,255,0.92)'; roundRect(c, sx - tw / 2 - 6, ty - 12, tw + 12, 20, 10); c.fill();
      c.fillStyle = '#24345C'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(tag, sx, ty - 2);
    }
  }

  private drawFx(dt: number) {
    const c = this.ctx;
    this.fx = this.fx.filter((f) => (f.t += dt) < (f.kind === 'splash' ? 0.8 : 0.6));
    for (const f of this.fx) {
      const p = this.P(f.x, f.y, f.z + (f.kind === 'sparkle' ? f.t * 4 : 0));
      if (!p) continue;
      const [sx, sy, k] = p;
      if (f.kind === 'sparkle') {
        const u = f.t / 0.6;
        c.fillStyle = hexA(f.colour, 1 - u);
        for (let i = 0; i < 6; i += 1) {
          const a = (i / 6) * Math.PI * 2 + f.t * 3, d = k * (0.2 + u * 0.7);
          star(c, sx + Math.cos(a) * d, sy - k * 0.4 + Math.sin(a) * d, Math.max(2, k * 0.08));
        }
      } else {
        const u = f.t / 0.8;
        c.strokeStyle = `rgba(255,255,255,${1 - u})`; c.lineWidth = Math.max(2, k * 0.08);
        c.beginPath(); c.ellipse(sx, sy, k * (0.4 + u * 1.2), k * (0.1 + u * 0.3), 0, 0, Math.PI * 2); c.stroke();
        c.fillStyle = `rgba(255,255,255,${1 - u})`;
        for (let i = 0; i < 7; i += 1) {
          const a = Math.PI + (i / 6) * Math.PI, d = k * u * 0.9;
          c.beginPath(); c.arc(sx + Math.cos(a) * d, sy + Math.sin(a) * d * 1.2 - k * Math.sin(u * Math.PI) * 0.5, Math.max(1.5, k * 0.07), 0, Math.PI * 2); c.fill();
        }
      }
    }
  }

  dispose() { this.fx = []; this.hills = null; }
}

// ── Characters, seen from behind ─────────────────────────────────────────

/** Milo swimming away from us: head and back above the water, tail behind. Origin at the waterline. */
function drawMiloBack(c: CanvasRenderingContext2D, k: number, t: number, airborne: boolean, still: boolean) {
  const paddle = still ? 0 : Math.sin(t * 9) * 0.08;
  if (airborne) {
    // Mid-jump: the whole otter, stretched out.
    c.fillStyle = MP.otter;
    c.beginPath(); c.ellipse(0, -k * 0.35, k * 0.42, k * 0.55, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = MP.otterDark;
    c.beginPath(); c.moveTo(-k * 0.1, -k * 0.0); c.quadraticCurveTo(0, k * 0.5, k * 0.12, -k * 0.0); c.fill();
    for (const d of [-1, 1]) { c.beginPath(); c.ellipse(d * k * 0.38, -k * 0.5, k * 0.14, k * 0.09, d * 0.6, 0, Math.PI * 2); c.fill(); }
  } else {
    // Back and tail in the water.
    c.fillStyle = MP.otterDark;
    c.beginPath(); c.ellipse(0, k * 0.08, k * 0.15, k * 0.32, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = MP.otter;
    c.beginPath(); c.ellipse(0, -k * 0.08, k * 0.42, k * 0.24, 0, Math.PI, Math.PI * 2); c.fill();
    c.fillStyle = MP.otterDark;
    for (const d of [-1, 1]) { c.beginPath(); c.ellipse(d * k * (0.48 + paddle * d), -k * 0.02, k * 0.13, k * 0.07, 0, 0, Math.PI * 2); c.fill(); }
  }
  // Head from behind: round, two ears, a hint of whiskers.
  const hy = airborne ? -k * 0.95 : -k * 0.42;
  c.fillStyle = MP.otter;
  c.beginPath(); c.arc(0, hy, k * 0.3, 0, Math.PI * 2); c.fill();
  c.fillStyle = MP.otterDark;
  for (const d of [-1, 1]) { c.beginPath(); c.arc(d * k * 0.24, hy - k * 0.2, k * 0.08, 0, Math.PI * 2); c.fill(); }
  c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = Math.max(1, k * 0.02);
  for (const d of [-1, 1]) { c.beginPath(); c.moveTo(d * k * 0.26, hy + k * 0.08); c.lineTo(d * k * 0.46, hy + k * 0.05); c.stroke(); }
  // The satchel strap of the post round.
  c.strokeStyle = MP.satchel; c.lineWidth = Math.max(1.5, k * 0.06);
  c.beginPath(); c.moveTo(-k * 0.25, hy + k * 0.3); c.lineTo(k * 0.3, hy + k * (airborne ? 0.75 : 0.42)); c.stroke();
}

/** Pico flying away from us: white body, navy cap, grey wings beating. */
function drawPicoBack(c: CanvasRenderingContext2D, k: number, t: number, still: boolean) {
  const flap = still ? 0.2 : Math.sin(t * 11);
  // Wings.
  c.fillStyle = MP.ternGrey;
  for (const d of [-1, 1]) {
    c.beginPath(); c.moveTo(d * k * 0.15, -k * 0.05);
    c.quadraticCurveTo(d * k * 0.55, -k * (0.35 + flap * 0.35), d * k * 0.95, -k * (0.1 + flap * 0.45));
    c.quadraticCurveTo(d * k * 0.5, k * 0.05, d * k * 0.15, k * 0.08); c.closePath(); c.fill();
  }
  // Forked tail.
  c.fillStyle = '#FFFFFF';
  c.beginPath(); c.moveTo(-k * 0.08, k * 0.12); c.lineTo(-k * 0.16, k * 0.4); c.lineTo(0, k * 0.22); c.lineTo(k * 0.16, k * 0.4); c.lineTo(k * 0.08, k * 0.12); c.closePath(); c.fill();
  // Body and head.
  c.fillStyle = MP.ternWhite; c.strokeStyle = '#DDE3EA'; c.lineWidth = 1;
  c.beginPath(); c.ellipse(0, 0, k * 0.2, k * 0.17, 0, 0, Math.PI * 2); c.fill(); c.stroke();
  c.beginPath(); c.arc(0, -k * 0.2, k * 0.15, 0, Math.PI * 2); c.fill(); c.stroke();
  c.fillStyle = MP.cap;
  c.beginPath(); c.arc(0, -k * 0.23, k * 0.15, Math.PI, Math.PI * 2); c.fill();
  c.fillRect(-k * 0.17, -k * 0.25, k * 0.34, k * 0.05);
  // Satchel on her back.
  c.fillStyle = MP.satchel;
  roundRect(c, -k * 0.11, -k * 0.04, k * 0.22, k * 0.14, k * 0.04); c.fill();
}

// ── Small drawing helpers ────────────────────────────────────────────────

function quad(c: CanvasRenderingContext2D, a: number[], b: number[], d: number[], e: number[]) {
  c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(d[0], d[1]); c.lineTo(e[0], e[1]); c.closePath(); c.fill();
}
function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  c.beginPath();
  c.moveTo(x + rr, y); c.lineTo(x + w - rr, y); c.quadraticCurveTo(x + w, y, x + w, y + rr);
  c.lineTo(x + w, y + h - rr); c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  c.lineTo(x + rr, y + h); c.quadraticCurveTo(x, y + h, x, y + h - rr);
  c.lineTo(x, y + rr); c.quadraticCurveTo(x, y, x + rr, y); c.closePath();
}
function envelope(c: CanvasRenderingContext2D, x: number, y: number, w: number, look: number) {
  const h = w * 0.66;
  c.fillStyle = '#FFFDF6'; c.strokeStyle = '#C9B99A'; c.lineWidth = Math.max(1, w * 0.04);
  roundRect(c, x - w / 2, y - h / 2, w, h, w * 0.06); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(x - w / 2, y - h / 2); c.lineTo(x, y + h * 0.08); c.lineTo(x + w / 2, y - h / 2); c.stroke();
  c.fillStyle = ['#E2412E', '#F7B731', '#5E7FB8', '#4E9A5B'][Math.floor(look * 4) % 4];
  c.beginPath(); c.arc(x, y + h * 0.06, Math.max(1.5, w * 0.1), 0, Math.PI * 2); c.fill();
}
function star(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath();
  for (let i = 0; i < 8; i += 1) { const a = (i / 8) * Math.PI * 2, rr = i % 2 ? r * 0.4 : r; c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.closePath(); c.fill();
}
function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}
