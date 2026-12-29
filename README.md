<div align="center">

<img src="docs/assets/hero_banner.jpg" alt="Weather Sandbox 2D Banner" width="100%" />

# Weather Sandbox 2D

**Interactive 2D WebGL2 Fluid & Atmospheric Weather Simulation**

Simulate realistic storms, towering clouds, rainfall, wet snow, sleet, graupel, and convective hail with full terrain interaction, a responsive Liquid Glass interface, mobile touch support, an installable Android APK, and a standalone PC edition.

<p>
  <a href="https://yasser899.github.io/weather-sandbox-2d/">
    <img src="https://img.shields.io/badge/Play%20Now-Browser-0284c7?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Play in Browser" />
  </a>
  <a href="https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-Android.apk">
    <img src="https://img.shields.io/badge/Download-Android%20APK-16a34a?style=for-the-badge&logo=android&logoColor=white" alt="Download Android APK" />
  </a>
  <a href="https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-PC.zip">
    <img src="https://img.shields.io/badge/Download-PC%20Edition-7c3aed?style=for-the-badge&logo=windows&logoColor=white" alt="Download PC Edition" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/Engine-WebGL2%20%2F%20GLSL-1e293b?style=flat-square" alt="WebGL2" />
  <img src="https://img.shields.io/badge/Version-v1.0.0-2563eb?style=flat-square" alt="Version v1.0.0" />
  <img src="https://img.shields.io/badge/Android-8.0%2B-16a34a?style=flat-square" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/Desktop-Windows%20%7C%20macOS%20%7C%20Linux-6366f1?style=flat-square" alt="Desktop" />
</p>

</div>

---

## Play & Download

| Option | Platform | Size / Hosting | Direct Link |
| :--- | :--- | :--- | :--- |
| **Play in Browser** | Phone, Tablet & Desktop | Instant (GitHub Pages) | [**Launch Weather Sandbox 2D**](https://yasser899.github.io/weather-sandbox-2d/) |
| **Download Android APK** | Android 8.0+ (optimized for Galaxy S24 Ultra) | 25.43 MB (signed v2/v3) | [**Weather-Sandbox-2D-Android.apk**](https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-Android.apk) |
| **Download for PC** | Windows 10/11, macOS, Linux | 25.19 MB (portable) | [**Weather-Sandbox-2D-PC.zip**](https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-PC.zip) |

---

## Realistic Precipitation & Terrain Interaction

<div align="center">
  <img src="docs/assets/precipitation_showcase.jpg" alt="Snow, Rain, and Hail Showcase" width="100%" />
</div>

<br />

- **Full Precipitation Spectrum:** Distinct physics and rendering for **rain**, **freezing rain**, **dry snow**, **wet snow**, **rain–snow mix**, **sleet / ice pellets**, **graupel**, and **convective hail**.
- **Wet-Bulb & Atmospheric Profiles:** Precipitation phase responds naturally to temperature, humidity, wet-bulb temperature, and vertical atmospheric layers—including snow at 0 °C and mixed precipitation near 1–2 °C.
- **Natural Ground Interaction:** Falling rain produces subtle surface wetness, runoff, and splashes; individual snowflakes settle and accumulate across slopes and terrain contours; hailstones bounce and remain visibly distinct on the surface.
- **Seamless Cloud Merging:** Precipitating clouds blend naturally together across the entire simulation width while preserving coverage proportional to cloud size.

---

## Key Features

- **Liquid Glass & Classic UI:** Modern translucent interface with smooth animations, responsive mobile layout, safe-area support, and instant switching back to the classic UI.
- **Fast Startup Pipeline:** Single-request gzipped shader bundle (`shaders/bundle.json`), parallel WebGL2 GPU compilation and linking, preloaded textures, and chunked scenario loading.
- **Live Weather Probe:** Inspect real local temperature, wet-bulb temperature, dew point, humidity, wind, and active precipitation type and intensity directly at the probe location.
- **Preset Scenarios:** Includes 13 full-size saved weather scenarios (rights-sized into chunks for fast, reliable browser loading) plus a compact test scenario.
- **Full Audio Support:** Optimized ambient soundscapes (rain, wind, forest, beach, urban) and multi-variant thunder effects.

---

## Installation Guides

### Android APK
1. Download [**Weather-Sandbox-2D-Android.apk**](https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-Android.apk).
2. Open the downloaded file on your device and tap **Install** (allow *Install unknown apps* if prompted).
3. Launch **Weather Sandbox 2D** — runs full-screen with hardware-accelerated WebGL2 and an embedded local asset server for offline play.

### PC Desktop Edition
1. Download and extract [**Weather-Sandbox-2D-PC.zip**](https://github.com/yasser899/weather-sandbox-2d/raw/main/downloads/Weather-Sandbox-2D-PC.zip).
2. **Windows 10/11:** Double-click `Play_Weather_Sandbox_2D.bat` (opens in a standalone desktop app window with no extra installs required).
3. **macOS / Linux:** Run `./Play_Weather_Sandbox_2D.sh` from a terminal.

---

## Project Structure

```text
weather-sandbox-2d/
├── index.html              # App entry point, responsive HUD, and download bar
├── app.js                  # Core simulation controller, WebGL2 pipeline, UI & audio
├── lightningGenerator.js   # Background worker for procedural lightning textures
├── shaders/                # GLSL vertex/fragment shaders + unified bundle.json
├── resources/              # Textures, sprites, and optimized audio assets
├── saves/                  # Chunked preset weather scenarios + manifest.json
├── docs/assets/            # Promotional banners and visual showcase assets
├── android/                # Native Android WebView + embedded local HTTP server source
├── pc/                     # Standalone desktop launchers (Windows / macOS / Linux)
└── downloads/              # Ready-to-install Android APK and PC ZIP packages
```

---

## Credits & License

Built on top of the open-source [2D-Weather-Sandbox](https://github.com/niels747/2D-Weather-Sandbox) simulation engine. Released under the terms of the [LICENSE](LICENSE).
