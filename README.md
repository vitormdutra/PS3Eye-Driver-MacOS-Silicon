# PS3 Eye Webcam for Chrome

Use a PlayStation 3 Eye camera for video calls on an Apple Silicon Mac.

This project started as a native USB driver experiment and is now a **Chrome extension**: no drivers, no OBS, nothing to compile.

- Works with Google Meet, Microsoft Teams and Zoom in the browser
- 640×480 at 30 fps
- Automatic color correction, with an on/off button

Desktop apps do not see the camera.

## Install

1. Clone this repository:

   ```bash
   git clone https://github.com/vitormdutra/PS3Eye-Driver-MacOS-Silicon.git
   ```

2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension` folder.

## Use

1. Plug in the camera and open a call.
2. Click **Connect PS3 Eye** at the top of the page (only once per site).
3. Select **PS3 Eye** in the call's camera settings.

## Troubleshooting

- Reload the tab after installing or updating the extension.
- Only one tab or program can use the camera at a time.
- On a managed computer, check `chrome://policy` for rules blocking extensions or WebUSB.

## Development

Run the tests (no camera needed):

```bash
node extension/test.js
```

`capture.c` is an optional native preview window:

```bash
brew install libusb opencv pkg-config
g++ -x c++ -std=c++17 -o capture capture.c $(pkg-config --cflags --libs libusb-1.0 opencv5)
./capture
```

## Credits

- Original project by [Madalin Tatarciuc](https://github.com/madalintat/PS3Eye-Driver-MacOS-Silicon)
- Camera setup values from [PS3EYEDriver](https://github.com/inspirit/PS3EYEDriver) and the Linux `ov534` driver

## License

[Apache 2.0](LICENSE). Not affiliated with Sony.
