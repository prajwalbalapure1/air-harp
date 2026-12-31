# Air Harp

Air Harp is a virtual instrument you can play with a webcam, touch, a mouse, or a keyboard. Each string uses Karplus–Strong synthesis. Its length selects one of 24 notes from the C, D, E♭, G, A♭ scale. Faster strokes sound louder and brighter.

## Play

- **Camera** — Select **Start camera** and allow video access. Keep both hands in the frame. Pinch your thumb and index finger on each hand, pull your hands apart, then release. Swipe a fingertip through a string to pluck it.
- **Touch or mouse** — Tap or drag across the strings. Select **Draw** to add strings and **Erase** to remove them. Switch back to **Play** to resume hand tracking.
- **Keyboard** — Press **A S D F G H J K** for the first eight strings or **1–9** for up to nine. Press Ctrl+Z or Command+Z to undo an edit.

Use the sliders icon to adjust sound and visibility or clear the strings. The reset button restores the original eight strings. Refreshing the page resets the instrument.

## Publish on GitHub Pages

The site runs directly from the repository root. No build, API keys, or backend are required.

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment**, select **Deploy from a branch**.
3. Choose **main** and **/ (root)**, then **Save**.
4. When GitHub finishes publishing, use **Visit site**. Allow camera access only if you want to use gestures.

Keep the entire `vision/` folder alongside `index.html` so the camera feature can load the model. All asset paths are relative, including when the site runs in a project subdirectory.

## Local development

From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8000/). Opening the HTML file directly may prevent modules and camera access from working.

Run `npm test` with a recent version of Node.js. The tests use simulated hand data and audio buffers. Check camera input and playback on a physical device as well.

## Camera and audio

Hand tracking runs locally using MediaPipe. The app does not upload or record video and does not request microphone access. The camera stops when the page is hidden. Touch, mouse and keyboard play work without a camera.

For lower latency, try a well-lit room and your device speakers or wired headphones. Browsers without background tracking or audio processing support use the built-in fallback paths.

## Third-party assets

- MediaPipe Tasks Vision and Hand Landmarker are bundled under [the Apache License 2.0](vision/LICENSE). See [version and source information](vision/NOTICE.txt).
- DM Sans is distributed under the [SIL Open Font License](DM-Sans-LICENSE.txt).
