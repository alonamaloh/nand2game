; =====================================================================
; SNAKE — design sketch for the 16-bit "Mk III" machine (not final ISA)
;
; Machine: 16-bit words, 64K words of memory shared by code and data.
;   8 registers R0..R7. R6 = SP (stack pointer), R7 = PC.
;   Flags: Z (result was zero), C (carry on ADD, borrow on SUB/CMP).
;
; Every instruction is one 16-bit word: opcode | source | destination.
; Each operand is a register plus one of 4 addressing modes:
;     R       the register itself
;     (R)     memory at address R
;     (R)+    memory at address R, then R = R + 1
;     -(R)    R = R - 1, then memory at address R
; The PDP-11 trick: with R = PC, "(PC)+" reads the word right after the
; instruction and skips it. That is how constants work:
;     #5          means (PC)+ with the word 5 after the instruction
; and with R = SP you get the stack for free:
;     -(SP)       push        (SP)+       pop
; So these are not real instructions, just shorthand (see the assembler):
;     JMP #x  = MOV #x, PC      RET = MOV (SP)+, PC
;     PUSH x  = MOV x, -(SP)    POP x = MOV (SP)+, x
;
; Real instructions: MOV ADD SUB CMP AND, and JZ JNZ JC JNC CALL.
; "CMP a, b" sets the flags of b - a without storing it.
;
; Memory map:
;   0x4000-0x40FF  SCREEN  16x16 cells, one word each. cell = y*16 + x
;   0x6000         KEYS    key held now: 0 none, 1 up, 2 right, 3 down, 4 left
;   0x6001         FRAME   counts up 1 per video frame (the game's clock)
;
; Registers during the game:
;   R0 = screen address of the head      R1 = step per move (0 = not moving)
;   R2 = next free slot in the body ring R3 = oldest slot (the tail)
;   R4, R5 = scratch (subroutines may change them)
;
; Trick 1: the body ring stores screen addresses, so moving is just
;          "address + step": right +1, left -1, down +16, up -16.
; Trick 2: the walls are drawn as cells, so "did I crash?" is
;          "is the next cell anything but EMPTY?".
; =====================================================================

.equ SCREEN     0x4000
.equ SCREEN_END 0x4100
.equ START_CELL 0x4088      ; x=8, y=8
.equ BODY       0x2000      ; ring of 256 screen addresses
.equ RING_MASK  0x20FF      ; "AND RING_MASK" wraps 0x2100 back to 0x2000
.equ KEYS       0x6000
.equ FRAME      0x6001
.equ GROW       0x1000      ; segments still to grow
.equ SEED       0x1001      ; random number state
.equ SCORE      0x1002
.equ STACK_TOP  0x8000

.equ EMPTY  0
.equ SNAKE  1
.equ FOOD   2
.equ WALL   3

; ---------------------------------------------------------------- start
start:  MOV  #STACK_TOP, SP
        CALL #draw_board
        MOV  #BODY, R2
        MOV  R2, R3             ; empty ring: head slot = tail slot
        MOV  #START_CELL, R0
        MOV  #SNAKE, (R0)       ; draw the head
        MOV  R0, (R2)+          ; and remember it in the ring
        MOV  #0, R1             ; standing still until the first key
        MOV  #GROW, R5
        MOV  #2, (R5)           ; grow to length 3 at the start
        MOV  #SCORE, R5
        MOV  #0, (R5)
        CALL #place_food

; ------------------------------------------------------------ main loop
loop:   CALL #wait_frame
        CALL #read_keys
        CMP  #0, R1
        JZ   #loop              ; no direction yet: wait for the first key
        MOV  R0, R4
        ADD  R1, R4             ; R4 = next cell
        CMP  #EMPTY, (R4)
        JZ   #move
        CMP  #FOOD, (R4)
        JNZ  #game_over         ; wall or snake: crash

eat:    MOV  #GROW, R5
        ADD  #3, (R5)           ; each food makes the snake 3 longer
        MOV  #SCORE, R5
        ADD  #1, (R5)
        PUSH R4
        CALL #place_food        ; next cell still shows FOOD, so food lands elsewhere
        POP  R4

move:   MOV  R4, R0             ; the head moves
        MOV  #SNAKE, (R0)
        MOV  R0, (R2)+          ; push it into the ring...
        AND  #RING_MASK, R2     ; ...which wraps around
        MOV  #GROW, R5
        CMP  #0, (R5)           ; still growing? then keep the tail
        JZ   #shrink
        SUB  #1, (R5)
        JMP  #loop

shrink: MOV  (R3)+, R5          ; take the oldest body cell off the ring
        AND  #RING_MASK, R3
        MOV  #EMPTY, (R5)       ; and erase it
        JMP  #loop

; ------------------------------------------------------------ game over
game_over:                      ; wait for all keys up, then any key: new game
        MOV  #KEYS, R5
go_up:  CMP  #0, (R5)
        JNZ  #go_up
go_key: CMP  #0, (R5)
        JZ   #go_key
        JMP  #start
game_over_end:

; --------------------------------------------------------- subroutines

; Walls around the edge, empty inside. R4 walks over all 256 cells.
draw_board:
        MOV  #SCREEN, R4
db_loop:
        MOV  R4, R5
        AND  #255, R5           ; R5 = cell number
        CMP  #16, R5
        JC   #db_wall           ; top row (cell < 16)
        CMP  #240, R5
        JNC  #db_wall           ; bottom row (cell >= 240)
        AND  #15, R5            ; R5 = x
        JZ   #db_wall           ; left column
        CMP  #15, R5
        JZ   #db_wall           ; right column
        MOV  #EMPTY, (R4)+
        JMP  #db_next
db_wall:
        MOV  #WALL, (R4)+
db_next:
        CMP  #SCREEN_END, R4
        JNZ  #db_loop
        RET

; Read the arrow keys into R1. Ignore a key that would reverse the snake.
read_keys:
        MOV  #KEYS, R5
        MOV  (R5), R5           ; R5 = key code (MOV sets Z)
        JZ   #rk_done           ; no key: keep going the same way
        ADD  #DIRS, R5
        MOV  (R5), R4           ; R4 = step for that key, from the table
        MOV  R4, R5
        ADD  R1, R5             ; opposite steps add up to 0
        JZ   #rk_done           ; so a reversal is ignored
        MOV  R4, R1
rk_done:
        RET
DIRS:   .word 0, -16, 1, 16, -1 ; step for: none, up, right, down, left

; Wait for the next frame. Stir the random seed while waiting, so the
; food depends on the player's timing.
wait_frame:
        MOV  #FRAME, R4
        PUSH (R4)               ; remember the frame number we started in
        MOV  #SEED, R5
wf_loop:
        ADD  #1, (R5)
        CMP  (SP), (R4)         ; has the frame number changed?
        JZ   #wf_loop
        POP  R5                 ; drop the remembered frame number
        RET

; Put food on a random empty cell. cell*5+1 (mod 256) visits every
; cell, so this always finds a spot while one is free.
place_food:
        MOV  #SEED, R5
        MOV  (R5), R4
pf_try: MOV  R4, R5
        ADD  R4, R4
        ADD  R4, R4
        ADD  R5, R4
        ADD  #1, R4
        AND  #255, R4           ; R4 = next cell number
        MOV  R4, R5
        ADD  #SCREEN, R5        ; R5 = its screen address
        CMP  #EMPTY, (R5)
        JNZ  #pf_try
        MOV  #FOOD, (R5)
        MOV  #SEED, R5
        MOV  R4, (R5)
        RET
