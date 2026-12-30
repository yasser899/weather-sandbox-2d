<div align="center">

<img src="assets/screenshots/hero_volcano_hd.jpg" alt="WCS2D — Weather Command Simulator 2D" width="100%" />

# WCS2D — Weather Command Simulator 2D

**Interactive 2D WebGL2 Fluid & Atmospheric Weather Simulation**

Simulate storms, volumetric clouds, rainfall, wet snow, sleet, graupel, and convective hail with full terrain interaction, 17 meteorological display modes, 21 interactive tools, a responsive Liquid Glass interface, Android APK, and portable PC edition.

<p>
  <a href="https://yasser899.github.io/weather-sandbox-2d/">Official Website</a>
  &middot;
  <a href="https://yasser899.github.io/weather-sandbox-2d/play.html">Play Online</a>
  &middot;
  <a href="https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-PC.zip">Download PC (v20)</a>
  &middot;
  <a href="https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-Android.apk">Download Android APK</a>
</p>

</div>

---

## Play & Download

| Edition | Platform | Package / Hosting | Link |
| :--- | :--- | :--- | :--- |
| **Official Website** | Desktop & Mobile | GitHub Pages | [yasser899.github.io/weather-sandbox-2d](https://yasser899.github.io/weather-sandbox-2d/) |
| **Play Online (Full Page)** | Modern WebGL2 Browsers | Instant (no install) | [Launch WCS2D](https://yasser899.github.io/weather-sandbox-2d/play.html) |
| **PC Desktop Edition** | Windows 10/11, macOS, Linux | 25.2 MB ZIP (build v20) | [Weather-Sandbox-2D-PC.zip](https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-PC.zip) |
| **Android APK** | Android 8.0+ | 25.4 MB APK (v1.0.0) | [Weather-Sandbox-2D-Android.apk](https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-Android.apk) |

---

## Recent Engineering Highlights

- **Build v20 (`physupg20`):** Softer cloud-occluded precipitation (rain, snow, hail), dynamic sun/shadow/fog shading on falling particles, and upgraded ground interaction (wetness, splashes, slope snow accumulation, bouncing hail).
- **Build v19 (`physupg19`):** Eliminated mobile white line/dot rendering artifacts, fixed FP16 2048 counter saturation with 64-bin reduction, and migrated lightning textures to `R8/RED`.
- **Build v18 (`physupg18`):** Fixed high-power Cloud brush NaN instability (`highp float`, safe `exp`/`pow` clamps, velocity & NaN sanitization) and enforced seamless `u = 0 / 1` horizontal wrapping across textures, physics, particles, and brush distance calculations.

---

## Project Layout

```text
weather-sandbox-2d/
├── index.html              # Official WCS2D website (GitHub Pages root)
├── play.html               # Standalone WebGL2 game entry point
├── assets/                 # Official site styles, scripts, SVG emblem & genuine screenshots
├── app.js                  # Core simulation controller, WebGL2 pipeline, UI & audio
├── lightningGenerator.js   # Background worker for procedural lightning textures
├── shaders/                # GLSL vertex/fragment shaders + unified bundle.json
├── resources/              # Textures, sprites, and audio assets
├── saves/                  # Chunked preset weather scenarios + manifest.json
├── android/                # Native Android WebView + embedded local HTTP server source
├── pc/                     # Standalone desktop launchers (Windows / macOS / Linux)
└── downloads/              # Ready-to-install PC ZIP (v20) and Android APK
```

---

## Credits & License

Built on top of the open-source [2D-Weather-Sandbox](https://github.com/niels747/2D-Weather-Sandbox) simulation engine. Released under the terms of the [LICENSE](LICENSE).
