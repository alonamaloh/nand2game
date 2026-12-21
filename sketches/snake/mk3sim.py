#!/usr/bin/env python3
"""Tiny assembler + emulator for the "Mk III" design sketch, plus tests
that play Snake (snake.asm) with a scripted player.

Usage:  python3 mk3sim.py [snake.asm]
"""
import re
import sys

REGS = 'ABCD'
SCREEN, KEYS, FRAME = 0x4000, 0x6000, 0x6001


# ----------------------------------------------------------- assembler
def assemble(text):
    consts, labels, prog = {}, {}, []
    for lineno, raw in enumerate(text.splitlines(), 1):
        line = raw.split(';')[0].strip()
        if not line:
            continue
        if line.startswith('.equ'):
            _, name, val = line.split()
            consts[name] = int(val, 0)
            continue
        m = re.match(r'^(\w+):\s*(.*)$', line)
        if m:
            labels[m.group(1)] = len(prog)
            line = m.group(2).strip()
            if not line:
                continue
        op, _, rest = line.partition(' ')
        args = [a.strip() for a in re.split(r',(?![^\[]*\])', rest) if a.strip()]
        prog.append((op.upper(), args, lineno))

    def value(tok):
        if tok in consts:
            return consts[tok]
        if tok in labels:
            return labels[tok]
        return int(tok, 0)

    def operand(tok):
        if tok in REGS:
            return ('reg', REGS.index(tok))
        m = re.match(r'^\[(\w+):([ABCD])\]$', tok)
        if m:
            return ('paged', value(m.group(1)), REGS.index(m.group(2)))
        m = re.match(r'^\[(\w+)\]$', tok)
        if m:
            return ('abs', value(m.group(1)))
        return ('imm', value(tok) & 0xFFFF)

    return [(op, [operand(a) for a in args], ln) for op, args, ln in prog], labels


# ------------------------------------------------------------ emulator
class Machine:
    def __init__(self, code, labels):
        self.code, self.labels = code, labels
        self.mem = bytearray(65536)
        self.r = [0, 0, 0, 0]
        self.z = self.c = False
        self.pc, self.stack = 0, []
        self.steps = 0

    def addr(self, o):
        return o[1] * 256 + self.r[o[2]] if o[0] == 'paged' else o[1]

    def val(self, o):
        return self.r[o[1]] if o[0] == 'reg' else o[1] & 0xFF

    def step(self):
        op, a, _ = self.code[self.pc]
        self.pc += 1
        self.steps += 1
        if op == 'MOV':
            self.r[a[0][1]] = self.val(a[1])
        elif op in ('ADD', 'SUB', 'AND', 'CMP'):
            x, y = self.r[a[0][1]], self.val(a[1])
            if op == 'ADD':
                res, self.c = x + y, x + y > 255
            elif op == 'AND':
                res, self.c = x & y, False
            else:
                res, self.c = x - y, x < y
            res &= 0xFF
            self.z = res == 0
            if op != 'CMP':
                self.r[a[0][1]] = res
        elif op == 'LD':
            self.r[a[0][1]] = self.mem[self.addr(a[1])]
        elif op == 'ST':
            self.mem[self.addr(a[0])] = self.r[a[1][1]]
        elif op in ('JMP', 'JZ', 'JNZ', 'JC', 'JNC'):
            take = {'JMP': True, 'JZ': self.z, 'JNZ': not self.z,
                    'JC': self.c, 'JNC': not self.c}[op]
            if take:
                self.pc = a[0][1]
        elif op == 'CALL':
            self.stack.append(self.pc)
            self.pc = a[0][1]
        elif op == 'RET':
            self.pc = self.stack.pop()
        elif op == 'PUSH':
            self.stack.append(self.r[a[0][1]])
        elif op == 'POP':
            self.r[a[0][1]] = self.stack.pop()
        else:
            raise ValueError(f'unknown op {op}')

    def run_frame(self, key, limit=100000):
        """Run the game until it waits for the next frame; return work steps."""
        self.mem[KEYS] = key
        start = self.steps
        wf = self.labels['wf_loop']
        while True:
            if self.pc == wf and self.mem[FRAME] == self.r[0]:
                # Game is idle, waiting: count only real work, then tick the clock.
                work = self.steps - start
                self.mem[FRAME] = (self.mem[FRAME] + 1) & 0xFF
                return work
            if self.in_game_over() and self.steps - start > 50:
                # Sitting on the game-over screen waiting for a key: that is a frame too.
                self.mem[FRAME] = (self.mem[FRAME] + 1) & 0xFF
                return 0
            self.step()
            if self.steps - start > limit:
                raise RuntimeError('frame never ended')

    def in_game_over(self):
        go = (self.labels['game_over'], self.labels['go_wait'])
        return go[0] <= self.pc <= go[1] + 3

    def cell(self, i):
        return self.mem[SCREEN + i]

    def find(self, kind):
        return [i for i in range(256) if self.cell(i) == kind]

    def draw(self):
        ch = {0: ' .', 1: ' o', 2: ' *', 3: ' #'}
        return '\n'.join(''.join(ch[self.cell(y * 16 + x)] for x in range(16)) for y in range(16))


# --------------------------------------------------------------- tests
def new_machine(path):
    code, labels = assemble(open(path).read())
    return Machine(code, labels)


def greedy_key(m):
    """A simple player: head toward the food, never step into a non-empty cell."""
    head = m.mem[0x2000 + m.mem[0x1000]]
    food = m.find(2)[0]
    hx, hy, fx, fy = head % 16, head // 16, food % 16, food // 16
    moves = {1: -16, 2: 1, 3: 16, 4: -1}
    prefs = []
    if fx > hx: prefs.append(2)
    if fx < hx: prefs.append(4)
    if fy > hy: prefs.append(3)
    if fy < hy: prefs.append(1)
    prefs += [k for k in (1, 2, 3, 4) if k not in prefs]
    length = (m.mem[0x1000] - m.mem[0x1001]) % 256 + 1

    def room(start):
        """Free cells reachable from start (flood fill)."""
        seen, todo = {start}, [start]
        while todo:
            c = todo.pop()
            for d in (-16, 1, 16, -1):
                n = (c + d) & 0xFF
                if n not in seen and m.cell(n) in (0, 2):
                    seen.add(n)
                    todo.append(n)
        return len(seen)

    safe = []
    for k in prefs:
        nxt = (head + moves[k]) & 0xFF
        if m.cell(nxt) in (0, 2) and (moves[k] + m.mem[0x1002]) & 0xFF != 0:
            safe.append((k, room(nxt)))
    for k, r in safe:                      # toward food, if there is room to live
        if r > length + 3:
            return k
    if safe:                               # otherwise the move with the most room
        return max(safe, key=lambda kr: kr[1])[0]
    return 0


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else 'snake.asm'
    text = open(path).read()
    code, _ = assemble(text)
    ok = True

    def check(name, cond, detail=''):
        nonlocal ok
        ok &= bool(cond)
        print(f"{'PASS' if cond else 'FAIL'}  {name}{'  -- ' + detail if detail and not cond else ''}")

    # 1. Board: 60 wall cells, 1 food, 1 snake cell after the first frame.
    m = new_machine(path)
    m.run_frame(0)
    check('board has 60 wall cells', len(m.find(3)) == 60, str(len(m.find(3))))
    check('exactly one food', len(m.find(2)) == 1)

    # 2. No key yet: the snake waits. A first "left" goes left (the reported bug).
    m = new_machine(path)
    for _ in range(5):
        m.run_frame(0)
    check('waits for the first key', not m.in_game_over() and len(m.find(1)) == 1)
    m.run_frame(4)
    check('first key left moves left', m.mem[0x1002] == 255 and m.cell(0x87) == 1)

    # 3. Tap right once, then no key: runs into the right wall and the game ends.
    m = new_machine(path)
    m.run_frame(0)
    m.run_frame(2)
    frames = 1
    while not m.in_game_over() and frames < 50:
        m.run_frame(0)
        frames += 1
    check('crashes into the right wall', m.in_game_over() and frames <= 9, f'{frames} frames')

    # 4. Pressing "left" while going right is ignored (no instant self-crash).
    m = new_machine(path)
    m.run_frame(0)
    m.run_frame(2)
    for _ in range(3):
        m.run_frame(0)
    m.run_frame(4)
    check('reversing is ignored', not m.in_game_over() and m.mem[0x1002] == 1)

    # 5. Any key after game over starts a new game.
    m = new_machine(path)
    m.run_frame(0)
    m.run_frame(2)
    while not m.in_game_over():
        m.run_frame(0)
    m.run_frame(0)
    m.run_frame(2)
    m.run_frame(0)
    check('restarts after game over', not m.in_game_over() and m.mem[0x1005] == 0)

    # 6. A greedy player eats food, grows, and the length always matches.
    m = new_machine(path)
    m.run_frame(0)                      # let the game draw the board first
    work, frames = [], 0
    while not m.in_game_over() and frames < 3000:
        work.append(m.run_frame(greedy_key(m)))
        frames += 1
        length = (m.mem[0x1000] - m.mem[0x1001]) % 256 + 1
        if len(m.find(1)) != length or len(m.find(2)) != 1:
            check('screen matches the body ring', False, f'frame {frames}')
            break
    score = m.mem[0x1005]
    check('bot player scores at least 15', score >= 15, f'score {score}')
    print()
    print(f'Greedy game: score {score}, length {len(m.find(1))}, '
          f'{frames} frames, ended by {"crash" if m.in_game_over() else "frame limit"}')
    print(f'Program: {len(code)} instructions, '
          f'{sum(1 for l in text.splitlines() if l.split(";")[0].strip())} code lines')
    print(f'Work per frame (instructions): median {sorted(work)[len(work)//2]}, max {max(work)}')
    print(m.draw())
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
