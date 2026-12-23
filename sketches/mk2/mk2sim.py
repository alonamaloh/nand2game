#!/usr/bin/env python3
"""CPU Mk II design sketch: a microcoded version of the Mk III instruction set.

The datapath is fixed; every instruction is a short microprogram (microcode.txt).
This script:
  1. assembles the microcode (one line = one clock tick),
  2. runs snake.asm on it, in lockstep with the plain emulator from
     ../snake/mk3sim.py, checking registers and flags after every instruction
     and all of memory after every frame,
  3. reports ticks per instruction and per frame (the speed budget).

Usage:  python3 mk2sim.py [microcode.txt]

Datapath (two buses, so one tick can read a value, change it and store it):
  S bus   (source): one driver per tick: a register, MEM (memory at MAR), or none
  ALU     A = S bus, B = T.  ops: pass S, pass T, S+1, S-1, S+T, S-T, S&T
  R bus   (result): the ALU output; goes to any of: a register, T, IR, MAR, MEM
  MAR     memory address; loads from the S bus (address = the old value)
          or from the R bus (address = the new value)
  T       the second ALU input; holds the source operand
  IR      the instruction; the sequencer decodes it for "dispatch"
  Z, C    flags, written when a word says so
Register selectors: Rs / Rd = the source / destination register field of IR;
PC = R7 and SP = R6 are fixed choices.
"""
import os
import re
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'snake'))
from mk3sim import OPS, MASK, Machine, assemble, bot_key  # noqa: E402

OPNAME = {v: k for k, v in OPS.items()}
DRIVERS = {'Rs', 'Rd', 'PC', 'SP', 'MEM'}
REGSEL = {'Rs', 'Rd', 'PC', 'SP'}
ALU_OPS = ['PASS_S', 'PASS_T', 'INC', 'DEC', 'ADD', 'SUB', 'AND']
CONDS = ['ALWAYS', 'Z', 'NZ', 'C', 'NC']
NEXTS = ['NEXT', 'GOTO', 'FETCH', 'DISPATCH_SRC', 'DISPATCH_DST', 'DISPATCH_OP', 'HALT']


class MicroError(Exception):
    pass


class Word:
    """One microinstruction = one tick. Fields are the control lines."""

    def __init__(self):
        self.s = None          # S bus driver
        self.alu = None        # ALU op (None: R bus unused)
        self.reg_w = None      # register written from the R bus
        self.t_w = self.ir_w = self.mem_w = False
        self.mar = None        # 'S' or 'R'
        self.flags = None      # None, 'Z', 'ZC'
        self.cond = 'ALWAYS'   # writes happen only if this holds
        self.next = 'NEXT'
        self.target = None     # label for GOTO
        self.text = ''


def parse_expr(e, line):
    """-> (driver or None, alu op or None). Plain driver -> alu None."""
    e = e.replace(' ', '')
    if e == 'T':
        return None, 'PASS_T'
    m = re.fullmatch(r'(Rs|Rd|PC|SP|MEM)(?:([+\-&])(1|T))?', e)
    if not m:
        raise MicroError(f'line {line}: cannot read "{e}"')
    drv, op, arg = m.groups()
    if not op:
        return drv, None
    alu = {('+', '1'): 'INC', ('-', '1'): 'DEC', ('+', 'T'): 'ADD',
           ('-', 'T'): 'SUB', ('&', 'T'): 'AND'}.get((op, arg))
    if not alu:
        raise MicroError(f'line {line}: the ALU cannot do "{e}"')
    return drv, alu


def assemble_microcode(text):
    words, labels = [], {}
    for lineno, raw in enumerate(text.splitlines(), 1):
        line = raw.split(';;')[0].split('#')[0].strip()
        if not line:
            continue
        m = re.match(r'^([\w.]+):\s*(.*)$', line)
        if m:
            labels[m.group(1)] = len(words)
            line = m.group(2).strip()
            if not line:
                continue
        w = Word()
        w.text = line
        for part in [p.strip() for p in line.split(';') if p.strip()]:
            if part in ('fetch', 'halt'):
                w.next = part.upper()
            elif part.startswith('goto '):
                w.next, w.target = 'GOTO', part[5:].strip()
            elif part.startswith('dispatch '):
                w.next = 'DISPATCH_' + part[9:].strip().upper()
            elif part.startswith('if '):
                w.cond = part[3:].strip()
            elif part.startswith('flags '):
                w.flags = part[6:].strip()
            else:
                expr, _, dests = part.partition('->')
                drv, alu = parse_expr(expr, lineno)
                dests = [d.strip() for d in dests.split(',') if d.strip()]
                if drv:
                    if w.s and w.s != drv:
                        raise MicroError(f'line {lineno}: two drivers on the S bus ({w.s}, {drv})')
                    w.s = drv
                if alu is None and dests == ['MAR']:
                    w.mar = 'S'            # address straight off the S bus
                    continue
                alu = alu or 'PASS_S'
                if w.alu and w.alu != alu:
                    raise MicroError(f'line {lineno}: two ALU results in one tick')
                w.alu = alu
                for d in dests:
                    if d in REGSEL:
                        if w.reg_w and w.reg_w != d:
                            raise MicroError(f'line {lineno}: two register writes')
                        w.reg_w = d
                    elif d == 'T':
                        w.t_w = True
                    elif d == 'IR':
                        w.ir_w = True
                    elif d == 'MEM':
                        w.mem_w = True
                    elif d == 'MAR':
                        w.mar = 'R'
                    else:
                        raise MicroError(f'line {lineno}: unknown destination {d}')
        if w.cond not in CONDS or w.next not in NEXTS or w.flags not in (None, 'Z', 'ZC'):
            raise MicroError(f'line {lineno}: bad control "{line}"')
        words.append(w)
    for w in words:
        if w.next == 'GOTO' and w.target not in labels:
            raise MicroError(f'unknown label {w.target}')
    if 'fetch' not in labels:
        raise MicroError('microcode needs a "fetch:" label')
    return words, labels


def control_bits():
    """Width of one horizontal microword, field by field."""
    def b(n):
        return max(1, (n - 1).bit_length())
    fields = {
        'S driver (none, Rs, Rd, PC, SP, MEM)': b(6),
        'ALU op': b(len(ALU_OPS) + 1),
        'register write (none, Rs, Rd, PC, SP)': b(5),
        'load T': 1, 'load IR': 1, 'write MEM': 1,
        'load MAR (no, from S, from R)': b(3),
        'flags (none, Z, ZC)': b(3),
        'condition': b(len(CONDS)),
        'next': b(len(NEXTS)),
        'goto address (6 bits: up to 64 words)': 6,
    }
    return fields, sum(fields.values())


class Mk2(Machine):
    """Runs the instruction set through microcode, tick by tick."""

    def __init__(self, image, labels, micro, check=True):
        super().__init__(image, labels)
        self.words, self.mlabels = micro
        self.T = self.IR = self.MAR = 0
        self.ticks = 0
        self.ref = Machine(image, labels) if check else None
        self.per_instr = Counter()       # opcode name -> ticks
        self.count = Counter()           # opcode name -> instructions
        self.hist = Counter()            # ticks -> instructions

    def regsel(self, sel):
        ir = self.IR
        return {'Rs': (ir >> 5) & 7, 'Rd': ir & 7, 'PC': 7, 'SP': 6}[sel]

    def dispatch(self, kind):
        ir = self.IR
        op, sm, dm = ir >> 10, (ir >> 8) & 3, (ir >> 3) & 3
        name = OPNAME.get(op)
        if name is None:
            raise RuntimeError(f'bad opcode {op}')
        if kind == 'DISPATCH_SRC':
            label = f'src{sm}'
        elif kind == 'DISPATCH_DST':
            label = f'dst{dm}' if dm else f'{name}.r'
        else:
            label = f'{name}.m'
        if label not in self.mlabels:
            raise RuntimeError(f'microcode has no "{label}" routine')
        return self.mlabels[label]

    def tick(self, upc):
        w = self.words[upc]
        R = self.R
        s = 0
        if w.s == 'MEM':
            s = self.mem[self.MAR]
        elif w.s:
            s = R[self.regsel(w.s)]
        t = self.T
        res, carry = 0, False
        if w.alu == 'PASS_S':
            res = s
        elif w.alu == 'PASS_T':
            res = t
        elif w.alu == 'INC':
            res = s + 1
        elif w.alu == 'DEC':
            res = s - 1
        elif w.alu == 'ADD':
            res, carry = s + t, s + t > MASK
        elif w.alu == 'SUB':
            res, carry = s - t, s < t
        elif w.alu == 'AND':
            res = s & t
        res &= MASK
        ok = {'ALWAYS': True, 'Z': self.z, 'NZ': not self.z, 'C': self.c, 'NC': not self.c}[w.cond]
        if ok:
            old_mar = self.MAR
            if w.mar == 'S':
                self.MAR = s
            elif w.mar == 'R':
                self.MAR = res
            if w.mem_w:
                self.mem[old_mar] = res
            if w.reg_w:
                R[self.regsel(w.reg_w)] = res
            if w.t_w:
                self.T = res
            if w.ir_w:
                self.IR = res
            if w.flags:
                self.z = res == 0
                if w.flags == 'ZC':
                    self.c = carry
        self.ticks += 1
        if w.next == 'NEXT':
            return upc + 1
        if w.next == 'GOTO':
            return self.mlabels[w.target]
        if w.next in ('FETCH', 'HALT'):
            return None
        return self.dispatch(w.next)

    def step(self):
        """One whole instruction: from fetch until a word says fetch (or halt)."""
        start = self.ticks
        upc = self.mlabels['fetch']
        last = None
        while upc is not None:
            last = upc
            upc = self.tick(upc)
            if self.ticks - start > 100:
                raise RuntimeError('instruction never finished')
        if self.words[last].next == 'HALT':
            self.halted = True
        self.steps += 1
        name = OPNAME.get(self.IR >> 10, '?')
        n = self.ticks - start
        self.per_instr[name] += n
        self.count[name] += 1
        self.hist[n] += 1
        if self.ref:
            self.ref.step()
            if self.R != self.ref.R or (self.z, self.c) != (self.ref.z, self.ref.c):
                raise RuntimeError(f'differs from the emulator after instruction {self.steps} '
                                   f'({name}): R={self.R} vs {self.ref.R}, '
                                   f'ZC={self.z, self.c} vs {self.ref.z, self.ref.c}')

    def run_frame(self, key, limit=200000):
        if self.ref:
            self.ref.mem[0x6000] = key
        t0 = self.ticks
        work = super().run_frame(key, limit)
        if self.ref:
            self.ref.mem[0x6001] = self.mem[0x6001]
            if self.mem != self.ref.mem:
                bad = next(i for i in range(65536) if self.mem[i] != self.ref.mem[i])
                raise RuntimeError(f'memory differs from the emulator at {bad:#06x}')
        self.frame_ticks = self.ticks - t0
        return work


def main():
    mpath = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'microcode.txt')
    micro = assemble_microcode(open(mpath).read())
    words, mlabels = micro
    text = open(os.path.join(HERE, '..', 'snake', 'snake.asm')).read()
    image, labels, size, ninstr = assemble(text)

    # Every instruction x every addressing mode, in lockstep with the emulator.
    mimage, mlabs, _, mcount = assemble(open(os.path.join(HERE, 'modes.asm')).read())
    t = Mk2(mimage, mlabs, micro)
    while not t.halted and t.steps < 1000:
        t.step()
    end_ok = t.R[7] == mlabs['sub'] - 1 and t.R[5] == 42
    if not end_ok or t.mem != t.ref.mem:
        sys.exit(f'FAIL  modes.asm: ended at {t.R[7]} with R5={t.R[5]} (want {mlabs["sub"] - 1}, 42)')
    print(f'PASS  modes.asm matches the emulator: {t.steps} instructions, every op with')
    print('      every source mode and every destination mode, jumps taken and not taken')

    m = Mk2(image, labels, micro)
    m.run_frame(0)
    frame_ticks, frames = [], 0
    while not m.in_game_over() and frames < 3000:
        m.run_frame(bot_key(m))
        frame_ticks.append(m.frame_ticks)
        frames += 1
    score = m.mem[0x1002]

    print('PASS  Snake on microcode matches the emulator: every instruction (registers, flags)')
    print('      and every frame (all 64K words of memory)')
    print(f'      bot game: score {score}, {frames} frames, {m.steps} instructions, {m.ticks} ticks')
    print()
    fields, width = control_bits()
    print(f'Microcode: {len(words)} words of {width} bits (horizontal, one bit-field per control line)')
    for k, v in fields.items():
        print(f'   {v} bit{"s" if v > 1 else " "}  {k}')
    print()
    print(f'Ticks per instruction: average {m.ticks / m.steps:.2f}')
    print('   ' + ', '.join(f'{k} ticks: {v}' for k, v in sorted(m.hist.items())))
    print('   by instruction: ' + ', '.join(
        f'{k} {m.per_instr[k] / m.count[k]:.1f}' for k in sorted(m.count, key=lambda k: -m.count[k])))
    ft = sorted(frame_ticks)
    print(f'Ticks per frame: median {ft[len(ft) // 2]}, max {ft[-1]}')
    print(f'   at 10 moves per second: {ft[len(ft) // 2] * 10} ticks/s typical, {ft[-1] * 10} worst')


if __name__ == '__main__':
    main()
