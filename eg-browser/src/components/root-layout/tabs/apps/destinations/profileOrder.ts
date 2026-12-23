export type ProfileOrder = "original" | "high" | "low" | "peak" | "cluster";

function squaredDistance(a: number[], b: number[]) {
  let sum = 0;
  for (let j = 0; j < a.length; j++) {
    const diff = a[j] - b[j];
    sum += diff * diff;
  }
  return sum;
}

// Rows arrive in descending mean order. Seed at the highest mean, then
// choose the row farthest from the nearest seed. Ties keep the first row.
function kMeans(rows: number[][], k: number) {
  const centers = [rows[0].slice()];
  const nearest = new Float64Array(rows.length).fill(Infinity);
  while (centers.length < k) {
    const last = centers[centers.length - 1];
    let farthest = 0;
    for (let i = 0; i < rows.length; i++) {
      nearest[i] = Math.min(nearest[i], squaredDistance(rows[i], last));
      if (nearest[i] > nearest[farthest]) farthest = i;
    }
    if (!nearest[farthest]) break; // Fewer distinct profiles than requested.
    centers.push(rows[farthest].slice());
  }

  const assignments = new Int32Array(rows.length).fill(-1);
  for (let pass = 0; pass < 25; pass++) {
    let changed = false;
    for (let i = 0; i < rows.length; i++) {
      let best = 0;
      let min = squaredDistance(rows[i], centers[0]);
      for (let c = 1; c < centers.length; c++) {
        const d = squaredDistance(rows[i], centers[c]);
        if (d < min) {
          best = c;
          min = d;
        }
      }
      if (assignments[i] !== best) changed = true;
      assignments[i] = best;
    }
    if (!changed) break;
    const counts = centers.map(() => 0);
    rows.forEach((row, i) => {
      const c = assignments[i];
      const center = centers[c];
      const n = ++counts[c];
      for (let j = 0; j < row.length; j++) center[j] += (row[j] - center[j]) / n;
    });
  }
  return assignments;
}

// A zero width marks a profile with missing bins.
export function clusterWidth(lengths: number[]) {
  const widths = new Map<number, number>();
  for (const n of lengths) if (n) widths.set(n, (widths.get(n) ?? 0) + 1);
  return [...widths.keys()].sort((a, b) => widths.get(b)! - widths.get(a)! || b - a)[0] ?? 0;
}

/** indices are the original row IDs in display order. groups is keyed by
 * original ID, with 0 reserved for rows outside any cluster. */
export function orderProfiles(
  values: (number | null)[][], coverage: number[][] | undefined, order: ProfileOrder, k: number,
) {
  const indices = values.map((_, i) => i);
  const groups = values.map(() => 0);
  if (order === "original") return { indices, groups };

  // Use a common scale only for extreme scores to keep squared distances
  // in range. Never standardize individual rows or fill gaps with zeros.
  let magnitude = 0;
  for (const row of values) {
    for (const v of row) if (v !== null && Number.isFinite(v)) magnitude = Math.max(magnitude, Math.abs(v));
  }
  const scale = magnitude > 1e140 || (magnitude > 0 && magnitude < 1e-140) ? magnitude : 1;
  const stats = values.map((row, i) => {
    let sum = 0, weight = 0, peak = -1, max = -Infinity, measured = 0;
    for (let j = 0; j < row.length; j++) {
      const v = row[j];
      const bases = coverage ? coverage[i]?.[j] : 1;
      if (v === null || !Number.isFinite(v) || !(bases > 0)) continue;
      if (v > max) {
        max = v;
        peak = j;
      }
      measured++;
      weight += bases;
      sum += (v / scale) * bases;
    }
    const width = measured === row.length ? measured : 0;
    return { mean: weight ? sum / weight : 0, peak, width };
  });

  const high = (a: number, b: number) => stats[b].mean - stats[a].mean;
  if (order !== "cluster") {
    indices.sort((a, b) => {
      const x = stats[a].peak, y = stats[b].peak;
      if (x < 0 || y < 0) return Number(x < 0) - Number(y < 0);
      if (order === "peak") return x - y;
      return order === "high" ? high(a, b) : high(b, a);
    });
    return { indices, groups };
  }

  if (!Number.isInteger(k) || k < 2 || k > 6) throw new Error("Choose 2 to 6 clusters.");
  // The final partial bin and one-base minimum can change row lengths.
  // Compare only complete rows of the most common width, longer on ties.
  const width = clusterWidth(stats.map(row => row.width));
  if (!width) return { indices, groups };
  const members = indices.filter(i => stats[i].width === width).sort(high);
  const ids = kMeans(members.map(i => values[i].map(v => v! / scale)), k);

  // Rank occupied clusters by mean region signal, then use the same
  // highest-first order within each cluster. Leave other rows in input order.
  const clusters = Array.from({ length: k }, () => ({ rows: [] as number[], sum: 0 }));
  members.forEach((row, i) => {
    const group = clusters[ids[i]];
    group.rows.push(row);
    group.sum += stats[row].mean;
  });
  const occupied = clusters.filter(c => c.rows.length);
  occupied.sort((a, b) => b.sum / b.rows.length - a.sum / a.rows.length);
  const sorted: number[] = [];
  occupied.forEach(({ rows }, i) => {
    for (const row of rows) {
      groups[row] = i + 1;
      sorted.push(row);
    }
  });
  return { indices: sorted.concat(indices.filter(i => !groups[i])), groups };
}
