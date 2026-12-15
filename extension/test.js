// node extension/test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { W, H, TABLES, frameParser, debayer, whiteBalance, start } = require('./ps3eye.js');

// register tables must match the ones proven on hardware in capture.c
const c = fs.readFileSync(path.join(__dirname, '..', 'capture.c'), 'utf8');
for (const [name, table] of Object.entries(TABLES)) {
  const body = c.match(new RegExp(`${name}\\[\\]\\[2\\] = \\{([\\s\\S]*?)\\n\\};`))[1].replace(/\/\/.*/g, '');
  const expected = [...body.matchAll(/\{\s*(\w+),\s*(\w+)\s*\}/g)]
    .map((m) => m.slice(1).map((v) => (v === 'OV534_REG_ADDRESS' ? 0xf1 : Number(v))));
  assert.deepStrictEqual(table, expected, name);
}

// one frame split into payloads is reassembled; a damaged one is dropped
function transfer(fill, pts, errorAt = -1) {
  const chunks = [];
  for (let sent = 0, i = 0; sent < W * H; i++) {
    const n = Math.min(2036, W * H - sent);
    sent += n;
    const flags = 0x04 | (sent === W * H ? 0x02 : 0) | (i === errorAt ? 0x40 : 0);
    chunks.push(Buffer.from([12, flags, pts, 0, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.alloc(n, fill));
  }
  return new Uint8Array(Buffer.concat(chunks));
}
const frames = [];
const parse = frameParser((f) => frames.push(f[0] + f[f.length - 1]));
parse(transfer(1, 1));
parse(transfer(2, 2, 3));
parse(transfer(3, 3));
assert.deepStrictEqual(frames, [2, 6]);

// a flat GRBG scene keeps its color everywhere, edges included
const raw = Uint8Array.from({ length: 16 }, (_, i) => {
  const x = i % 4, y = i >> 2;
  return (x & 1) === (y & 1) ? 100 : y & 1 ? 30 : 200;
});
const rgba = new Uint8ClampedArray(64);
debayer(raw, rgba, 4, 4);
for (let i = 0; i < 64; i += 4) assert.deepStrictEqual([...rgba.slice(i, i + 4)], [200, 100, 30, 255]);

// a greenish gray drifts to neutral
const balance = whiteBalance();
let px;
for (let i = 0; i < 100; i++) {
  px = Uint8ClampedArray.from({ length: 4 * 64 }, (_, j) => [90, 120, 100, 255][j % 4]);
  balance(px);
}
assert.deepStrictEqual([...px.slice(0, 4)], [120, 120, 120, 255]);

// start/stop against a fake device
(async () => {
  let claimed, closed = false;
  const writes = [];
  const fake = {
    configuration: {},
    open: async () => {},
    close: async () => { closed = true; },
    claimInterface: async (n) => { claimed = n; },
    clearHalt: async () => {},
    controlTransferOut: async ({ index }, data) => { writes.push([index, data[0]]); return { status: 'ok' }; },
    controlTransferIn: async ({ index }) => ({ data: { getUint8: () => (index === 0xf4 ? 0x77 : 0) } }),
    transferIn: () => new Promise(() => {}),
  };
  const stop = await start(fake, () => {}, assert.fail);
  assert.strictEqual(claimed, 0);
  assert.deepStrictEqual(writes.at(-1), [0xe0, 0x00]);
  await stop();
  assert.ok(closed);
  console.log('ok');
})();
