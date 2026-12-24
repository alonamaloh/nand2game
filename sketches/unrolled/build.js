// node build.js : builds the pile, checks it against the game's Mk II, places it, and writes ../../nand_pile.html
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const net = require('./netlist.js')(), check = require('./check.js'), G = require('./game.js');
if (process.argv[2] === '--check') { check(net, console.log, process.argv[3]); process.exit(0); }
const run = (part) => new Promise((ok, no) => {
  spawn(process.execPath, [__filename, '--check', part], { stdio: 'inherit' }).on('exit', (c) => (c ? no(new Error(`the ${part} check failed`)) : ok()));
});
const checks = process.argv[2] === '--fast' ? [] : ['random', 'snake'].map(run);   // --fast: only while working on the page
const p = require('./place.js')(net);
console.log(`${net.A.length} NAND gates; wire length ${p.before} -> ${p.after}`);
Promise.all(checks).then(() => {
  const names = [...new Set(net.block.map(b => b.split('/')[0]))], what = [...new Set(net.what)];
  const game = check.snake(), r = (x) => Math.round(x * 100);
  const data = {
    pins: net.pins, A: net.A, B: net.B, io: net.io, words: net.words,
    names, block: net.block.map(b => names.indexOf(b.split('/')[0])), what, job: net.what.map(w => what.indexOf(w)),
    X: p.X.map(r), Y: p.Y.map(r), blocks: p.blocks, pinXY: p.pinXY, width: p.width, height: p.height,
    program: game.words, up: game.names.get('_up'), key: game.names.get('_key')
  };
  const count = net.A.length.toLocaleString('en');
  const page = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8')
    .replace(/%COUNT%/g, count)
    .replace('/*SIM*/', () => fs.readFileSync(path.join(__dirname, 'sim.js'), 'utf8').replace(/\nif \(typeof module.*/, ''))
    .replace('/*BOT*/', () => `const MK2_SCREEN = 0x4000, MK2_STEP = [0, -16, 1, 16, -1];\n${G.snakeBot.toString()}`)
    .replace('/*DATA*/', () => JSON.stringify(data));
  fs.writeFileSync(path.join(__dirname, '../../nand_pile.html'), page);
  console.log(`wrote nand_pile.html, ${Math.round(page.length / 1024)} KB`);
}).catch(e => { console.error(String(e)); process.exit(1); });
