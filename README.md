## Building a camera driver from scratch - PS3 Eye Camera on Mac Silicon

I wrote a blog post about the project: [building a camera driver from scratch](https://cetusian.com/projects/ps3eye_driver).

![PS3 Eye Camera](ps3eye_camera_2.jpeg)

### Steps to run the project

#### Clone the repo
```bash
 git clone https://github.com/madalintat/PS3Eye-Driver-MacOS-Silicon.git
```

#### Enter the repo
```bash
cd PS3Eye-Driver-MacOS-Silicon
```

#### Compile the driver
```bash
gcc -o ps3eye_test ps3eye_test.c -I/opt/homebrew/include/libusb-1.0 -L/opt/homebrew/lib -lusb-1.0
```

#### Run the driver
```bash
./ps3eye_test
```
#### Live video
```bash
brew install libusb opencv pkg-config
```

```bash
g++ -x c++ -std=c++17 -o capture capture.c $(pkg-config --cflags --libs libusb-1.0 opencv5)
```

```bash
./capture
```

Press `q` in the video window (or Ctrl+C) to quit.

#### Google Meet, Teams and Zoom in the browser (Chrome extension, no OBS, no compiling)
1. Close `./capture` (only one program can use the camera).
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension` folder.
3. Open the call site, click **Conectar PS3 Eye** at the top and choose the camera (once per site).
4. In the call settings, pick the **PS3 Eye** camera.

Desktop apps do not see the camera.

Test the extension logic with `node extension/test.js`.

---

##### Success: Prints device info, "Camera initialized...", and "Camera test successful!" then exits cleanly.

##### Failure: Prints an error message at any step (e.g., device not found, permission denied) and exits with return 1.

---

> Disclaimer: the driver creates the connection between the PS3 Eye camera and the Macbook device. Capturing video is a different job, but it's part of my upcoming project. Follow my [website](https://cetusian.com) for updates.
