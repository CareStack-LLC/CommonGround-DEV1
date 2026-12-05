/**
 * Colouring pages for Draw Together. Original line art, drawn here from
 * simple shapes as SVG path data on an 800 × 600 page (the board's 4:3).
 *
 * The lines render above the paint (an SVG layer), and the fill bucket
 * rasterises the same paths to find shapes (colouring-fill.ts). Shapes are
 * closed so a fill stays inside them.
 *
 * Pure and DOM-free. Only ids from this list are accepted from the other
 * device; an unknown id shows a blank page.
 */

export const PAGE_W = 800;
export const PAGE_H = 600;

export type PageBand = 'little' | 'middle' | 'big';
export const PAGE_BANDS: { band: PageBand; label: string }[] = [
  { band: 'little', label: 'Ages 3–5' },
  { band: 'middle', label: 'Ages 5–8' },
  { band: 'big', label: 'Ages 8–12' },
];

/** Line width (page units) for each band: thick for little hands. */
export const LINE_WIDTH: Record<PageBand, number> = { little: 9, middle: 5, big: 3 };

export interface ColouringPage {
  id: string;
  title: string;
  band: PageBand;
  paths: string[];
}

// ── Shape helpers (all return SVG path data) ─────────────────────────────

const n = (v: number) => Math.round(v * 10) / 10;
type Pt = [number, number];

export function circle(cx: number, cy: number, r: number): string {
  return ellipse(cx, cy, r, r);
}
export function ellipse(cx: number, cy: number, rx: number, ry: number, rot = 0): string {
  if (rot === 0) {
    return `M${n(cx - rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx + rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx - rx)} ${n(cy)}Z`;
  }
  const pts: Pt[] = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    pts.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return blob(pts);
}
export function rect(x: number, y: number, w: number, h: number, r = 0): string {
  if (r <= 0) return `M${n(x)} ${n(y)}H${n(x + w)}V${n(y + h)}H${n(x)}Z`;
  return `M${n(x + r)} ${n(y)}H${n(x + w - r)}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)}V${n(y + h - r)}Q${n(x + w)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)}H${n(x + r)}Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - r)}V${n(y + r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}Z`;
}
export function poly(pts: Pt[]): string {
  return `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;
}
export function line(pts: Pt[]): string {
  return `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`;
}
/** Smooth closed curve through the points (Catmull-Rom as cubic Béziers). */
export function blob(pts: Pt[]): string {
  const k = pts.length;
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < k; i += 1) {
    const p0 = pts[(i - 1 + k) % k], p1 = pts[i], p2 = pts[(i + 1) % k], p3 = pts[(i + 2) % k];
    d += `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return `${d}Z`;
}
/** Smooth open curve through the points. */
export function curve(pts: Pt[]): string {
  const k = pts.length;
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < k - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(k - 1, i + 2)];
    d += `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return d;
}
export function star(cx: number, cy: number, outer: number, inner: number, points = 5, rot = -Math.PI / 2): string {
  const pts: Pt[] = [];
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return poly(pts);
}
/** A wavy line right across the page (closes the ground or the sea). */
function horizon(y: number, amp: number, waves: number, phase = 0): string {
  const pts: Pt[] = [];
  for (let i = 0; i <= waves * 4; i += 1) {
    const x = -20 + (i / (waves * 4)) * (PAGE_W + 40);
    pts.push([x, y + Math.sin(phase + (i / 4) * Math.PI * 2) * amp]);
  }
  return curve(pts);
}
function ring(cx: number, cy: number, r: number, count: number, size: number, rot = 0, shape: 'circle' | 'petal' = 'circle'): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const a = rot + (i / count) * Math.PI * 2;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    out.push(shape === 'circle' ? circle(x, y, size) : ellipse(x, y, size, size * 0.45, a));
  }
  return out;
}

// ── Ages 3–5: thick lines, a few big shapes ──────────────────────────────

const fish: ColouringPage = {
  id: 'big-fish', title: 'Big fish', band: 'little',
  paths: [
    ellipse(360, 270, 210, 140),
    poly([[555, 270], [700, 160], [700, 380]]),
    circle(250, 230, 30),
    circle(250, 230, 9),
    blob([[350, 140], [420, 70], [470, 150]]),
    curve([[190, 320], [230, 345], [270, 330]]),
    circle(140, 120, 26), circle(95, 60, 16), circle(660, 470, 20),
    horizon(520, 18, 3),
  ],
};
const sunCloud: ColouringPage = {
  id: 'sun-and-cloud', title: 'Sun and cloud', band: 'little',
  paths: [
    circle(220, 200, 95),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      return poly([[220 + c * 120 - s * 22, 200 + s * 120 + c * 22], [220 + c * 175, 200 + s * 175], [220 + c * 120 + s * 22, 200 + s * 120 - c * 22]]);
    }),
    blob([[430, 230], [470, 160], [540, 130], [610, 150], [660, 120], [730, 170], [740, 240], [640, 270], [520, 270]]),
    horizon(470, 40, 1, Math.PI),
  ],
};
const apple: ColouringPage = {
  id: 'apple', title: 'Apple', band: 'little',
  paths: [
    blob([[400, 175], [470, 140], [560, 170], [600, 280], [560, 430], [470, 500], [400, 470], [330, 500], [240, 430], [200, 280], [240, 170], [330, 140]]),
    rect(388, 80, 24, 85, 8),
    blob([[420, 120], [490, 70], [560, 85], [510, 135]]),
    ellipse(290, 260, 30, 55, 0.3),
  ],
};
const cat: ColouringPage = {
  id: 'cat-face', title: 'Cat face', band: 'little',
  paths: [
    ellipse(400, 330, 220, 190),
    poly([[220, 230], [215, 60], [340, 160]]),
    poly([[580, 230], [585, 60], [460, 160]]),
    ellipse(320, 300, 38, 48), ellipse(480, 300, 38, 48),
    poly([[375, 380], [425, 380], [400, 410]]),
    curve([[345, 450], [370, 470], [400, 450], [430, 470], [455, 450]]),
    line([[330, 400], [170, 380]]), line([[330, 420], [175, 445]]),
    line([[470, 400], [630, 380]]), line([[470, 420], [625, 445]]),
  ],
};
const car: ColouringPage = {
  id: 'car', title: 'Car', band: 'little',
  paths: [
    poly([[100, 400], [100, 310], [230, 300], [290, 200], [520, 200], [600, 300], [700, 320], [710, 400]]),
    poly([[310, 220], [395, 220], [395, 300], [260, 300]]),
    poly([[415, 220], [505, 220], [565, 300], [415, 300]]),
    circle(230, 420, 62), circle(230, 420, 22),
    circle(580, 420, 62), circle(580, 420, 22),
    line([[0, 485], [800, 485]]),
  ],
};
const butterfly: ColouringPage = {
  id: 'butterfly', title: 'Butterfly', band: 'little',
  paths: [
    ellipse(285, 210, 140, 105, -0.5), ellipse(515, 210, 140, 105, 0.5),
    ellipse(305, 390, 105, 80, 0.5), ellipse(495, 390, 105, 80, -0.5),
    ellipse(400, 300, 32, 170),
    curve([[385, 140], [360, 80], [320, 50]]), curve([[415, 140], [440, 80], [480, 50]]),
    circle(260, 200, 38), circle(540, 200, 38), circle(300, 395, 28), circle(500, 395, 28),
  ],
};
const flower: ColouringPage = {
  id: 'flower', title: 'Flower', band: 'little',
  paths: [
    rect(388, 280, 24, 220, 10),
    ...ring(400, 200, 105, 7, 48),
    circle(400, 200, 62),
    ellipse(320, 400, 75, 32, -0.5), ellipse(480, 420, 75, 32, 0.5),
    horizon(510, 12, 2),
  ],
};
const rocket: ColouringPage = {
  id: 'rocket', title: 'Rocket', band: 'little',
  paths: [
    blob([[400, 50], [470, 160], [480, 380], [320, 380], [330, 160]]),
    circle(400, 220, 45),
    poly([[325, 300], [240, 420], [320, 400]]),
    poly([[475, 300], [560, 420], [480, 400]]),
    blob([[340, 410], [460, 410], [440, 500], [400, 560], [360, 500]]),
    star(150, 120, 50, 22), star(650, 150, 40, 18), star(640, 430, 32, 14),
  ],
};
const turtle: ColouringPage = {
  id: 'turtle', title: 'Turtle', band: 'little',
  paths: [
    `M150 380C170 180 630 180 650 380Z`,
    poly([[330, 260], [400, 230], [470, 260], [460, 330], [340, 330]]),
    ellipse(685, 330, 62, 50),
    circle(705, 315, 9),
    ellipse(230, 410, 45, 30), ellipse(560, 410, 45, 30),
    poly([[150, 360], [90, 400], [155, 390]]),
    horizon(480, 10, 2),
  ],
};
const snail: ColouringPage = {
  id: 'snail', title: 'Snail', band: 'little',
  paths: [
    circle(380, 290, 150),
    circle(380, 290, 95),
    circle(380, 290, 42),
    `M200 440C200 410 540 410 640 410C700 410 700 330 650 300C620 280 610 260 615 230L640 235C640 260 660 270 690 300C760 360 730 450 640 450H200C180 450 180 440 200 440Z`,
    line([[630, 240], [610, 150]]), line([[660, 250], [690, 160]]),
    circle(608, 140, 14), circle(694, 150, 14),
    horizon(500, 8, 2),
  ],
};

// ── Ages 5–8: scenes with more to colour ────────────────────────────────

const ocean: ColouringPage = {
  id: 'under-the-sea', title: 'Under the sea', band: 'middle',
  paths: [
    ellipse(230, 180, 95, 55), poly([[320, 180], [390, 130], [390, 230]]), circle(180, 165, 10),
    ellipse(560, 300, 75, 45), poly([[630, 300], [690, 260], [690, 340]]), circle(520, 290, 8),
    ellipse(330, 360, 55, 32), poly([[383, 360], [425, 335], [425, 385]]), circle(305, 352, 7),
    horizon(500, 14, 4),
    star(150, 535, 42, 18), `M590 560C590 500 690 500 690 560Z`, line([[605, 560], [640, 508]]), line([[640, 560], [640, 505]]), line([[675, 560], [640, 508]]),
    curve([[90, 505], [70, 430], [110, 360], [80, 290]]), curve([[120, 505], [140, 440], [110, 380], [140, 320]]),
    curve([[740, 495], [720, 420], [760, 350], [730, 270]]),
    circle(460, 120, 18), circle(490, 70, 12), circle(470, 30, 8), circle(700, 150, 16),
  ],
};
const dino: ColouringPage = {
  id: 'dinosaur', title: 'Dinosaur', band: 'middle',
  paths: [
    `M200 420C180 300 300 250 420 270C470 200 480 120 520 90C560 60 620 70 630 105C640 135 600 145 570 135C545 160 540 230 520 300C560 330 560 420 520 430L520 470H480V430H300V470H260V430C240 430 210 435 200 420Z`,
    `M200 400C140 410 80 380 40 330C100 360 150 360 205 360Z`,
    circle(600, 100, 9),
    ...[0, 1, 2, 3].map((i) => poly([[300 + i * 45, 268 - i * 3], [320 + i * 45, 232 - i * 4], [340 + i * 45, 266 - i * 6]])),
    ellipse(320, 340, 28, 18), ellipse(400, 360, 22, 15), ellipse(450, 320, 18, 12),
    horizon(485, 6, 2),
    rect(680, 300, 26, 185), blob([[693, 160], [760, 200], [770, 280], [693, 320], [620, 280], [630, 200]]),
    circle(110, 110, 60),
  ],
};
const castle: ColouringPage = {
  id: 'castle', title: 'Castle', band: 'middle',
  paths: [
    rect(240, 240, 320, 230),
    poly([[240, 240], [240, 210], [280, 210], [280, 240], [320, 240], [320, 210], [360, 210], [360, 240], [440, 240], [440, 210], [480, 210], [480, 240], [520, 240], [520, 210], [560, 210], [560, 240]]),
    rect(150, 160, 100, 310), poly([[140, 160], [200, 60], [260, 160]]),
    rect(550, 160, 100, 310), poly([[540, 160], [600, 60], [660, 160]]),
    `M350 470V390C350 340 450 340 450 390V470Z`,
    rect(180, 220, 40, 55, 18), rect(580, 220, 40, 55, 18), rect(375, 280, 50, 50, 22),
    line([[200, 60], [200, 20]]), poly([[200, 20], [245, 32], [200, 44]]),
    line([[600, 60], [600, 20]]), poly([[600, 20], [645, 32], [600, 44]]),
    horizon(480, 10, 2),
    blob([[60, 110], [90, 80], [130, 90], [140, 120], [100, 135], [65, 132]]),
  ],
};
const space: ColouringPage = {
  id: 'space', title: 'Space trip', band: 'middle',
  paths: [
    circle(560, 250, 110), ellipse(560, 250, 190, 40, -0.25), circle(520, 210, 22), circle(600, 290, 15),
    blob([[200, 330], [260, 380], [250, 470], [150, 470], [140, 380]]),
    circle(200, 405, 22), poly([[150, 440], [110, 500], [160, 480]]), poly([[250, 440], [290, 500], [240, 480]]),
    blob([[175, 480], [225, 480], [215, 540], [200, 575], [185, 540]]),
    `M110 120A60 60 0 1 0 170 60A48 48 0 1 1 110 120Z`,
    star(360, 90, 30, 13), star(720, 470, 28, 12), star(420, 520, 22, 10), star(740, 90, 20, 9),
    circle(320, 230, 8), circle(60, 300, 6), circle(680, 560, 7),
  ],
};
const garden: ColouringPage = {
  id: 'garden', title: 'Garden', band: 'middle',
  paths: [
    ...[0, 1, 2, 3, 4, 5].map((i) => poly([[40 + i * 125, 520], [40 + i * 125, 330], [80 + i * 125, 290], [120 + i * 125, 330], [120 + i * 125, 520]])),
    rect(0, 380, 800, 28), rect(0, 460, 800, 28),
    rect(203, 170, 14, 130), ...ring(210, 150, 48, 6, 30), circle(210, 150, 30),
    rect(573, 190, 14, 110), ...ring(580, 170, 40, 8, 20, Math.PI / 8), circle(580, 170, 24),
    ellipse(400, 110, 42, 30), ellipse(385, 75, 24, 16, -0.6), ellipse(418, 75, 24, 16, 0.6),
    line([[372, 102], [372, 118]]), line([[400, 98], [400, 122]]), line([[428, 102], [428, 118]]),
    circle(710, 80, 50),
  ],
};
const train: ColouringPage = {
  id: 'train', title: 'Little train', band: 'middle',
  paths: [
    rect(470, 250, 220, 180, 12), rect(560, 170, 130, 90, 8), rect(585, 190, 80, 50, 6),
    rect(480, 200, 40, 50), poly([[465, 200], [535, 200], [520, 170], [480, 170]]),
    poly([[690, 360], [750, 430], [690, 430]]),
    rect(250, 280, 200, 150, 12), rect(275, 305, 65, 55, 6), rect(360, 305, 65, 55, 6),
    rect(30, 280, 200, 150, 12), rect(55, 305, 65, 55, 6), rect(140, 305, 65, 55, 6),
    ...[90, 180, 310, 400, 530, 630].map((x) => circle(x, 450, 36)),
    line([[230, 400], [250, 400]]), line([[450, 400], [470, 400]]),
    line([[0, 505], [800, 505]]),
    blob([[480, 140], [510, 110], [550, 120], [545, 150], [500, 160]]),
    blob([[420, 80], [460, 50], [510, 60], [500, 100], [440, 105]]),
  ],
};

// ── Ages 8–12: fine detail ───────────────────────────────────────────────

const mandala: ColouringPage = {
  id: 'mandala', title: 'Mandala', band: 'big',
  paths: [
    circle(400, 300, 270), circle(400, 300, 220), circle(400, 300, 150), circle(400, 300, 90), circle(400, 300, 40),
    ...ring(400, 300, 245, 24, 18),
    ...ring(400, 300, 185, 12, 34, 0, 'petal'),
    ...ring(400, 300, 120, 12, 26, Math.PI / 12),
    ...ring(400, 300, 65, 8, 22, 0, 'petal'),
    star(400, 300, 32, 14, 8),
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return line([[400 + Math.cos(a) * 150, 300 + Math.sin(a) * 150], [400 + Math.cos(a) * 220, 300 + Math.sin(a) * 220]]);
    }),
  ],
};
const patternFish: ColouringPage = {
  id: 'pattern-fish', title: 'Pattern fish', band: 'big',
  paths: [
    ellipse(380, 300, 260, 170),
    poly([[620, 300], [760, 160], [740, 300], [760, 440]]),
    circle(220, 260, 28), circle(220, 260, 10),
    curve([[300, 140], [290, 300], [300, 460]]),
    ...[0, 1, 2, 3, 4].flatMap((col) =>
      [0, 1, 2, 3, 4, 5].map((row) => {
        const x = 340 + col * 55, y = 175 + row * 50 + (col % 2) * 25;
        return `M${x - 25} ${y}A25 25 0 0 0 ${x + 25} ${y}`;
      })),
    blob([[380, 130], [450, 60], [520, 80], [500, 145]]),
    blob([[400, 470], [470, 540], [520, 500], [480, 455]]),
    circle(90, 120, 20), circle(60, 70, 12), circle(110, 40, 8),
  ],
};
const city: ColouringPage = {
  id: 'city', title: 'City at night', band: 'big',
  paths: [
    ...[[20, 260, 110], [140, 160, 90], [240, 300, 120], [370, 110, 100], [480, 230, 90], [580, 180, 110], [700, 280, 90]].flatMap(([x, top, w]) => {
      const out = [rect(x, top, w, 540 - top)];
      for (let y = top + 25; y < 510; y += 45) {
        for (let wx = x + 14; wx + 22 < x + w; wx += 34) out.push(rect(wx, y, 22, 26));
      }
      return out;
    }),
    line([[0, 540], [800, 540]]),
    `M690 90A45 45 0 1 0 735 45A36 36 0 1 1 690 90Z`,
    star(300, 60, 16, 7), star(520, 90, 12, 5), star(80, 120, 14, 6), star(620, 40, 10, 4),
  ],
};

export const COLOURING_PAGES: readonly ColouringPage[] = [
  fish, sunCloud, apple, cat, car, butterfly, flower, rocket, turtle, snail,
  ocean, dino, castle, space, garden, train,
  mandala, patternFish, city,
];

const BY_ID = new Map(COLOURING_PAGES.map((p) => [p.id, p]));

/** The page with this id, or undefined for an unknown id (shown as blank). */
export function pageById(id: string | null | undefined): ColouringPage | undefined {
  return id ? BY_ID.get(id) : undefined;
}
