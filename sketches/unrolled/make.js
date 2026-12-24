// The player's machine, from start to end: build it, check it against the game's own Mk II, place its gates.
// Runs in a worker inside nand_pile.html, after sim.js, machine.js, place.js and the parts of the game it needs.
function testWideAlu(chip) {   // does the widened ALU really work with 16 bits?
  const n = chip.ins.reduce((s, p) => s + p[1], 0), at = {}, zero = n, one = n + 1;
  let k = 0;
  for (const [p, w] of chip.ins) { at[p] = k; k += w; }
  const wire = (r) => (r === -1 ? zero : r === -2 ? one : r === -3 ? zero : r < n ? r : r + 2);
  const sim = makeSim(n + 2, chip.A.map(wire), chip.B.map(wire));
  const set = (p, w, x) => { for (let i = 0; i < w; i++) sim.pin(at[p] + i, (x >> i) & 1); };
  const get = (p) => chip.outs[p].reduce((x, r, i) => x + sim.v[wire(r)] * 2 ** i, 0);
  sim.pin(one, 1); sim.wakeAll();
  const edge = [0, 1, 2, 15, 16, 255, 256, 4095, 4096, 32767, 32768, 65534, 65535];
  for (let t = 0; t < 700; t++) {
    const pick = () => (Math.random() < 0.4 ? edge[Math.floor(Math.random() * edge.length)] : Math.floor(Math.random() * 65536));
    const a = pick(), b = Math.random() < 0.2 ? a : pick(), op = t % 7;
    set('A', 16, a); set('B', 16, b); set('OP2', 1, op >> 2); set('OP1', 1, (op >> 1) & 1); set('OP0', 1, op & 1);
    sim.settle();
    const sum = [a + b, a - b, a + 1, a - 1, a, b, a & b][op], out = sum & 65535;
    if (get('OUT') !== out || get('Z') !== +(out === 0) || (op < 2 && get('C') !== +(sum !== out))) return false;
  }
  return true;
}

function checkMachine(net, design, program, names) {
  const prog = design.prog;
  const start = (words) => {
    const chip = makeMachine(net), m = { R: [], T: 0, IR: 0, MAR: 0, z: false, c: false, mem: new Uint16Array(65536), upc: null, ticks: 0, ended: 0, halted: false, memWrites: 0 };
    words.forEach((w, i) => { chip.mem[i] = m.mem[i] = w; });
    chip.reset();
    for (let r = 0; r < 8; r++) m.R[r] = chip.reg(r);
    m.T = chip.read(net.io.T); m.IR = chip.read(net.io.IR); m.MAR = chip.read(net.io.MAR); m.z = !!chip.sim.v[net.io.Z]; m.c = !!chip.sim.v[net.io.C];
    if (m.R[7] !== 0 || chip.read(net.io.UPC) !== 0) throw new Error('reset does not work');
    return { chip, m };
  };
  const step = ({ chip, m }) => {
    const info = mk2Tick(m, prog);
    if (info.error) throw new Error(info.error);
    chip.tick();
    const same = m.R.every((x, r) => x === chip.reg(r)) && m.T === chip.read(net.io.T) && m.IR === chip.read(net.io.IR) && m.MAR === chip.read(net.io.MAR)
      && +m.z === chip.sim.v[net.io.Z] && +m.c === chip.sim.v[net.io.C] && net.addr(m.upc) === chip.read(net.io.UPC);
    if (!same) throw new Error(`tick ${m.ticks}, "${info.w.text}": the gates disagree with the machine`);
    return info;
  };
  const sameMem = ({ chip, m }) => { for (let i = 0; i < 65536; i++) if (chip.mem[i] !== m.mem[i]) throw new Error(`memory ${i} differs`); };
  // 1. Random instructions
  const rnd = (n) => Math.floor(Math.random() * n), has = (l) => prog.labels[l] !== undefined, ops = Object.keys(MK2_OPS).filter(o => o !== 'HALT');
  const word = () => {
    for (;;) {
      const o = ops[rnd(ops.length)], sm = rnd(4), dm = MK2_OPS[o] < 8 ? rnd(4) : 0;
      if (has(`src${sm}`) && (dm ? has(`dst${dm}`) && has(`${o}.m`) : has(`${o}.r`))) return (MK2_OPS[o] << 10) | (sm << 8) | (rnd(8) << 5) | (dm << 3) | rnd(8);
    }
  };
  const x = start(Array.from({ length: 65536 }, word));
  for (let k = 0; k < 5000; k++) {
    if (step(x).ended) { const pc = x.m.R[7]; x.m.mem[pc] = word(); x.chip.poke(pc, x.m.mem[pc]); }
  }
  sameMem(x);
  // 2. The player's Snake, with the bot playing
  const s = start(program);
  const poke = (a, v) => { s.m.mem[a] = v; s.chip.poke(a, v); };
  poke(0x2100, 4242);
  let last = 0;
  for (let k = 0; k < 12000; k++) {
    if (pileIdle(s.m.R[7], s.m.mem, s.m.R[6], names) || s.m.ticks - last > 4000) {
      const over = s.m.R[7] >= names.up && s.m.R[7] < names.key + 4;
      poke(0x6000, over ? (s.m.mem[0x6000] ? 0 : 1) : snakeBot(s.m));
      poke(0x6001, (s.m.mem[0x6001] + 1) & 65535);
      last = s.m.ticks;
    }
    step(s);
  }
  sameMem(s);
}

// designs: the player's, then the same with the game's flip-flop, for flip-flops too delicate for a big machine
function makePile({ designs, program, names }) {
  const why = [];
  for (const [i, design] of designs.entries()) {
    try {
      if (design.chips.ALU16 && !testWideAlu(design.chips.ALU16)) delete design.chips.ALU16;
      const net = buildMachine(design, MK2_OPS);
      checkMachine(net, design, program, names);
      const p = place(net, 4000), r = (v) => Math.round(v * 100), block = net.block.map(b => b.split('/')[0]);
      const list = [...new Set(block)], what = [...new Set(net.what)], jobs = new Map(what.map((w, k) => [w, k])), count = { mine: 0, micro: 0, glue: 0, lent: 0 };
      net.own.forEach(o => { count[o]++; });
      return {
        pins: net.pins, A: net.A, B: net.B, io: net.io, words: net.words, names: list, block: block.map(b => list.indexOf(b)), what, job: net.what.map(w => jobs.get(w)),
        X: p.X.map(r), Y: p.Y.map(r), blocks: p.blocks, pinXY: p.pinXY, width: p.width, height: p.height,
        program, up: names.up, key: names.key, wait: names.wait,
        count, total: net.A.length, safeDff: i > 0, wideAlu: !!design.chips.ALU16, why
      };
    } catch (e) { why.push(String(e && e.message || e)); }
  }
  return { failed: true, why };
}
