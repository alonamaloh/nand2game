// Puts every gate on a surface: registers, buses and ALU in 16 columns (one per bit), control on the right.
// Then swaps gates inside each block for as long as that makes the wires shorter.
// A block may come in 16 pieces (one per bit), 4 (one per 4 bits) or 1. With maxMs it stops in time on a slow computer.
function place(net, maxMs) {
  const n = net.A.length, X = new Float64Array(n), Y = new Float64Array(n), slots = {}, blocks = [];
  const groups = new Map();
  net.block.forEach((b, g) => { if (!groups.has(b)) groups.set(b, []); groups.get(b).push(g); });
  const pitch = 4.7, wide = 16 * pitch - 0.7, gap = 0.9;
  let y = 0;
  for (const name of ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'SP', 'PC', 'Reset', 'S bus', 'T', 'ALU', 'Zero?', 'MAR in', 'MAR', 'IR']) {
    const keys = [...groups.keys()].filter(k => k.split('/')[0] === name);
    if (!keys.length) continue;
    const parts = Math.max(...keys.map(k => +(k.split('/')[1] || 0))) + 1, pieces = parts > 4 ? 16 : parts > 1 ? 4 : 1;
    const cols = { 16: 4, 4: 18, 1: 73 }[pieces], step = pieces === 1 ? (wide - 1) / 72 : 1, y0 = y;
    const rows = Math.ceil(Math.max(...keys.map(k => groups.get(k).length)) / cols);
    blocks.push({ name, x: 0, y, w: wide, h: rows });
    for (const k of keys) slots[k] = Array.from({ length: rows * cols }, (_, i) => [(pieces - 1 - +(k.split('/')[1] || 0)) * pitch * 16 / pieces + (i % cols) * step, y0 + Math.floor(i / cols)]);
    y += rows + gap;
  }
  const height = y - gap, right = ['Register picker', 'Microcode', 'Control', 'Flags', 'Next step'].filter(b => groups.has(b));
  let W = 15;   // wider if the control part is too tall
  while (right.reduce((a, b) => a + Math.ceil(groups.get(b).length / W) + 2.5, -2.5) > height) W++;
  const need = right.map(b => Math.ceil(groups.get(b).length / W)), space = (height - need.reduce((a, b) => a + b)) / (right.length - 1);
  y = 0;
  right.forEach((name, i) => {
    blocks.push({ name, x: wide + 4, y, w: W, h: need[i] });
    const y0 = y;
    slots[name] = Array.from({ length: need[i] * W }, (_, k) => [wide + 4 + k % W, y0 + Math.floor(k / W)]);
    y += need[i] + space;
  });
  const pinXY = Array.from({ length: net.pins }, (_, p) => p < 2 ? [wide + 6 + p * 5, height + 2.2] : [(17 - p) * pitch + 1.5, height + 2.2]);

  const slotOf = new Int32Array(n), owner = {};
  for (const [b, gs] of groups) {
    if (!slots[b] || gs.length > slots[b].length) throw new Error(`no room for ${b}`);
    owner[b] = slots[b].map((_, i) => (i < gs.length ? gs[i] : -1));
    gs.forEach((g, i) => { slotOf[g] = i; [X[g], Y[g]] = slots[b][i]; });
  }
  // Wires as nets: one output and everything it feeds. The clock and reset go everywhere, so skip them.
  const nets = Array.from({ length: net.pins + n }, (_, w) => (w < net.pins ? [] : [w - net.pins])), touch = Array.from({ length: n }, () => new Set());
  for (let g = 0; g < n; g++) for (const w of new Set([net.A[g], net.B[g]])) nets[w].push(g);
  nets.forEach((gs, w) => { if (w >= 2) gs.forEach(g => touch[g].add(w)); });
  const len = (w) => {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    if (w < net.pins) { x0 = x1 = pinXY[w][0]; y0 = y1 = pinXY[w][1]; }
    for (const g of nets[w]) { x0 = Math.min(x0, X[g]); x1 = Math.max(x1, X[g]); y0 = Math.min(y0, Y[g]); y1 = Math.max(y1, Y[g]); }
    return x1 - x0 + y1 - y0;
  };
  const L = nets.map((_, w) => (w < 2 ? 0 : len(w))), total = () => L.reduce((a, b) => a + b), before = total();
  let seed = 7;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // Register bits keep their tidy 4 x 3 shape, all alike
  const free = [];
  for (let g = 0; g < n; g++) if (!/^(R\d|SP|PC|T|MAR|IR)\//.test(net.block[g])) free.push(g);
  const put = (b, i, g) => { owner[b][i] = g; if (g >= 0) { slotOf[g] = i; [X[g], Y[g]] = slots[b][i]; } };
  const t0 = Date.now();
  let moves = 2500000;
  for (let k = 0; k < moves; k++) {
    if (maxMs && k === 100000) moves = Math.max(200000, Math.min(moves, Math.floor(k * maxMs / (Date.now() - t0 + 1))));
    const temp = 6 * Math.pow(0.005, k / moves), g = free[Math.floor(rnd() * free.length)], b = net.block[g];
    const i = slotOf[g], j = Math.floor(rnd() * slots[b].length), h = owner[b][j];
    if (i === j) continue;
    const ws = new Set(touch[g]);
    if (h >= 0) touch[h].forEach(w => ws.add(w));
    let d = 0;
    put(b, i, h); put(b, j, g);
    const now = [];
    for (const w of ws) { const l = len(w); now.push([w, l]); d += l - L[w]; }
    if (d <= 0 || rnd() < Math.exp(-d / temp)) now.forEach(([w, l]) => { L[w] = l; });
    else { put(b, i, g); put(b, j, h); }
  }
  const seen = new Set();
  for (let g = 0; g < n; g++) { const k = `${X[g]},${Y[g]}`; if (seen.has(k)) throw new Error('two gates in one place'); seen.add(k); }
  return { X: Array.from(X), Y: Array.from(Y), blocks, pinXY, width: wide + 4 + W, height, before: Math.round(before), after: Math.round(total()) };
}
if (typeof module !== 'undefined') module.exports = place;
