// The whole simulator: a pile of 2-input NAND gates and nothing else.
// Wire 0 .. pins-1 are the pins from outside; wire pins+g is the output of gate g.
function makeSim(pins, A, B) {
  const n = A.length, v = new Uint8Array(pins + n), queued = new Uint8Array(n), changed = new Uint8Array(n);
  const count = new Int32Array(pins + n + 1);
  for (let g = 0; g < n; g++) { count[A[g] + 1]++; if (B[g] !== A[g]) count[B[g] + 1]++; }
  for (let i = 0; i < pins + n; i++) count[i + 1] += count[i];
  const at = count.slice(), fan = new Int32Array(count[pins + n]);
  for (let g = 0; g < n; g++) { fan[at[A[g]]++] = g; if (B[g] !== A[g]) fan[at[B[g]]++] = g; }
  const queue = new Int32Array(n + 1);
  let head = 0, tail = 0;
  const sim = { v, changed, evals: 0 };
  const push = (g) => { if (!queued[g]) { queued[g] = 1; queue[tail] = g; tail = tail === n ? 0 : tail + 1; } };
  const wake = (w) => { for (let i = count[w]; i < count[w + 1]; i++) push(fan[i]); };
  sim.pin = (w, bit) => { if (v[w] !== bit) { v[w] = bit; wake(w); } };
  sim.settle = () => {
    let k = 0;
    while (head !== tail) {
      const g = queue[head];
      head = head === n ? 0 : head + 1;
      queued[g] = 0;
      const out = 1 - (v[A[g]] & v[B[g]]);   // this is the NAND
      if (out !== v[pins + g]) { v[pins + g] = out; changed[g] = 1; wake(pins + g); }
      if (++k > 5000000) throw new Error('the gates never settle');
    }
    sim.evals += k;
  };
  sim.wakeAll = () => { for (let g = 0; g < n; g++) push(g); };
  return sim;
}
// The pile plus its memory chip (a plain array). io says which wires are which.
function makeMachine(net) {
  const { io } = net, sim = makeSim(net.pins, net.A, net.B), mem = new Uint16Array(65536);
  const read = (ws) => { let x = 0; for (let i = 0; i < ws.length; i++) x |= sim.v[ws[i]] << i; return x; };
  const showMem = () => { const w = mem[read(io.MAR)]; for (let i = 0; i < 16; i++) sim.pin(io.MEM[i], (w >> i) & 1); sim.settle(); };
  const m = { sim, mem, read, ticks: 0 };
  m.tick = () => {
    const write = sim.v[io.WRITE], to = read(io.MAR), data = read(io.RBUS);
    sim.pin(io.CLK, 1); sim.settle();
    if (write) mem[to] = data;
    showMem();
    sim.pin(io.CLK, 0); sim.settle();
    m.ticks++;
  };
  m.reset = () => { sim.pin(io.RESET, 1); sim.settle(); showMem(); m.tick(); m.tick(); sim.pin(io.RESET, 0); sim.settle(); m.ticks = 0; };
  m.poke = (a, x) => { mem[a] = x; showMem(); };   // from outside: keys and the frame counter
  m.reg = (r) => read(io.R[r]);
  sim.wakeAll(); sim.settle();
  return m;
}
if (typeof module !== 'undefined') module.exports = { makeSim, makeMachine };
