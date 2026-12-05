/**
 * Fill bucket maths for colouring pages. Pure and DOM-free so it can be
 * unit tested and gives the same answer on every device.
 *
 * A page's lines are rasterised once onto a fixed grid (PAGE_W × PAGE_H,
 * the page's own units, not the screen). Every open area between the lines
 * gets a region number; a fill is "the region under this tap". Because the
 * grid is fixed, both devices fill exactly the same shape whatever the size
 * of their screen.
 */

/** Region numbers: 0 = line (wall), 1..n = open areas. */
export type RegionMap = Int32Array;

/** Number every 4-connected area of non-wall cells. */
export function labelRegions(walls: Uint8Array, w: number, h: number): { labels: RegionMap; count: number } {
  const labels = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let count = 0;
  for (let start = 0; start < w * h; start += 1) {
    if (walls[start] || labels[start]) continue;
    count += 1;
    let top = 0;
    stack[top++] = start;
    labels[start] = count;
    while (top > 0) {
      const i = stack[--top];
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0) { const j = i - 1; if (!walls[j] && !labels[j]) { labels[j] = count; stack[top++] = j; } }
      if (x < w - 1) { const j = i + 1; if (!walls[j] && !labels[j]) { labels[j] = count; stack[top++] = j; } }
      if (y > 0) { const j = i - w; if (!walls[j] && !labels[j]) { labels[j] = count; stack[top++] = j; } }
      if (y < h - 1) { const j = i + w; if (!walls[j] && !labels[j]) { labels[j] = count; stack[top++] = j; } }
    }
  }
  return { labels, count };
}

/**
 * The region under grid cell (x, y). A tap that lands on a line picks the
 * nearest open area within `reach` cells, so small fingers still fill.
 * Returns 0 when there is nothing to fill nearby.
 */
export function regionAt(labels: RegionMap, w: number, h: number, x: number, y: number, reach = 8): number {
  const cx = Math.min(w - 1, Math.max(0, Math.round(x)));
  const cy = Math.min(h - 1, Math.max(0, Math.round(y)));
  const here = labels[cy * w + cx];
  if (here) return here;
  for (let r = 1; r <= reach; r += 1) {
    let best = 0;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; // ring only
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= w || py >= h) continue;
        const l = labels[py * w + px];
        const d = dx * dx + dy * dy;
        // Ties go to the lower region number, so every device agrees.
        if (l && (d < bestD || (d === bestD && l < best))) { best = l; bestD = d; }
      }
    }
    if (best) return best;
  }
  return 0;
}

/**
 * 1 for cells to paint: the region, grown `grow` cells into the line around
 * it so no white seam shows between the paint and the line drawn on top.
 */
export function regionMask(labels: RegionMap, w: number, h: number, label: number, grow = 2): Uint8Array {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) if (labels[i] === label) mask[i] = 1;
  for (let pass = 0; pass < grow; pass += 1) {
    const add: number[] = [];
    for (let i = 0; i < w * h; i += 1) {
      if (mask[i] || labels[i] !== 0) continue; // only grow into lines
      const x = i % w;
      if ((x > 0 && mask[i - 1]) || (x < w - 1 && mask[i + 1]) || (i >= w && mask[i - w]) || (i < w * (h - 1) && mask[i + w])) {
        add.push(i);
      }
    }
    for (const i of add) mask[i] = 1;
  }
  return mask;
}
