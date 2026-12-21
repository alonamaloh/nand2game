#!/usr/bin/env python3
"""Assembler + emulator for the 16-bit "Mk III" design sketch (PDP-11 style
addressing modes), plus tests that play Snake (snake.asm) with a bot.

Instruction word:  opcode(6) | src mode(2) src reg(3) | dst mode(2) dst reg(3)
Modes: 0 R, 1 (R), 2 (R)+, 3 -(R).  R6 = SP, R7 = PC.  "#x" = (PC)+ with x.

Usage:  python3 mk3sim.py [snake.asm]
"""
import re
import sys

OPS = {'HALT': 0, 'MOV': 1, 'ADD': 2, 'SUB': 3, 'CMP': 4, 'AND': 5,
       'JZ': 8, 'JNZ': 9, 'JC': 10, 'JNC': 11, 'CALL': 12}
TWO_OPERANDS = {'MOV', 'ADD', 'SUB', 'CMP', 'AND'}
REGNAMES = {f'R{i}': i for i in range(8)} | {'SP': 6, 'PC': 7}
SCREEN, KEYS, FRAME = 0x4000, 0x6000, 0x6001
MASK = 0xFFFF


# ----------------------------------------------------------- assembler
class AsmError(Exception):
    pass


def expand_alias(op, args):
    """Shorthand that is really MOV: shows that these need no hardware."""
    if op == 'JMP':
        return 'MOV', [args[0], 'PC']
    if op == 'RET':
        return 'MOV', ['(SP)+', 'PC']
    if op == 'PUSH':
        return 'MOV', [args[0], '-(SP)']
    if op == 'POP':
        return 'MOV', ['(SP)+', args[0]]
    return op, args


def parse_operand(tok):
    """-> (mode, reg, extra expression or None)"""
    tok = tok.strip()
    if tok.startswith('#'):
        return 2, 7, tok[1:]
    m = re.fullmatch(r'(\w+)', tok)
    if m and m.group(1) in REGNAMES:
        return 0, REGNAMES[m.group(1)], None
    m = re.fullmatch(r'\((\w+)\)(\+?)', tok)
    if m and m.group(1) in REGNAMES:
        return (2 if m.group(2) else 1), REGNAMES[m.group(1)], None
    m = re.fullmatch(r'-\((\w+)\)', tok)
    if m and m.group(1) in REGNAMES:
        return 3, REGNAMES[m.group(1)], None
    raise AsmError(f'bad operand "{tok}" (constants need a #)')


def assemble(text):
    consts, labels, items = {}, {}, []
    addr = 0
    for lineno, raw in enumerate(text.splitlines(), 1):
        line = raw.split(';')[0].strip()
        try:
            if not line:
                continue
            if line.startswith('.equ'):
                _, name, val = line.split(None, 2)
                consts[name] = val
                continue
            m = re.match(r'^(\w+):\s*(.*)$', line)
            if m:
                labels[m.group(1)] = addr
                line = m.group(2).strip()
                if not line:
                    continue
            if line.startswith('.word'):
                vals = [v.strip() for v in line[5:].split(',')]
                items.append(('word', vals, lineno, addr))
                addr += len(vals)
                continue
            op, _, rest = line.partition(' ')
            op = op.upper()
            args = [a.strip() for a in rest.split(',') if a.strip()]
            op, args = expand_alias(op, args)
            if op not in OPS:
                raise AsmError(f'unknown instruction {op}')
            want = 2 if op in TWO_OPERANDS else (0 if op == 'HALT' else 1)
            if len(args) != want:
                raise AsmError(f'{op} takes {want} operand(s)')
            operands = [parse_operand(a) for a in args]
            items.append(('ins', (op, operands), lineno, addr))
            addr += 1 + sum(1 for o in operands if o[2] is not None)
        except AsmError as e:
            raise AsmError(f'line {lineno}: {e}') from None

    def value(expr, lineno):
        total = 0
        for sign, term in re.findall(r'([+-]?)\s*([^+\-\s]+)', expr):
            if term in consts:
                v = value(consts[term], lineno)
            elif term in labels:
                v = labels[term]
            else:
                try:
                    v = int(term, 0)
                except ValueError:
                    raise AsmError(f'line {lineno}: unknown name "{term}"') from None
            total += -v if sign == '-' else v
        return total & MASK

    mem = [0] * 65536
    ninstr = 0
    for kind, data, lineno, at in items:
        if kind == 'word':
            for i, v in enumerate(data):
                mem[at + i] = value(v, lineno)
            continue
        op, operands = data
        ninstr += 1
        src = operands[0] if operands else (0, 0, None)
        dst = operands[1] if len(operands) > 1 else (0, 0, None)
        mem[at] = (OPS[op] << 10) | (src[0] << 8) | (src[1] << 5) | (dst[0] << 3) | dst[1]
        k = at + 1
        for o in operands:
            if o[2] is not None:
                mem[k] = value(o[2], lineno)
                k += 1
    return mem, labels, addr, ninstr


# ------------------------------------------------------------ emulator
class Machine:
    def __init__(self, image, labels):
        self.mem = list(image)
        self.labels = labels
        self.R = [0] * 8
        self.z = self.c = False
        self.steps = 0
        self.halted = False

    def ea(self, mode, reg):
        R = self.R
        if mode == 0:
            return ('reg', reg)
        if mode == 1:
            return ('mem', R[reg])
        if mode == 2:
            a = R[reg]
            R[reg] = (a + 1) & MASK
            return ('mem', a)
        R[reg] = (R[reg] - 1) & MASK
        return ('mem', R[reg])

    def read(self, loc):
        return self.R[loc[1]] if loc[0] == 'reg' else self.mem[loc[1]]

    def write(self, loc, v):
        if loc[0] == 'reg':
            self.R[loc[1]] = v & MASK
        else:
            self.mem[loc[1]] = v & MASK

    def step(self):
        R = self.R
        w = self.mem[R[7]]
        R[7] = (R[7] + 1) & MASK
        self.steps += 1
        op, sm, sr, dm, dr = w >> 10, (w >> 8) & 3, (w >> 5) & 7, (w >> 3) & 3, w & 7
        if op == 0:
            self.halted = True
            R[7] = (R[7] - 1) & MASK
            return
        s = self.read(self.ea(sm, sr))
        if op == 1:                                   # MOV
            self.write(self.ea(dm, dr), s)
            self.z = s == 0
        elif op in (2, 3, 4, 5):                      # ADD SUB CMP AND
            dloc = self.ea(dm, dr)
            d = self.read(dloc)
            if op == 2:
                res, self.c = d + s, d + s > MASK
            elif op == 5:
                res, self.c = d & s, False
            else:
                res, self.c = d - s, d < s
            res &= MASK
            self.z = res == 0
            if op != 4:
                self.write(dloc, res)
        elif op in (8, 9, 10, 11):                    # JZ JNZ JC JNC
            if {8: self.z, 9: not self.z, 10: self.c, 11: not self.c}[op]:
                R[7] = s
        elif op == 12:                                # CALL
            R[6] = (R[6] - 1) & MASK
            self.mem[R[6]] = R[7]
            R[7] = s
        else:
            raise RuntimeError(f'bad opcode {op} at {R[7] - 1}')

    def in_game_over(self):
        return self.labels['game_over'] <= self.R[7] < self.labels['game_over_end']

    def run_frame(self, key, limit=200000):
        """Run until the game waits for the next frame; return work steps."""
        self.mem[KEYS] = key
        start = self.steps
        while True:
            if self.R[7] == self.labels['wf_loop'] and self.mem[FRAME] == self.mem[self.R[6]]:
                work = self.steps - start
                self.mem[FRAME] = (self.mem[FRAME] + 1) & MASK
                return work
            if self.in_game_over() and self.steps - start > 50:
                self.mem[FRAME] = (self.mem[FRAME] + 1) & MASK
                return 0
            if self.halted:
                raise RuntimeError('machine halted')
            self.step()
            if self.steps - start > limit:
                raise RuntimeError('frame never ended')

    def cell(self, i):
        return self.mem[SCREEN + (i & 255)]

    def find(self, kind):
        return [i for i in range(256) if self.cell(i) == kind]

    def length(self):
        return (self.R[2] - self.R[3]) & 255

    def draw(self):
        ch = {0: ' .', 1: ' o', 2: ' *', 3: ' #'}
        return '\n'.join(''.join(ch.get(self.cell(y * 16 + x), ' ?') for x in range(16)) for y in range(16))


# --------------------------------------------------------------- tests
STEP = {1: 0xFFF0, 2: 1, 3: 16, 4: 0xFFFF}


def bot_key(m):
    """Head toward the food; never step into a non-empty cell or a trap."""
    head = (m.R[0] - SCREEN) & 255
    food = m.find(2)[0]
    hx, hy, fx, fy = head % 16, head // 16, food % 16, food // 16
    prefs = []
    if fx > hx: prefs.append(2)
    if fx < hx: prefs.append(4)
    if fy > hy: prefs.append(3)
    if fy < hy: prefs.append(1)
    prefs += [k for k in (1, 2, 3, 4) if k not in prefs]

    def room(start):
        seen, todo = {start}, [start]
        while todo:
            c = todo.pop()
            for d in (-16, 1, 16, -1):
                n = (c + d) & 255
                if n not in seen and m.cell(n) in (0, 2):
                    seen.add(n)
                    todo.append(n)
        return len(seen)

    safe = []
    for k in prefs:
        nxt = (head + STEP[k]) & 255
        if m.cell(nxt) in (0, 2) and (STEP[k] + m.R[1]) & MASK != 0:
            safe.append((k, room(nxt)))
    for k, r in safe:
        if r > m.length() + 3:
            return k
    return max(safe, key=lambda kr: kr[1])[0] if safe else 0


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else 'snake.asm'
    text = open(path).read()
    image, labels, size, ninstr = assemble(text)
    new = lambda: Machine(image, labels)
    ok = True

    def check(name, cond, detail=''):
        nonlocal ok
        ok &= bool(cond)
        print(f"{'PASS' if cond else 'FAIL'}  {name}{'  -- ' + str(detail) if detail and not cond else ''}")

    m = new()
    m.run_frame(0)
    check('board has 60 wall cells', len(m.find(3)) == 60, len(m.find(3)))
    check('exactly one food', len(m.find(2)) == 1)

    m = new()
    for _ in range(5):
        m.run_frame(0)
    check('waits for the first key', not m.in_game_over() and len(m.find(1)) == 1)
    m.run_frame(4)
    check('first key left moves left', m.R[1] == 0xFFFF and m.cell(0x87) == 1)

    m = new()
    m.run_frame(0)
    m.run_frame(2)
    frames = 1
    while not m.in_game_over() and frames < 50:
        m.run_frame(0)
        frames += 1
    check('crashes into the right wall', m.in_game_over() and frames <= 9, f'{frames} frames')

    m = new()
    m.run_frame(0)
    m.run_frame(2)
    for _ in range(3):
        m.run_frame(0)
    m.run_frame(4)
    check('reversing is ignored', not m.in_game_over() and m.R[1] == 1)

    m = new()
    m.run_frame(0)
    m.run_frame(2)
    while not m.in_game_over():
        m.run_frame(0)
    m.run_frame(0)
    m.run_frame(2)
    m.run_frame(0)
    check('restarts after game over', not m.in_game_over() and m.mem[0x1002] == 0)

    m = new()
    m.run_frame(0)
    work, frames = [], 0
    while not m.in_game_over() and frames < 3000:
        work.append(m.run_frame(bot_key(m)))
        frames += 1
        if len(m.find(1)) != m.length() or len(m.find(2)) != 1:
            check('screen matches the body ring', False, f'frame {frames}')
            break
    score = m.mem[0x1002]
    check('bot player scores at least 15', score >= 15, f'score {score}')
    print()
    print(f'Bot game: score {score}, length {m.length()}, {frames} frames, '
          f'ended by {"crash" if m.in_game_over() else "frame limit"}')
    code_lines = sum(1 for l in text.splitlines() if l.split(';')[0].strip())
    print(f'Program: {ninstr} instructions, {size} words of memory, {code_lines} code lines')
    print(f'Work per frame (instructions): median {sorted(work)[len(work) // 2]}, max {max(work)}')
    print(m.draw())
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
