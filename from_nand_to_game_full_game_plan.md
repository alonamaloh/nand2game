# From NAND to Game — Full Game Design Plan

## 1. Vision & Core Philosophy

**From NAND to Game** is a browser-based engineering puzzle game inspired by *From NAND to Tetris*, *Turing Complete*, and *Manufactoria*. Players build a complete, working computer from a single primitive `NAND` gate—and then build the software stack required to write and play **Tetris** on their own machine.

Unlike traditional computer architecture courses that strictly separate hardware (Part I) from software (Part II), this game is built on three core pillars:

1. **Pain-Driven Interleaved Progression:** Players experience the friction of an underpowered machine *first* (e.g., manually toggling control lines, copy-pasting assembly without subroutines, or struggling to draw pixels without indexed addressing), and *then* unlock the hardware chapter that solves that exact pain.
2. **Unified Black-Box Composition:** Solving a hardware level freezes your circuit into a reusable chip in your toolbox. Solving a software level freezes your routine, VM rule, or compiler pass into a reusable callable module. Everything you build runs natively on top of your previous solutions.
3. **Custom ISA Sandbox Freedom:** The game never dictates your opcodes. Instead, it grades against **observable I/O contracts** (memory addresses, registers, screen buffer, and keyboard interrupts). Players invent their own instruction sets—and can even drop back into hardware late in the game to wire custom "cheat" instructions to speed up software bottlenecks.

---

## 2. Core Gameplay & Simulation Mechanics

### The 4-Step Level Loop
1. **The Friction (Prompt):** A concrete puzzle with fixed external ports/contracts and an automated test suite.
2. **The Build:** Wire components on a blueprint canvas (hardware) or write code/rules in a live-visualized editor (software).
3. **Verification & Debugging:** Run the test suite. Clicking any failed test case loads that exact state directly into the workspace for instant inspection.
4. **Black-Boxing:** Passing locks your exact implementation as a reusable component and records its metrics.

### Simulation Fidelity & Pedagogy
- **3-Value Digital Logic (`0`, `1`, `X`):** Unconnected inputs evaluate as floating (`X`), not `0`. Verification warns players about floating inputs, teaching real-world hardware discipline alongside `GND` and `VCC` primitives.
- **Strict Two-Phase Clocked Execution:** All sequential elements (`DFF`, registers, counters) settle inputs in Phase 1, sample next state simultaneously in Phase 2, and commit in Phase 3.
- **Versioned CPUs & Modular Motherboards:** To prevent wiring fatigue when upgrading architectures, each CPU milestone (`CPU Mk I`, `Mk II`, `Mk III`) is versioned and pre-populated from the previous design, with modular slots (Decoder, ALU, Address Unit) so upgrades don't require tearing down the whole board.
- **Touch & Desktop Parity:** Unified pointer controls, non-overlapping pin hitboxes, bidirectional wiring (output-to-input or input-to-output), pan/pinch-zoom, and inline interactive ROM/RAM editors.

---

## 3. Full Campaign Structure

### Act I: Combinational Foundations (Hardware)
*Goal: Master logic composition, multi-bit buses, and arithmetic.*
- **Chapter 1 — Elementary Gates:** Build `NOT`, `AND`, `OR`, `XOR`, `MUX`, and `DMUX` from `NAND`.
- **Chapter 2 — Binary Arithmetic:** Build `HALF_ADD`, `FULL_ADD`, an **8-Bit Adder with Carry**, and basic bitwise/comparison logic.
- **Chapter 3 — Data Routing:** Multi-way multiplexers, decoders, and bus splitters/joiners (introduced just-in-time as needed).

### Act II: State & The Manual Datapath (Hardware)
*Goal: Introduce time, memory, and the motivation for stored programs.*
- **Chapter 4 — Sequential Logic:** Build a `DFF` from `NAND` latches, then a 1-bit and **8-Bit Loadable Register**.
- **Chapter 5 — Buses & RAM:** Wire tri-state/muxed buses and build addressable RAM blocks.
- **Chapter 6 — The Manual Datapath:** Wire a register, ALU, and muxes *without* a stored program. Players must manually toggle control switches across multiple clock ticks to compute a result—creating immediate motivation for automation.

### Act III: Interleaved CPU & Assembly Evolution (Hardware $\leftrightarrow$ Software)
*Goal: Co-design your Custom ISA and write increasingly complex programs.*
- **Chapter 7 — CPU Mk I (Minimal Stored-Program):** Add a Program Counter (`PC`), `ROM`, and your own Instruction Decoder.
- **Chapter 8 — First Programs:** Define custom mnemonics in the Assembler Table and write basic loops (e.g., multiplication, division, Fibonacci). *Pain: repeating code blocks without functions.*
- **Chapter 9 — CPU Mk II (Subroutines & Stack):** Upgrade the CPU with a Stack Pointer, `CALL`/`RET` mechanics (or your own equivalent), and richer ALU flags.
- **Chapter 10 — Structured Assembly:** Write recursive and multi-function programs (e.g., sorting an array, GCD). *Pain: 8-bit addressing limits and tedious direct-address graphics.*
- **Chapter 11 — CPU Mk III (16-Bit Addressing & I/O):** Pair two 8-bit registers for a 16-bit address space (6502/Z80 style), add indirect/indexed addressing modes, and wire up memory-mapped **Screen** and **Keyboard** peripherals.
- **Chapter 12 — Bare-Metal I/O:** Write an interactive drawing/input program directly on the memory-mapped display.

### Act IV: The Visual Software Stack (Software + Optional Hardware Detours)
*Goal: Climb the abstraction ladder using composable software black-boxes.*
- **Chapter 13 — The Assembler & Macros:** Upgrade from raw opcode tables to labels, variables, and reusable assembly macros.
- **Chapter 14 — Virtual Machine (Stack Machine):** Implement stack arithmetic, memory segments, branching, and function calls. *Visualizer: live animated memory stack pushing and popping values.*
- **Chapter 15 — High-Level Compiler:** Build a tokenizer, recursive-descent parser, and code generator targeting your VM. *Visualizer: live token stream snapping into an Abstract Syntax Tree (AST).*
- **Chapter 16 — Minimal Operating System:** Implement core libraries (`Math`, `Memory`, `Screen`, `Keyboard`, `Sys`) in your high-level language.
- **Optional Detours ("Arcade Cabinet Logic"):** At any point in Act IV, players can drop back into `CPU Mk III` to wire custom hardware instructions (e.g., hardware multiplier, barrel shifter, or sprite blitter) to crush software performance bottlenecks.

### Act V: The Finale — Tetris
- **Chapter 17 — Build & Play Tetris:** Write Tetris in your high-level language, compile it with your compiler, translate it with your VM, and play it live in the browser on your own custom CPU—complete with a final **Engineering Scorecard**.

---

## 4. Metrics, Scoring & Achievements

### The Engineering Scorecard
Every level—and the final Tetris run—is evaluated on a Pareto frontier of real architectural tradeoffs:
- **Silicon Area:** Recursive total of primitive `NAND` gates across the entire machine.
- **Critical Path Delay ($d$):** Longest combinational `NAND` chain between clocked elements.
- **Cycle Count ($C$):** Clock ticks required to complete the benchmark.
- **Wall-Clock Time ($C \times d$):** True execution speed, naturally exposing the RISC vs. CISC tradeoff.
- **Memory Footprint:** ROM/RAM bytes consumed by the compiled program.
- **Architectural Elegance:** Proxies such as decoder simplicity (orthogonal bitfields) and component reuse depth.

### Achievements
- **The RISC Purist:** Beat the entire game—including Tetris—using 8 or fewer distinct instructions.
- **The One-Instruction Wonder:** Build an OISC (e.g., `SUBLEQ`) and compile Tetris onto it.
- **Forth-Brained:** Skip general-purpose registers and build a pure stack machine.
- **Arcade Cabinet Logic:** Beat a software speed benchmark by wiring a dedicated custom hardware instruction (e.g., hardware multiply or collision check) into your ALU.
- **Silicon Minimalist:** Run Tetris on a computer built from fewer than a target threshold of total `NAND` gates.
- **No Wasted Bits:** Design an ISA where every possible opcode bit-pattern is a valid, useful instruction.

---

## 5. Technical Architecture & Roadmap

### Tech Stack
- **Frontend:** Web-first single-page app (HTML5 Canvas / WebGL for smooth pan/zoom of large circuits, paired with a split-pane code editor and live visualizers for Stack, AST, and Screen).
- **Simulation Core:**
  - *Early Chapters:* Fast JavaScript topological-sort combinational/sequential engine (live wire glowing and step-by-step inspection).
  - *Late Chapters & Tetris:* Compiled **WebAssembly (WASM)** netlist evaluator so a gate-level or register-level custom CPU can run at playable framerates (millions of ticks per second) in the browser.
- **Persistence & Sharing:** Local save slots + exportable JSON/URL blueprints so players can share their custom ISAs, scorecards, and playable Tetris machines.

### Development Milestones
1. **Phase 1 — Vertical Slice Prototype *(Complete)*:** 4-bit circuit editor, black-box unlocking, two-phase DFFs, 3-value floating logic, touch support, ROM editor, and 8-level campaign culminating in a custom-ISA Multiply program.
2. **Phase 2 — 8-Bit Core & Motherboard UX:** Scale to 8-bit buses, add sub-circuit inspection, modular CPU slots, undo/redo, and wire routing polish.
3. **Phase 3 — Interleaved CPU Mk I–III & Peripherals:** Implement RAM, 16-bit addressing, memory-mapped Screen/Keyboard, and the Act III campaign.
4. **Phase 4 — Visual Software Stack:** Build the Macro Assembler, VM with live stack visualizer, Compiler with live AST visualizer, and OS test suites.
5. **Phase 5 — WASM Acceleration, Tetris Finale & Polish:** Add the high-speed WASM simulator backend, full Engineering Scorecard, Achievements, and blueprint sharing.