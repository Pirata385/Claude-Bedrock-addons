// Turns a 16x16x16 grid of looks into display data: one entity per 4x4x4 cluster, up to 7 looks each.
import { cellPos } from "./voxel.js";

const at = (x, y, z) => x + 16 * z + 256 * y;
/** grid: Int16Array(4096) of look indexes, -1 for nothing. Returns Map(cluster -> { p: 13 ints, looks: number[] }). */
export function buildClusters(grid) {
  const solid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < 16 && y < 16 && z < 16 && grid[at(x, y, z)] >= 0;
  const hidden = (x, y, z) => solid(x - 1, y, z) && solid(x + 1, y, z) && (y === 0 || solid(x, y - 1, z)) && solid(x, y + 1, z) && solid(x, y, z - 1) && solid(x, y, z + 1);
  const out = new Map();
  for (let c = 0; c < 64; c++) {
    const o = cellPos(c), cells = [], tally = new Map();
    for (let i = 0; i < 64; i++) {
      const v = cellPos(i), x = o.x * 4 + v.x, y = o.y * 4 + v.y, z = o.z * 4 + v.z, look = grid[at(x, y, z)];
      if (look < 0 || hidden(x, y, z)) continue;
      cells.push([i, look]); tally.set(look, (tally.get(look) ?? 0) + 1);
    }
    if (!cells.length) continue;
    const looks = [...tally].sort((a, b) => b[1] - a[1]).slice(0, 7).map((e) => e[0]), p = new Array(13).fill(0);
    for (const [i, look] of cells) p[Math.floor(i / 5)] += (Math.max(0, looks.indexOf(look)) + 1) * 8 ** (i % 5);
    out.set(c, { p, looks });
  }
  return out;
}
export const clusterCorner = (c) => { const o = cellPos(c); return { x: o.x * 4, y: o.y * 4, z: o.z * 4 }; };
