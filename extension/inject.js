// Offers the PS3 Eye to web video calls as one more camera.
(() => {
  if (!navigator.usb || !navigator.mediaDevices) return;
  // frames without the usb permission would make every call below throw
  if (document.featurePolicy && !document.featurePolicy.allowsFeature('usb')) return;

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
  const balance = PS3Eye.whiteBalance();
  let camera = null; // promise of the stop() function while streaming
  let closing = Promise.resolve();

  function floatingButton(text, onclick) {
    const button = document.createElement('button');
    button.textContent = text;
    button.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;'
      + 'padding:8px 16px;border:0;border-radius:18px;background:#1a73e8;color:#fff;cursor:pointer';
    button.onclick = onclick;
    return button;
  }

  // color correction on/off, remembered between meetings; shown while the camera is in use
  let corrected = localStorage.getItem('ps3eye-color') !== 'off';
  const colorText = () => `PS3 Eye: correção de cor ${corrected ? 'ligada' : 'desligada'}`;
  const colorButton = floatingButton(colorText(), () => {
    corrected = !corrected;
    localStorage.setItem('ps3eye-color', corrected ? 'on' : 'off');
    colorButton.textContent = colorText();
  });

  function draw(raw) {
    PS3Eye.debayer(raw, image.data);
    if (corrected) balance(image.data);
    ctx.putImageData(image, 0, 0);
  }

  function release(track) {
    if (!tracks.delete(track) || tracks.size) return;
    colorButton.remove();
    if (!camera) return;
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
    document.body.append(colorButton);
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
    const button = floatingButton('Conectar PS3 Eye', async () => {
      try {
        await navigator.usb.requestDevice({ filters: [FILTER] });
        button.remove();
        changed();
      } catch (e) {
        console.warn('PS3 Eye:', e); // chooser dismissed
      }
    });
    document.body.append(button);
  });
})();
