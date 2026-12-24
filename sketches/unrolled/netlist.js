// CPU Mk II, built from 2-input NAND gates only, with the circuits from the game's levels.
const { MK2_FULL_MICROCODE, MK2_OPS, microAssemble } = require('./game.js');

module.exports = function build() {
  const pinNames = ['CLK', 'RESET', ...Array.from({ length: 16 }, (_, i) => `MEM${i}`)];
  const pins = pinNames.length, A = [], B = [], block = [], what = [];
  const CLK = 0, RESET = 1, MEM = Array.from({ length: 16 }, (_, i) => 2 + i);
  let here = '', job = '';
  const at = (b, j) => { here = b; job = j; };
  const raw = (a, b) => { A.push(a); B.push(b); block.push(here); what.push(job); return pins + A.length - 1; };
  const nand = raw;
  const memo = new Map();      // the control part shares equal gates
  const cnand = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!memo.has(k)) memo.set(k, raw(a, b)); return memo.get(k); };
  const not = (a) => cnand(a, a), and = (a, b) => not(cnand(a, b)), or = (a, b) => cnand(not(a), not(b));
  const all = (xs, f) => { xs = [...xs]; while (xs.length > 1) xs.push(f(xs.shift(), xs.shift())); return xs[0]; };
  // OR of signals that are 0 when active
  const orLow = (xs) => { const p = []; xs = [...new Set(xs)]; while (xs.length > 1) p.push(cnand(xs.shift(), xs.shift())); if (xs.length) p.push(not(xs[0])); return all(p, or); };
  const mux = (a, b, sel, nsel) => nand(nand(a, nsel), nand(b, sel));   // sel ? b : a
  const xor = (a, b) => { const n = nand(a, b); return nand(nand(a, n), nand(b, n)); };
  const latch = (d, en) => {
    const s = nand(d, en), r = nand(s, en), q = nand(s, 0), nq = nand(r, q);
    B[q - pins] = nq;                       // the loop that remembers
    return q;
  };
  const dff = (d) => { const nclk = nand(CLK, CLK); return latch(latch(d, nclk), CLK); };
  const later = () => { A.push(0); B.push(0); block.push(here); what.push(job); return pins + A.length - 1; };
  const patch = (g, a, b) => { A[g - pins] = a; B[g - pins] = b === undefined ? a : b; };
  // One bit of a loadable register: MUX + flip-flop. Returns { q, d } (d = what it will hold next).
  const regBit = (x, load, nload) => {
    const a = nand(x, load), hold = nand(0, nload), d = nand(a, hold), q = dff(d);
    A[hold - pins] = q;
    return { q, d };
  };

  // ---- Wires that go in circles are made first and connected at the end
  at('Control', 'a control wire');
  const ctl = {};
  for (const k of ['T', 'IR', 'MAR', 'Z', 'C', 'sMem', 'marS', 'useT', 'inv', 'cin', 'passT', 'isAnd']) { ctl['n' + k] = later(); ctl[k] = later(); patch(ctl[k], ctl['n' + k]); }
  at('Register picker', 'picks a register');
  const load = [], nload = [];
  for (let r = 0; r < 8; r++) { nload.push(later()); load.push(later()); patch(load[r], nload[r]); }
  const sel = [0, 1, 2].map(later), nsel = sel.map(s => not(s));
  const RB = [];    // the R bus, 16 wires, made by the ALU below
  at('ALU', 'the answer: sum or AND');
  for (let i = 0; i < 16; i++) RB.push(later());
  RB.forEach((g, i) => { block[g - pins] = `ALU/${i}`; });

  // ---- Registers
  const nReset = (at('Register picker', 'reset'), not(RESET));
  const R = [];
  const names = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'SP', 'PC'];
  for (let r = 0; r < 8; r++) {
    R.push([]);
    for (let i = 0; i < 16; i++) {
      let x = RB[i];
      if (r === 7) { at(`Reset/${i}`, 'makes PC start at 0'); const t = nand(x, nReset); x = nand(t, t); }
      at(`${names[r]}/${i}`, `remembers bit ${i} of ${names[r]}`);
      R[r].push(regBit(x, load[r], nload[r]).q);
    }
  }
  // ---- S bus: one register (or memory) goes to the ALU
  const S = [];
  for (let i = 0; i < 16; i++) {
    at(`S bus/${i}`, `picks bit ${i} of one register, or of memory`);
    let row = R.map(r => r[i]);
    for (let k = 0; k < 3; k++) row = row.reduce((o, x, j) => (j % 2 ? o.concat(mux(row[j - 1], x, sel[k], nsel[k])) : o), []);
    S.push(mux(row[0], MEM[i], ctl.sMem, ctl.nsMem));
  }
  const reg = (name, x, k) => x.map((w, i) => { at(`${name}/${i}`, `remembers bit ${i} of ${name}`); return regBit(w, ctl[k], ctl['n' + k]); });
  const T = reg('T', RB, 'T').map(b => b.q);
  // ---- ALU
  let c = ctl.cin;
  for (let i = 0; i < 16; i++) {
    at(`ALU/${i}`, `adds, subtracts or ANDs bit ${i}`);
    const a0 = nand(S[i], ctl.npassT), a = nand(a0, a0), t0 = nand(T[i], ctl.useT), t = nand(t0, t0), y = xor(t, ctl.inv);
    const n1 = nand(a, y), x = nand(nand(a, n1), nand(y, n1)), n4 = nand(x, c), sum = nand(nand(x, n4), nand(c, n4));
    const an = nand(n1, n1);
    patch(RB[i], nand(sum, ctl.nisAnd), nand(an, ctl.isAnd));
    c = nand(n1, n4);
  }
  at('Zero?', 'is the answer 0?');
  const zero = not(all(RB, or));
  const carry = and(all([c, ctl.inv], xor), ctl.nisAnd);
  at('Flags', 'remembers Z or C');
  const Z = regBit(zero, ctl.Z, ctl.nZ).q, C = regBit(carry, ctl.C, ctl.nC).q;
  // ---- MAR and IR
  const marIn = S.map((s, i) => { at(`MAR in/${i}`, 'picks what goes into MAR'); return mux(RB[i], s, ctl.marS, ctl.nmarS); });
  const MAR = reg('MAR', marIn, 'MAR').map(b => b.q);
  const irBits = reg('IR', RB, 'IR'), IR = irBits.map(b => b.q), IRnext = irBits.map(b => b.d);

  // ---- Control unit: the microcode, frozen into gates
  const prog = microAssemble(MK2_FULL_MICROCODE), W = prog.words;
  if (prog.error || W.length > 32 || prog.labels.fetch !== 0) throw new Error('microcode has a new shape');
  at('Next step', 'which microcode line comes next');
  const next = Array.from({ length: 5 }, later);   // each is a NOT
  at('Next step', 'remembers the microcode line');
  const upc = next.map(d => dff(d));
  at('Microcode', 'finds the current microcode line');
  const nup = upc.map(not), pick = (k, i) => ((i >> k) & 1 ? upc[k] : nup[k]);
  const hi = [0, 1, 2, 3].map(i => and(pick(3, i << 3), pick(4, i << 3)));
  const lo = Array.from({ length: 8 }, (_, i) => and(and(pick(0, i), pick(1, i)), pick(2, i)));
  const line = W.map((_, i) => cnand(hi[i >> 3], lo[i & 7]));     // 0 on the current line, 1 on the others
  at('Microcode', 'what this microcode line switches on');
  const when = (f) => { const l = line.filter((_, i) => f(W[i])); if (!l.length) throw new Error('an unused control wire'); return orLow(l); };
  // ctl.k = NOT ctl.nk, and ctl.nk = NOT (OR of lines)
  const drive = (k, f) => patch(ctl['n' + k], when(f));
  drive('T', w => w.t); drive('IR', w => w.ir); drive('MAR', w => w.mar);
  drive('Z', w => w.flags); drive('C', w => w.flags === 'ZC');
  drive('sMem', w => w.s === 'MEM'); drive('marS', w => w.mar === 'S');
  drive('useT', w => ['ADD', 'SUB', 'AND', 'PASS_T'].includes(w.alu)); drive('inv', w => ['SUB', 'DEC'].includes(w.alu));
  drive('cin', w => ['SUB', 'INC'].includes(w.alu)); drive('passT', w => w.alu === 'PASS_T'); drive('isAnd', w => w.alu === 'AND');
  const WRITE = when(w => w.mem);
  // One register is named per line, whether it is read, written or both
  const regOf = (w) => {
    const s = w.s === 'MEM' ? null : w.s;
    if (s && w.reg && s !== w.reg) throw new Error('two registers in one line: ' + w.text);
    if (w.cond !== 'ALWAYS' && (w.t || w.ir || w.mem || w.mar || w.flags)) throw new Error('"if" on more than a register: ' + w.text);
    return s || w.reg;
  };
  const isRs = when(w => regOf(w) === 'Rs'), isRd = when(w => regOf(w) === 'Rd'), isPC = when(w => regOf(w) === 'PC'), isSP = when(w => regOf(w) === 'SP');
  const conds = { Z: [Z, 1], NZ: [Z, 0], C: [C, 1], NC: [C, 0] };
  const wReg = when(w => w.reg);
  const okay = all(Object.keys(conds).map(k => cnand(when(w => w.cond === k), conds[k][1] ? not(conds[k][0]) : conds[k][0])), and);
  at('Register picker', 'picks a register');
  const we = and(wReg, okay);
  sel.forEach((g, b) => patch(g, and(cnand(isRs, IR[5 + b]), cnand(isRd, IR[b])), b ? not(or(isPC, isSP)) : not(isPC)));
  for (let r = 0; r < 8; r++) {
    const p = [0, 1, 2].map(b => ((r >> b) & 1 ? sel[b] : nsel[b])), hit = cnand(and(p[0], p[1]), and(p[2], we));
    // hit is 0 when register r should load. PC (r = 7) also loads during reset.
    const go = r === 7 ? cnand(hit, nReset) : not(hit);
    patch(nload[r], go);
  }

  at('Next step', 'jumps by looking at the instruction');
  const goes = [], L = prog.labels;   // { to, low }: when low is 0, go to line "to"
  W.forEach((w, i) => {
    if (w.next === 'NEXT') goes.push({ to: i + 1, low: line[i] });
    else if (w.next === 'GOTO') goes.push({ to: L[w.target], low: line[i] });
  });   // fetch and halt go to line 0: nothing to do
  const dSrc = when(w => w.next === 'DISPATCH_SRC'), dDst = when(w => w.next === 'DISPATCH_DST'), dOp = when(w => w.next === 'DISPATCH_OP');
  const two = (b, k) => and((k & 1) ? IRnext[b] : not(IRnext[b]), (k & 2) ? IRnext[b + 1] : not(IRnext[b + 1]));
  for (let k = 0; k < 4; k++) goes.push({ to: L[`src${k}`], low: cnand(dSrc, two(8, k)) });
  for (let k = 1; k < 4; k++) goes.push({ to: L[`dst${k}`], low: cnand(dDst, two(3, k)) });
  const toR = and(dDst, two(3, 0));
  for (const [name, op] of Object.entries(MK2_OPS)) {
    const is = and(two(10, op & 3), two(12, op >> 2));
    goes.push({ to: L[`${name}.r`], low: cnand(toR, is) });
    if (L[`${name}.m`] !== undefined) goes.push({ to: L[`${name}.m`], low: cnand(dOp, is) });
  }
  next.forEach((g, b) => patch(g, cnand(orLow(goes.filter(x => (x.to >> b) & 1).map(x => x.low)), nReset)));   // NOT AND, twice = AND

  // Throw away gates nobody listens to
  const io = { CLK, RESET, MEM, R, T, IR, MAR, Z, C, UPC: upc, RBUS: RB, SBUS: S, WRITE };
  const keep = new Set(), todo = [...R.flat(), ...T, ...IR, ...MAR, Z, C, ...upc, ...RB, WRITE];
  while (todo.length) { const w = todo.pop(); if (w < pins || keep.has(w)) continue; keep.add(w); todo.push(A[w - pins], B[w - pins]); }
  const ids = [...keep].sort((a, b) => a - b), map = new Map(ids.map((w, i) => [w, pins + i]));
  const m = (w) => (Array.isArray(w) ? w.map(m) : w < pins ? w : map.get(w));
  const old = ids.map(w => w - pins);
  const newIo = {};
  for (const k of Object.keys(io)) newIo[k] = m(io[k]);
  return { pins, pinNames, A: old.map(g => m(A[g])), B: old.map(g => m(B[g])), block: old.map(g => block[g]), what: old.map(g => what[g]), io: newIo,
    dropped: A.length - ids.length, words: W.map(w => w.text) };
};
