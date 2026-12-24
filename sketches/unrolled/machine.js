// CPU Mk II made from the player's own chips (each one already taken apart into NANDs by the game)
// and the player's microcode. Only the wiring between them is ours. Runs in nand_pile.html.
//
// A chip: { ins: [[pin, bits]], outs: { pin: [ref] }, A: [ref], B: [ref], tag: [i], tags: [{ chip, own }] }
// ref: -1 = always 0, -2 = always 1, -3 = the clock, 0.. = the input bits in order, then the gates.
function buildMachine(design, OPS) {
  const { chips, prog, ownMicro } = design;
  const pinNames = ['CLK', 'RESET', ...Array.from({ length: 16 }, (_, i) => `MEM${i}`)], pins = 18;
  const CLK = 0, RESET = 1, MEM = Array.from({ length: 16 }, (_, i) => 2 + i), bits16 = Array.from({ length: 16 }, (_, i) => i);
  const A = [], B = [], block = [], what = [], own = [];
  let here = '', job = '', owner = 'glue';
  const at = (b, j, o) => { here = b; job = j; owner = o || 'glue'; };
  const raw = (a, b) => { A.push(a); B.push(b); block.push(here); what.push(job); own.push(owner); return pins + A.length - 1; };
  // A wire that is connected later
  const FAR = 1e7, far = [], later = () => { far.push(-1); return FAR + far.length - 1; }, bind = (w, to) => { far[w - FAR] = to; };
  const memo = new Map();
  const nand = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!memo.has(k)) memo.set(k, raw(a, b)); return memo.get(k); };
  const not = (a) => nand(a, a), and = (a, b) => not(nand(a, b)), or = (a, b) => nand(not(a), not(b));
  const all = (xs, f) => { xs = [...xs]; while (xs.length > 1) xs.push(f(xs.shift(), xs.shift())); return xs[0]; };
  at('Control', 'makes a steady 1 and 0');
  const nReset = not(RESET), one = nand(RESET, nReset), zero = not(one);
  // OR of signals that are 0 when active
  const orLow = (xs) => { const p = []; xs = [...new Set(xs)]; if (!xs.length) return zero; while (xs.length > 1) p.push(nand(xs.shift(), xs.shift())); if (xs.length) p.push(not(xs[0])); return all(p, or); };

  // Puts one copy of a chip in the machine
  const use = (name, ins, where, doing) => {
    const c = chips[name], pin = [];
    for (const [p, n] of c.ins) for (let i = 0; i < n; i++) { if (ins[p][i] === undefined) throw new Error(`${name}: no wire for ${p}`); pin.push(ins[p][i]); }
    const base = pins + A.length, wire = (r) => (r === -1 ? zero : r === -2 ? one : r === -3 ? CLK : r < pin.length ? pin[r] : base + r - pin.length);
    for (let g = 0; g < c.A.length; g++) {
      const t = c.tags[c.tag[g]];
      at(where, `${doing}, part of ${t.own === 'mine' ? 'your' : "the game's"} ${t.chip}`, t.own);
      raw(wire(c.A[g]), wire(c.B[g]));
    }
    const out = {};
    for (const p of Object.keys(c.outs)) out[p] = c.outs[p].map(wire);
    return out;
  };
  const mux = (a, b, sel, where, doing) => use('MUX', { A: [a], B: [b], SEL: [sel] }, where, doing).OUT[0];   // sel ? b : a
  const nibbles = [0, 1, 2, 3], four = (x, k) => x.slice(4 * k, 4 * k + 4);
  const reg = (name, d, load) => nibbles.reduce((q, k) => q.concat(use('REG4', { D: four(d, k), LOAD: [load] }, `${name}/${k}`, `remembers bits ${4 * k} to ${4 * k + 3} of ${name}`).OUT), []);

  // ---- Wires that go in circles
  const far16 = () => bits16.map(later), RB = far16();
  const load = Array.from({ length: 8 }, later), ctl = {};
  for (const k of ['T', 'IR', 'MAR', 'Z', 'C', 'sMem', 'marS', 'op2', 'op1', 'op0']) ctl[k] = later();
  const rs = [later(), later(), later()];

  // ---- Registers, and the S bus that reads one of them
  const names = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'SP', 'PC'], R = names.map((name, r) => {
    const d = r < 7 ? RB : RB.map((w, i) => { at(`Reset/${i >> 2}`, 'makes PC start at 0'); return and(w, nReset); });
    return reg(name, d, load[r]);
  });
  const S = bits16.map(i => {
    const w = `S bus/${i}`, say = `picks bit ${i} of one register, or of memory`;
    const half = (r) => use('PICK', { D0: [R[r][i]], D1: [R[r + 1][i]], D2: [R[r + 2][i]], D3: [R[r + 3][i]], S1: [rs[1]], S0: [rs[0]] }, w, say).OUT[0];
    return mux(mux(half(0), half(4), rs[2], w, say), MEM[i], ctl.sMem, w, say);
  });
  const T = reg('T', RB, ctl.T);

  // ---- ALU: the player's, made 16 bits wide. If that can't be done, copies of it in a row:
  // the first in each place does the job, the second adds (or takes away) the carry.
  let answer, zeroNow, carry;
  const op = { OP2: [ctl.op2], OP1: [ctl.op1], OP0: [ctl.op0] };
  if (chips.ALU16) {
    const r = use('ALU16', { A: S, B: T, ...op }, 'ALU/0', 'does the math');
    answer = r.OUT; zeroNow = r.Z[0]; carry = r.C[0];
  } else {
    const first = use('ALU4', { A: four(S, 0), B: four(T, 0), ...op }, 'ALU/0', 'does the math');
    at('ALU/1', 'tells the copies of the ALU what to do');
    const no2 = not(ctl.op2), step = and(no2, ctl.op1);   // + 1 and - 1: only the lowest copy does them, the others pass A on
    const hi = { OP2: [or(ctl.op2, step)], OP1: [and(ctl.op1, ctl.op2)], OP0: [and(ctl.op0, not(step))] };
    answer = first.OUT; carry = first.C[0];
    const zs = [first.Z[0]];
    for (let k = 1; k < 4; k++) {
      const u = use('ALU4', { A: four(S, k), B: four(T, k), ...hi }, `ALU/${k}`, 'does the math');
      at(`ALU/${k}`, 'passes the carry on');
      const more = { OP2: [not(carry)], OP1: [carry], OP0: [and(carry, ctl.op0)] };
      const v = use('ALU4', { A: u.OUT, B: four(T, k), ...more }, `ALU/${k}`, 'adds the carry');
      at(`ALU/${k}`, 'passes the carry on');
      carry = or(u.C[0], v.C[0]);
      answer = answer.concat(v.OUT); zs.push(v.Z[0]);
    }
    zeroNow = all(zs, (a, b) => use('AND', { A: [a], B: [b] }, 'ALU/3', 'is the answer 0?').OUT[0]);
  }
  RB.forEach((w, i) => bind(w, answer[i]));
  const W = prog.words, stepped = W.some(w => w.flags === 'ZC' && ['INC', 'DEC'].includes(w.alu));
  if (stepped) { at('Flags', 'only + and - set C'); carry = and(carry, nand(ctl.op1, not(ctl.op2))); }
  const flag = (x, k) => {
    const q = later();
    bind(q, use('DFF', { D: [mux(q, x, ctl[k], 'Flags', `remembers ${k}`)], CLK: [CLK] }, 'Flags', `remembers ${k}`).Q[0]);
    return q;
  };
  const Z = flag(zeroNow, 'Z'), C = flag(carry, 'C');

  // ---- MAR and IR. IRnext: what IR holds after this tick, because a line may load IR and dispatch on it.
  const MAR = reg('MAR', bits16.map(i => mux(RB[i], S[i], ctl.marS, `MAR in/${i}`, 'picks what goes into MAR')), ctl.MAR);
  const IR = reg('IR', RB, ctl.IR), IRnext = {};
  for (const b of [3, 4, 8, 9, 10, 11, 12, 13]) IRnext[b] = mux(IR[b], RB[b], ctl.IR, 'Next step', 'looks at the new instruction');

  // ---- Control unit. "fetch" has to be line 0, where the machine starts, so the line numbers are flipped around it.
  const L = prog.labels, addr = (i) => i ^ L.fetch;
  const size = Math.max(4, Math.ceil(Math.log2(Math.max(...W.map((_, i) => addr(i))) + 1)));
  const next = Array.from({ length: size }, later), upc = next.map(d => use('DFF', { D: [d], CLK: [CLK] }, 'Next step', 'remembers the microcode line').Q[0]);
  const micro = ownMicro ? 'micro' : 'lent', whose = ownMicro ? 'your' : "the game's";
  at('Microcode', `finds the current line of ${whose} microcode`, micro);
  const pick = (k, a) => ((a >> k) & 1 ? upc[k] : not(upc[k]));
  const line = W.map((_, i) => {   // 0 on the current line, 1 on the others
    const a = addr(i), some = (from, to) => all(Array.from({ length: to - from }, (_, k) => pick(from + k, a)), and);
    return nand(some(3, size), some(0, 3));
  });
  const when = (f) => { at('Microcode', `what this line of ${whose} microcode switches on`, micro); return orLow(line.filter((_, i) => f(W[i]))); };
  const conds = { Z: [Z, 1], NZ: [Z, 0], C: [C, 1], NC: [C, 0] }, used = Object.keys(conds).filter(k => W.some(w => w.cond === k));
  const isCond = used.map(k => when(w => w.cond === k));
  at('Register picker', 'checks "if"');
  const okay = used.length ? all(used.map((k, i) => nand(isCond[i], conds[k][1] ? not(conds[k][0]) : conds[k][0])), and) : one;
  const store = (f) => {   // a line with "if" stores nothing when the answer is no
    const w = when(f);
    at('Register picker', 'checks "if"');
    return W.some(x => f(x) && x.cond !== 'ALWAYS') ? and(w, okay) : w;
  };
  const drive = (k, w) => bind(ctl[k], w), code = (b) => (w) => (({ ADD: 0, SUB: 1, INC: 2, DEC: 3, PASS_S: 4, PASS_T: 5, AND: 6 })[w.alu] >> b) & 1;
  drive('T', store(w => w.t)); drive('IR', store(w => w.ir)); drive('MAR', store(w => w.mar));
  drive('Z', store(w => w.flags)); drive('C', store(w => w.flags === 'ZC'));
  drive('sMem', when(w => w.s === 'MEM')); drive('marS', when(w => w.mar === 'S'));
  drive('op2', when(code(2))); drive('op1', when(code(1))); drive('op0', when(code(0)));
  const WRITE = store(w => w.mem);

  // Which register is read, and which is written. If no line needs two different ones, one picker does both.
  const reads = (w) => (w.s === 'MEM' ? null : w.s), clash = W.some(w => reads(w) && w.reg && reads(w) !== w.reg);
  const picker = (f) => {
    const is = ['Rs', 'Rd', 'PC', 'SP'].map(n => when(w => f(w) === n));
    at('Register picker', 'picks a register');
    return [0, 1, 2].map(b => orLow([nand(is[0], IR[5 + b]), nand(is[1], IR[b]), not(is[2]), ...(b ? [not(is[3])] : [])]));
  };
  const readSel = picker(clash ? reads : (w) => reads(w) || w.reg), writeSel = clash ? picker(w => w.reg) : readSel;
  rs.forEach((w, b) => bind(w, readSel[b]));
  const we = store(w => w.reg);
  at('Register picker', 'picks a register');
  for (let r = 0; r < 8; r++) {
    const p = [0, 1, 2].map(b => ((r >> b) & 1 ? writeSel[b] : not(writeSel[b]))), hit = nand(and(p[0], p[1]), and(p[2], we));
    bind(load[r], r === 7 ? nand(hit, nReset) : not(hit));   // PC also loads during reset
  }

  // ---- Which line comes next: the player built a small one of these in Where Next?
  const goes = [], go = (to, low) => { if (to !== undefined && to < W.length) goes.push({ to: addr(to), low }); };
  W.forEach((w, i) => { if (w.next === 'NEXT') go(i + 1, line[i]); else if (w.next === 'GOTO') go(L[w.target], line[i]); });
  const [dSrc, dDst, dOp] = ['SRC', 'DST', 'OP'].map(k => when(w => w.next === `DISPATCH_${k}`));
  at('Next step', 'jumps by looking at the instruction');
  const two = (b, k) => and((k & 1) ? IRnext[b] : not(IRnext[b]), (k & 2) ? IRnext[b + 1] : not(IRnext[b + 1]));
  for (let k = 0; k < 4; k++) go(L[`src${k}`], nand(dSrc, two(8, k)));
  for (let k = 1; k < 4; k++) go(L[`dst${k}`], nand(dDst, two(3, k)));
  const toR = and(dDst, two(3, 0));
  for (const name of Object.keys(OPS)) {
    const is = and(two(10, OPS[name] & 3), two(12, OPS[name] >> 2));
    go(L[`${name}.r`], nand(toR, is)); go(L[`${name}.m`], nand(dOp, is));
  }
  next.forEach((w, b) => bind(w, and(orLow(goes.filter(x => (x.to >> b) & 1).map(x => x.low)), nReset)));

  // ---- Connect the wires left for later, and throw away gates nobody listens to
  const end = (w) => { let n = 0; while (w >= FAR) { w = far[w - FAR]; if (w < 0 || ++n > 100) throw new Error('a wire goes nowhere'); } return w; };
  for (let g = 0; g < A.length; g++) { A[g] = end(A[g]); B[g] = end(B[g]); }
  const deep = (x) => (Array.isArray(x) ? x.map(deep) : end(x));
  const io = { CLK, RESET, MEM, R: deep(R), T: deep(T), IR: deep(IR), MAR: deep(MAR), Z: end(Z), C: end(C), UPC: deep(upc), RBUS: deep(RB), WRITE: end(WRITE) };
  const keep = new Set(), todo = [...[].concat(...io.R), ...io.T, ...io.IR, ...io.MAR, io.Z, io.C, ...io.UPC, ...io.RBUS, io.WRITE];
  while (todo.length) { const w = todo.pop(); if (w < pins || keep.has(w)) continue; keep.add(w); todo.push(A[w - pins], B[w - pins]); }
  const ids = [...keep].sort((a, b) => a - b), map = new Map(ids.map((w, i) => [w, pins + i])), old = ids.map(w => w - pins);
  const m = (w) => (Array.isArray(w) ? w.map(m) : w < pins ? w : map.get(w)), newIo = {};
  for (const k of Object.keys(io)) newIo[k] = m(io[k]);
  const words = Array(1 << size).fill('');
  W.forEach((w, i) => { words[addr(i)] = w.text; });
  return { pins, pinNames, A: old.map(g => m(A[g])), B: old.map(g => m(B[g])), block: old.map(g => block[g]), what: old.map(g => what[g]), own: old.map(g => own[g]), io: newIo, words, addr };
}
if (typeof module !== 'undefined') module.exports = buildMachine;
