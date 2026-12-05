/**
 * Browser-side helpers for colouring pages: the page's shapes on the fixed
 * fill grid (for the fill bucket), and a fully coloured-in picture (for
 * Jigsaw Together). Both are built once per page and cached.
 */

import { labelRegions, type RegionMap } from './colouring-fill';
import { LINE_WIDTH, PAGE_H, PAGE_W, type ColouringPage } from './colouring-pages';

export interface PageRegions {
  labels: RegionMap;
  count: number;
}
const regionsCache = new Map<string, PageRegions | null>();

function strokePage(ctx: CanvasRenderingContext2D, page: ColouringPage, color: string) {
  ctx.lineWidth = LINE_WIDTH[page.band];
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  for (const d of page.paths) ctx.stroke(new Path2D(d));
}

/** The page's lines rasterised on the fill grid, with every shape numbered. */
export function pageRegions(page: ColouringPage): PageRegions | null {
  if (regionsCache.has(page.id)) return regionsCache.get(page.id) ?? null;
  let out: PageRegions | null = null;
  try {
    const c = document.createElement('canvas');
    c.width = PAGE_W;
    c.height = PAGE_H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      strokePage(ctx, page, '#000');
      const px = ctx.getImageData(0, 0, PAGE_W, PAGE_H).data;
      const walls = new Uint8Array(PAGE_W * PAGE_H);
      for (let i = 0; i < walls.length; i += 1) walls[i] = px[i * 4 + 3] >= 64 ? 1 : 0;
      out = labelRegions(walls, PAGE_W, PAGE_H);
    }
  } catch {
    out = null; // No canvas (very old browser).
  }
  regionsCache.set(page.id, out);
  return out;
}

/** Bright, friendly colours for coloured-in pictures. */
const PICTURE_COLOURS = [
  [255, 183, 77], [129, 199, 132], [100, 181, 246], [240, 98, 146], [186, 104, 200], [255, 241, 118],
  [77, 208, 225], [255, 138, 101], [174, 213, 129], [149, 117, 205], [255, 213, 79], [79, 195, 247],
];
const SKY: [number, number, number] = [227, 242, 253];

const pictureCache = new Map<string, string | null>();

/**
 * The page coloured in, as a PNG data URL. Each shape's colour comes from
 * where the shape starts on the grid, so it is the same on every device.
 */
export function colouredPicture(page: ColouringPage): string | null {
  if (pictureCache.has(page.id)) return pictureCache.get(page.id) ?? null;
  let url: string | null = null;
  const regions = pageRegions(page);
  try {
    const c = document.createElement('canvas');
    c.width = PAGE_W;
    c.height = PAGE_H;
    const ctx = c.getContext('2d');
    if (ctx && regions) {
      const { labels, count } = regions;
      const first = new Int32Array(count + 1).fill(-1);
      const size = new Int32Array(count + 1);
      for (let i = 0; i < labels.length; i += 1) {
        const l = labels[i];
        if (!l) continue;
        if (first[l] < 0) first[l] = i;
        size[l] += 1;
      }
      // The biggest shape touching the top-left corner is the background.
      const background = labels[0];
      const img = ctx.createImageData(PAGE_W, PAGE_H);
      const colourOf = (l: number) => {
        if (l === background) return SKY;
        const h = Math.imul(first[l] + 1, 2654435761) >>> 0;
        return PICTURE_COLOURS[h % PICTURE_COLOURS.length];
      };
      for (let i = 0; i < labels.length; i += 1) {
        const l = labels[i];
        const [r, g, b] = l ? colourOf(l) : [31, 35, 40];
        img.data[i * 4] = r;
        img.data[i * 4 + 1] = g;
        img.data[i * 4 + 2] = b;
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      strokePage(ctx, page, '#1F2328');
      url = c.toDataURL('image/png');
    }
  } catch {
    url = null;
  }
  pictureCache.set(page.id, url);
  return url;
}
