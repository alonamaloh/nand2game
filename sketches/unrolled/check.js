// Runs the pile of NANDs next to the game's own Mk II and compares everything after every tick.
const G = require('./game.js'), { makeMachine } = require('./sim.js');
module.exports = function check(net, log, part) {
  const prog = G.microAssemble(G.MK2_FULL_MICROCODE);
  const start = (words, setup) => {
    const chip = makeMachine(net), m = G.mk2New();
    words.forEach((w, i) => { chip.mem[i] = m.mem[i] = w; });
    if (setup) { setup(m); chip.mem.set(m.mem); }
    chip.reset();
    for (let r = 0; r < 8; r++) m.R[r] = chip.reg(r);
    m.T = chip.read(net.io.T); m.IR = chip.read(net.io.IR); m.MAR = chip.read(net.io.MAR);
    m.z = !!chip.sim.v[net.io.Z]; m.c = !!chip.sim.v[net.io.C];
    if (m.R[7] !== 0 || chip.read(net.io.UPC) !== 0) throw new Error('reset does not work');
    return { chip, m };
  };
  const step = ({ chip, m }) => {
    const text = prog.words[m.upc || 0].text, info = G.mk2Tick(m, prog);
    if (info.error) throw new Error(info.error);
    chip.tick();
    const have = [...Array(8).keys()].map(chip.reg).concat(chip.read(net.io.T), chip.read(net.io.IR), chip.read(net.io.MAR), chip.sim.v[net.io.Z], chip.sim.v[net.io.C], chip.read(net.io.UPC));
    const want = [...m.R, m.T, m.IR, m.MAR, +m.z, +m.c, m.upc];
    const bad = want.findIndex((w, i) => w !== have[i]);
    if (bad >= 0) throw new Error(`tick ${m.ticks}, "${text}", ${G.mk2Disasm(m.IR)}: part ${bad} is ${have[bad]}, want ${want[bad]}`);
    return info;
  };
  const sameMem = ({ chip, m }) => { for (let i = 0; i < 65536; i++) if (chip.mem[i] !== m.mem[i]) throw new Error(`memory ${i} differs`); };

  if (part === 'random') {
  // 1. Random instructions, run from random memory: every operation with every mode
  let seed = 12345, ticks = 0;
  const rnd = (n) => {   // mulberry32
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  const ops = Object.values(G.MK2_OPS).filter(o => o), seen = new Set(), lines = new Set();
  const randWord = () => { const op = ops[rnd(ops.length)]; return (op << 10) | (rnd(32) << 5) | (op < 8 ? rnd(32) : 0); };
  for (let t = 0; t < 6; t++) {
    const x = start(Array.from({ length: 65536 }, randWord));
    for (let k = 0; k < 6000; k++) {
      lines.add(x.m.upc || 0);
      const ended = step(x).ended;
      if (ended) {
        seen.add(x.m.IR >> 10 < 8 ? (x.m.IR >> 8) + ':' + ((x.m.IR >> 3) & 3) : x.m.IR >> 8);
        // a fresh random instruction each time, so it can't get stuck in a little loop
        const pc = x.m.R[7];
        x.m.mem[pc] = randWord(); x.chip.poke(pc, x.m.mem[pc]);
      }
      ticks++;
    }
    sameMem(x);
  }
  const h = start([0]);
  for (let k = 0; k < 12; k++) { lines.add(h.m.upc || 0); step(h); }
  if (seen.size !== 5 * 16 + 5 * 4 || lines.size !== prog.words.length) throw new Error(`only ${seen.size} kinds of instruction and ${lines.size} lines were tried`);
  log(`random programs: ${ticks} ticks, ${seen.size} instruction kinds, all ${lines.size} microcode lines: same`);

  return;
  }

  // 2. Snake, with the bot playing
  const game = snake(), s = start(game.words, (m) => { m.mem[0x2100] = 4242; });
  const t0 = Date.now();
  let best = 0, games = 0, was = false;
  for (let f = 0; f < 700; f++) {
    for (let k = 0; k < 500; k++) step(s);
    const over = G.gameOver(s.m, game.names);
    if (over && !was) games++;
    was = over;
    best = Math.max(best, s.m.mem[0x2101]);
    const key = over ? (s.m.mem[0x6000] ? 0 : 1) : G.snakeBot(s.m);
    s.m.mem[0x6000] = key; s.m.mem[0x6001]++;
    for (const a of [0x6000, 0x6001]) s.chip.poke(a, s.m.mem[a]);
    if (f % 50 === 0) sameMem(s);
  }
  sameMem(s);
  if (best < 10) throw new Error('the snake hardly ate');
  log(`Snake: ${s.m.ticks} ticks, best score ${best}, ${games} game overs: same. ${Math.round(s.chip.sim.evals / s.m.ticks)} gate updates per tick, ${Date.now() - t0} ms`);
};
function snake() {
  const level = G.LEVELS.find(l => l.id === 39);
  const p = G.asmAssemble(level.asm.ref, G.asmPlayBefore(level, {}, null).before);
  if (p.error) throw new Error(p.error);
  return p;
}
module.exports.snake = snake;
