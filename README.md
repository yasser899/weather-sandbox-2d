<div align="center">

<img src=".github/assets/banner.svg" alt="WCS2D — Weather Command Simulator 2D" width="100%" />

<br />

<p>
  <img src="https://img.shields.io/badge/Engine-WebGL2%20%2F%20GLSL-0b192c?style=for-the-badge&labelColor=050d1a&color=38bdf8" alt="WebGL2 / GLSL" />
  <img src="https://img.shields.io/badge/Build-v20%20(physupg20)-0b192c?style=for-the-badge&labelColor=050d1a&color=7dd3fc" alt="Build v20" />
  <img src="https://img.shields.io/badge/Display%20Modes-17-0b192c?style=for-the-badge&labelColor=050d1a&color=60a5fa" alt="17 Display Modes" />
  <img src="https://img.shields.io/badge/Tools-21-0b192c?style=for-the-badge&labelColor=050d1a&color=34d399" alt="21 Tools" />
  <img src="https://img.shields.io/badge/License-Open%20Source-0b192c?style=for-the-badge&labelColor=050d1a&color=94a3b8" alt="Open Source" />
</p>

<br />

<p>
  Simulate storms, volumetric clouds, rainfall, wet snow, sleet, graupel, and convective hail with full terrain interaction, 17 meteorological display modes, 21 interactive tools, a responsive Liquid Glass interface, Android APK, and portable PC edition.
</p>

<br />

<table>
  <tr>
    <td align="center" width="25%">
      <a href="https://yasser899.github.io/weather-sandbox-2d/play.html">
        <img src=".github/assets/btn_play.svg" alt="Play Online" width="230" />
      </a>
    </td>
    <td align="center" width="25%">
      <a href="https://yasser899.github.io/weather-command-simulator-2d/">
        <img src=".github/assets/btn_website.svg" alt="Official Website" width="230" />
      </a>
    </td>
    <td align="center" width="25%">
      <a href="https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-Android.apk">
        <img src=".github/assets/btn_apk.svg" alt="Download Android APK" width="230" />
      </a>
    </td>
    <td align="center" width="25%">
      <a href="https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-PC.zip">
        <img src=".github/assets/btn_pc.svg" alt="Download for PC" width="230" />
      </a>
    </td>
  </tr>
</table>

<br />

<img src=".github/assets/divider.svg" alt="" width="100%" />

<h2>Inside the Simulation</h2>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/screenshots/01_clouds_terrain.jpg" alt="Clouds and Surrounding Terrain" width="100%" />
      <br />
      <sub><b>Clouds &amp; Surrounding Terrain</b> — Convective cloud casting soft shadows and light rainfall.</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/screenshots/02_thermal_view.jpg" alt="Thermal View" width="100%" />
      <br />
      <sub><b>Thermal View</b> — Live atmospheric temperature layers and rising warm plumes.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="assets/screenshots/03_mountain_weather.jpg" alt="Mountain Weather" width="100%" />
      <br />
      <sub><b>Mountain Weather</b> — Layered clouds and rain shaft descending over mountain terrain.</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/screenshots/04_volcano_storm.jpg" alt="Volcanic Storm Cell" width="100%" />
      <br />
      <sub><b>Volcanic Storm Cell</b> — Towering convection illuminated by wildfire plumes and sun shadows.</sub>
    </td>
  </tr>
</table>

<img src=".github/assets/divider.svg" alt="" width="100%" />

<h2>Play &amp; Download</h2>

<table>
  <thead>
    <tr>
      <th align="left">Edition</th>
      <th align="left">Platform</th>
      <th align="left">Package / Hosting</th>
      <th align="left">Direct Link</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><b>Official Website</b></td>
      <td>Desktop &amp; Mobile</td>
      <td>GitHub Pages</td>
      <td><a href="https://yasser899.github.io/weather-command-simulator-2d/">yasser899.github.io/weather-command-simulator-2d</a></td>
    </tr>
    <tr>
      <td><b>Play Online (Full Page)</b></td>
      <td>Modern WebGL2 Browsers</td>
      <td>Instant (no install)</td>
      <td><a href="https://yasser899.github.io/weather-sandbox-2d/play.html">Launch WCS2D</a></td>
    </tr>
    <tr>
      <td><b>PC Desktop Edition</b></td>
      <td>Windows 10/11, macOS, Linux</td>
      <td>25.2 MB ZIP (build v20)</td>
      <td><a href="https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-PC.zip">Weather-Sandbox-2D-PC.zip</a></td>
    </tr>
    <tr>
      <td><b>Android APK</b></td>
      <td>Android 8.0+</td>
      <td>25.4 MB APK (v1.0.0)</td>
      <td><a href="https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-Android.apk">Weather-Sandbox-2D-Android.apk</a></td>
    </tr>
  </tbody>
</table>

<img src=".github/assets/divider.svg" alt="" width="100%" />

</div>

<details open>
<summary><b>Recent Engineering Highlights</b></summary>

<br />

- **Build v20 (`physupg20`):** Softer cloud-occluded precipitation (rain, snow, hail), dynamic sun/shadow/fog shading on falling particles, and upgraded ground interaction (wetness, splashes, slope snow accumulation, bouncing hail).
- **Build v19 (`physupg19`):** Eliminated mobile white line/dot rendering artifacts, fixed FP16 2048 counter saturation with 64-bin reduction, and migrated lightning textures to `R8/RED`.
- **Build v18 (`physupg18`):** Fixed high-power Cloud brush NaN instability (`highp float`, safe `exp`/`pow` clamps, velocity & NaN sanitization) and enforced seamless `u = 0 / 1` horizontal wrapping across textures, physics, particles, and brush distance calculations.

</details>

<br />

<details>
<summary><b>Project Layout</b></summary>

<br />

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

</details>

<div align="center">

<br />

<img src=".github/assets/divider.svg" alt="" width="100%" />

<sub>Built on top of the open-source <a href="https://github.com/niels747/2D-Weather-Sandbox">2D-Weather-Sandbox</a> simulation engine &middot; Released under the <a href="LICENSE">LICENSE</a></sub>

</div>
