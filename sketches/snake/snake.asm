; =====================================================================
; SNAKE — design sketch for the "Mk III" machine (not final ISA)
;
; Machine: 4 registers A B C D (8-bit), flags Z (zero) and C (carry/borrow),
; 64K bytes of RAM, a stack for CALL/RET/PUSH/POP.
; Memory map:
;   page 0x40  SCREEN  16x16 cells, 1 byte each. cell = y*16 + x
;   0x6000     KEYS    key held now: 0 none, 1 up, 2 right, 3 down, 4 left
;   0x6001     FRAME   counts up 1 per video frame (the game's clock)
; "[PAGE:reg]" reads/writes address PAGE*256 + reg: one byte of the
; address from the instruction, one from a register.
;
; Trick 1: a cell number fits in one byte, so moving is just
;          "cell + step": right +1, left -1, down +16, up -16.
; Trick 2: the walls are drawn as cells, so "did I crash?" is
;          "is the next cell anything but EMPTY?".
; Trick 3: the body is a 256-byte ring of cell numbers. HEAD and TAIL
;          are byte indexes, so they wrap around on their own.
; =====================================================================

.equ SCREEN 0x40        ; page of the 16x16 screen
.equ BODY   0x20        ; page of the body ring
.equ KEYS   0x6000
.equ FRAME  0x6001
.equ HEAD   0x1000      ; ring index of the head
.equ TAIL   0x1001      ; ring index of the tail
.equ DIR    0x1002      ; step per move: 1, 255 (-1), 16, 240 (-16); 0 = not moving yet
.equ GROW   0x1003      ; segments still to grow
.equ SEED   0x1004      ; random number state
.equ SCORE  0x1005

.equ EMPTY  0
.equ SNAKE  1
.equ FOOD   2
.equ WALL   3

; ---------------------------------------------------------------- start
start:
        CALL draw_board
        MOV  A, 0x88            ; head starts mid-screen (x=8, y=8)
        MOV  B, 0
        ST   [BODY:B], A        ; ring[0] = head cell
        ST   [HEAD], B
        ST   [TAIL], B
        ST   [SCORE], B
        MOV  C, SNAKE
        ST   [SCREEN:A], C
        MOV  A, 0
        ST   [DIR], A           ; standing still until the first key
        MOV  A, 2
        ST   [GROW], A          ; grow to length 3 at the start
        CALL place_food

; ------------------------------------------------------------ main loop
loop:
        CALL wait_frame
        CALL read_keys
        LD   C, [DIR]
        CMP  C, 0
        JZ   loop               ; no direction yet: wait for the first key
        LD   B, [HEAD]
        LD   A, [BODY:B]        ; A = head cell
        ADD  A, C               ; A = next cell
        LD   D, [SCREEN:A]      ; what is there?
        CMP  D, EMPTY
        JZ   move
        CMP  D, FOOD
        JNZ  game_over          ; wall or snake: crash

eat:    LD   C, [GROW]
        ADD  C, 3               ; each food makes the snake 3 longer
        ST   [GROW], C
        LD   C, [SCORE]
        ADD  C, 1
        ST   [SCORE], C
        PUSH A
        PUSH B
        CALL place_food         ; next cell still shows FOOD, so food lands elsewhere
        POP  B
        POP  A

move:   ADD  B, 1               ; push the new head into the ring
        ST   [HEAD], B
        ST   [BODY:B], A
        MOV  C, SNAKE
        ST   [SCREEN:A], C
        LD   C, [GROW]          ; still growing? then keep the tail
        CMP  C, 0
        JZ   shrink
        SUB  C, 1
        ST   [GROW], C
        JMP  loop

shrink: LD   B, [TAIL]          ; erase the tail and drop it from the ring
        LD   A, [BODY:B]
        MOV  C, EMPTY
        ST   [SCREEN:A], C
        ADD  B, 1
        ST   [TAIL], B
        JMP  loop

; ------------------------------------------------------------ game over
game_over:                      ; wait for all keys up, then any key: new game
        LD   A, [KEYS]
        CMP  A, 0
        JNZ  game_over
go_wait:
        LD   A, [KEYS]
        CMP  A, 0
        JZ   go_wait
        JMP  start

; --------------------------------------------------------- subroutines

; Walls around the edge, empty inside. Visits cells 0..255 once.
draw_board:
        MOV  A, 0
db_loop:
        MOV  C, WALL
        CMP  A, 16
        JC   db_put             ; top row (cell < 16)
        CMP  A, 240
        JNC  db_put             ; bottom row (cell >= 240)
        MOV  B, A
        AND  B, 15              ; B = x
        JZ   db_put             ; left column
        CMP  B, 15
        JZ   db_put             ; right column
        MOV  C, EMPTY
db_put: ST   [SCREEN:A], C
        ADD  A, 1
        JNZ  db_loop            ; stops when the cell number wraps to 0
        RET

; Read the arrow keys. Ignore a key that would reverse the snake.
read_keys:
        LD   A, [KEYS]
        MOV  B, 240             ; up    = -16
        CMP  A, 1
        JZ   rk_set
        MOV  B, 1               ; right = +1
        CMP  A, 2
        JZ   rk_set
        MOV  B, 16              ; down  = +16
        CMP  A, 3
        JZ   rk_set
        MOV  B, 255             ; left  = -1
        CMP  A, 4
        JZ   rk_set
        RET                     ; no key: keep going the same way
rk_set: LD   C, [DIR]
        ADD  C, B               ; opposite steps add up to 0
        JZ   rk_done            ; so a reversal is ignored
        ST   [DIR], B
rk_done:
        RET

; Wait for the next frame. Stir the random seed while waiting, so the
; food depends on the player's timing.
wait_frame:
        LD   A, [FRAME]
wf_loop:
        LD   C, [SEED]
        ADD  C, 1
        ST   [SEED], C
        LD   B, [FRAME]
        CMP  B, A
        JZ   wf_loop
        RET

; Put food on a random empty cell. A*5+1 (mod 256) visits every cell,
; so this always finds a spot while one is free.
place_food:
        LD   A, [SEED]
pf_try: MOV  B, A
        ADD  A, A
        ADD  A, A
        ADD  A, B
        ADD  A, 1               ; A = A*5 + 1
        LD   C, [SCREEN:A]
        CMP  C, EMPTY
        JNZ  pf_try
        ST   [SEED], A
        MOV  C, FOOD
        ST   [SCREEN:A], C
        RET
