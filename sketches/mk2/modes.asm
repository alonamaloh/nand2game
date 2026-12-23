; Every instruction with every addressing mode, as source and as destination.
; mk2sim.py runs it on the microcode in lockstep with the emulator.
        MOV #0x7F00, SP
        MOV #data, R1
        MOV #data2, R2
; MOV, all source modes into a register, then all destination modes
        MOV R1, R3
        MOV (R1), R3
        MOV (R1)+, R3
        MOV -(R1), R3
        MOV R3, (R2)
        MOV R3, (R2)+
        MOV R3, -(R2)
        MOV (R1)+, (R2)+
        MOV -(R1), -(R2)
; ALU ops, register and memory destinations, every source mode
        MOV #5, R0
        ADD #3, R0
        ADD R0, (R2)
        ADD (R1), R0
        ADD (R1)+, (R2)+
        ADD -(R1), -(R2)
        SUB #20, R0
        SUB (R1), (R2)
        SUB (R1)+, R0
        SUB -(R1), (R2)+
        CMP R0, R0
        CMP #1, (R2)
        CMP (R1)+, -(R2)
        CMP -(R1), R0
        AND #0x0F0F, R0
        AND (R1), (R2)
        AND (R1)+, R3
        AND -(R1), -(R2)
; jumps, taken and not taken, and the flags they read
        MOV #0, R0
        JZ #z1
        HALT
z1:     JNZ #bad
        MOV #0xFFFF, R0
        ADD #1, R0
        JC #c1
        HALT
c1:     JNC #bad
        SUB #1, R0
        JNC #bad
        JC #c2
        HALT
c2:     MOV #tbl, R4
        JMP (R4)
        HALT
j2:     MOV #j3, -(SP)
        RET
        HALT
j3:     CALL #sub
        PUSH R0
        POP R5
        HALT
sub:    MOV #42, R0
        RET
bad:    HALT
tbl:    .word j2
data:   .word 0x1234, 0x0F0F, 7, 9
data2:  .word 0, 0, 0, 0
