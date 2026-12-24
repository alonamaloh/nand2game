// Pulls the Mk II, its assembler and Snake out of the game's page, so nothing is copied by hand.
if (!Object.hasOwn) Object.hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);   // old node
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../../from_nand_to_game.html'), 'utf8');
const cut = (a, b) => {
  const i = html.indexOf(a), j = html.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error('not found in the game: ' + (i < 0 ? a : b));
  return html.slice(i, j);
};
const src = [
  cut('  const MK2_KEYNAME', '  const LEVELS = ['),
  'const LEVELS = [{', cut('      id: 34,', '  // 3a. CPU Mk II'),   // the assembly levels
  cut('  const MK2_OPS =', '  // The last level: play scripted games')
].join('\n')
  .replace('prog.empty?.has(label)', '(prog.empty && prog.empty.has(label))')
  .replace("}[m[1].toUpperCase()] ?? MK2_REGNAME.indexOf(m[1].toUpperCase())", ", R0: 0, R1: 1, R2: 2, R3: 3, R4: 4, R5: 5, SP: 6, PC: 7 }[m[1].toUpperCase()]");
const refs = 'MK2_FULL_MICROCODE, MK2_OPS, MK2_OPNAME, microAssemble, mk2New, mk2Tick, mk2Word, mk2Disasm, asmAssemble, asmPlayBefore, mk2Dispatch, snakeBot, gameOver, LEVELS';
module.exports = new Function(`const levelById = (id) => LEVELS.find(l => l.id === id);\n${src}\nreturn { ${refs} };`)();
