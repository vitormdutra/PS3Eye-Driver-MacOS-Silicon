// Offers the PS3 Eye to Google Meet as one more camera.
(() => {
  if (!navigator.usb || !navigator.mediaDevices) return;

  const ID = 'ps3eye';
  const LABEL = 'PS3 Eye';
  const FILTER = { vendorId: 0x1415, productId: 0x2000 };
  const media = navigator.mediaDevices;
  const enumerate = media.enumerateDevices.bind(media);
  const getUserMedia = media.getUserMedia.bind(media);

  const findCamera = async () => (await navigator.usb.getDevices())
    .find((d) => d.vendorId === FILTER.vendorId && d.productId === FILTER.productId);

  const canvas = document.createElement('canvas');
  canvas.width = PS3Eye.W;
  canvas.height = PS3Eye.H;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(PS3Eye.W, PS3Eye.H);
  const tracks = new Set();
  let camera = null; // promise of the stop() function while streaming
  let closing = Promise.resolve();

  function draw(raw) {
    PS3Eye.debayer(raw, image.data);
    ctx.putImageData(image, 0, 0);
  }

  function release(track) {
    if (!tracks.delete(track) || tracks.size || !camera) return;
    const stopping = camera;
    camera = null;
    closing = stopping.then((stop) => stop()).catch((e) => console.warn('PS3 Eye:', e));
  }

  function fail(error) {
    console.error('PS3 Eye:', error);
    for (const track of [...tracks]) {
      track.stop();
      track.dispatchEvent(new Event('ended'));
    }
  }

  async function videoTrack() {
    const dev = await findCamera();
    if (!dev) throw new DOMException('PS3 Eye not connected', 'NotFoundError');
    if (!camera) {
      camera = closing.then(() => PS3Eye.start(dev, draw, fail));
      camera.catch(() => { camera = null; });
    }
    await camera;

    const [track] = canvas.captureStream().getVideoTracks();
    const stop = track.stop.bind(track);
    const settings = track.getSettings.bind(track);
    Object.defineProperty(track, 'label', { get: () => LABEL });
    track.getSettings = () => ({ ...settings(), deviceId: ID, groupId: ID, width: PS3Eye.W, height: PS3Eye.H, frameRate: 30 });
    track.stop = () => { stop(); release(track); };
    tracks.add(track);
    return track;
  }

  const wantsPS3Eye = (video) => [video?.deviceId].flat()
    .flatMap((v) => (v && typeof v === 'object' ? [v.exact, v.ideal].flat() : [v]))
    .includes(ID);

  media.getUserMedia = async (constraints) => {
    if (!wantsPS3Eye(constraints?.video)) return getUserMedia(constraints);
    const stream = constraints.audio
      ? await getUserMedia({ audio: constraints.audio })
      : new MediaStream();
    try {
      stream.addTrack(await videoTrack());
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      console.error('PS3 Eye:', e);
      throw e;
    }
    return stream;
  };

  media.enumerateDevices = async () => {
    const devices = await enumerate();
    if (!(await findCamera())) return devices;
    const info = { deviceId: ID, groupId: ID, kind: 'videoinput', label: LABEL };
    return [...devices, { ...info, toJSON: () => info }];
  };

  const changed = () => media.dispatchEvent(new Event('devicechange'));
  navigator.usb.addEventListener('connect', changed);
  navigator.usb.addEventListener('disconnect', changed);

  // WebUSB needs one click to grant access; the button goes away once granted.
  addEventListener('DOMContentLoaded', async () => {
    if (await findCamera()) return;
    const button = document.createElement('button');
    button.textContent = 'Conectar PS3 Eye';
    button.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;'
      + 'padding:8px 16px;border:0;border-radius:18px;background:#1a73e8;color:#fff;cursor:pointer';
    button.onclick = async () => {
      try {
        await navigator.usb.requestDevice({ filters: [FILTER] });
        button.remove();
        changed();
      } catch (e) {
        console.warn('PS3 Eye:', e); // chooser dismissed
      }
    };
    document.body.append(button);
  });
})();
