# From NAND to Game — Game Plan

*Version 2 (2026-12-21). Replaces the first plan; that one is in git history.*

## 1. Vision

**From NAND to Game** is a browser puzzle game. You build a working 16-bit computer from a single `NAND` gate, then write **Snake** in assembly and play it on the machine you built.

Inspired by *From NAND to Tetris*, *Turing Complete* and the Zachtronics games (*TIS-100*, *Shenzhen I/O*).

**The one rule above all others: fun over completeness.** Every level is a puzzle, not a project:

- It fits on one screen.
- It takes about 5–20 minutes.
- It has a clear goal and an automatic test.
- When something gets repetitive, the game hands you a tool that removes the repetition (see §7).

## 2. Pillars

1. **Pain first, then the fix.** Players feel a limit (a program that doesn't fit, a decoder that's painful to extend, code copied over and over), and the next chapter removes exactly that pain.
2. **Black boxes all the way up.** Passing a hardware level freezes your circuit into a reusable chip. Passing a software level freezes your routine into a reusable function. The final machine and the final game are made of your own parts.
3. **Guided first, Architect later.** By default the game makes the big design choices (opcodes, instruction names, later the microcode format), so newcomers aren't lost. Beating the right level unlocks **Architect mode**, where those choices are yours. Tests always check *behaviour*, never bit patterns, so both modes are graded the same way.
4. **Puzzles, not projects.** No level asks you to write a compiler or an operating system. The deeper software stack is optional post-game content (§5, Post-game).

## 3. Decisions so far

| Topic | Decision |
|---|---|
| Word size | **16-bit machine.** Players solve each idea **at 4 bits**; when the wider version needs no new idea, the game widens it to 16 bits (§4, §7). |
| Addresses | **16-bit, one register holds a full address** (64K words). No register pairs needed. |
| Finale | **Snake**, written in assembly from small function levels. Tetris is dropped as the goal. |
| Free instruction set | Guided by default; Architect mode unlocks after the first program level. |
| CPU progression | Mk I hand-wired, **Mk II microcoded**, Mk III adds I/O. See §4. |
| Instruction set (Mk II/III) | **PDP-11 style.** 8 registers (R6 = SP, R7 = PC), one 16-bit word per instruction (opcode 6 bits, source 5, destination 5), 4 addressing modes per operand: `R`, `(R)`, `(R)+`, `-(R)`. Constants are `(PC)+`, push/pop are `-(SP)` / `(SP)+`. Prototyped in `sketches/snake/`. |
| Software depth | Main campaign stops at assembly (+ functions, + macros). VM/compiler only as optional post-game. |
| Platform | Browser, touch and desktop. Single HTML file for now. |

## 4. The machines

### Small first, then widen

Every datapath idea is solved **at 4 bits**: an adder, an ALU, a register, a counter. 4-bit circuits fit on one screen, and their tests can cover every possible input (a 4-bit adder has 512 cases).

When going from 4 to 16 bits needs **no new idea**, the game's **Widen** tool builds the 16-bit version from the player's own 4-bit design. The result is correct by construction: same pattern, repeated.

When going wider *does* need a new idea, that's a level. Example: a widened adder is slow, because the carry ripples through 16 stages. Building a faster one (carry-lookahead) is an optional speed level.

A 16-bit word also holds a full address, so the CPU needs no register pairs: any register can point anywhere in memory.

### Mk I — hand-wired (Act III)

- 16-bit registers and ALU (widened from the player's 4-bit designs). Program in a separate, **small ROM (256 words)**.
- Each instruction takes one clock tick. The decoder is wired by hand.
- First programs: multiply, divide, Fibonacci.
- **The pain it creates:** programs are capped at 256 words, every new instruction means rewiring the decoder, and there are no subroutines.

### Mk II — microcoded (Act IV)

- A small, fixed **datapath** (registers, ALU, buses) plus a **control ROM**. Each instruction is a short *microprogram*: a list of "which parts act on this tick" words.
- New instructions are written, not wired. In Architect mode players design their own instruction set in microcode.
- **Full 64K-word memory**, shared by program and data. Any register can hold an address.
- **Stack, `CALL` / `RET`, `PUSH` / `POP`**: multi-step instructions are exactly what microcode is good at.
- Scorecard makes the trade-off visible: fancy instructions cost more ticks each.

**Prototyped in `sketches/mk2/`** (`python3 mk2sim.py`). The whole Mk III instruction set fits in **30 microcode words** (`microcode.txt`). Snake runs on it in lockstep with the plain emulator: registers and flags match after every instruction, and all of memory after every frame. A second test program (`modes.asm`) uses every instruction with every addressing mode on both sides.

**The datapath** (given to the player as one 16-bit part; see Act IV):

| Part | Job |
|---|---|
| R0–R7 | registers (R6 = SP, R7 = PC) |
| S bus | the *source* bus: one driver per tick (a register, memory, or nothing) |
| ALU | A = S bus, B = T. Pass S, pass T, S+1, S−1, S+T, S−T, S AND T |
| R bus | the *result* bus: the ALU output, to any of: a register, T, IR, MAR, memory |
| MAR | memory address; loads from the S bus (old value) or the R bus (new value) |
| T | holds the source operand (the ALU's second input) |
| IR | the instruction being run |
| Z, C | flags |

Two buses let one tick read a value, change it and store it. So `(R)+` is a single tick: `Rs -> MAR ; Rs + 1 -> Rs`.

**The trick that keeps microcode short: shared routines.** Every instruction runs the same pieces, chained by *dispatch* (a jump that looks at the instruction's fields):

1. `fetch` (2 ticks): `PC -> MAR ; PC + 1 -> PC`, then `MEM -> IR ; dispatch src`
2. `src0`–`src3`: get the source operand into T, one routine per mode (1–2 ticks)
3. `dst1`–`dst3`: put the destination address in MAR (1 tick; register mode skips this)
4. `OP.r` / `OP.m`: the operation, on a register or on memory (1 tick; `CALL` takes 3)

So the player writes about 10 small routines, not 64 instructions × 16 mode pairs. A constant `#5` needs no routine at all: it is `(PC)+`, handled by `src2`.

**Speed** (measured on the bot's Snake game):
- 5.1 ticks per instruction on average (4 to 7)
- 190 ticks per move typical, 491 at most
- At 10 moves per second: about 2,000 ticks per second typical, 5,000 worst. Fine in JavaScript.

**Microword:** 28 bits, horizontal (one field per control line): S driver 3, ALU op 3, register write 3, load T / IR / MEM 3, MAR 2, flags 2, condition 3, next 3, goto address 6. A condition field gates the writes, so a conditional jump is one tick: `T -> PC ; if Z ; fetch`.

**Microcode editor** (guided mode): a grid, one row per tick and one column per control line, like a player piano. Each row also shows its typed form (`Rs + 1 -> Rs`), and Architect mode can type rows directly. Rows that make no sense (two drivers on the S bus) are refused with a reason.

### Mk III — the game machine (Act V)

- Mk II plus **memory-mapped I/O**:
  - a screen (16×16 cells to start, one word per cell; maybe a pixel mode later)
  - a keyboard word
  - a frame counter, the game's clock
- This is the machine Snake runs on. `sketches/snake/` has a working version: Snake in **100 instructions (176 words)**, about 37 instructions per move (100 at most), playable in the browser.

### The instruction set (Mk II and Mk III)

PDP-11 style. Each operand is a register plus an addressing mode:

| Mode | Meaning | With PC (R7) | With SP (R6) |
|---|---|---|---|
| `R` | the register itself | `MOV #x, PC` is a jump | |
| `(R)` | memory at R | | top of stack |
| `(R)+` | memory at R, then R + 1 | `#n`, an inline constant | pop |
| `-(R)` | R − 1, then memory at R | | push |

So constants, the stack, push / pop, jumps and returns need no special hardware. `JMP`, `RET`, `PUSH` and `POP` are just names for `MOV`s. Real instructions in the sketch: `MOV ADD SUB CMP AND`, `JZ JNZ JC JNC CALL`. With a 6-bit opcode there's room for 64, which leaves space for Architect players.

The full PDP-11 also had index and "deferred" modes (for example, absolute addresses). They are left out on purpose: it's a natural Architect challenge to add them in microcode.

This is also a good "aha" level: the player discovers that an immediate value is just `(PC)+`.

## 5. Campaign outline

Level names are working titles. Counts are rough.

### Act I — Logic (≈10 levels)
NOT, AND, OR, XOR, MUX, DMUX → half adder, full adder → **4-bit adder** → zero detector → 4-bit subtractor (borrow flag). *(Built in the slice.)* The ALU is not here any more: it moved to the start of Act IV, where Mk II first uses it (Mk I only needs an adder and a zero test). The Widen tool is introduced in the Subtractor's explanation, where NOT4 is first needed. (A separate "Go Wide" level was tried and removed: Widen was already in use by then. If testers find Widen confusing, bring it back right after the 4-bit adder and hide Widen until then.) Later: a 16-bit ALU, and an optional carry-lookahead adder for speed.

### Act II — Memory and time (≈8 levels)
SR latch → D latch → DFF (master-slave) → 1-bit register → **4-bit register** (widened to 16) → counter → small RAM (8 words) → **manual datapath**: wire registers and the ALU, then work the control switches by hand, tick by tick, to compute something. *Pain: "I'm the control unit, and it's boring."* *(A Ring Oscillator level came first and was removed: nothing used it and it felt awkward.)*

### Act III — CPU Mk I (≈6 levels)
Built in the slice as a ramp, one or two new ideas per level: **Playback** (PC4 + ROM16 play a list, one value per Tick) → **Loop the Tape** (first decoded command: JUMP) → **Adding Machine** (decode INIT / STEP / HALT to drive one register, ACC) → **CPU Mk I** (adds CNT and the conditional JNZ; a new board starts from the player's Adding Machine). Then first programs (multiply, divide, Fibonacci). *Pain: 256-word programs, rewiring for every new instruction, copy-pasted code.*

### Act IV — CPU Mk II, microcode (≈7 levels)
The player builds a small **4-bit datapath** in Act II's manual-datapath level and works its switches by hand. Act IV hands over the full 16-bit Mk II datapath as a ready part, so this act is about writing microcode, not wiring. One new idea per level:

1. **Player piano:** record the switch flips from the manual datapath into a control ROM. That is microcode, and the boring part is gone.
2. **Fetch:** read the next instruction (`fetch`, 2 ticks).
3. **First instruction:** `MOV R, R` plus dispatch: `src0` and `MOV.r`.
   - *Built as three levels:* **First Instruction** (copy only) → **Where Next?** (a wiring level: the player puts a PICK4 and a 4-slot list, LIST4, in front of a tiny µPC, so `next` / `goto` / `fetch` / `dispatch` are things they built) → **Dispatch** (the same idea on Mk II, with one list each for src, dst and op).
4. **Memory modes:** `(R)` and `(R)+`, and the "aha" that `#5` is just `(PC)+`.
5. **The stack:** `-(R)`. `PUSH` and `POP` come free (they are `MOV`s).
6. **Arithmetic and flags:** `ADD`, `SUB`, `CMP`, `AND`, on registers and memory.
7. **Jumps and `CALL`:** conditional writes; `RET` is `MOV (SP)+, PC`.

Built so far *(after Multiply)*: **The ALU** → **The Datapath** (wire R0, R1, T and the ALU; switches S1 S0 pick the ALU's A from R0 / R1 / IN, B is T, LD0 / LD1 / LDT store the answer on a Tick; unlocks DATAPATH4) → **Be the Control Unit** (a locked board with the player's DATAPATH4; every Tick records the switches on a *tape* shown as readable steps like `R0 = R0 + T`; Verify replays the tape for every IN 0–15; goal R0 = 4 × IN + 3 on a tape with room for 5 ticks, so neither repeating one step nor the plain 6-tick way works; best 4, by adding 1 before doubling). → **Player Piano** (PC4 + ROM16 + two SPLIT4s play the tape into DATAPATH4; one 8-bit word per step: OP half S1 S0 OP2 OP1, ARG half OP0 LD0 LD1 LDT; the ROM starts with the player's own tape; Verify also plays an "every switch" tune; the ROM editor shows each word as its step). That is microcode. → **Memory (RAM)** (4 words × 4 bits from four REG4s: A1 A0 address, reading is immediate, a Tick with WE = 1 writes D to the addressed word; DMUXes make the write decoder, MUX4s pick the word to read; unlocks RAM4). → **Fetch** (first microcode level, on the given 16-bit Mk II: a text editor, one line per tick, beside a live diagram of the registers, the S and R buses, the ALU, T, IR, MAR and memory; the player writes `fetch` and watches IR read the program word by word; best 2 ticks). No 16-word RAM part: the jump to the real Mk II was more fun. → **First Instruction** (fetch ends in `dispatch src`; the player writes `src0: Rs -> T ; dispatch dst` and `MOV.r: T -> Rd ; fetch`, HALT.r is given; checked side by side against a direct model of the instruction set, every register after every instruction; best 4 ticks). → **Memory** (src1, src2, dst1, dst2, MOV.m; `#n` is just `(PC)+`, so src2 gives numbers in the program for free; tests have data in memory shown in a second memory window, and a Program menu picks which test Tick and Run use) → **Stack** (src3, dst3; push `-(SP)`, pop `(SP)+`) → **Arithmetic** (ADD/SUB/CMP/AND .r and .m, `flags ZC`, MOV sets Z; Verify now checks the flags) → **Jumps** (JZ JNZ JC JNC with `if`, CALL; a multiply loop and a call/return; ends with the complete Mk II microcode). → **First Dot** (Act V starts: an assembly editor beside a 16×16 screen that is plain memory at `SCREEN`; store SNAKE at x = 8, y = 8; programs run on the player's own microcode if it passes every CPU level). → **Draw the Board** (the first Snake function: the game runs `CALL #draw_board`, the player writes it and ends with RET; walls on the edge, EMPTY inside; tested on a blank screen and on one full of an old game). → **Steer** (`read_keys`: KEYS is memory too; turn the held key into a step in R1, ignore no key and straight back; all 25 key/direction pairs are tested; a **Play** button runs a small game loop around the player's function, with real arrow keys and a FRAME clock). → **Slither** (`add_head` and `cut_tail`, with the body in a 256-slot ring buffer at BODY; growing = skipping `cut_tail`; a panel shows the list; Play joins the player's own `read_keys` from Steer, with labels renamed so programs don't clash). → **Food** (`place_food`: scramble SEED with ×5 + 1, try cells until one is empty; tests include a single free cell and 20 pieces that must be spread out; the game stirs SEED while it waits; Play lets you drive, eat and grow). → **Snake** (the final level: the player writes the main loop around their own functions; `wait_frame` and `game_over` are given; 8 scripted games are checked frame by frame against a plain model, the last one 300 frames played by a bot) → **the ending** (shown after Verify, and from the Ending button). The main path is complete, from NAND to Snake. Levels can't be skipped: `LEVEL_GRAPH` lists what each level needs, a level opens when those are solved. The level picker is a plain list under six headings: Logic, Memory, First CPU, CPU Mk II, Microcode, Snake (press the level name). A drawn map was tried and dropped: too complicated for how little choice there is. After a win there are two buttons: a big one to the next open level, and a small one to the list, where the newly opened levels glow. Before The ALU comes **Four-Way Switch (PICK)**: a 4-to-1 MUX that widens to PICK4, so the ALU, Datapath and RAM need far fewer parts. Before Fetch comes **By Hand**: the player clicks paths on the Mk II diagram and presses Tick, running two MOVs; each tick is written down as a line of microcode. First Instruction is now only `Rs -> Rd`; **Dispatch** follows, when HALT makes it needed. The microcode checks insist that `dst1`–`dst3` end in `dispatch op`: writing to memory there works for MOV but would break ADD two levels later. After 5 different failed tries the player may look at a solution; a failed board test can be shown with the wrong output and its wire in red. Chip levels say how few NANDs are enough (`NAND_GOAL`, proven by the self-test). A new player first sees the opening: Snake playing by itself on the finished machine.

The ALU: Three-bit OP, the jobs Mk II's microcode needs: 000 A+B, 001 A−B, 010 A+1, 011 A−1, 100 A, 101 B, 110 AND, 111 OR (spare). Flags Z, and C = carry / borrow for the four arithmetic jobs, 0 otherwise. Its explanation says what each job is for (A+1 moves the PC on, A−1 grows the stack).

Then program levels with functions (sort, GCD). Architect mode deepens here: design your own instruction set and microcode.

### Act V — Mk III and Snake (≈6 levels)
Memory-mapped I/O, then Snake built from function levels, each with its own test:

1. `draw_board`: loops, writing to screen memory
2. `read_keys`: keyboard input, the "no reversing" rule
3. `place_food`: random numbers, retry until a cell is free
4. `move`: the wrap-around body list, growing and shrinking
5. **Final:** the main loop that calls your functions, then **play your game**

### Post-game (optional)
- **Architect challenges**: beat benchmarks with your own instruction set or microcode.
- **Macros, then a stack machine**: each stack command (`push`, `add`, `call`, ...) is a small puzzle on *your* CPU. A compiler supplied by the game then runs a higher-level language on your machine, enough for a bigger game such as a falling-block puzzle.
- Achievements (§6).

## 6. Scoring and achievements

**Engineering Scorecard** for every level:
- silicon area (NAND count)
- critical path (longest gate chain)
- cycle count, and wall-clock time = cycles × critical path
- program size

Later: score **histograms** comparing you with other players, for replay value.

Achievement ideas (carried over):
- *RISC Purist*: finish with ≤ 8 instructions.
- *One-Instruction Wonder*: run Snake on a one-instruction machine.
- *Silicon Minimalist*: run Snake under a NAND budget.
- *No Wasted Bits*: every opcode pattern is a useful instruction.

## 7. Anti-tedium tools

These are what keep the game fun. Each one appears right after the player has done the repetitive thing once by hand:

- **Widen:** after building a small chip, get its 4- or 16-bit version without wiring copies by hand. Each level declares its chip's shape:
  - bit-by-bit (AND, MUX: one copy per bit; inputs like SEL are shared by all copies)
  - chains (adder: each copy's carry feeds the next)
  - reductions ("is it all zero?": one copy per 4 bits, answers combined)

  Every combinational level checks the player's chip on **every possible input**, so the small chip is proven right, and copies of it are right too. Anything that needs a new idea to go wider stays a level. *(Built in the slice: toolbox buttons under each widenable chip.)*
- **Big parts for free:** after building a small RAM, larger RAM and ROM come as ready-made parts.
- **Clickable tests:** any failed test loads that exact state onto the board (already in the slice).
- **Macros** in assembly, as soon as copy-paste starts to hurt.
- **Fast models:** once a chip passes its tests, the simulator can run it as one fast block instead of all its gates (see §9). Widened chips inherit the check from their 4-bit version.

## 8. Technology

- Single-page browser app; split into files when it grows.
- Simulator: two-phase clock with 0 / 1 / X logic (already built).
- **Speed check from the Snake sketch:** one Snake step needs about 50 instructions (max ~100). Even at 10 clock ticks per instruction and 10 moves per second, that is ~10,000 ticks per second. That should be fine in JavaScript if passed chips run as fast models; WASM only if measurements say so.
- Saving: local auto-save (done). Export / share later.

## 9. Open questions

Each with a suggested answer, to be decided:

1. ~~Build the DFF from NAND?~~ **Decided: yes, and loops are allowed everywhere.** The simulator gives every gate a small delay and moves in time steps: each step, every gate reacts to what its inputs were one step before. Normal circuits settle (the number of steps is their delay). Latches settle and remember. An odd ring of NOT gates never settles: it's a clock. Wires start unknown (`X`) at power-on, so a latch nobody has set reads `X`, and a ring needs a "start" input to begin oscillating. This is a lesson, not a bug. "Never settles" replaces the old "combinational loop" error. Finished chips run as fast blocks (question 2), so the slower stepping only costs time inside the levels that are about loops. New Act II levels: SR latch, D latch, master-slave DFF.
2. ~~Fast models for passed chips.~~ **Decided:** once a chip passes its level, the game checks it against every possible input (cheap at 4 bits; a 4-bit adder has 512 cases). From then on that chip, and its widened 16-bit version, runs as one fast block instead of all its gates. Its NAND count and delay come from the player's own design (fixes the DFF part counting 4 NANDs when the player's flip-flop used 19).
3. ~~Registers in Mk II/III.~~ **Decided:** 8 registers, R6 = SP, R7 = PC (see §4).
4. ~~Separate program ROM or one shared memory?~~ **Decided:** separate in Mk I, shared from Mk II (the prototype's fetch reads the same memory as data).
5. ~~Instruction format.~~ **Decided:** one 16-bit word (opcode 6 | source 5 | destination 5); constants and addresses follow as extra words read through `(PC)+`.
6. ~~Which chips can Widen handle?~~ **Decided:** the three shapes in §7: bit-by-bit, chains, and "combine all bits". The level declares the shape; the every-input check proves the small chip right. Anything else stays a level.
7. ~~Microcode format in guided mode.~~ **Decided:** horizontal, 28 bits, one field per control line, shown as a grid with each row's typed form (§4, Mk II).
8. **Level count and length.** About 35–40 levels in the main campaign. Is that the right size?
9. **Screen.** 16×16 cells (one word per cell) is enough for Snake. Add a pixel mode only if a post-game game needs it.

## 10. Milestones

1. **Phase 1 — Vertical slice (done):** 4-bit editor, 0/1/X logic, touch, ROM editor, real CPU tests, guided + Architect modes, saving. Snake sketch and playable page.
2. **Phase 2 — Acts I–II:** *(in progress)* Done: gate levels (NOT … DMUX), adders, zero detector, subtractor, 4-bit ALU, SR / D latch, flip-flop, register; the Act III ramp (Playback, Loop the Tape, Adding Machine) before CPU Mk I; fast blocks, every-input checks, Widen, 16-bit wires. Still to do: counter, small RAM, manual datapath, 16-bit ALU.
3. **Phase 3 — Act III:** CPU Mk I and first programs.
4. **Phase 4 — Act IV:** microcoded Mk II, 16-bit addressing, stack and functions. *(Datapath and microcode prototyped in `sketches/mk2/`.)*
5. **Phase 5 — Act V:** Mk III, I/O, Snake function levels, the final level.
6. **Phase 6 — Post-game and polish:** Architect challenges, macros / stack machine, achievements, sharing.

## The unrolled computer (`nand_pile.html`)

The whole Mk II CPU, with its microcode, as 3,590 two-input NAND gates, laid out like a chip and playing Snake live. Made by `node sketches/unrolled/build.js`, which reads the microcode and Snake from the game's page:

- `netlist.js` builds the pile from the levels' own circuits (9-NAND flip-flop, 12-NAND register bit, MUX tree, ripple-carry ALU). The microcode is frozen into gates.
- `check.js` runs it next to the game's Mk II and compares all registers and flags after every tick: random programs (every instruction in every mode, every microcode line) and 350,000 ticks of Snake.
- `place.js` puts the gates on the surface: 16 columns, one per bit, with control on the right.
- Memory stays a plain array. At about 15 NANDs per bit it would be some 16 million more gates.
- The game's ending shows it (`nand_pile.html?embed`) just before the final Snake game, then links to it ("Explore the gates"). If the page can't load, the ending moves on after 5 seconds.

## The ending's pile of gates (built 2026-12-24)

The ending takes the player's own CPU apart into NANDs and runs their Snake on it. The game flattens the player's chips (`nandTemplate`), and `nand_pile.html?make` builds the machine in a worker, checks it tick by tick against `mk2Tick`, and places the gates (`sketches/unrolled/machine.js`, `make.js`, `place.js`).

- **From the player:** MUX, PICK, register, ALU (widened to 16 bits, or seven 4-bit copies if it can't be), flip-flop, microcode, Snake.
- **Added by the game:** register picker, reset, jump logic, control wires. The ending counts these apart.
- **If the check fails:** first the game's flip-flop is tried, then the game's own machine is shown, and the ending says so.

Progress is earned: a level only counts with the player's own work saved, `?level=N` opens locked levels only with `?nosave`, the game's solution doesn't pass Verify, and the ending waits until every level is solved.

## After an outside review (December 2026)

- **A Bigger Datapath** comes before By Hand. Same clicking, but only R0, R1, T, the ALU, MAR and MEM are shown. It teaches 16 bits, the two buses, and "address first, then the word". By Hand then only adds PC, IR and instructions. Hand levels show plain numbers; hex starts with the microcode.
- **Instructions stay on screen** in a panel on the right (windows from 1024 px; opens by itself where there is room). Narrow windows keep the pop-up.
- Kept on purpose: the free layout of the boards, the Multiply program that loops 16 times for × 0 (its answer is right), Fetch and First Instruction as two levels, "it can be done with N", and no preview of the ending.
- **Microcode text** is rebuilt for each new level (`mcNextText`): notes of earlier levels go, the new notes sit on top, and new labels join their own kind (src, dst, operations, HALT). The player's own comments stay. An emptied editor starts over when the level is opened again.
- **MOV sets Z from Dispatch on**, so no later level turns a passed MOV into a bug.
- Numbers are decimal everywhere except in the microcode ROM table.
- **Call and Return** is its own level after Jumps. The player writes only CALL; the text shows that RET is `MOV (SP)+, PC`, which already works. A save where CALL was written in Jumps gets credit for it. 
- **Microcode notes say what to do, hints say how.** Changed notes go into `MC_OLD_NOTES`, so old saves are cleaned up too.
- **The level list shows NAND counts:** the player's, and the smallest the game knows. `refreshChipSizes` works out the sizes again when a part changes.
- **Playground** (`PLAYGROUND`, id 99, not in `LEVELS`): opens after Snake. Same editor, screen and keys, no tests, on the player's own microcode. It can start from a moving dot or the player's whole Snake (`wholeSnake`), and copy or save the program.
- **Food** also fails when more than half of the jumps between pieces are the same.
- Not done, on purpose: copying groups of parts, a small screen on CPU Mk I, a resizable instructions panel.
- **Machine Code** (after Arithmetic) and **Be the Assembler** (after Call and Return): the player sets the bits of program words (`micro.code`), and their own microcode runs them. Machine Code asks for a 5 in R0 (they find `(PC)+` themselves), 5 + 10, and a loop without jumps. Be the Assembler translates a small loop, then adds a line at the top, which breaks the jump. The game never shows what the bits mean before the machine fetches them.
- `#n` must not appear in Memory, Stack or Arithmetic: it's the puzzle in Machine Code. A self-test checks this.
