// PS3 Eye over WebUSB, 640x480 @ 30 fps. Same register sequence as ../capture.c.
(() => {
  const W = 640, H = 480, PAYLOAD = 2048;

  // "reg value" pairs, in hex
  const pairs = (s) => s.trim().split(',').map((p) => p.trim().split(' ').map((h) => parseInt(h, 16)));
  const TABLES = {
    ov534_reg_initdata: pairs(`e7 3a, f1 42, 92 01, 93 18, 94 10, 95 10, e2 00, e7 3e, 96 00, 97 20, 97 20, 97 20,
      97 0a, 97 3f, 97 4a, 97 20, 97 15, 97 0b, 8e 40, 1f 81, c0 50, c1 3c, c2 01, c3 01, 50 89, 88 08, 8d 00, 8e 00,
      1c 00, 1d 00, 1d 02, 1d 00, 1d 01, 1d 2c, 1d 00, 1c 0a, 1d 08, 1d 0e, 34 05, e3 04, 89 00, 76 00, e7 2e,
      31 f9, 25 42, 21 f0, e5 04`),
    ov772x_reg_initdata: pairs(`12 80, 3d 00, 12 01, 11 01, 14 40, 15 00, 63 aa, 64 87, 66 00, 67 02, 17 26, 18 a0,
      19 07, 1a f0, 29 a0, 2a 00, 2c f0, 20 10, 4e 0f, 3e f3, 0d 41, 32 00, 13 f0, 22 7f, 23 03, 24 40, 25 30, 26 a1,
      2a 00, 2b 00, 13 f7, 0c c0, 11 00, 0d 41, 8e 00`),
    bridge_start_vga: pairs('1c 00, 1d 00, 1d 02, 1d 00, 1d 01, 1d 2c, 1d 00, c0 50, c1 3c'),
    sensor_start_vga: pairs('12 01, 17 26, 18 a0, 19 07, 1a f0, 29 a0, 2c f0, 65 20'),
  };

  // Turns bulk transfers (chunks of 2048-byte UVC payloads) into whole raw frames.
  function frameParser(onFrame) {
    const frame = new Uint8Array(W * H);
    let len = -1; // -1: waiting for the next frame
    let lastId = null;
    return (data) => {
      for (let pos = 0; pos < data.length; pos += PAYLOAD) {
        const p = data.subarray(pos, pos + PAYLOAD);
        // header: length 12, no error bit, PTS present
        if (p.length < 12 || p[0] !== 12 || p[1] & 0x40 || !(p[1] & 0x04)) { len = -1; continue; }
        const id = `${p[1] & 1}:${p[2]}:${p[3]}:${p[4]}:${p[5]}`;
        if (id !== lastId) { lastId = id; len = 0; }
        if (len < 0) continue;
        const body = p.subarray(12);
        if (len + body.length > frame.length) { len = -1; continue; }
        frame.set(body, len);
        len += body.length;
        if (p[1] & 0x02) {
          if (len === frame.length) onFrame(frame);
          len = -1;
          lastId = null;
        }
      }
    };
  }

  // Bilinear debayer, sensor pattern GRBG. Writes into an RGBA buffer.
  function debayer(raw, rgba, w = W, h = H) {
    const at = (x, y) => raw[(y < 0 ? 1 : y >= h ? h - 2 : y) * w + (x < 0 ? 1 : x >= w ? w - 2 : x)];
    for (let y = 0, o = 0; y < h; y++) {
      for (let x = 0; x < w; x++, o += 4) {
        const c = at(x, y);
        const hor = (at(x - 1, y) + at(x + 1, y)) >> 1;
        const ver = (at(x, y - 1) + at(x, y + 1)) >> 1;
        let r, g, b;
        if ((x & 1) === (y & 1)) { // green site
          g = c;
          r = y & 1 ? ver : hor;
          b = y & 1 ? hor : ver;
        } else {
          g = (hor + ver) >> 1;
          const diag = (at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)) >> 2;
          r = y & 1 ? diag : c;
          b = y & 1 ? c : diag;
        }
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
      }
    }
  }

  // Gray-world white balance: nudges red and blue toward green, in place.
  // ponytail: assumes the scene averages to gray; a mostly one-color scene gets
  // over-corrected (hence the clamp). Add manual sliders if that shows up.
  function whiteBalance() {
    let red = 1, blue = 1;
    return (rgba) => {
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < rgba.length; i += 4 * 17) { // a sample is enough
        if (Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) > 250) continue; // clipped
        r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2];
      }
      const gain = (channel) => Math.min(1.6, Math.max(0.7, channel ? g / channel : 1));
      if (g) { // ease in, so the picture does not flicker
        red += (gain(r) - red) * 0.1;
        blue += (gain(b) - blue) * 0.1;
      }
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] *= red;
        rgba[i + 2] *= blue;
      }
    };
  }

  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

  // Opens a granted USBDevice and streams until the returned stop() is called.
  async function start(dev, onFrame, onError) {
    const setup = (index) => ({ requestType: 'vendor', recipient: 'device', request: 0x01, value: 0, index });
    const write = async (reg, val) => {
      const res = await dev.controlTransferOut(setup(reg), new Uint8Array([val]));
      if (res.status !== 'ok') throw new Error(`register 0x${reg.toString(16)}: ${res.status}`);
    };
    const read = async (reg) => (await dev.controlTransferIn(setup(reg), 1)).data.getUint8(0);
    const sccbWait = async () => {
      for (let i = 0; i < 5; i++) {
        const status = await read(0xf6);
        if (status === 0x00) return;
        if (status === 0x04) break;
      }
      console.warn('PS3 Eye: sensor did not acknowledge');
    };
    const sccbWrite = async (reg, val) => {
      await write(0xf2, reg);
      await write(0xf3, val);
      await write(0xf5, 0x37);
      await sccbWait();
    };
    const sccbRead = async (reg) => {
      await write(0xf2, reg);
      await write(0xf5, 0x33);
      await sccbWait();
      await write(0xf5, 0xf9);
      await sccbWait();
      return read(0xf4);
    };
    const all = async (fn, table) => { for (const [reg, val] of table) await fn(reg, val); };

    await dev.open();
    try {
      if (!dev.configuration) await dev.selectConfiguration(1);
      await dev.claimInterface(0); // video only; the microphones stay with macOS

      await write(0xe7, 0x3a);
      await write(0xe0, 0x08);
      await sleep(100);
      await write(0xf1, 0x42);
      await sccbWrite(0x12, 0x80);
      await sleep(10);
      const id = ((await sccbRead(0x0a)) << 8) | (await sccbRead(0x0b));
      if (id >> 8 !== 0x77) throw new Error(`unexpected sensor id ${id.toString(16)}`);

      await all(write, TABLES.ov534_reg_initdata);
      await all(sccbWrite, TABLES.ov772x_reg_initdata);
      await write(0xe0, 0x09);
      await all(write, TABLES.bridge_start_vga);
      await all(sccbWrite, TABLES.sensor_start_vga);
      await sccbWrite(0x11, 0x04);
      await sccbWrite(0x0d, 0x81);
      await write(0xe5, 0x02);
      await write(0x21, (await read(0x21)) | 0x80); // LED
      await write(0x23, (await read(0x23)) | 0x80);
      await write(0xe0, 0x00); // stream on
      await dev.clearHalt('in', 1);
    } catch (e) {
      await dev.close();
      throw e;
    }

    let running = true;
    const parse = frameParser(onFrame);
    const pump = async () => {
      try {
        while (running) {
          const res = await dev.transferIn(1, 65536);
          if (res.status !== 'ok') await dev.clearHalt('in', 1);
          else if (running) parse(new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength));
        }
      } catch (e) {
        if (running) { running = false; onError(e); }
      }
    };
    for (let i = 0; i < 5; i++) pump(); // keep several transfers queued

    return async function stop() {
      running = false;
      try {
        await write(0xe0, 0x09);
        await write(0x23, (await read(0x23)) & 0x7f);
        await write(0x21, (await read(0x21)) & 0x7f);
      } finally {
        await dev.close(); // aborts the pending transfers
      }
    };
  }

  const api = { W, H, TABLES, frameParser, debayer, whiteBalance, start };
  if (typeof module !== 'undefined') module.exports = api;
  else window.PS3Eye = api;
})();
