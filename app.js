/*
This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. This program is distributed in the hope that it will be useful, but
WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
details. You should have received a copy of the GNU General Public License along
with this program. If not, see <https://www.gnu.org/licenses/>.
*/

var _mobileResDefaultApplied = false;
function updateSetupSliders()
{
  if (isMobileDevice && !_mobileResDefaultApplied && typeof simResSelX !== 'undefined') {
    _mobileResDefaultApplied = true;
    simResSelX.value = 1500;
  }

  let simResX = parseInt(simResSelX.value);
  let simResY = parseInt(simResSelY.value);
  let simHeight = parseInt(simHeightSel.value);

  let cellHeight = simHeight / simResY;
  let simWidth = cellHeight * simResX;

  document.getElementById('simWorldProperties').innerHTML = 'cellHeight: ' + cellHeight.toFixed(1) + ' m  &nbsp&nbsp&nbsp   Simulation width: ' + (simWidth / 1000).toFixed(1) + ' km';

  document.getElementById('simHeightWarning').style.display = (simHeight == 12000) ? 'none' : 'block';
  document.getElementById('simResYWarning').style.display = (simResY == 300) ? 'none' : 'block';
  document.getElementById('simResShowX').value = simResX;
  document.getElementById('simResShowY').value = simResY
  document.getElementById('simHeightShow').value = simHeight + ' m';
}

var FPS = 60.0;
const isMobileDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) <= 900);
var canvasDpr = 1.0;
function getCanvasDpr() { return Math.min(window.devicePixelRatio || 1, 2.0); }


function mixGeneric(a, b, t, {clamp = false} = {})
{
  const clampT = v => (v < 0 ? 0 : v > 1 ? 1 : v);

  if (typeof a === 'number' && typeof b === 'number') {
    const tt = clamp ? clampT(t) : t;
    return a * (1 - tt) + b * tt;
  }

  // arrays / typed arrays
  if (Array.isArray(a) || ArrayBuffer.isView(a)) {
    if (!Array.isArray(b) && !ArrayBuffer.isView(b))
      throw new TypeError('mismatched types');
    if (a.length !== b.length)
      throw new RangeError('length mismatch');
    const out = new (Array.isArray(a) ? Array : a.constructor)(a.length);
    for (let i = 0; i < a.length; i++) {
      const tt = clamp ? clampT(t[i] ?? t) : (Array.isArray(t) ? t[i] ?? t : t);
      out[i] = a[i] * (1 - tt) + b[i] * tt;
    }
    return out;
  }

  // vector-like object with same keys
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const out = {};
    for (const k of Object.keys(a)) {
      if (typeof a[k] === 'number' && typeof b[k] === 'number') {
        const tt = clamp ? clampT(t[k] ?? t) : (t && typeof t === 'object' ? (t[k] ?? t) : t);
        out[k] = a[k] * (1 - tt) + b[k] * tt;
      }
    }
    return out;
  }

  throw new TypeError('Unsupported types for mixGeneric');
}

const corsUrl = 'https://my-cors-proxy.nielsdaemen747.workers.dev/?url='; // my own proxy worker on cloudfare

async function getSoundingGraphImgUrl(url)
{
  try {
    const response = await fetch(corsUrl + encodeURIComponent(url));
    const html = await response.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const img = doc.querySelectorAll('img')[0];
    if (!img) return null;
    const src = img.getAttribute('src');
    return src ? ('https://www.meteociel.fr/' + src) : null;
  } catch (error) {
    console.error('Error fetching the data:', error);
  }
}

// Function to scrape table data from the given URL
async function scrapeTableData(url)
{
  try {
    const response = await fetch(corsUrl + encodeURIComponent(url));
    const html = await response.text();

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    // Select the rows of the main table (starting at line 51)
    const rows = doc.querySelectorAll('table:nth-of-type(2) tr:not(:first-child)');

    const tableData = [];

    rows.forEach(row => {
      const cells = row.querySelectorAll('td');
      if (cells.length < 7) return;

      const rowData = {
        alt : parseFloat(cells[0].textContent),
        p : parseFloat(cells[1].textContent),
        t : parseFloat(cells[2].textContent),
        tw : parseFloat(cells[3].textContent),
        td : parseFloat(cells[4].textContent),
        rh : parseFloat(cells[5].textContent),
        vel : parseFloat(cells[6].textContent.split(' / ')[1]),
        angle : parseFloat(cells[6].textContent.split(' / ')[0]),
      };

      const hasNaN = Object.values(rowData).some(v => Number.isNaN(v));

      if (!hasNaN) // discard if the row contains any NaN
        tableData.push(rowData);
    });
    return tableData;

  } catch (error) {
    console.error('Error fetching the data:', error);
  }
}

async function loadSounding(stationID, timeStamp)
{

  const imgMapType = 1; // 0 = large classic emagram   1 = small emagram
  const graphPageUrl = 'https://www.meteociel.fr/cartes_obs/sondage_display.php?id=' + stationID + '&map=' + imgMapType + '&date=' + timeStamp;
  const tablePageUrl = 'https://www.meteociel.fr/cartes_obs/sondage_display.php?id=' + stationID + '&map=4&date=' + timeStamp;

  const SoundingGraphImgUrl = await getSoundingGraphImgUrl(graphPageUrl);

  const soundingImgEl = document.getElementById('soundingPreview');
  if (soundingImgEl) {
    if (SoundingGraphImgUrl) {
      soundingImgEl.src = SoundingGraphImgUrl;
    } else {
      soundingImgEl.removeAttribute('src');
    }
  }

  // console.log(graphPageUrl, SoundingGraphImgUrl, tablePageUrl);

  return scrapeTableData(tablePageUrl);
}

function sampleIsInvalid(s) { return isNaN(s.t) || isNaN(s.td) || isNaN(s.vel); }

function rawSoundingToSimSounding(soundingData, simHeight, inSimSoundingRes)
{
  let soundingForSim = [];

  soundingDataIndex = soundingData.length - 1; // start from lowest datapoint

  for (let y = 0; y < inSimSoundingRes; y++) {

    const inSimAlt = y * (simHeight / sim_res_y);

    while (soundingData[soundingDataIndex]['alt'] < inSimAlt ||
           sampleIsInvalid(soundingData[soundingDataIndex])) { // go up in the sounding until the altitude matches, or is more than the in sim altitude
      soundingDataIndex--;
    }

    const sampleAboveOrEqual = soundingData[soundingDataIndex];

    const sampleBelow = soundingData[Math.min(soundingDataIndex + 1, soundingData.length - 1)];

    let s = sampleAboveOrEqual;
    if (sampleAboveOrEqual['alt'] != inSimAlt && inSimAlt >= soundingData[soundingData.length - 1].alt) {
      let a = (inSimAlt - sampleBelow['alt']) / (sampleAboveOrEqual['alt'] - sampleBelow['alt']);
      s = mixGeneric(sampleBelow, sampleAboveOrEqual, a);
    }

    // console.log(inSimAlt, sampleBelow['alt'], sampleAboveOrEqual['alt'], s);

    let twoDimentionalVel = s.vel * Math.cos(s.angle * degToRad);   // km/h

    const inSimVel = msToRawVelocity(twoDimentionalVel / 3.6);      // convert to m/s first

    soundingForSim[y] = {'t' : s.t, 'td' : s.td, 'vel' : inSimVel}; // Put the requered data in an array of objects
  }

  // console.log('soundingForSim', soundingForSim);

  return soundingForSim;
}

var stationSelector;

const presets = [
  {name : 'Summer storms in northern Italy', location : 'Milan', date : '2025-06-05', hour : 12}, {name : 'Some cells in the Netherlands', location : 'Essen', date : '2016-06-23', hour : 12},
  {name : 'Supercell in the Netherlands', location : 'De Bilt', date : '2014-06-09', hour : 12}, {name : 'Cold winter on Gotland', location : 'Gotland', date : '2025-01-03', hour : 12},
  {name : 'Spring cells in Germany', location : 'Stuttgart', date : '2021-06-09', hour : 12}, {name : 'Hot summer in Spain', location : 'Madrid', date : '2018-07-07', hour : 12},
  {name : 'Double inversion over Sicily', location : 'Sicily', date : '2021-07-14', hour : 12}, {name : 'Low base with CAPE in Rome', location : 'Rome', date : '2021-07-16', hour : 12},
  {name : 'High low level cape over mediterranean in fall', location : 'Ajaccio', date : '2025-10-23', hour : 12}
];

var startDate;
var startLatitude;

function createPresetSelect()
{
  let select = document.getElementById('presetSelect');

  //  console.log(presets);

  presets.forEach((preset, index) => {
    const option = document.createElement('option');
    option.value = index;
    option.textContent = preset.name;
    select.appendChild(option);
  });
  select.value = -1;

  select.onchange = function() {
    let preset = presets[select.selectedIndex];

    document.getElementById('datePicker').value = preset.date;

    startDate = new Date(preset.date);

    document.getElementById('hourSelector').value = preset.hour;

    stationSelector.selectedIndex = Object.keys(soundingStations).indexOf(preset.location);
    stationSelector.dispatchEvent(new Event('change', {bubbles : true}));

    prepareSounding();
  };
}

function wireExampleSaveLinks()
{
  const links = document.querySelectorAll('.example-files a[href$=".weathersandbox"]');
  let manifestPromise = null;
  const getManifest = () => {
    if (!manifestPromise) {
      manifestPromise = fetch('saves/manifest.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    }
    return manifestPromise;
  };
  links.forEach((link) => {
    if (link.dataset.wired)
      return;
    link.dataset.wired = '1';
    link.addEventListener('click', async (e) => {
      e.preventDefault();
      const href = link.getAttribute('href');
      const origText = link.textContent;
      link.style.opacity = '0.6';
      link.textContent = origText + ' (Loading...)';
      try {
        const fileName = decodeURIComponent(href.split('/').pop() || 'scenario.weathersandbox');
        const manifest = await getManifest();
        const entry = manifest[fileName];
        let blob;
        if (entry && Array.isArray(entry.parts) && entry.parts.length > 0) {
          const chunks = [];
          for (let i = 0; i < entry.parts.length; i++) {
            link.textContent = `${origText} (Loading ${i + 1}/${entry.parts.length}...)`;
            const resp = await fetch(entry.parts[i]);
            if (!resp.ok)
              throw new Error('HTTP ' + resp.status);
            chunks.push(await resp.arrayBuffer());
          }
          blob = new Blob(chunks, {type : 'application/octet-stream'});
        } else {
          const resp = await fetch(encodeURI(href));
          if (!resp.ok)
            throw new Error('HTTP ' + resp.status);
          blob = await resp.blob();
        }
        const file = new File([ blob ], fileName, {type : 'application/octet-stream'});
        try { sessionStorage.setItem('ws_last_sim', JSON.stringify({type : 'preset', href : href})); } catch (_) {}
        link.textContent = origText + ' (Starting...)';
        await loadData(file);
        link.textContent = origText;
        link.style.opacity = '';
      } catch (err) {
        console.error('Failed to load example save:', err);
        link.textContent = origText + ' (Error)';
        setTimeout(() => {
          link.textContent = origText;
          link.style.opacity = '';
        }, 2000);
      }
    });
  });
}

const soundingStations = {
  'Andoya' : {id : 1010, lat : 69.1144},
  'Lapland' : {id : 2836, lat : 67.4160},
  'Iceland' : {id : 4018, lat : 64.9631},
  'Trondheim' : {id : 1241, lat : 63.4305},
  'Helsinki' : {id : 2963, lat : 60.1699},
  'Stavanger' : {id : 1415, lat : 58.9700},
  'Gotland' : {id : 2591, lat : 57.6359},
  'North Sea' : {id : 1400, lat : 56.5333},
  'Moscow' : {id : 27730, lat : 55.7558},
  'Gdańsk' : {id : 12120, lat : 54.3520},
  'Greifswald' : {id : 10184, lat : 54.0833},
  'Norderney' : {id : 10113, lat : 53.7000},
  'Hamburg' : {id : 10035, lat : 53.5507},
  'Nottingham' : {id : 3354, lat : 52.9500},
  'Bergen(DE)' : {id : 10238, lat : 52.8092},
  'Meppen' : {id : 10304, lat : 52.7928},
  'Berlin' : {id : 10393, lat : 52.5235},
  'Warsaw' : {id : 12374, lat : 52.2297},
  'De Bilt' : {id : 6260, lat : 52.1085},
  'Essen' : {id : 10410, lat : 51.4556},
  'Wroclaw' : {id : 12425, lat : 51.1079},
  'Brussels' : {id : 6458, lat : 50.8371},
  'Meiningen' : {id : 10548, lat : 50.5678},
  'Kraków' : {id : 12575, lat : 50.0647},
  'Idar-Oberstein' : {id : 10618, lat : 49.7167},
  'Nuremberg' : {id : 10771, lat : 49.4521},
  'Paris' : {id : 7145, lat : 48.8567},
  'Stuttgart' : {id : 10739, lat : 48.7758},
  'Brest' : {id : 7110, lat : 48.3900},
  'Vienna' : {id : 11035, lat : 48.2092},
  'Altenstadt' : {id : 10954, lat : 48.3556},
  'Munich' : {id : 10868, lat : 48.1333},
  'peißenberg' : {id : 10962, lat : 47.7975},
  'Insbruck' : {id : 11120, lat : 47.2692},
  'Bern' : {id : 6610, lat : 46.9480},
  'Udine' : {id : 16045, lat : 46.0713},
  'Zagreb' : {id : 14240, lat : 45.8150},
  'Milan' : {id : 16064, lat : 45.4642},
  'Bordeaux' : {id : 7510, lat : 44.8378},
  'Bologna' : {id : 16144, lat : 44.4968},
  'Bucharest' : {id : 15420, lat : 44.4268},
  'Cuneo' : {id : 16113, lat : 44.3843},
  'Zadar' : {id : 14430, lat : 44.1194},
  'Montpellier' : {id : 7645, lat : 43.6119},
  'Barcelona' : {id : 8190, lat : 41.3851},
  'Ajaccio' : {id : 7761, lat : 41.9192},
  'Rome' : {id : 16245, lat : 41.9028},
  'Istanbul' : {id : 17064, lat : 41.0082},
  'Madrid' : {id : 8221, lat : 40.4168},
  'Sardinia' : {id : 16546, lat : 40.1209},
  'Lisbon' : {id : 8536, lat : 38.7223},
  'Athens' : {id : 16716, lat : 37.9792},
  'Sicily' : {id : 16429, lat : 37.6000},
  'Krete' : {id : 16754, lat : 35.2401},
  'Cyprus' : {id : 17607, lat : 35.1264},
  'Palestine' : {id : 40179, lat : 32.0853},
  'Cairo' : {id : 62378, lat : 30.0444},
};

function createStationSelect()
{
  let select = document.getElementById('stationSelect');

  for (const [key, value] of Object.entries(soundingStations)) {
    let option = document.createElement('option');
    option.value = value.id;
    option.innerHTML = key + ' ' + value.lat.toFixed(1) + '° N';
    select.appendChild(option);
  }
  select.value = 10868;

  select.onchange = function() {
    startLatitude = Object.values(soundingStations)[select.selectedIndex].lat;
    prepareSounding();
  };

  let datePicker = document.getElementById('datePicker');
  datePicker.onchange = function() {
    startDate = new Date(datePicker.value);
    prepareSounding();
  };

  return select;
}


// Helper actions for Restart Stage & Return to Main Menu (smooth Liquid Glass fade transition)
window.restartCurrentStage = function() {
  window.__wsSkipUnloadConfirm = true;
  try {
    const raw = sessionStorage.getItem('ws_last_sim');
    if (raw)
      sessionStorage.setItem('ws_pending_restart', raw);
    else
      sessionStorage.setItem('ws_pending_restart', JSON.stringify({type : 'fresh'}));
  } catch (_) {}
  document.body?.classList.add('ws-fade-out');
  setTimeout(() => { window.location.reload(); }, 180);
};

window.returnToMainMenu = function() {
  window.__wsSkipUnloadConfirm = true;
  try { sessionStorage.removeItem('ws_pending_restart'); } catch (_) {}
  document.body?.classList.add('ws-fade-out');
  setTimeout(() => { window.location.reload(); }, 180);
};

// Ensure the DOM is fully loaded before running the function
document.addEventListener('DOMContentLoaded', () => {
  createPresetSelect();
  wireExampleSaveLinks();
  stationSelector = createStationSelect();
  let _hasPendingRestart = false;
  try { _hasPendingRestart = !!sessionStorage.getItem('ws_pending_restart'); } catch (_) {}
  if (!_hasPendingRestart)
    prepareSounding();

  try {
    const pending = sessionStorage.getItem('ws_pending_restart');
    if (pending) {
      sessionStorage.removeItem('ws_pending_restart');
      const info = JSON.parse(pending);
      setTimeout(() => {
        if (info && info.type === 'preset' && info.href) {
          const targetLink = Array.from(document.querySelectorAll('.example-files a[href$=".weathersandbox"]'))
            .find((a) => a.getAttribute('href') === info.href);
          if (targetLink) {
            targetLink.click();
            return;
          }
        } else if (info && info.type === 'fresh') {
          if (info.rx && document.getElementById('simResSelX'))
            document.getElementById('simResSelX').value = info.rx;
          if (info.ry && document.getElementById('simResSelY'))
            document.getElementById('simResSelY').value = info.ry;
          if (info.h && document.getElementById('simHeightSel'))
            document.getElementById('simHeightSel').value = info.h;
          if (typeof updateSetupSliders === 'function')
            updateSetupSliders();
        }
        loadData();
      }, 60);
    }
  } catch (_) {}
});


var canvas;
var gl;

var clockEl;

var simDateTime;

var SETUP_MODE = false;

var loadingBar;
var cam;
var soundSystem;

const PI = 3.14159265359;
const degToRad = 0.0174533;
const radToDeg = 57.2957795;
const kmToMil = 0.62137;
const mToFt = 3.28084;

const saveFileVersionID = 263574036; // Uint32 id to check if save file is compatible

const guiControls_default = {
  vorticity : 0.005,
  dragMultiplier : 0.001, // 0.01
  wind : 0.0,
  globalEffectsStartAlt : 0,
  globalEffectsEndAlt : 10000,
  globalDrying : 0.000000, // 0.000010
  globalHeating : 0.0,
  soundingForcing : 0.0,
  sunIntensity : 1.0,
  waterTemperature : 25.0, // °C
  dynamicWaterTemperature : true,
  landEvaporation : 0.00005,
  waterEvaporation : 0.0001,
  evapHeat : 2.90,          //  Real: 2260 J/g
  meltingHeat : 0.43,       //  Real:  334 J/g
  condensationRate : 0.0050,
  waterWeight : 0.25,       // 0.50
  inactiveDroplets : 0,
  aboveZeroThreshold : 0.70, // PRECIPITATION (thin warm wisps stay dry; developed clouds precipitate evenly)
  subZeroThreshold : 0.28,   // faint cold wisps stay dry; developed snow clouds precipitate cleanly
  spawnChance : 0.00050,     // balanced for raised thresholds + onset ramp across 1500x300 & 3000x300
  snowDensity : 0.2,        // 0.3
  fallSpeed : 0.00075,
  growthRate0C : 0.0001,    // 0.0005
  growthRate_30C : 0.001,   // 0.01
  freezingRate : 0.01,
  meltingRate : 0.01,
  evapRate : 0.00028, // balanced so rain/snow/hail survive descent to the ground beneath clouds
  displayMode : 'DISP_REAL',
  wrapHorizontally : true,
  SmoothCam : true,
  camSpeed : 0.01,
  exposure : 1.0,
  timeOfDay : 9.9,
  latitude : 45.0,
  month : 6.65, // Northern hemisphere summer solstice
  sunAngle : 9.9,
  dayNightCycle : true,
  accelerateNight : true,
  greenhouseGases : 0.0010,
  waterGreenHouseEffect : 0.0023,
  IR_rate : 1.0,
  tool : 'TOOL_NONE',
  brushSize : 20,
  wholeWidth : false,
  brushIntensity : 0.01,
  allowCaves : true,
  showGraph : false,
  realDewPoint : false, // show real dew point in graph, instead of dew point with cloud water included
  enablePrecipitation : true,
  showDrops : true,
  paused : false,
  IterPerFrame : 10,
  auto_IterPerFrame : true,
  sound : true,
  dryLapseRate : 10.0,     // Real: 9.8 degrees / km
  simHeight : 12000,       // meters
  twelveHourClock : false, // only for display.  false = metric
  lengthUnit : 'LENGTH_UNIT_METRIC',
  tempUnit : 'TEMP_UNIT_C',
  windUnit : 'SPEED_UNIT_KMH',
};

var horizontalDisplayMult = 3.0; // 3.0 to cover srceen while zoomed out

var guiControls;

var displayVectorField = false;

var displayWeatherStations = true;

var sunIsUp = true;

var airplaneMode = false;

var dropletFollowID = -1;

var minShadowLight = 0.02;

var saveFileName = '';

var guiControlsFromSaveFile = null;
var datGui;

var sim_res_x;
var sim_res_y;
var sim_aspect; //  = sim_res_x / sim_res_y
var sim_height = 12000;

var cellHeight = 12000. / 300.; // guiControls.simHeight / sim_res_y;  // in meters // cell width is the same

var frameNum = 0;
var lastFrameNum = 0;

var iterNum = 0;

// global framebuffers for measurements
var frameBuff_0;
var lightFrameBuff_0;
var hydroFrameBuff_0;

var dryLapse;


const timePerIteration = 0.00008; // in hours (0.00008 = 0.288 sec, at 40m cell size that means the speed of light & sound = 138.88 m/s = 500 km/h)

var NUM_DROPLETS;
const NUM_DROPLETS_DEVIDER = 25; // 25

let hdrFBO;

let bloomFBOs = [];

let ambientLightFBOs = [];
let emittedLightFBO;

let glassSceneFBO = null;
let glassBlurFBO_A = null;
let glassBlurFBO_B = null;

var uiThemeState = {
  liquidGlass : true
};

(function initUiThemeState() {
  try {
    const saved = localStorage.getItem('ws_liquid_glass');
    if (saved === 'false')
      uiThemeState.liquidGlass = false;
  } catch (e) {}
})();

window.isLiquidGlassEnabled = function() {
  return !!uiThemeState.liquidGlass;
};

// === WCS2D Unified Hand-Drawn Scientific Line-Art Helpers (SVG + Canvas 2D) ===
const WCS_ICON_FAMILIES = {
  play: 'green', pause: 'brass', minus: 'silver', plus: 'silver', close: 'rose',
  restart: 'brass', home: 'earth', settings: 'brass', hide: 'silver', up: 'silver',
  invert: 'peri', fullwidth: 'wind', view: 'water', pan: 'silver', heat: 'warm',
  cool: 'ice', cloud: 'cloud', 'clear-cloud': 'sun', vapor: 'water', wind: 'wind',
  smoke: 'smoke', station: 'brass', 'del-probe': 'rose', land: 'earth',
  'lower-land': 'earth', sea: 'water', fire: 'fire', moist: 'green', trees: 'green',
  snow: 'ice', 'clear-snow': 'sun', urban: 'stone', runway: 'stone', industry: 'smoke',
  graph: 'teal', drops: 'water', vectors: 'wind', 'clear-probes': 'rose',
  'reset-view': 'brass', fullscreen: 'silver', glass: 'ice', plane: 'brass',
  'exit-plane': 'rose', gear: 'stone', brake: 'rose', ap: 'peri', turn: 'wind',
  cam: 'stone', engine: 'brass'
};
function wcsIconMarkup(name) {
  const fam = WCS_ICON_FAMILIES[name] || 'silver';
  return '<svg class="wcs-ico wp-' + fam + '" aria-hidden="true"><use href="#wi-' + name + '"/></svg>';
}
function wcsDrawCanvasGlyph(c, kind, cx, cy, size, color) {
  const r = (size || 10) * 0.5;
  c.save();
  c.translate(cx, cy);
  c.strokeStyle = color || '#ffffff';
  c.fillStyle = color || '#ffffff';
  c.lineWidth = Math.max(1.0, size * 0.115);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  if (kind === 'close') {
    c.moveTo(-r * 0.72, -r * 0.72); c.lineTo(r * 0.72, r * 0.72);
    c.moveTo(r * 0.72, -r * 0.72); c.lineTo(-r * 0.72, r * 0.72);
    c.stroke();
  } else if (kind === 'rain') {
    c.moveTo(-r * 0.55, -r * 0.55); c.lineTo(-r * 0.85, r * 0.55);
    c.moveTo(r * 0.1, -r * 0.75); c.lineTo(-r * 0.2, r * 0.7);
    c.moveTo(r * 0.75, -r * 0.4); c.lineTo(r * 0.45, r * 0.6);
    c.stroke();
  } else if (kind === 'snow') {
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3;
      c.moveTo(Math.cos(a) * -r * 0.88, Math.sin(a) * -r * 0.88);
      c.lineTo(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88);
    }
    c.stroke();
  } else if (kind === 'mixed') {
    c.moveTo(-r * 0.45, -r * 0.7); c.lineTo(-r * 0.72, r * 0.55);
    c.moveTo(r * 0.42, -r * 0.65); c.lineTo(r * 0.42, r * 0.65);
    c.moveTo(-r * 0.08, 0); c.lineTo(r * 0.92, 0);
    c.moveTo(r * 0.08, -r * 0.42); c.lineTo(r * 0.76, r * 0.42);
    c.stroke();
  } else if (kind === 'ice') {
    c.moveTo(0, -r * 0.88); c.lineTo(r * 0.72, 0); c.lineTo(0, r * 0.88); c.lineTo(-r * 0.72, 0); c.closePath();
    c.stroke();
    c.beginPath(); c.moveTo(-r * 0.28, -r * 0.22); c.lineTo(r * 0.28, r * 0.22); c.stroke();
  } else if (kind === 'hail') {
    c.arc(0, 0, r * 0.72, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(-r * 0.18, -r * 0.18, r * 0.2, 0, Math.PI * 2); c.fill();
  } else if (kind === 'solar') {
    c.arc(0, 0, r * 0.42, 0, Math.PI * 2); c.stroke();
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      c.moveTo(Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62);
      c.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95);
    }
    c.stroke();
  } else if (kind === 'ir') {
    for (let k = -1; k <= 1; k++) {
      const x = k * r * 0.56;
      c.moveTo(x, r * 0.82);
      c.bezierCurveTo(x - r * 0.3, r * 0.2, x + r * 0.3, -r * 0.2, x, -r * 0.82);
    }
    c.stroke();
  } else if (kind === 'moisture') {
    c.moveTo(0, -r * 0.88);
    c.bezierCurveTo(r * 0.78, 0, r * 0.72, r * 0.85, 0, r * 0.85);
    c.bezierCurveTo(-r * 0.72, r * 0.85, -r * 0.78, 0, 0, -r * 0.88);
    c.stroke();
  } else if (kind === 'sea') {
    for (let row = -1; row <= 1; row += 2) {
      const y = row * r * 0.36;
      c.moveTo(-r * 0.9, y);
      c.quadraticCurveTo(-r * 0.45, y - r * 0.42, 0, y);
      c.quadraticCurveTo(r * 0.45, y + r * 0.42, r * 0.9, y);
    }
    c.stroke();
  } else if (kind === 'temp') {
    c.moveTo(0, -r * 0.88); c.lineTo(0, r * 0.28);
    c.stroke();
    c.beginPath(); c.arc(0, r * 0.54, r * 0.36, 0, Math.PI * 2); c.fill();
    c.beginPath();
    c.moveTo(r * 0.38, -r * 0.55); c.lineTo(r * 0.68, -r * 0.55);
    c.moveTo(r * 0.38, -r * 0.12); c.lineTo(r * 0.62, -r * 0.12);
    c.stroke();
  } else if (kind === 'throttle') {
    c.moveTo(0, -r * 0.85); c.lineTo(0, r * 0.85);
    c.moveTo(-r * 0.55, -r * 0.15); c.lineTo(r * 0.55, -r * 0.15);
    c.stroke();
    c.beginPath(); c.rect(-r * 0.38, -r * 0.35, r * 0.76, r * 0.4); c.stroke();
  } else if (kind === 'gear_down') {
    for (let k = -1; k <= 1; k++) {
      const x = k * r * 0.82;
      c.moveTo(x - r * 0.28, -r * 0.42); c.lineTo(x + r * 0.28, -r * 0.42); c.lineTo(x, r * 0.45); c.closePath();
    }
    c.fill();
  }
  c.restore();
}

window.setLiquidGlassEnabled = function(enabled) {
  const on = !!enabled;
  uiThemeState.liquidGlass = on;
  try {
    localStorage.setItem('ws_liquid_glass', on ? 'true' : 'false');
  } catch (e) {}
  if (document.body) {
    document.body.classList.toggle('liquid-glass', on);
    document.body.classList.toggle('classic-ui', !on);
  }
  const introBtn = document.getElementById('introGlassToggle');
  if (introBtn) {
    introBtn.classList.toggle('active', on);
    introBtn.innerHTML = wcsIconMarkup('glass') + '<span class="wcs-lbl">' + (on ? 'Liquid Glass: ON' : 'Classic UI') + '</span>';
  }
  const hudBtn = document.getElementById('hudLiquidGlassBtn');
  if (hudBtn) {
    hudBtn.classList.toggle('active', on);
  }
  if (typeof window.syncHudFromState === 'function') {
    window.syncHudFromState();
  }
};


function clamp(num, min, max) { return Math.min(Math.max(num, min), max); }

function screenToSimX(screenX)
{
  let leftEdge = canvas.width / 2.0 - (canvas.width * cam.curZoom) / 2.0;
  let rightEdge = canvas.width / 2.0 + (canvas.width * cam.curZoom) / 2.0;
  return map_range(screenX, leftEdge, rightEdge, 0.0, 1.0) - cam.curXpos / 2.0;
}

function screenToSimY(screenY)
{
  let topEdge = canvas.height / 2.0 - ((canvas.width / sim_aspect) * cam.curZoom) / 2.0;
  let bottemEdge = canvas.height / 2.0 + ((canvas.width / sim_aspect) * cam.curZoom) / 2.0;
  return map_range(screenY, bottemEdge, topEdge, 0.0, 1.0) - (cam.curYpos / 2.0) * sim_aspect;
}

function simToScreenX(simX)
{
  simX += 0.5;
  simX /= sim_res_x;
  let leftEdge = canvas.width / 2.0 - (canvas.width * cam.curZoom) / 2.0;
  let rightEdge = canvas.width / 2.0 + (canvas.width * cam.curZoom) / 2.0;
  return map_range(simX + cam.curXpos / 2.0, 0.0, 1.0, leftEdge, rightEdge) / canvasDpr;
}

function simToScreenY(simY)
{
  simY += 0.5; // center in cell
  simY /= sim_res_y;
  let topEdge = canvas.height / 2.0 - ((canvas.width / sim_aspect) * cam.curZoom) / 2.0;
  let bottemEdge = canvas.height / 2.0 + ((canvas.width / sim_aspect) * cam.curZoom) / 2.0;
  return map_range(simY + (cam.curYpos / 2.0) * sim_aspect, 0.0, 1.0, bottemEdge, topEdge) / canvasDpr;
}

function download(filename, data)
{
  var url = URL.createObjectURL(data);
  const element = document.createElement('a');
  element.setAttribute('href', url);
  element.setAttribute('download', filename);
  element.style.display = 'none';
  document.body.appendChild(element);
  element.click();
  document.body.removeChild(element);
}

// Universal Functions

function mod(a, b)
{
  // proper modulo to handle negative numbers
  return ((a % b) + b) % b;
}

function map_range(value, low1, high1, low2, high2) { return low2 + ((high2 - low2) * (value - low1)) / (high1 - low1); }

function map_range_C(value, low1, high1, low2, high2) { return clamp(low2 + ((high2 - low2) * (value - low1)) / (high1 - low1), Math.min(low2, high2), Math.max(low2, high2)); }

// Temperature Functions

function CtoK(C) { return C + 273.15; }

function KtoC(K) { return K - 273.15; }

function CtoF(C) { return C * 1.8 + 32.0; }


function dT_saturated(dTdry, dTl)
{
  // dTl = temperature difference because of latent heat
  // if (dTl == 0.0)
  //   return dTdry;
  //  else {
  var multiplier = dTdry / (dTdry - dTl);
  return dTdry * multiplier;
  // }
}

const IR_constant = 5.670374419; // ×10−8

function IR_emitted(T)
{
  return Math.pow(T * 0.01, 4) * IR_constant; // Stefan–Boltzmann law
}

function IR_temp(IR)
{
  // inversed Stefan–Boltzmann law
  return Math.pow(IR / IR_constant, 1.0 / 4.0) * 100.0;
}

////////////// Water Functions ///////////////
const wf_devider = 250.0;
const wf_pow = 17.0;

function maxWater(Td)
{
  return Math.pow(Td / wf_devider,
                  wf_pow); // w = ((Td)/(250))^(18) // Td in Kelvin, w in grams per m^3
}

function dewpoint(W)
{
  //  if (W < 0.00001) // can't remember why this was here...
  //    return 0.0;
  //  else
  return wf_devider * Math.pow(W, 1.0 / wf_pow);
}

function relativeHumd(T, W) { return (W / maxWater(T)) * 100.0; }

// Print funtions:

function convertTempToSelectedUnit(tempC)
{
  switch (guiControls.tempUnit) {
  case 'TEMP_UNIT_C':
    return tempC;
  case 'TEMP_UNIT_F':
    return CtoF(tempC);
  case 'TEMP_UNIT_K':
    return (tempC + 273.15);
  }
}

function printTemp(tempC)
{
  let tempStr = convertTempToSelectedUnit(tempC).toFixed(1);
  switch (guiControls.tempUnit) {
  case 'TEMP_UNIT_C':
    return tempStr + '°C';
  case 'TEMP_UNIT_F':
    return tempStr + '°F';
  case 'TEMP_UNIT_K':
    return tempStr + ' K';
  }
}

function mmToIn(mm) { return mm * 0.393701; }

function msToKnots(ms) { return ms * 1.94384; };

function msToMPH(ms) { return ms * 2.23694; };

function knotsToMs(kt) { return kt * 0.514444; };

function printSnowHeight(snowHeight_cm)
{
  if (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL') {
    return mmToIn(snowHeight_cm).toFixed(1) + '"'; // inches
  } else
    return snowHeight_cm.toFixed(1) + ' cm';
}

function printSoilMoisture(soilMoisture_mm)
{
  if (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL') {
    return mmToIn(soilMoisture_mm).toFixed(1) + '"'; // inches
  } else
    return soilMoisture_mm.toFixed(1) + ' mm';
}


function printDistance(m)
{
  if (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL') {
    let miles = m * kmToMil / 1000;
    let ft = m * mToFt;
    return miles < 1.0 ? ft.toFixed(0) + ' ft' : miles.toFixed(1) + ' miles';
  } else {
    let km = m / 1000;
    return m < 1000 ? m.toFixed(0) + ' m' : km.toFixed(1) + ' km';
  }
}

function printAltitude(meters)
{
  if (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL') {
    let feet = meters * mToFt;
    return feet.toFixed() + ' ft';
  } else
    return meters.toFixed() + ' m';
}

function convertVelocityToSelectedUnit(ms)
{
  switch (guiControls.speedUnit) {
  case 'SPEED_UNIT_KMH':
    return ms * 3.6;
  case 'SPEED_UNIT_MS':
    return ms;
  case 'SPEED_UNIT_MPH':
    return msToMPH(ms);
  case 'SPEED_UNIT_KT':
    return msToKnots(ms);
  }
}

function printVelocity(ms)
{
  let velStr = convertVelocityToSelectedUnit(ms).toFixed();
  switch (guiControls.speedUnit) {
  case 'SPEED_UNIT_KMH':
    return velStr + ' km/h';
  case 'SPEED_UNIT_MS':
    return velStr + ' m/s';
  case 'SPEED_UNIT_MPH':
    return velStr + ' MPH';
  case 'SPEED_UNIT_KT':
    return velStr + ' kt';
  }
}

function printVerticalVelocity(ms)
{
  let veloStr = ms >= 0. ? '+' : '';
  let unitStr = '';

  if (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL') {
    veloStr += (ms * 196.8504).toFixed(0);
    unitStr = ' ft/m';
  } else {
    veloStr += ms.toFixed(1);
    unitStr = ' m/s';
  }
  return [ veloStr, unitStr ];
}

function rawVelocityTo_ms(vel)
{                          // Raw velocity is in cells/iteration
  vel /= timePerIteration; // convert to cells per hour
  vel *= cellHeight;       // convert to meters per hour
  vel /= 3600.0;           // convert to m/s
  return vel;
}

function msToRawVelocity(vel)
{                          // Raw velocity is in cells/iteration
  vel *= 3600;             // convert to meters per hour
  vel /= cellHeight;       // convert to cells per hour
  vel *= timePerIteration; // convert to raw (cells per iteration)
  return vel;
}

function CtoK(c) { return c + 273.15; }

function realToPotentialT(realT, y) { return realT + (y / sim_res_y) * dryLapse; }

function potentialToRealT(potentialT, y) { return potentialT - (y / sim_res_y) * dryLapse; }

function wetBulbTempC(T_C, rhPct)
{
  const RH = clamp(rhPct, 5.0, 100.0);
  const TwStull = T_C * Math.atan(0.151977 * Math.sqrt(RH + 8.313659))
                + Math.atan(T_C + RH)
                - Math.atan(RH - 1.676331)
                + 0.00391838 * Math.pow(RH, 1.5) * Math.atan(0.023101 * RH)
                - 4.686035;
  const coldApprox = T_C - (1.0 - RH * 0.01) * 1.1;
  const tBlend = clamp((T_C - (-24.0)) / 12.0, 0.0, 1.0);
  const sBlend = tBlend * tBlend * (3.0 - 2.0 * tBlend);
  return Math.min(coldApprox * (1.0 - sBlend) + TwStull * sBlend, T_C);
}


// Global Classes:

class Vec2D // simple 2D vector
{
  x;
  y;
  constructor(x = 0, y = 0)
  {
    this.x = x;
    this.y = y;
  }
  static fromAngle(angle, mag) // create vector from angle and optional magnitude
  {
    if (mag == null)
      mag = 1.0;
    let x = -Math.cos(angle) * mag;
    let y = Math.sin(angle) * mag;
    return new Vec2D(x, y);
  }

  copy() { return new Vec2D(this.x, this.y); }
  add(other)
  {
    this.x += other.x;
    this.y += other.y;
    return this;
  }
  subtract(other)
  {
    this.x -= other.x;
    this.y -= other.y;
    return this;
  }
  mult(mult)
  {
    this.x *= mult;
    this.y *= mult;
    return this;
  }
  div(div)
  {
    this.x /= div;
    this.y /= div;
    return this;
  }

  rotate(angle) // rotate vector
  {
    let newX = Math.sin(angle) * this.y + Math.cos(angle) * this.x;
    this.y = Math.cos(angle) * this.y - Math.sin(angle) * this.x;
    this.x = newX;
    return this;
  }

  mag() { return Math.sqrt(this.x * this.x + this.y * this.y); } // get magnitude of vector

  magSq() { return this.x * this.x + this.y * this.y; }          // square of magnitude

  angle()                                                        // get angle of vector
  {
    return Math.atan(this.y / -this.x);
  }
}

class FBO // wraps texture, frambuffer and info in one
{
  width;
  height;
  texelSizeX;
  texelSizeY;
  texture;
  frameBuffer;

  constructor(w, h, internalFormat, format, type, texFilter, wrapMode_S)
  {
    this.width = w;
    this.height = h;
    gl.activeTexture(gl.TEXTURE0);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, texFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, texFilter);

    if (!wrapMode_S)
      wrapMode_S = gl.CLAMP_TO_EDGE;

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode_S);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);

    this.frameBuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frameBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.0, 0.0, 0.0, 0.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    this.texelSizeX = 1.0 / this.width;
    this.texelSizeY = 1.0 / this.height;
  }

  dispose()
  {
    if (this.frameBuffer) {
      gl.deleteFramebuffer(this.frameBuffer);
      this.frameBuffer = null;
    }
    if (this.texture) {
      gl.deleteTexture(this.texture);
      this.texture = null;
    }
  }
}

class AsyncPboReader
{
  constructor(byteLength)
  {
    this.byteLength = Math.max(16, byteLength);
    this.pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.byteLength, gl.DYNAMIC_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.sync = null;
    this.pending = false;
    this.meta = null;
  }

  ensureSize(byteLength)
  {
    if (byteLength > this.byteLength) {
      this.byteLength = byteLength;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, this.byteLength, gl.DYNAMIC_READ);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
  }

  poll(dstTypedArray)
  {
    if (!this.pending || !this.sync)
      return false;
    const status = gl.clientWaitSync(this.sync, 0, 0);
    if (status === gl.WAIT_FAILED) {
      gl.deleteSync(this.sync);
      this.sync = null;
      this.pending = false;
      this.meta = null;
      return false;
    }
    if (status === gl.TIMEOUT_EXPIRED)
      return false;

    gl.deleteSync(this.sync);
    this.sync = null;
    this.pending = false;

    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, dstTypedArray);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return true;
  }

  start(x, y, w, h, format, type, byteLength, meta)
  {
    if (this.pending)
      return false;
    if (byteLength > this.byteLength)
      this.ensureSize(byteLength);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.readPixels(x, y, w, h, format, type, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    this.pending = true;
    this.meta = meta !== undefined ? meta : null;
    return true;
  }

  dispose()
  {
    if (this.sync) {
      gl.deleteSync(this.sync);
      this.sync = null;
    }
    if (this.pbo) {
      gl.deleteBuffer(this.pbo);
      this.pbo = null;
    }
    this.pending = false;
    this.meta = null;
  }
}

var halfFloatLinearFilter = null;
function getHalfFloatFilter() { return halfFloatLinearFilter !== null ? halfFloatLinearFilter : gl.LINEAR; }

function createHdrFBO()
{
  if (hdrFBO)
    hdrFBO.dispose();
  hdrFBO = new FBO(canvas.width, canvas.height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, getHalfFloatFilter());
}

function createBloomFBOs()
{
  for (let i = 0; i < bloomFBOs.length; i++) {
    bloomFBOs[i].dispose();
  }
  let res = new Vec2D(Math.max(2, canvas.width), Math.max(2, canvas.height));

  bloomFBOs.length = 0;           // empty array
  for (let i = 0; i < 100; i++) { // max bloom iterations
    let width = res.x >> i;       // right shift to devide by 2 multiple times
    let height = res.y >> i;

    //  console.log('BloomFBO', i, width, height)

    if (width < 2 || height < 2)
      break; // stop when texture resolution is 2 x 2

    let fbo = new FBO(width, height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, getHalfFloatFilter());
    bloomFBOs.push(fbo);
  }
}

function createGlassFBOs()
{
  if (glassSceneFBO)
    glassSceneFBO.dispose();
  if (glassBlurFBO_A)
    glassBlurFBO_A.dispose();
  if (glassBlurFBO_B)
    glassBlurFBO_B.dispose();

  const w = Math.max(2, canvas.width);
  const h = Math.max(2, canvas.height);
  glassSceneFBO = new FBO(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
  glassBlurFBO_A = new FBO(Math.max(2, w >> 1), Math.max(2, h >> 1), gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
  glassBlurFBO_B = new FBO(Math.max(2, w >> 2), Math.max(2, h >> 2), gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
}


function createAmbientLightFBOs()
{
  if (emittedLightFBO)
    emittedLightFBO.dispose();
  for (let i = 0; i < ambientLightFBOs.length; i++) {
    ambientLightFBOs[i].dispose();
  }
  emittedLightFBO = new FBO(sim_res_x, sim_res_y, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, getHalfFloatFilter(), gl.REPEAT);

  let res = new Vec2D(sim_res_x, sim_res_y);

  // console.log('createAmbientLightFBOs');

  ambientLightFBOs.length = 0;   // empty array
  for (let i = 0; i < 80; i++) { // max iterations
    let width = res.x >> i;      // right shift to devide by 2 multiple times
    let height = res.y >> i;

    if (width < 2 || height < 2)
      break; // stop when texture width or height is <= 2

    let fbo = new FBO(width, height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, getHalfFloatFilter(), gl.REPEAT);
    ambientLightFBOs.push(fbo);
  }
}

class Weatherstation
{
  #width = 144; // compact display size
  #height = 90;
  #mainDiv;
  #canvas;
  #c; // 2d canvas context
  #x; // position in simulation
  #y;

  #isOnLand = false;
  #isOnWater = false;

  #time;             // ISO time string of moment of last measurement
  #temperature = 0;  // °C (air)
  #wetBulb = 0;      // °C (wet-bulb)
  #groundTemp = -100; // °C (land substrate temp when on land)
  #dewpoint = 0;     // °C
  #relativeHumd = 0; // %
  #velocity = 0;     // ms
  #windX = 0;        // raw sim vx for visual rain/snow drift on probe
  #windY = 0;        // raw sim vy
  #precip = 0;       // actual local water[PRECIPITATION] at probe
  #precipType = 'NONE'; // 'NONE' | 'RAIN' | 'FREEZING_RAIN' | 'SNOW' | 'WET_SNOW' | 'MIXED' | 'SLEET' | 'GRAUPEL' | 'HAIL'
  #precipLevel = '';    // '' | 'Light' | 'Mod' | 'Heavy'
  #soilMoisture = 0; // mm
  #snowHeight = 0;   // cm
  #surfGlaze = 0;    // mm glaze ice on surface
  #surfHail = 0;     // hail accumulation on surface
  #hydroDepth = 0;   // surface water depth in simulation cells
  #airQuality = 0;   // AQI
  #waterTemperature = 0;

  #netIRpow = 0;
  #solarPower = 0;

  #chartCanvas;
  #historyChart;

  #displaySunAndIRPower;
  #lastTouchInteract = 0;

  // Reusable scratch buffers to avoid per-measurement heap allocations
  #baseBuf = new Float32Array(4 * 3);
  #waterBuf = new Float32Array(2 * 4);
  #phaseBuf = new Float32Array(2 * 4);
  #lightBuf = new Float32Array(4);
  #hydroBuf = new Float32Array(4);


  constructor(xIn, yIn)
  {
    this.#x = Math.floor(xIn);
    this.#y = Math.floor(yIn);
    this.#mainDiv = document.createElement('div');
    this.#canvas = document.createElement('canvas');
    this.#mainDiv.appendChild(this.#canvas);
    document.body.appendChild(this.#mainDiv);
    this.#canvas.height = this.#height;
    this.#canvas.width = this.#width;

    this.#mainDiv.className = 'ws-probe-container';
    this.#mainDiv.style.position = 'absolute';
    this.#mainDiv.style.zIndex = '2';
    this.#mainDiv.style.width = '0px';
    this.#mainDiv.style.height = '0px';

    this.#c = this.#canvas.getContext('2d');

    this.#canvas.style.position = 'absolute';
    this.#canvas.style.zIndex = 2; // above main canvas, below HUD drawers
    this.#canvas.style.touchAction = 'none';
    this.#canvas.style.cursor = 'pointer';

    this.#displaySunAndIRPower = false;

    let thisObj = this;
    function handlePrimaryActivate(event)
    {
      if (guiControls.tool == 'TOOL_STATION' || guiControls.tool == 'TOOL_ERASE_STATION') {
        thisObj.destroy(); // remove weather station
        event.stopPropagation();
        return;
      }
      if (guiControls.dayNightCycle == true) {
        thisObj.#chartCanvas.style.display = (thisObj.#chartCanvas.style.display == 'none') ? 'block' : 'none'; // toggle visibility of chart canvas
        event.stopPropagation();
      }
    }

    this.#canvas.addEventListener('mousedown', function(event) {
      if (performance.now() - thisObj.#lastTouchInteract < 600)
        return;
      if (event.button == 0) { // left mouse button
        handlePrimaryActivate(event);
      } else if (event.button == 2) {                                   // right mouse button
        thisObj.#displaySunAndIRPower = !thisObj.#displaySunAndIRPower; // toggle display of radiation flux
      }
    });

    this.#canvas.addEventListener('touchstart', function(event) {
      thisObj.#lastTouchInteract = performance.now();
      if (event.touches.length === 1) {
        event.preventDefault();
        handlePrimaryActivate(event);
      }
    }, {passive : false});

    this.#canvas.addEventListener('contextmenu', function(event) { event.preventDefault(); }); // Prevent the browser's context menu from appearing

    this.createChartJSCanvas();
  }

  createChartJSCanvas()
  {
    this.#chartCanvas = document.createElement('canvas');
    this.#chartCanvas.className = 'ws-chart-card';

    this.#mainDiv.appendChild(this.#chartCanvas);

    const ctx = this.#chartCanvas.getContext('2d');

    this.#chartCanvas.height = 400;
    this.#chartCanvas.width = 500;

    let style = this.#chartCanvas.style;
    style.position = 'fixed';
    style.left = '50%';
    style.top = '50%';
    style.transform = 'translate(-50%, -50%)';
    style.maxWidth = 'calc(100vw - 24px)';
    style.maxHeight = 'calc(100vh - 150px)';
    style.width = 'auto';
    style.height = 'auto';
    style.zIndex = '28';
    style.background = 'rgba(12, 22, 42, 0.92)';
    style.border = '1px solid rgba(148, 163, 184, 0.25)';
    style.borderRadius = '14px';
    style.padding = '8px';
    style.boxShadow = '0 10px 28px rgba(0, 0, 0, 0.55)';
    style.display = 'none'; // hide initially

    this.#chartCanvas.addEventListener('click', (e) => {
      e.stopPropagation();
      this.#chartCanvas.style.display = 'none';
    });


    this.#historyChart = new Chart(ctx, {
      type : 'line',
      data : {
        labels : [], // Time-based labels
        datasets : [
          {
            label : 'Temperature',
            data : [],
            backgroundColor : 'rgba(255, 0, 0, 0.9)',
            borderColor : 'rgba(255, 0, 0, 1)',
            radius : 0,
            borderWidth : 1,
            fill : false,
          },
          {
            label : 'Dew Point',
            data : [],
            backgroundColor : '#00FFFF',
            borderColor : '#00FFFF',
            radius : 0,
            borderWidth : 1,
            fill : false,
          },
          {label : 'Wind Speed', data : [], backgroundColor : '#AAAAAA', borderColor : '#AAAAAA', radius : 0, borderWidth : 1, fill : false, hidden : true},                            //
          {label : 'Air Quality', data : [], backgroundColor : '#803c00', borderColor : '#803c00', radius : 0, borderWidth : 1, fill : false, hidden : true},                           //
          {label : 'Precipitation', data : [], backgroundColor : '#0055FF', borderColor : '#0055FF', radius : 0, borderWidth : 1, fill : false, hidden : true, reallyHidden : true},    //
          {label : 'Snow Height', data : [], backgroundColor : '#FFFFFF', borderColor : '#FFFFFF', radius : 0, borderWidth : 1, fill : false, hidden : true, reallyHidden : true},      //
          {label : 'Water Temperature', data : [], backgroundColor : '#406cff', borderColor : '#406cff', radius : 0, borderWidth : 1, fill : false, hidden : true, reallyHidden : true} //
        ]
      },
      options : {
        scales : {
          x : {
            type : 'time', // Set the x-axis to use a time scale
            time : {unit : 'minute', tooltipFormat : 'HH:mm'},
            title : {
              display : true,
              color : 'white' // Make sure title color is white
            },
            ticks : {
              color : 'white' // White color for the x-axis labels
            },
            grid : {
              color : 'rgba(255, 255, 255, 0.2)' // Optional: light white for grid lines
            }
          },
          y : {
            beginAtZero : false, // Start the y-axis at 0
            ticks : {
              color : 'white'    // White color for the y-axis labels
            },
            title : {
              display : true,
              color : 'white' // Make sure title color is white
            },
            grid : {
              color : 'rgba(255, 255, 255, 0.2)' // Optional: light white for grid lines
            }
          }
        },
        plugins : {
          legend : {
            display : true,
            labels : {
              color : 'white', // White color for legend text
              font : {
                size : 14,
                family : 'Arial' // Optional: Ensure font family is set
              },
              filter : function(item, chart) { return !chart.datasets[item.datasetIndex].reallyHidden; }
            }
          }
        },
        responsive : false, // Auto rescale on canvas resize
        maintainAspectRatio : false,
        animation : false,  // Disables all animations
        normalized : true
        // parsing : false
      }
    });
  }

  updateChartJS() // add newest measurement to chart
  {
    if (this.#historyChart) {
      this.#historyChart.data.datasets[0].data.push(convertTempToSelectedUnit(this.#temperature));
      this.#historyChart.data.datasets[1].data.push(convertTempToSelectedUnit(this.#dewpoint));
      this.#historyChart.data.datasets[2].data.push(convertVelocityToSelectedUnit(this.#velocity));
      this.#historyChart.data.datasets[3].data.push(this.#airQuality);

      if (this.#isOnLand) {
        this.#historyChart.data.datasets[4].data.push(guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL' ? mmToIn(this.#soilMoisture) : this.#soilMoisture);
        this.#historyChart.data.datasets[5].data.push(guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL' ? mmToIn(this.#snowHeight) : this.#snowHeight);
      } else if (this.#isOnWater) {
        this.#historyChart.data.datasets[6].data.push(convertTempToSelectedUnit(this.#waterTemperature));
      }

      this.#historyChart.data.labels.push(this.#time);

      if (this.#historyChart.data.labels.length > 60 * 24) { // max 24 hour history. Remove the oldest data and label
        this.#historyChart.data.labels.shift();
        this.#historyChart.data.datasets.forEach(dataSet => { dataSet.data.shift(); });
      }

      if (guiControls.dayNightCycle == true) {
        if (this.#chartCanvas.style.display != 'none') // only update if visible
          this.#historyChart.update();
      } else {
        this.#chartCanvas.style.display = 'none';
      }
    }
  }

  clearChart()
  {
    this.#historyChart.data.datasets.forEach(dataSet => { dataSet.data = []; });
    this.#historyChart.data.labels = [];
    this.#historyChart.update();
  }

  destroy()
  {
    if (this.#historyChart) {
      this.#historyChart.destroy();
      this.#historyChart = null;
    }
    this.#chartCanvas?.remove();
    this.#mainDiv?.remove();
    let index = weatherStations.indexOf(this);
    if (index >= 0)
      weatherStations.splice(index, 1); // remove object from array
  }

  measure(recordHistory = true)
  {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); // basetexture
    const baseTextureValues = this.#baseBuf;
    gl.readPixels(this.#x, this.#y - 1, 1, 3, gl.RGBA, gl.FLOAT, baseTextureValues);

    let T = potentialToRealT(baseTextureValues[1 * 4 + 3], this.#y); // temperature in kelvin

    this.#temperature = KtoC(T);
    this.#windX = baseTextureValues[1 * 4 + 0];
    this.#windY = baseTextureValues[1 * 4 + 1];
    this.#velocity = rawVelocityTo_ms(Math.sqrt(Math.pow(baseTextureValues[2 * 4 + 0], 2) + Math.pow(baseTextureValues[4 + 1], 2)));

    gl.readBuffer(gl.COLOR_ATTACHMENT1); // watertexture
    const waterTextureValues = this.#waterBuf;
    gl.readPixels(this.#x, this.#y - 1, 1, 2, gl.RGBA, gl.FLOAT, waterTextureValues);

    if (waterTextureValues[4 + 0] > 1000.) { // is not air
      this.destroy();                        // remove weather station
      return;
    }

    gl.readBuffer(gl.COLOR_ATTACHMENT3); // precipPhaseTexture
    const phaseValues = this.#phaseBuf;
    gl.readPixels(this.#x, this.#y - 1, 1, 2, gl.RGBA, gl.FLOAT, phaseValues);

    if (waterTextureValues[0 + 0] > 1001.5) { // water wall
      this.#waterTemperature = KtoC(baseTextureValues[0 + 3]);
    } else {
      this.#waterTemperature = -100.;
    }

    this.#dewpoint = KtoC(dewpoint(waterTextureValues[4 + 0]));

    if (guiControls.realDewPoint) {
      this.#dewpoint = Math.min(this.#temperature, this.#dewpoint);
    }

    this.#relativeHumd = relativeHumd(T, waterTextureValues[4 + 0]);
    this.#wetBulb = wetBulbTempC(this.#temperature, Math.min(this.#relativeHumd, 100.0));

    if (guiControls.realDewPoint) {
      this.#relativeHumd = Math.min(this.#relativeHumd, 100.0);
    }


    if (waterTextureValues[0] > 1000.5 && waterTextureValues[0] < 1001.5) { // on land surface
      this.#soilMoisture = waterTextureValues[2];
      this.#snowHeight = waterTextureValues[3];
      this.#groundTemp = (waterTextureValues[1] > 150.0 && waterTextureValues[1] < 400.0) ? KtoC(waterTextureValues[1]) : this.#temperature;
      this.#surfGlaze = Math.max(0.0, phaseValues[0]);
      this.#surfHail = Math.max(0.0, phaseValues[2]);
      if (typeof hydroFrameBuff_0 !== 'undefined' && hydroFrameBuff_0 != null) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, hydroFrameBuff_0);
        gl.readBuffer(gl.COLOR_ATTACHMENT0);
        gl.readPixels(this.#x, 0, 1, 1, gl.RGBA, gl.FLOAT, this.#hydroBuf);
        this.#hydroDepth = Number.isFinite(this.#hydroBuf[0]) ? Math.max(0.0, this.#hydroBuf[0]) : 0.0;
        gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
      } else {
        this.#hydroDepth = 0.0;
      }

      if (!this.#isOnLand) {
        this.clearChart();
        this.#isOnLand = true;
        this.#isOnWater = false;
        this.#historyChart.data.datasets[4].reallyHidden = false;
        this.#historyChart.data.datasets[5].reallyHidden = false;
        this.#historyChart.data.datasets[6].reallyHidden = true;
      }

    } else if (waterTextureValues[0] > 1001.5) { // on water surface
      this.#groundTemp = -100.0;
      this.#surfGlaze = 0.0;
      this.#surfHail = 0.0;
      if (!this.#isOnWater) {
        this.clearChart();
        this.#isOnWater = true;
        this.#isOnLand = false;
        this.#historyChart.data.datasets[4].reallyHidden = true;
        this.#historyChart.data.datasets[5].reallyHidden = true;
        this.#historyChart.data.datasets[6].reallyHidden = false;
      }
    } else { // in air
      this.#groundTemp = -100.0;
      this.#surfGlaze = 0.0;
      this.#surfHail = 0.0;
      if (this.#isOnLand || this.#isOnWater) {
        this.clearChart();
        this.#isOnLand = false;
        this.#isOnWater = false;
        this.#soilMoisture = 0;
        this.#snowHeight = 0;
        this.#waterTemperature = -10.0;
        this.#historyChart.data.datasets[4].reallyHidden = true;
        this.#historyChart.data.datasets[5].reallyHidden = true;
        this.#historyChart.data.datasets[6].reallyHidden = true;
      }
    }

    // Actual local falling precipitation intensity & hydrometeor species from simulation (never fabricated)
    this.#precip = Math.max(0.0, waterTextureValues[4 + 2]);
    if (this.#precip < 0.004) {
      this.#precipType = 'NONE';
      this.#precipLevel = '';
    } else {
      const pRain = Math.max(0.0, phaseValues[4 + 0]);
      const pSnow = Math.max(0.0, phaseValues[4 + 1]);
      const pPellet = Math.max(0.0, phaseValues[4 + 2]);
      const pHail = Math.max(0.0, phaseValues[4 + 3]);
      const pSum = pRain + pSnow + pPellet + pHail;
      const cloudHere = Math.max(0.0, waterTextureValues[4 + 1]);

      if (pSum > 0.0004) {
        const wRain = pRain / pSum;
        const wSnow = pSnow / pSum;
        const wPellet = pPellet / pSum;
        const wHail = pHail / pSum;

        if (wHail >= 0.18) {
          this.#precipType = 'HAIL';
        } else if (wPellet >= 0.25) {
          this.#precipType = (wSnow < wPellet * 0.25 && cloudHere < 0.05) ? 'SLEET' : 'GRAUPEL';
        } else if (wRain >= 0.26 && wSnow >= 0.26) {
          this.#precipType = 'MIXED';
        } else if (wSnow >= 0.42) {
          const wetRatio = wRain / Math.max(wRain + wSnow, 1e-4);
          this.#precipType = (wetRatio >= 0.14 || this.#wetBulb > -0.2) ? 'WET_SNOW' : 'SNOW';
        } else if (this.#wetBulb <= 0.05 || (this.#isOnLand && this.#groundTemp <= 0.25 && this.#temperature <= 1.0)) {
          this.#precipType = 'FREEZING_RAIN';
        } else {
          this.#precipType = 'RAIN';
        }
      } else {
        // Fallback only for initial frames before phase field populates
        if (this.#wetBulb <= -0.1) {
          this.#precipType = 'SNOW';
        } else if (this.#wetBulb < 1.2) {
          this.#precipType = 'WET_SNOW';
        } else if (this.#wetBulb < 2.2) {
          this.#precipType = 'MIXED';
        } else {
          this.#precipType = 'RAIN';
        }
      }

      if (this.#precip >= 0.30) {
        this.#precipLevel = 'Heavy';
      } else if (this.#precip >= 0.08) {
        this.#precipLevel = 'Mod';
      } else {
        this.#precipLevel = 'Light';
      }
    }


    this.#airQuality = waterTextureValues[4 + 3] * 300.0; // read smoke

    gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_0);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); // light texture
    const lightTextureValues = this.#lightBuf;
    gl.readPixels(this.#x, this.#y, 1, 1, gl.RGBA, gl.FLOAT, lightTextureValues);

    this.#netIRpow = lightTextureValues[2] - lightTextureValues[3]; // IR_DOWN - IR_UP

    let directSunlight = Math.max(lightTextureValues[0] * Math.sin(guiControls.sunAngle * degToRad), 0.0);

    this.#solarPower = directSunlight;

    if (recordHistory) {
      this.#time = simDateTime.toISOString();
      this.updateChartJS(); // update chart at original history interval
    }
  }

  getXpos() { return this.#x; }

  getYpos() { return this.#y; }

  getScreenAnchor()
  {
    return {
      x : simToScreenX(this.#x),
      y : simToScreenY(this.#y),
      width : this.#width,
      height : this.#height
    };
  }

  setHidden(hidden)
  {
    this.#mainDiv.style.display = hidden ? 'none' : 'block';
    this.#chartCanvas.style.display = 'none'; // hide charts
  }

  updateCanvas()
  {
    const anchorX = simToScreenX(this.#x);
    const anchorY = simToScreenY(this.#y);
    let screenX = anchorX - this.#width / 2;
    let screenY = anchorY - this.#height;

    this.#mainDiv.style.left = screenX + 'px';
    this.#mainDiv.style.top = screenY + 'px';

    let c = this.#c;
    const w = this.#width;
    const h = this.#height;
    const midX = w * 0.5;
    const cardH = h - 14;
    const isEraseMode = (guiControls.tool == 'TOOL_ERASE_STATION');
    const pt = this.#precipType;
    const hasRain = (pt === 'RAIN' || pt === 'FREEZING_RAIN' || pt === 'MIXED');
    const hasSnow = (pt === 'SNOW' || pt === 'WET_SNOW' || pt === 'MIXED' || pt === 'GRAUPEL');
    const isIcePellet = (pt === 'SLEET' || pt === 'HAIL');

    c.clearRect(0, 0, w, h);

    // Subtle frosted readout card so readings stay legible over clouds, snow, and night skies
    const r = 8;
    c.beginPath();
    c.moveTo(r + 2, 2);
    c.lineTo(w - r - 2, 2);
    c.quadraticCurveTo(w - 2, 2, w - 2, r + 2);
    c.lineTo(w - 2, cardH - r);
    c.quadraticCurveTo(w - 2, cardH, w - r - 2, cardH);
    c.lineTo(r + 2, cardH);
    c.quadraticCurveTo(2, cardH, 2, cardH - r);
    c.lineTo(2, r + 2);
    c.quadraticCurveTo(2, 2, r + 2, 2);
    c.closePath();

    c.fillStyle = isEraseMode ? 'rgba(65, 18, 24, 0.68)' : 'rgba(10, 18, 34, 0.56)';
    c.fill();
    c.lineWidth = 1;
    if (isEraseMode) {
      c.strokeStyle = 'rgba(248, 113, 113, 0.90)';
    } else if (pt === 'HAIL') {
      c.strokeStyle = 'rgba(196, 181, 253, 0.80)';
    } else if (pt === 'FREEZING_RAIN' || pt === 'SLEET') {
      c.strokeStyle = 'rgba(103, 232, 249, 0.72)';
    } else if (hasRain) {
      c.strokeStyle = 'rgba(125, 211, 252, 0.58)';
    } else if (hasSnow) {
      c.strokeStyle = 'rgba(226, 232, 240, 0.68)';
    } else {
      c.strokeStyle = 'rgba(148, 163, 184, 0.30)';
    }
    c.stroke();

    // Subtle snow dusting or glassy freezing-rain rim on top edge of probe card
    if (pt === 'SNOW' || pt === 'WET_SNOW' || pt === 'GRAUPEL' || this.#snowHeight > 0.5) {
      const dustAmt = clamp((hasSnow ? Math.min(this.#precip * 2.2, 0.85) : 0) + Math.min(this.#snowHeight / 10.0, 0.6), 0.15, 1.0);
      c.fillStyle = (pt === 'WET_SNOW') ? `rgba(216, 232, 248, ${(0.35 + dustAmt * 0.42).toFixed(2)})` : `rgba(241, 247, 255, ${(0.35 + dustAmt * 0.45).toFixed(2)})`;
      c.beginPath();
      c.moveTo(10, 2.5);
      c.quadraticCurveTo(midX, 0.5 - dustAmt * 1.4, w - 10, 2.5);
      c.quadraticCurveTo(midX, 3.6 + dustAmt * 1.4, 10, 2.5);
      c.fill();
    } else if (pt === 'FREEZING_RAIN' || this.#surfGlaze > 0.15) {
      c.strokeStyle = 'rgba(165, 243, 252, 0.75)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(12, 2.5);
      c.lineTo(w - 12, 2.5);
      c.stroke();
    }

    // Temperature
    c.font = 'bold 13px Arial';
    c.fillStyle = '#FFFFFF';
    c.fillText(printTemp(this.#temperature), 9, 16);

    // Erase indicator badge or real local precipitation badge
    if (isEraseMode) {
      wcsDrawCanvasGlyph(c, 'close', w - 12, 11, 10, '#fca5a5');
    } else if (pt !== 'NONE') {
      let badgeGlyph = 'rain';
      let badgeCol = '#7dd3fc';
      if (pt === 'SNOW' || pt === 'WET_SNOW') {
        badgeGlyph = 'snow';
        badgeCol = (pt === 'WET_SNOW') ? '#bae6fd' : '#e2f1ff';
      } else if (pt === 'MIXED' || pt === 'GRAUPEL') {
        badgeGlyph = 'mixed';
        badgeCol = '#dbeafe';
      } else if (pt === 'FREEZING_RAIN' || pt === 'SLEET') {
        badgeGlyph = 'ice';
        badgeCol = '#67e8f9';
      } else if (pt === 'HAIL') {
        badgeGlyph = 'hail';
        badgeCol = '#e9d5ff';
      }
      wcsDrawCanvasGlyph(c, badgeGlyph, w - 58, 11, 10, badgeCol);
      c.font = '10px Arial';
      c.fillStyle = badgeCol;
      c.fillText(this.#precipLevel, w - 50, 15);
    }

    if (this.#displaySunAndIRPower) {
      c.font = '10.5px Arial';
      c.fillStyle = '#67e8f9';
      c.fillText('RH ' + this.#relativeHumd.toFixed(0) + '%  Tw ' + printTemp(this.#wetBulb), 9, 30);

      const altM = Math.max(0, this.#y * cellHeight);
      const altStr = (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL')
        ? (Math.round(altM * 3.28084) + ' ft')
        : (Math.round(altM) + ' m');

      c.fillStyle = '#FFFFFF';
      wcsDrawCanvasGlyph(c, 'solar', 14, 40, 10, '#fde68a');
      c.fillText(this.#solarPower.toFixed(0) + ' W/m²', 23, 44);
      c.save();
      c.textAlign = 'right';
      c.font = '10.5px Arial';
      c.fillStyle = '#e2e8f0';
      c.fillText('Alt ' + altStr, w - 9, 44);
      c.restore();
      if (this.#isOnLand && this.#groundTemp > -80.0) {
        c.fillStyle = '#fde68a';
        c.fillText('Tg ' + printTemp(this.#groundTemp), 9, 59);
        wcsDrawCanvasGlyph(c, 'ir', 76, 55, 10, '#fdba74');
        c.fillText(this.#netIRpow.toFixed(0), 85, 59);
      } else {
        wcsDrawCanvasGlyph(c, 'ir', 14, 55, 10, '#fdba74');
        c.fillText(this.#netIRpow.toFixed(0) + ' W/m²', 23, 59);
      }
    } else {
      c.font = '10.5px Arial';
      c.fillStyle = '#67e8f9';
      c.fillText('DP ' + printTemp(this.#dewpoint), 9, 30);

      const altM = Math.max(0, this.#y * cellHeight);
      const altStr = (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL')
        ? (Math.round(altM * 3.28084) + ' ft')
        : (Math.round(altM) + ' m');
      c.fillStyle = '#e2e8f0';
      c.fillText(printVelocity(this.#velocity), 9, 45);
      c.save();
      c.textAlign = 'right';
      c.font = '10px Arial';
      c.fillStyle = '#e2e8f0';
      c.fillText('Alt ' + altStr, w - 9, (pt !== 'NONE') ? 47 : 45);
      c.restore();

      // Show live precipitation type & intensity meter bar from actual simulation textures
      if (pt !== 'NONE') {
        let typeLabel = 'Rain';
        let barCol = '#38bdf8';
        let txtCol = '#93c5fd';
        if (pt === 'SNOW') {
          typeLabel = 'Snow';
          barCol = '#f8fafc';
          txtCol = '#e2f1ff';
        } else if (pt === 'WET_SNOW') {
          typeLabel = 'Wet Snow';
          barCol = '#bae6fd';
          txtCol = '#bae6fd';
        } else if (pt === 'MIXED') {
          typeLabel = 'Rain/Snow';
          barCol = '#7dd3fc';
          txtCol = '#dbeafe';
        } else if (pt === 'FREEZING_RAIN') {
          typeLabel = 'Frz Rain';
          barCol = '#22d3ee';
          txtCol = '#67e8f9';
        } else if (pt === 'SLEET') {
          typeLabel = 'Sleet';
          barCol = '#67e8f9';
          txtCol = '#a5f3fc';
        } else if (pt === 'GRAUPEL') {
          typeLabel = 'Graupel';
          barCol = '#e2e8f0';
          txtCol = '#f1f5f9';
        } else if (pt === 'HAIL') {
          typeLabel = 'Hail';
          barCol = '#c4b5fd';
          txtCol = '#ede9fe';
        }
        const intensityNorm = clamp(this.#precip / 0.45, 0.12, 1.0);
        c.fillStyle = txtCol;
        c.font = '9.5px Arial';
        c.fillText(typeLabel, 78, 29);
        c.fillStyle = 'rgba(148, 163, 184, 0.28)';
        c.fillRect(78, 32, 54, 3);
        c.fillStyle = barCol;
        c.fillRect(78, 32, Math.max(4, Math.round(54 * intensityNorm)), 3);
      } else if (this.#isOnLand && this.#groundTemp > -80.0) {
        // Show distinct ground temp vs air temp cleanly when on land
        c.fillStyle = '#cbd5e1';
        c.font = '9.5px Arial';
        c.fillText('Gnd ' + printTemp(this.#groundTemp), 78, 30);
      }

      if (this.#soilMoisture > 0.) {
        wcsDrawCanvasGlyph(c, 'moisture', 13, 58, 9.5, '#7dd3fc');
        c.fillStyle = '#cbd5e1';
        c.font = '10px Arial';
        c.fillText(printSoilMoisture(this.#soilMoisture), 20, 62);
      } else if (this.#waterTemperature > -1.0 && this.#waterTemperature < 60.0) {
        wcsDrawCanvasGlyph(c, 'sea', 14, 58, 10, '#60a5fa');
        c.fillStyle = '#60a5fa';
        c.font = '10px Arial';
        c.fillText(printTemp(this.#waterTemperature), 22, 62);
      }

      if (this.#snowHeight > 0.05) {
        wcsDrawCanvasGlyph(c, 'snow', 80, 58, 9.5, '#e2f1ff');
        c.fillStyle = '#f8fafc';
        c.font = '10px Arial';
        c.fillText(printSnowHeight(this.#snowHeight), 88, 62);
      } else if (this.#surfGlaze > 0.1) {
        wcsDrawCanvasGlyph(c, 'ice', 80, 58, 9.5, '#67e8f9');
        c.fillStyle = '#67e8f9';
        c.font = '10px Arial';
        c.fillText(this.#surfGlaze.toFixed(1) + 'mm', 88, 62);
      } else if (this.#surfHail > 0.2) {
        wcsDrawCanvasGlyph(c, 'hail', 80, 58, 9.5, '#e9d5ff');
        c.fillStyle = '#e9d5ff';
        c.font = '10px Arial';
        c.fillText('Hail', 88, 62);
      } else if (this.#hydroDepth > 0.012) {
        const wdMeters = this.#hydroDepth * 2.0; // human-scale hydrologic depth (1 cell ≈ 2.0 m flood/basin depth)
        const wdStr = (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL')
          ? ((wdMeters < 0.30) ? (wdMeters * 39.37).toFixed(0) + '"' : (wdMeters * 3.28084).toFixed(1) + 'ft')
          : ((wdMeters < 1.0) ? Math.round(wdMeters * 100.0) + 'cm' : wdMeters.toFixed(1) + 'm');
        wcsDrawCanvasGlyph(c, 'sea', 80, 58, 9.5, '#7dd3fc');
        c.fillStyle = '#7dd3fc';
        c.font = '10px Arial';
        c.fillText(wdStr, 88, 62);
      }
    }

    // Physical probe mast & tiny sensor cap at measurement location
    c.beginPath();
    c.moveTo(midX, cardH);
    c.lineTo(midX, h);
    c.strokeStyle = isEraseMode ? '#fca5a5' : 'rgba(241, 245, 249, 0.92)';
    c.lineWidth = 1.5;
    c.stroke();

    // Tiny sensor housing cap right on the probe mast
    c.fillStyle = isEraseMode ? '#f87171' : '#e2e8f0';
    c.beginPath();
    c.arc(midX, cardH + 4, 2.5, 0, Math.PI * 2);
    c.fill();

    // Natural visual interaction of falling precipitation with the probe mast & sensor cap
    if (pt !== 'NONE') {
      const tAnim = (iterNum % 4096) * 0.045;
      const tiltPx = clamp(this.#windX * 45.0, -7.0, 7.0);
      const count = this.#precip >= 0.30 ? 5 : (this.#precip >= 0.08 ? 4 : 2);

      if (hasRain) {
        c.strokeStyle = (pt === 'FREEZING_RAIN') ? 'rgba(165, 243, 252, 0.85)' : 'rgba(186, 230, 253, 0.72)';
        c.lineWidth = 1;
        const rCount = (pt === 'MIXED') ? Math.max(2, count - 1) : count;
        for (let k = 0; k < rCount; k++) {
          const ph = (tAnim * (1.2 + k * 0.17) + k * 0.31) % 1.0;
          const xBase = midX - 18 + k * 9 + tiltPx * ph;
          const yBase = cardH - 2 + ph * 15;
          c.beginPath();
          c.moveTo(xBase, yBase);
          c.lineTo(xBase + tiltPx * 0.25, yBase + 4.5);
          c.stroke();
        }
        // Subtle water splash glint on sensor cap
        const splashPh = (tAnim * 1.4) % 1.0;
        if (splashPh < 0.45) {
          const sr = 2.0 + splashPh * 6.0;
          c.strokeStyle = `rgba(224, 242, 254, ${(0.55 * (1.0 - splashPh / 0.45)).toFixed(2)})`;
          c.beginPath();
          c.arc(midX, cardH + 2, sr, Math.PI * 1.15, Math.PI * 1.85);
          c.stroke();
        }
      }
      if (hasSnow) {
        const sCount = (pt === 'MIXED') ? Math.max(2, count - 1) : (count + 1);
        const speedMult = (pt === 'WET_SNOW' || pt === 'GRAUPEL') ? 0.65 : 0.42;
        for (let k = 0; k < sCount; k++) {
          const ph = (tAnim * (speedMult + k * 0.07) + k * 0.27) % 1.0;
          const sway = Math.sin(ph * 6.283 + k * 1.9) * (pt === 'GRAUPEL' ? 1.2 : 3.0);
          const fx = midX - 20 + k * 8 + tiltPx * ph * 0.65 + sway;
          const fy = cardH - 1 + ph * 14;
          const rad = (pt === 'WET_SNOW' ? 1.35 : 1.05) + (k % 3) * 0.42;
          c.fillStyle = (pt === 'WET_SNOW')
            ? `rgba(214, 236, 255, ${(0.82 * Math.sin(ph * Math.PI)).toFixed(2)})`
            : `rgba(248, 250, 252, ${(0.85 * Math.sin(ph * Math.PI)).toFixed(2)})`;
          c.beginPath();
          c.arc(fx, fy, rad, 0, Math.PI * 2);
          c.fill();
        }
      }
      if (isIcePellet) {
        // Crisp falling & bouncing hailstones / sleet pellets rebounding off probe cap
        for (let k = 0; k < count; k++) {
          const ph = (tAnim * (1.35 + k * 0.21) + k * 0.37) % 1.0;
          const hx = midX - 16 + k * 8 + tiltPx * 0.45 * ph;
          const hy = cardH - 2 + ph * 15;
          const hrad = (pt === 'HAIL') ? (1.6 + (k % 3) * 0.55) : 1.15;
          c.fillStyle = (pt === 'HAIL') ? 'rgba(245, 243, 255, 0.92)' : 'rgba(186, 244, 255, 0.88)';
          c.beginPath();
          c.arc(hx, hy, hrad, 0, Math.PI * 2);
          c.fill();
        }
        // Rebounding ice stone arcing off the sensor cap
        const bPh = (tAnim * 1.65) % 1.0;
        if (bPh < 0.65) {
          const bt = bPh / 0.65;
          const bx = midX + 8 * bt;
          const by = cardH + 2 - 7 * bt + 10 * bt * bt;
          c.fillStyle = `rgba(255, 255, 255, ${(0.90 * (1.0 - bt)).toFixed(2)})`;
          c.beginPath();
          c.arc(bx, by, pt === 'HAIL' ? 1.8 : 1.2, 0, Math.PI * 2);
          c.fill();
        }
      }
    }
  }
}


let weatherStations = []; // array holding all weather stations


async function loadData(overrideFile = null)
{
  let file = overrideFile || document.getElementById('fileInput').files[0];

  if (file) {                                                    // load data from save file
    let versionBlob = file.slice(0, 4);                          // extract first 4 bytes containing version id
    let versionBuf = await versionBlob.arrayBuffer();
    let version = new Uint32Array(versionBuf)[0];                // convert to Uint32

    if (version == saveFileVersionID || version == 1939327491) { // also allow previous version, settings will not be loaded
      // check version id, only proceed if file has the right version id
      let fileArrBuf = await file.slice(4).arrayBuffer(); // slice from behind version id to
      // the end of the file
      let fileUint8Arr = new Uint8Array(fileArrBuf);        // convert to Uint8Array for pako
      let decompressed = window.pako.inflate(fileUint8Arr); // uncompress
      let dataBlob = new Blob([ decompressed ]);            // turn into blob

      let sliceStart = 0;
      let sliceEnd = 4;

      let resBlob = dataBlob.slice(sliceStart, sliceEnd); // extract first 4 bytes containing resolution
      let resBuf = await resBlob.arrayBuffer();
      resArray = new Uint16Array(resBuf);
      sim_res_x = resArray[0];
      sim_res_y = resArray[1];

      NUM_DROPLETS = (sim_res_x * sim_res_y) / NUM_DROPLETS_DEVIDER;

      saveFileName = file.name;

      if (saveFileName.includes('.')) {
        saveFileName = saveFileName.split('.').slice(0, -1).join('.'); // remove extension
      }

      console.log('loading file: ' + saveFileName);
      console.log('File versionID: ' + version);
      console.log('sim_res_x: ' + sim_res_x);
      console.log('sim_res_y: ' + sim_res_y);


      sliceStart = sliceEnd;
      sliceEnd += sim_res_x * sim_res_y * 4 * 4;
      let baseTexBlob = dataBlob.slice(sliceStart, sliceEnd);
      let baseTexBuf = await baseTexBlob.arrayBuffer();
      let baseTexF32 = new Float32Array(baseTexBuf);

      sliceStart = sliceEnd;
      sliceEnd += sim_res_x * sim_res_y * 4 * 4; // 4 * float
      let waterTexBlob = dataBlob.slice(sliceStart, sliceEnd);
      let waterTexBuf = await waterTexBlob.arrayBuffer();
      let waterTexF32 = new Float32Array(waterTexBuf);

      sliceStart = sliceEnd;
      sliceEnd += sim_res_x * sim_res_y * 4 * 1; // 4 * byte
      let wallTexBlob = dataBlob.slice(sliceStart, sliceEnd);
      let wallTexBuf = await wallTexBlob.arrayBuffer();
      let wallTexI8 = new Int8Array(wallTexBuf);

      sliceStart = sliceEnd;
      sliceEnd += NUM_DROPLETS * Float32Array.BYTES_PER_ELEMENT * 5;
      let precipArrayBlob = dataBlob.slice(sliceStart, sliceEnd);
      let precipArrayBuf = await precipArrayBlob.arrayBuffer();
      let precipArray = new Float32Array(precipArrayBuf);

      if (version == saveFileVersionID) {             // only load settings and weather stations from save file if it's the newest version with all the settings included
        sliceStart = sliceEnd;
        sliceEnd += 1 * Int16Array.BYTES_PER_ELEMENT; // one 16 bit int indicates number of weather stations
        let numWeatherStationsArrayBlob = dataBlob.slice(sliceStart, sliceEnd);
        let numWeatherStationsBuf = await numWeatherStationsArrayBlob.arrayBuffer();
        let numWeatherStations = new Int16Array(numWeatherStationsBuf)[0];

        console.log('numWeatherStations', numWeatherStations);

        sliceStart = sliceEnd;
        sliceEnd += numWeatherStations * 2 * Int16Array.BYTES_PER_ELEMENT;
        let weatherStationArrayBlob = dataBlob.slice(sliceStart, sliceEnd);
        let weatherStationBuf = await weatherStationArrayBlob.arrayBuffer();
        let weatherStationArray = new Int16Array(weatherStationBuf);


        for (i = 0; i < numWeatherStations; i++) {
          weatherStations.push(new Weatherstation(weatherStationArray[i * 2], weatherStationArray[i * 2 + 1]));
        }

        sliceStart = sliceEnd;
        let settingsArrayBlob = dataBlob.slice(sliceStart); // until end of file


        guiControlsFromSaveFile = await settingsArrayBlob.text();
      } else {
        alert('Save File from older version, settings will not be loaded');
      }

      // Sanitize loaded save buffers against NaN/Inf so corrupted values never enter GPU textures
      for (let idx = 0; idx < baseTexF32.length; idx++) {
        if (!Number.isFinite(baseTexF32[idx]))
          baseTexF32[idx] = (idx % 4 === 3) ? 288.0 : 0.0;
      }
      for (let idx = 0; idx < waterTexF32.length; idx++) {
        if (!Number.isFinite(waterTexF32[idx]))
          waterTexF32[idx] = 0.0;
      }
      for (let idx = 0; idx < precipArray.length; idx++) {
        if (!Number.isFinite(precipArray[idx]))
          precipArray[idx] = (idx % 5 === 2) ? -2.0 : 0.0;
      }

      mainScript(baseTexF32, waterTexF32, wallTexI8, precipArray);
    } else {
      // wrong id
      alert('Incompatible file!');
      document.getElementById('fileInput').value = ''; // clear file
    }
  } else {
    // no file, so create new simulation
    sim_res_x = parseInt(document.getElementById('simResSelX').value);
    sim_res_y = parseInt(document.getElementById('simResSelY').value);
    sim_height = parseInt(document.getElementById('simHeightSel').value);
    try { sessionStorage.setItem('ws_last_sim', JSON.stringify({type : 'fresh', rx : sim_res_x, ry : sim_res_y, h : sim_height})); } catch (_) {}

    NUM_DROPLETS = (sim_res_x * sim_res_y) / NUM_DROPLETS_DEVIDER;
    SETUP_MODE = true;

    mainScript(null); // run without initial textures
  }
}

function _createFallbackImage()
{
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 2;
  return c;
}

async function loadImage(url, maxRetries = 3, timeoutMs = 12000)
{
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      try {
        const resp = await fetch(url, {cache : 'no-cache', signal : controller ? controller.signal : undefined});
        if (!resp.ok)
          throw new Error('HTTP ' + resp.status);
        const blob = await resp.blob();
        if (typeof createImageBitmap === 'function') {
          const bmp = await createImageBitmap(blob);
          if (timer) clearTimeout(timer);
          return bmp;
        }
        const objUrl = URL.createObjectURL(blob);
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => { URL.revokeObjectURL(objUrl); resolve(el); };
          el.onerror = (e) => { URL.revokeObjectURL(objUrl); reject(e); };
          el.src = objUrl;
        });
        if (timer) clearTimeout(timer);
        return img;
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch (err) {
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * attempt));
      } else {
        console.warn('loadImage failed after retries, using fallback for:', url, err);
        return _createFallbackImage();
      }
    }
  }
  return _createFallbackImage();
}

class LoadingBar
{
  #loadingBar;
  #bar;
  #underBar;
  #percent;
  #description;
  #onErr;
  #onRej;

  constructor(percentIn)
  {
    if (percentIn == null)
      this.percent = 0;
    else
      this.percent = percentIn;

    // create html
    this.loadingBar = document.createElement('div');
    this.loadingBar.className = 'lg-loading-bar';
    this.bar = document.createElement('div');
    this.bar.className = 'lg-loading-fill';
    this.loadingBar.appendChild(this.bar);

    this.underBar = document.createElement('div');
    this.underBar.className = 'lg-loading-text';
    this.loadingBar.appendChild(this.underBar);

    this.loadingBar.style.width = '100%';
    this.loadingBar.style.height = '100px';
    this.loadingBar.style.color = 'white';
    this.loadingBar.style.textAlign = 'center';
    this.loadingBar.style.lineHeight = '50px';
    this.loadingBar.style.backgroundColor = 'gray';
    this.loadingBar.style.top = '50%';
    this.loadingBar.style.left = '0';
    this.loadingBar.style.transform = 'translateY(-50%)';
    this.loadingBar.style.position = 'fixed';
    this.loadingBar.style.zIndex = '20';

    this.underBar.style.width = '100%';
    this.underBar.style.height = '50px';
    this.underBar.style.backgroundColor = 'black';

    this.bar.style.height = '50px';

    this.bar.style.backgroundColor = 'green';
    this.bar.style.fontSize = '20px';

    this.#update();

    document.body.appendChild(this.loadingBar);

    // Surface any uncaught startup error directly on the loading bar instead of freezing silently
    this.#onErr = (ev) => {
      if (this.loadingBar && this.loadingBar.parentNode) {
        this.showError('Startup error: ' + (ev.message || ev.error || 'Unknown error'));
      }
    };
    this.#onRej = (ev) => {
      if (this.loadingBar && this.loadingBar.parentNode) {
        const reason = ev.reason;
        this.showError('Startup error: ' + (reason && reason.message ? reason.message : String(reason)));
      }
    };
    window.addEventListener('error', this.#onErr);
    window.addEventListener('unhandledrejection', this.#onRej);
  }

  async add(num, text)
  {
    this.percent += num;
    this.description = text;
    await this.#update();
  }

  async set(num, text)
  {
    this.percent = num;
    this.description = text;
    await this.#update();
  }

  async showError(error)
  {
    this.bar.style.backgroundColor = '#c0392b';
    this.description = String(error || 'Unknown error');
    this.underBar.style.lineHeight = '1.3';
    this.underBar.style.height = 'auto';
    this.underBar.style.padding = '8px 12px';
    await this.#update();
  }

  #update()
  {
    const pct = Math.max(0, Math.min(100, Math.round(this.percent)));
    this.bar.style.width = pct + '%';
    this.bar.innerHTML = pct + ' %';
    this.underBar.innerHTML = this.description || '';
    // Yield via macrotask (never stall on throttled/paused mobile requestAnimationFrame)
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  remove()
  {
    if (this.#onErr) window.removeEventListener('error', this.#onErr);
    if (this.#onRej) window.removeEventListener('unhandledrejection', this.#onRej);
    if (this.loadingBar && this.loadingBar.parentNode) {
      this.loadingBar.parentNode.removeChild(this.loadingBar);
    }
  }
}


function setLoadingBar()
{
  return new Promise((resolve) => {
    var element = document.getElementById('IntroScreen');
    if (element && element.parentNode)
      element.parentNode.removeChild(element); // remove introscreen div
    var navEl = document.querySelector('.main-nav');
    if (navEl && navEl.parentNode)
      navEl.parentNode.removeChild(navEl); // remove top nav bar during simulation

    document.body.style.backgroundColor = 'black';

    loadingBar = new LoadingBar(1);

    setTimeout(() => { resolve(); }, 0);
  });
}

var soundingData;

async function prepareSounding()
{
  const dateSel = document.getElementById('datePicker');
  const date = new Date(dateSel.value);
  let epochTime = Math.floor(date.getTime() / 1000);

  const hourSelector = document.getElementById('hourSelector');
  const hour = hourSelector.options[hourSelector.selectedIndex].value;

  epochTime += hour * 3600;

  soundingData = await loadSounding(stationSelector.options[stationSelector.selectedIndex].value, epochTime);
}

async function mainScript(initialBaseTex, initialWaterTex, initialWallTex, initialRainDrops)
{


  await setLoadingBar();

  // Start fetching shader bundle + texture images immediately in background while UI initializes
  const _preloadedShaderBundlePromise = fetch('shaders/bundle.json?v=physupg48', {cache : 'no-store'})
    .then((r) => r.ok ? r.json() : null)
    .catch(() => null);
  const _preloadedImagesPromise = Promise.all([
    loadImage('resources/img/noise_texture.jpg'),
    loadImage('resources/img/A380.png'),
    loadImage('resources/img/A380_R.png'),
    loadImage('resources/img/A380_gear.png'),
    loadImage('resources/img/surfaceTextureMap.png'),
    loadImage('resources/img/ColorScales.png'),
  ]);

  let lastSaveTime = new Date();

  class Camera
  {
    #spring = 0.02;   // 0.02
    #damp = 0.70;     // 0.70
    wrapHorizontally; // bool
    smooth;           // bool
    curXpos;
    curXposLin;
    curYpos;
    curZoom;
    tarXpos;
    tarYpos;
    tarZoom;
    #Xvel;
    #Yvel;
    #Zvel;

    constructor()
    {
      this.curXpos = 0;
      this.curXposLin = 0;
      this.curYpos = -0.5 + sim_res_y / sim_res_x; // viewYpos = -0.5 + sim_res_y / sim_res_x;// match bottem of sim area to bottem of screen
      this.curZoom = 1.0001;
      this.tarXpos = 0;
      this.tarYpos = -0.5 + sim_res_y / sim_res_x;
      this.tarZoom = 1.0001;
      this.wrapHorizontally = true;
      this.smooth = true;
      this.#Xvel = 0;
      this.#Yvel = 0;
      this.#Zvel = 0;
    }

    center()
    {
      this.tarXpos = this.curXpos = this.curXposLin = 0.0;
      const sAspect = sim_aspect || (sim_res_x / sim_res_y);
      const cAspect = (typeof canvas_aspect === 'number' && canvas_aspect > 0) ? canvas_aspect : (window.innerWidth / Math.max(1, window.innerHeight));
      const compact = isMobileDevice || window.innerWidth <= 960;

      // On portrait/narrow screens, zoom in so the troposphere is large and directly paintable instead of a tiny thin strip
      let targetZoom = 1.0001;
      if (cAspect < 1.0) {
        targetZoom = Math.max(1.0001, (sAspect / cAspect) * 0.56);
      } else if (compact && sAspect / cAspect > 1.8) {
        targetZoom = Math.max(1.0001, (sAspect / cAspect) * 0.62);
      }

      // Align ground (simY = 0) cleanly above the bottom dock on mobile/compact screens, or at bottom on desktop
      const targetBottomNdc = compact ? -0.78 : -1.0;
      const targetY = (1.0 / sAspect) + targetBottomNdc / (targetZoom * cAspect);

      this.tarZoom = this.curZoom = targetZoom;
      this.tarYpos = this.curYpos = clamp(targetY, -4.0, 2.0);
      this.#Xvel = 0;
      this.#Yvel = 0;
      this.#Zvel = 0;
    }

    changeCurXpos(change)
    {
      this.curXposLin = this.curXposLin + change;
      this.curXpos = mod(this.curXposLin + 1.0, 2.0) - 1.0;
    }

    setPosition(x, y, zoom)
    {
      this.curXpos = this.tarXpos = x;
      this.curYpos = this.tarYpos = y;

      if (zoom)
        this.curZoom = this.tarZoom = zoom;
    }

    move()
    {
      let xDif = this.tarXpos - this.curXposLin;
      let yDif = this.tarYpos - this.curYpos;
      let zoomDif = this.tarZoom - this.curZoom;
      if (this.smooth) {
        this.#Xvel += xDif * this.#spring;
        this.#Xvel *= this.#damp;
        this.changeCurXpos(this.#Xvel);

        this.#Yvel += yDif * this.#spring;
        this.#Yvel *= this.#damp;
        this.curYpos += this.#Yvel;

        this.#Zvel += zoomDif * this.#spring;
        this.#Zvel *= this.#damp;
        this.curZoom += this.#Zvel;
      } else {
        this.changeCurXpos(xDif);
        this.curYpos += yDif;
        this.curZoom += zoomDif;
      }

      if (guiControls.sound && !guiControls.paused) {
        soundSystem.updateAmbientSound(this.curXpos, this.curYpos, this.curZoom);
      }
    }

    changeViewZoom(change)
    {
      this.tarZoom *= 1.0 + change;

      let minZoom = 0.5;
      let maxZoom = 35.0 * sim_aspect;

      if (this.tarZoom > maxZoom) {
        this.tarZoom = maxZoom;
        return false;
      } else if (this.tarZoom < minZoom) {
        this.tarZoom = minZoom;
        return false;
      } else {
        return true;
      }
    }

    changeViewXpos(change)
    {
      this.tarXpos += change;
      if (!this.wrapHorizontally)
        this.tarXpos = clamp(this.tarXpos, -0.99, 0.99);
    }

    changeViewYpos(change) { this.tarYpos = clamp(this.tarYpos + change, -4.0, 2.0); }

    zoomAtMousePos(delta)
    {
      let oldZoom = this.tarZoom;
      if (cam.changeViewZoom(delta)) {
        let newZoom = this.tarZoom;
        let zoomFactor = (1.0 / oldZoom) - (1.0 / newZoom);
        let ndcX = (mouseX / canvas.width) * 2.0 - 1.0;
        let ndcY = 1.0 - (mouseY / canvas.height) * 2.0;
        this.changeViewXpos(-ndcX * zoomFactor);
        this.changeViewYpos(-ndcY * zoomFactor / canvas_aspect);
      }
    }
  }

  cam = new Camera();

  class JetEngineSoundGenerator
  {
    constructor(ctx, outputNode) {
      this.audioCtx = ctx;
      this.outputNode = outputNode || ctx.destination;
      this.started = false;
    }

    createNoiseBuffer(seconds, mode = 'pink')
    {
      const sr = this.audioCtx.sampleRate;
      const len = Math.max(sr, Math.floor(seconds * sr));
      const buf = this.audioCtx.createBuffer(2, len, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        if (mode === 'brown') {
          let last = 0.0;
          for (let i = 0; i < len; i++) {
            const w = Math.random() * 2.0 - 1.0;
            last = (last + 0.02 * w) / 1.02;
            d[i] = last * 3.4;
          }
        } else {
          // Paul Kellet pink-noise filter (warm natural rushing air, zero harsh hiss)
          let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
          for (let i = 0; i < len; i++) {
            const w = Math.random() * 2.0 - 1.0;
            b0 = 0.99886 * b0 + w * 0.0555179;
            b1 = 0.99332 * b1 + w * 0.0750759;
            b2 = 0.96900 * b2 + w * 0.1538520;
            b3 = 0.86650 * b3 + w * 0.3104856;
            b4 = 0.55000 * b4 + w * 0.5329522;
            b5 = -0.7616 * b5 - w * 0.0168980;
            d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
            b6 = w * 0.115926;
          }
        }
        // Short seamless crossfade wrap
        const fade = Math.min(2048, Math.floor(len * 0.05));
        for (let i = 0; i < fade; i++) {
          const t = i / fade;
          d[i] = d[i] * t + d[len - fade + i] * (1.0 - t);
        }
      }
      return buf;
    }

    start()
    {
      if (this.started)
        return;
      this.started = true;
      const ctx = this.audioCtx;

      // 1. Deep jet combustion rumble (brown noise -> warm lowpass)
      this.rumbleSrc = ctx.createBufferSource();
      this.rumbleSrc.buffer = this.createNoiseBuffer(8, 'brown');
      this.rumbleSrc.loop = true;
      this.rumbleFilter = ctx.createBiquadFilter();
      this.rumbleFilter.type = 'lowpass';
      this.rumbleFilter.frequency.value = 140;
      this.rumbleFilter.Q.value = 0.7;
      this.rumbleGain = ctx.createGain();
      this.rumbleGain.gain.value = 0.0;

      // 2. Turbulent exhaust roar (pink noise -> gentle moving lowpass/shelf)
      this.roarSrc = ctx.createBufferSource();
      this.roarSrc.buffer = this.createNoiseBuffer(10, 'pink');
      this.roarSrc.loop = true;
      this.roarFilter = ctx.createBiquadFilter();
      this.roarFilter.type = 'lowpass';
      this.roarFilter.frequency.value = 420;
      this.roarFilter.Q.value = 0.55;
      this.roarGain = ctx.createGain();
      this.roarGain.gain.value = 0.0;

      // 3. Soft bypass fan breath (band-limited airflow, NOT an 8-bit sine beep!)
      this.fanSrc = ctx.createBufferSource();
      this.fanSrc.buffer = this.createNoiseBuffer(7, 'pink');
      this.fanSrc.loop = true;
      this.fanFilter = ctx.createBiquadFilter();
      this.fanFilter.type = 'bandpass';
      this.fanFilter.frequency.value = 680;
      this.fanFilter.Q.value = 2.6;
      this.fanGain = ctx.createGain();
      this.fanGain.gain.value = 0.0;

      // Soft analog-style saturation keeps loud flybys warm instead of clipping
      this.shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i / 127.5) - 1.0;
        curve[i] = Math.tanh(x * 1.45);
      }
      this.shaper.curve = curve;

      this.pan = ctx.createStereoPanner();
      this.mix = ctx.createGain();
      this.mix.gain.value = 0.0;

      this.rumbleSrc.connect(this.rumbleFilter).connect(this.rumbleGain).connect(this.shaper);
      this.roarSrc.connect(this.roarFilter).connect(this.roarGain).connect(this.shaper);
      this.fanSrc.connect(this.fanFilter).connect(this.fanGain).connect(this.shaper);
      this.shaper.connect(this.mix).connect(this.pan).connect(this.outputNode);

      this.rumbleSrc.start();
      this.roarSrc.start();
      this.fanSrc.start();
    }

    update(N1, dist, horizontalAngle)
    {
      if (!this.started)
        return;
      const t = this.audioCtx.currentTime;
      const n = clamp(Number.isFinite(N1) ? N1 : 0, 0.0, 1.3);
      const tau = 0.08;

      this.rumbleFilter.frequency.setTargetAtTime(95 + n * 240, t, tau);
      this.roarFilter.frequency.setTargetAtTime(220 + n * 1600, t, tau);
      this.fanFilter.frequency.setTargetAtTime(420 + n * 1550, t, tau);

      this.rumbleGain.gain.setTargetAtTime(Math.sqrt(n) * 0.95, t, tau);
      this.roarGain.gain.setTargetAtTime(Math.pow(n, 0.85) * 0.58, t, tau);
      this.fanGain.gain.setTargetAtTime(Math.min(n, 0.8) * 0.24, t, tau);

      const safeDist = Math.max(dist + 40.0, 40.0);
      const atten = clamp(160.0 / safeDist, 0.0, 1.0);
      this.pan.pan.setTargetAtTime(clamp(-horizontalAngle / 90.0, -1.0, 1.0), t, tau);
      this.mix.gain.setTargetAtTime(atten * 0.55, t, tau);
    }

    mute()
    {
      if (this.mix && this.audioCtx)
        this.mix.gain.setTargetAtTime(0.0, this.audioCtx.currentTime, 0.06);
    }

    stop()
    {
      if (!this.started)
        return;
      this.started = false;
      try {
        this.mix.gain.setTargetAtTime(0.0, this.audioCtx.currentTime, 0.04);
        this.rumbleSrc.stop(this.audioCtx.currentTime + 0.1);
        this.roarSrc.stop(this.audioCtx.currentTime + 0.1);
        this.fanSrc.stop(this.audioCtx.currentTime + 0.1);
      } catch (_) {}
    }
  }

  class SoundSystem
  {
    audioCtx;
    jetEngineSound;

    thunderCCSounds = [];
    thunderCGSounds = [];

    urban_sound;
    forest_sound;
    beach_sound;
    rain_sound;
    wind_sound;


    constructor()
    {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      // Mastering dynamics compressor prevents harsh digital clipping during loud storms/thunder
      this.masterComp = this.audioCtx.createDynamicsCompressor();
      this.masterComp.threshold.value = -14;
      this.masterComp.knee.value = 18;
      this.masterComp.ratio.value = 4.0;
      this.masterComp.attack.value = 0.012;
      this.masterComp.release.value = 0.22;
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.value = 0.92;
      this.masterComp.connect(this.masterGain).connect(this.audioCtx.destination);

      this.jetEngineSound = new JetEngineSoundGenerator(this.audioCtx, this.masterComp);
      this._ambientFrameCounter = 0;
      this._wallBuf = new Int32Array(4 * 200);
      this._baseBuf = new Float32Array(4);
      this._waterBuf = new Float32Array(4);
      this._wallPbo = new AsyncPboReader(4 * 200 * 4);
      this._basePbo = new AsyncPboReader(16);
      this._waterPbo = new AsyncPboReader(16);

      // Tiny organic filtered glass-tap buffer (zero 8-bit sine beep!)
      const tapLen = Math.floor(this.audioCtx.sampleRate * 0.022);
      this._uiTapBuf = this.audioCtx.createBuffer(1, tapLen, this.audioCtx.sampleRate);
      const tapData = this._uiTapBuf.getChannelData(0);
      for (let i = 0; i < tapLen; i++) {
        const env = Math.exp(-i / (tapLen * 0.22));
        tapData[i] = (Math.random() * 2.0 - 1.0) * env;
      }

      const resumeAudio = () => {
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
      };
      window.addEventListener('touchstart', resumeAudio, {passive : true});
      window.addEventListener('pointerdown', resumeAudio, {passive : true});
      window.addEventListener('mousedown', resumeAudio, {passive : true});
      window.addEventListener('keydown', resumeAudio, {passive : true});

      // load real field-recorded sound files asynchronously
      this.loadThunderSounds('cc', 13).then(buffers => { this.thunderCCSounds = buffers; }).catch(() => {});
      this.loadThunderSounds('cg', 13).then(buffers => { this.thunderCGSounds = buffers; }).catch(() => {});

      this.loadSound('urban.m4a').then(buffer => { this.urban_sound = this.playLoop(buffer, 0.0); }).catch(() => {});
      this.loadSound('forest.mp3').then(buffer => { this.forest_sound = this.playLoop(buffer, 0.0); }).catch(() => {});
      this.loadSound('beach.mp3').then(buffer => { this.beach_sound = this.playLoop(buffer, 0.0); }).catch(() => {});
      this.loadSound('rain.m4a').then(buffer => { this.rain_sound = this.playLoop(buffer, 0.0); }).catch(() => {});
      this.loadSound('wind.m4a').then(buffer => { this.wind_sound = this.playLoop(buffer, 0.0); }).catch(() => {});
    }

    playUiTick(pitch = 1.0)
    {
      if (!this.audioCtx || this.audioCtx.state !== 'running' || !this._uiTapBuf)
        return;
      if (typeof guiControls !== 'undefined' && guiControls && !guiControls.sound)
        return;
      const src = this.audioCtx.createBufferSource();
      src.buffer = this._uiTapBuf;
      src.playbackRate.value = clamp(pitch, 0.7, 1.4);
      const bp = this.audioCtx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800 * pitch;
      bp.Q.value = 1.4;
      const g = this.audioCtx.createGain();
      g.gain.value = 0.045;
      src.connect(bp).connect(g).connect(this.masterComp);
      src.start();
    }

    async loadSound(url)
    {
      const resp = await fetch('resources/sounds/' + url);
      const arrayBuffer = await resp.arrayBuffer();
      return await this.audioCtx.decodeAudioData(arrayBuffer);
    }

    async loadThunderSounds(name, num)
    {
      const soundPromises = [];
      for (let i = 1; i <= num; i++) {
        const filename = name + `${i}.m4a`;
        soundPromises.push(this.loadSound(filename));
      }
      return await Promise.all(soundPromises);
    }

    soundThunder(x, y, intensity)
    {
      let camXnorm = 1. - (cam.curXpos + 1.0) / 2.0;

      let camDistFromSim = cellHeight * sim_res_x * 0.5 / cam.curZoom; // asuming 90° HFOV

      let camHorDistFromStrike = (x - camXnorm) * cellHeight * sim_res_x;

      let vecStrikeToCam = new Vec2D(camDistFromSim, camHorDistFromStrike);

      let distance = vecStrikeToCam.mag();

      let leftRightBalance = -vecStrikeToCam.angle();

      // Speed of sound ≈ 343 m/s
      let soundDelay = distance / 343;                                            // in seconds

      let simTimeMult = timePerIteration * guiControls.IterPerFrame * Math.max(FPS, 1) * 3600;

      soundDelay /= Math.max(simTimeMult, 0.001);

      let soundArray = intensity > 1.0 ? this.thunderCGSounds : this.thunderCCSounds;
      if (!soundArray || soundArray.length === 0)
        return;
      let randomThunderSound = soundArray[Math.floor(Math.random() * soundArray.length)];
      // Physical atmospheric air absorption: distant thunder rolls deep low-frequency, close cracks stay crisp
      const airCutoffHz = clamp(14000 / (1.0 + Math.pow(distance * 0.00028, 1.35)), 900, 14000);
      this.playOnce(randomThunderSound, intensity / Math.max(distance * 0.001, 0.12), leftRightBalance, soundDelay, airCutoffHz);
    }

    playOnce(buffer, volume = 1, leftRightBalance = 0, delay = 0, lowpassHz = 16000)
    {
      if (!buffer || !this.audioCtx || this.audioCtx.state === 'suspended')
        return;
      const src = this.audioCtx.createBufferSource();
      const filter = this.audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = clamp(lowpassHz, 400, 18000);
      filter.Q.value = 0.6;
      const gain = this.audioCtx.createGain();
      const pan = this.audioCtx.createStereoPanner();
      src.buffer = buffer;
      src.loop = false;
      gain.gain.value = Number.isFinite(volume) ? clamp(volume, 0, 1.8) : 0;
      pan.pan.value = clamp(Number.isFinite(leftRightBalance) ? leftRightBalance : 0, -1., 1.);
      src.connect(filter).connect(gain).connect(pan).connect(this.masterComp);
      src.start(this.audioCtx.currentTime + Math.max(0, delay));
    }

    playLoop(buffer, volume = 1, leftRightBalance = 0)
    {
      if (!buffer || !this.audioCtx)
        return null;
      const src = this.audioCtx.createBufferSource();
      const gain = this.audioCtx.createGain();
      const pan = this.audioCtx.createStereoPanner();
      src.buffer = buffer;
      src.loop = true;
      gain.gain.value = volume;
      pan.pan.value = clamp(leftRightBalance, -1., 1.);
      src.connect(gain).connect(pan).connect(this.masterComp);
      src.start();
      return {gain : gain.gain, pan : pan.pan};
    }

    updateAmbientSound(Xpos, Ypos, zoom)
    {
      let camDistFromSim = cellHeight * sim_res_x * 0.5 / zoom; // asuming 90° HFOV

      // Stage 3: Complete async rain water readback (zero GPU stall)
      if (this._waterPbo.pending && this._waterPbo.poll(this._waterBuf)) {
        const m = this._waterPbo.meta;
        let rainVolume = Math.pow(Math.max(0, this._waterBuf[2] * 0.5), 0.5);
        rainVolume *= map_range_C(m.tempC, 0., 3., 0., 1.); // rain sound fades as temperature approaches 0 (wet snow)
        rainVolume *= m.distVolumeMult;
        this.setSoundGainAndPan(this.rain_sound, rainVolume);
      }

      // Stage 2: Complete async base wind/temp readback and chain rain readback if > 0°C
      if (this._basePbo.pending && this._basePbo.poll(this._baseBuf)) {
        const m = this._basePbo.meta;
        let windVolume = Math.abs(this._baseBuf[0]) * 10.0 * m.distVolumeMult;
        this.setSoundGainAndPan(this.wind_sound, windVolume);

        let tempC = KtoC(potentialToRealT(this._baseBuf[3], m.justAboveSurfaceCellY));
        if (tempC > 0) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
          gl.readBuffer(gl.COLOR_ATTACHMENT1); // watertexture
          this._waterPbo.start(m.simXpos, m.justAboveSurfaceCellY, 1, 1, gl.RGBA, gl.FLOAT, 16, {
            tempC : tempC,
            distVolumeMult : m.distVolumeMult
          });
        } else {
          this.setSoundGainAndPan(this.rain_sound, 0);
        }
      }

      // Stage 1: Complete async wall strip readback and chain base readback
      if (this._wallPbo.pending) {
        const m = this._wallPbo.meta;
        const wallView = this._wallBuf.subarray(0, 4 * m.sampleWidth);
        if (this._wallPbo.poll(wallView)) {
          const sampleWidth = m.sampleWidth;
          const sampleWidth_2 = m.sampleWidth_2;
          const sampleWidth_3 = m.sampleWidth_3;
          const cellsAboveSurface = wallView[sampleWidth_2 * 4 + 2];
          const camHeightAboveSurface = cellsAboveSurface * cellHeight;
          const distanceToSurface = Math.hypot(m.camDistFromSim, camHeightAboveSurface);
          const distVolumeMult = map_range_C(1.0 / (clamp(distanceToSurface, 1000, 5000) / 1000.0), 0.2, 1.0, 0.0, 1.0);

          let forestL = 0, forestR = 0;
          let beachL = 0, beachR = 0;
          let urbanL = 0, urbanR = 0;
          const invW3Sq = 1.0 / (sampleWidth_3 * sampleWidth_3);

          for (let i = 0; i < sampleWidth; i++) {
            const Lgain = clamp((sampleWidth_3 - Math.abs(i - sampleWidth_3)) * invW3Sq, 0., 1.);
            const Rgain = clamp((sampleWidth_3 - Math.abs(i - sampleWidth_3 * 2)) * invW3Sq, 0., 1.);
            const idx = i * 4;
            const wallType = wallView[idx];

            if (wallType == 1) { // land vegetation
              const vegetationNorm = wallView[idx + 3] / 127.0;
              forestL += Lgain * vegetationNorm;
              forestR += Rgain * vegetationNorm;
            } else if (wallType == 2) { // water
              beachL += Lgain;
              beachR += Rgain;
            } else if (wallType == 4 || wallType == 6) { // urban or industrial
              urbanL += Lgain;
              urbanR += Rgain;
            }
          }

          this.setSoundLeftRight(this.forest_sound, forestL * distVolumeMult * 0.15, forestR * distVolumeMult * 0.15);
          this.setSoundLeftRight(this.beach_sound, beachL * distVolumeMult, beachR * distVolumeMult);
          this.setSoundLeftRight(this.urban_sound, urbanL * distVolumeMult, urbanR * distVolumeMult);

          const justAboveSurfaceCellY = clamp(m.simYpos - cellsAboveSurface + 3, 0, sim_res_y - 1);
          gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
          gl.readBuffer(gl.COLOR_ATTACHMENT0); // basetexture
          this._basePbo.start(m.simXpos, justAboveSurfaceCellY, 1, 1, gl.RGBA, gl.FLOAT, 16, {
            simXpos : m.simXpos,
            justAboveSurfaceCellY : justAboveSurfaceCellY,
            distVolumeMult : distVolumeMult
          });
        }
      }

      // Kick off a new non-blocking ambient readback cycle every 10 frames when idle
      this._ambientFrameCounter = (this._ambientFrameCounter + 1) % 10;
      if (camDistFromSim < 5000 && this._ambientFrameCounter === 0 && !this._wallPbo.pending && !this._basePbo.pending && !this._waterPbo.pending) {
        const sampleWidth = Math.floor(clamp(camDistFromSim / cellHeight * 3, 30, 200)); // sample just a litte wider than the fov
        const sampleWidth_2 = Math.floor(sampleWidth / 2);
        const sampleWidth_3 = Math.floor(sampleWidth / 3);
        const simXpos = clamp(Math.floor((-Xpos + 1) * 0.5 * sim_res_x), 0, sim_res_x - 1);
        const simYpos = clamp(Math.floor((-Ypos * sim_aspect + 1) * 0.5 * sim_res_y), 0, sim_res_y - 1);

        gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
        gl.readBuffer(gl.COLOR_ATTACHMENT2); // walltexture
        this._wallPbo.start(simXpos - sampleWidth_2, simYpos, sampleWidth, 1, gl.RGBA_INTEGER, gl.INT, sampleWidth * 16, {
          sampleWidth : sampleWidth,
          sampleWidth_2 : sampleWidth_2,
          sampleWidth_3 : sampleWidth_3,
          simXpos : simXpos,
          simYpos : simYpos,
          camDistFromSim : camDistFromSim
        });
      }

      if (airplaneMode) {
        let camXnorm = 1. - (cam.curXpos + 1.0) / 2.0;
        let camYnorm = 1. - (cam.curYpos * sim_aspect + 1.0) / 2.0;

        //    console.log(camXnorm, airplane.phys.pos.x);

        const vecCamToPlaneOnFlatSimArea = airplane.phys.pos.copy().subtract(new Vec2D(camXnorm * cellHeight * sim_res_x, camYnorm * cellHeight * sim_res_y));

        const distCamToPlane = new Vec2D(vecCamToPlaneOnFlatSimArea.mag(), camDistFromSim).mag();

        const horizontalAngleCamToPlane = new Vec2D(camDistFromSim, vecCamToPlaneOnFlatSimArea.x).angle() * radToDeg;

        this.jetEngineSound.update(airplane.getN1(), distCamToPlane, horizontalAngleCamToPlane);
      }
    }

    setSoundLeftRight(sound, L, R)
    {
      let gain = Math.max(L, R);
      if (gain == 0) {
        this.setSoundGainAndPan(sound, 0, 0);
        return;
      }
      let pan = (R - L) / gain;
      this.setSoundGainAndPan(sound, gain, pan);
    }

    setSoundGainAndPan(sound, gain, pan = 0.0)
    {
      if (!sound || !this.audioCtx)
        return;

      const t = this.audioCtx.currentTime;
      const g = Number.isFinite(gain) ? clamp(gain, 0.0, 2.0) : 0.0;
      const p = Number.isFinite(pan) ? clamp(pan, -1.0, 1.0) : 0.0;
      sound.gain.setTargetAtTime(g, t, 0.14);
      sound.pan.setTargetAtTime(p, t, 0.14);
    }

    mute()
    {
      this.setSoundGainAndPan(this.forest_sound, 0);
      this.setSoundGainAndPan(this.beach_sound, 0);
      this.setSoundGainAndPan(this.urban_sound, 0);
      this.setSoundGainAndPan(this.rain_sound, 0);
      this.setSoundGainAndPan(this.wind_sound, 0);
      this.jetEngineSound.mute();
    }
  }

  // AIRPLANE

  class PIDController
  {
    #previousValue;
    #previousError;
    integral;

    constructor(kp, ki, kd, iThreshold)
    {
      this.kp = kp; // Proportional gain
      this.ki = ki; // Integral gain
      this.kd = kd; // Derivative gain
      this.iThreshold = iThreshold;
      this.resetState();
    }

    resetState()
    {
      this.#previousValue = 0;
      this.#previousError = 0;
      this.integral = 0;
    }

    update(setpoint, measuredValue)
    {
      const error = setpoint - measuredValue;

      const derivative = error - this.#previousError;

      let integralActive =
        this.iThreshold == null || (Math.abs(error) < this.iThreshold && Math.abs(derivative) < this.iThreshold / 100.); // only adjust integral if already close and stable to target

      if (integralActive)
        this.integral += error;
      else
        this.integral = 0;

      this.#previousError = error;
      this.#previousValue = measuredValue;

      let totalOutput = this.kp * error + this.kd * derivative;

      if (integralActive) {
        totalOutput += this.ki * this.integral;
      }

      return totalOutput;
    }
  }

  class Autopilot
  {
    mode;
    autoThrottleEnabled;
    targetPitch;
    targetAltitude;
    targetIAS;
    targetGlideslope;

    // dependencies:
    #instrumentPanel;
    #airplane;

    constructor(airplane)
    {
      this.#airplane = airplane;
      // PID for altitude to pitch
      this.altitudePID = new PIDController(0.04, 0.00003, 20.0, 100.0);
      // PID for pitch to elevator
      this.pitchPID = new PIDController(0.4, 0.001, 20.0, 5.0, true); // 0.5, 0.001, 100.0

      this.speedPID = new PIDController(0.05, 0.00005, 1.0, 10.0);

      // PID for glideslope to pitch
      this.glideslopePID = new PIDController(2.0, 0.0015, 5.0, 3.0);

      this.targetPitch = 0.0;
      this.targetAltitude = 5000.0;
      this.targetIAS = 0.0;
      this.mode = 'ALTITUDE';

      this.autoThrottleEnabled = false;

      this.targetGlideslope = -3.0;
    }

    bindInstrumentPanel(instrumentPanel) { this.#instrumentPanel = instrumentPanel; }

    setMode(mode) { this.mode = mode; }

    setAutoThrottle(ATHR_state) { this.autoThrottleEnabled = ATHR_state; }

    resetState()
    {
      this.altitudePID.resetState();
      this.pitchPID.resetState();
      this.speedPID.resetState();
      this.glideslopePID.resetState();
    }

    update(pitchAttitude, altitude, trueVel, IAS, vecToRunway, gearOnGround)
    {
      let targetIAS = this.targetIAS;

      switch (this.mode) {

      case 'ALTITUDE':
        this.targetPitch = clamp(this.altitudePID.update(this.targetAltitude, altitude) + 3.0, -6.0, 10.0); // add 3.0 degree pitch bias

        this.targetPitch *= 1.0 - Math.abs(trueVel.y) * 0.03;                                               // limit vertical speed

        break;
      case 'AUTOLAND':

        if (vecToRunway.x <= 4000) {
          this.#airplane.setGear(true);
        }

        let currentGlideslope = trueVel.angle() * radToDeg;
        let adjustedTargetGlideslope = 0.0;

        if (vecToRunway.x <= 200) {
          adjustedTargetGlideslope = Math.max((vecToRunway.y - 10) * -0.08, -2.0); // flare
          // targetGlideslope = Math.max(targetGlideslope, currentGlideslope); // prevent acelerating down when entering at shallow angle
          targetIAS = 0.0;

        } else {

          let slopeToRunway = vecToRunway.angle() * radToDeg;

          adjustedTargetGlideslope = this.targetGlideslope + clamp((slopeToRunway - this.targetGlideslope) * 3.0, -5.0, 3.0); // move towards ideal glideslope

          targetIAS = map_range_C(vecToRunway.x, 2000, 15000, 95, 128);                                                       // target speed depend on distance to runway
          this.#instrumentPanel.setTargetIAS(msToKnots(targetIAS));
        }

        this.targetPitch = clamp(this.glideslopePID.update(adjustedTargetGlideslope, currentGlideslope) + 0.0, -6.0, 10.0);

        break;
      }


      let throttle = clamp(this.speedPID.update(targetIAS, IAS) + 0.60, 0.0, 1.0); // add 60% thrust bias

      // console.log(this.targetAltitude, altitude, this.targetPitch);

      let elevator = clamp(this.pitchPID.update(this.targetPitch, pitchAttitude) + 0.2, -1.0, 1.0);


      if (gearOnGround) {
        elevator = 0.40;
        throttle = -1.0;
      }

      //  console.log(this.#desiredPitch, pitchAttitude, elevator);

      return [ elevator, throttle ];
    }
  }

  class N1Indicator
  {
    container;
    percentText;
    fillArc;
    arcLength;

    constructor(parentElement)
    {
      this.container = document.createElement('div');
      this.container.innerHTML += `
          <svg class="gauge" viewBox="0 90 320 90" aria-hidden="true">
            <path class="bg-arc" d="M40 140 A120 120 0 0 1 280 140" />
            <path id="fillArc" class="fill-arc" d="M40 140 A120 120 0 0 1 280 140" />
            <text id="percentText" x="160" y="140" class="value">0%</text>
          </svg>
      `;

      this.percentText = this.container.querySelector('#percentText');
      this.fillArc = this.container.querySelector('#fillArc');

      this.arcLength = this.fillArc.getTotalLength();
      this.fillArc.style.strokeDasharray = this.arcLength + ' ' + this.arcLength;
      this.fillArc.style.strokeDashoffset = this.arcLength;

      parentElement.appendChild(this.container);
    }

    getColor(p)
    {
      if (p < 80) {
        const ratio = p / 80;
        const r = Math.round(0 + ratio * 255);
        const g = 255;
        return `rgb(${r},${g},0)`;
      } else if (p < 100) {
        const ratio = (p - 90) / 10;
        const r = 255;
        const g = Math.round(255 - ratio * 155);
        return `rgb(${r},${g},0)`;
      } else {
        return `rgb(255,0,0)`;
      }
    }

    update(N1)
    {
      const p = N1 * 100.;
      this.percentText.textContent = p.toFixed(1) + '%';
      this.fillArc.style.stroke = this.getColor(p);
      const offset = this.arcLength * (1 - p / 100);
      this.fillArc.style.strokeDashoffset = offset;
    }
  }

  class InstrumentPanel
  {
    #instrumentCanvas;
    #panelImg;
    #targetAltInput;
    #targetIASInput;
    #targetGlideslopeInput;
    #autolandButton;
    #autoThrottleButton;
    #altHoldButton;
    #panelDiv;
    #N1Indicator;

    // dependencies:
    #autopilot

    constructor(autopilot)
    {
      this.#autopilot = autopilot;
      this.#panelDiv = document.createElement('div');
      this.#panelDiv.className = 'lg-instrument-panel';
      this.#instrumentCanvas = document.createElement('canvas');
      this.#instrumentCanvas.width = 800;
      this.#instrumentCanvas.height = 660;
      this.#panelDiv.style.opacity = 0.78;
      this.#panelDiv.style.position = 'fixed';
      this.#panelDiv.style.bottom = 'env(safe-area-inset-bottom)';
      this.#panelDiv.style.right = 'max(8px, env(safe-area-inset-right))';
      this.#panelDiv.style.left = 'auto';
      this.#panelDiv.style.zIndex = '25';
      this.loadImages();
      this.genAutopilotBar(this.#panelDiv);
      this.#panelDiv.appendChild(this.#instrumentCanvas);
      body.appendChild(this.#panelDiv);
      this.updateScale(true);
      this._onResize = () => this.updateScale(this.#panelDiv.style.right !== 'auto');
      window.addEventListener('resize', this._onResize);
    }

    updateScale(right)
    {
      const compact = isMobileDevice || window.innerWidth <= 960;
      const scaleW = (window.innerWidth * (compact ? 0.62 : 0.45)) / 860;
      const scaleH = (window.innerHeight * (compact ? 0.36 : 0.65)) / 700;
      const scale = Math.min(1.0, Math.max(0.26, Math.min(scaleW, scaleH)));
      this.#panelDiv.style.bottom = compact ? 'calc(74px + env(safe-area-inset-bottom))' : 'env(safe-area-inset-bottom)';
      this.#panelDiv.style.transformOrigin = right ? 'bottom right' : 'bottom left';
      this.#panelDiv.style.transform = 'scale(' + scale.toFixed(3) + ')';
    }

    setDisplaySideRight(right)
    {
      if (right) {
        this.#panelDiv.style.right = 'max(8px, env(safe-area-inset-right))';
        this.#panelDiv.style.left = 'auto';
      } else { // left
        this.#panelDiv.style.right = 'auto';
        this.#panelDiv.style.left = 'max(8px, env(safe-area-inset-left))';
      }
      this.updateScale(right);
    }

    setMode_AUTOLAND(on)
    {
      if (on) {
        this.#autopilot.setMode('AUTOLAND');
        this.#altHoldButton.checked = false;
      } else {
        this.#autopilot.setMode('NONE');
      }
    }

    setMode_ALTITUDE(on)
    {
      if (on) {
        this.#autopilot.setMode('ALTITUDE');
        this.#autolandButton.checked = false;
      } else {
        this.#autopilot.setMode('NONE');
      }
    }

    setAutoThrottle(ATHR_state) { this.#autopilot.setAutoThrottle(ATHR_state); }

    genAutopilotBar(panelDiv)
    {
      const container = document.createElement('div');

      const speedLabel = document.createElement('label');
      speedLabel.style = 'position: absolute; left: 10px;';

      this.#targetIASInput = document.createElement('input');
      this.#targetIASInput.type = 'number';
      this.#targetIASInput.id = 'speed';
      this.#targetIASInput.className = 'autopilotNumberInput';
      this.#targetIASInput.min = '0';
      this.#targetIASInput.max = '330';
      this.#targetIASInput.step = '5';
      this.#targetIASInput.value = '220';
      this.#targetIASInput.style = 'width: 150px;';
      this.#targetIASInput.addEventListener('wheel', (e) => { e.stopPropagation(); });
      this.#targetIASInput.addEventListener('keydown', (e) => { e.stopPropagation(); });
      speedLabel.appendChild(this.#targetIASInput);

      const speedSpan = document.createElement('span');
      speedSpan.textContent = 'KT';
      speedSpan.style = 'position: absolute; right: 100px;';
      speedLabel.appendChild(speedSpan);
      container.appendChild(speedLabel);

      this.#autoThrottleButton = document.createElement('input');
      this.#autoThrottleButton.type = 'checkbox';
      this.#autoThrottleButton.id = 'athr';
      this.#autoThrottleButton.className = 'airbus-switch';
      this.#autoThrottleButton.addEventListener('change', () => this.setAutoThrottle(this.#autoThrottleButton.checked));
      container.appendChild(this.#autoThrottleButton);

      let athrLabel = document.createElement('label');
      athrLabel.htmlFor = 'athr';
      athrLabel.className = 'airbus-label';
      athrLabel.innerHTML = 'A/THR';
      athrLabel.style = 'position: absolute; left: 200px;';
      container.appendChild(athrLabel);

      this.#N1Indicator = new N1Indicator(container);

      const glideSlopeLabel = document.createElement('label');
      glideSlopeLabel.style = 'position: absolute; left: 420px;';

      this.#targetGlideslopeInput = document.createElement('input');
      this.#targetGlideslopeInput.type = 'number';
      this.#targetGlideslopeInput.id = 'targetGlideSlopeInput';
      this.#targetGlideslopeInput.className = 'autopilotNumberInput';
      this.#targetGlideslopeInput.name = 'altitude';
      this.#targetGlideslopeInput.min = '2';
      this.#targetGlideslopeInput.max = '6';
      this.#targetGlideslopeInput.step = '1';
      this.#targetGlideslopeInput.value = '3';
      this.#targetGlideslopeInput.style.width = '55px';
      this.#targetGlideslopeInput.addEventListener('wheel', (e) => { e.stopPropagation(); });
      this.#targetGlideslopeInput.addEventListener('keydown', (e) => { e.stopPropagation(); });
      glideSlopeLabel.appendChild(this.#targetGlideslopeInput);

      const glidSlopeSpan = document.createElement('span');
      glidSlopeSpan.textContent = '°';
      glidSlopeSpan.style = 'position: absolute; right: 20px;';
      glideSlopeLabel.appendChild(glidSlopeSpan);
      container.appendChild(glideSlopeLabel);

      this.#autolandButton = document.createElement('input');
      this.#autolandButton.type = 'checkbox';
      this.#autolandButton.id = 'autoland';
      this.#autolandButton.className = 'airbus-switch';
      this.#autolandButton.addEventListener('change', e => {this.setMode_AUTOLAND(e.target.checked)});
      container.appendChild(this.#autolandButton);

      let autolandLabel = document.createElement('label');
      autolandLabel.htmlFor = 'autoland';
      autolandLabel.className = 'airbus-label';
      autolandLabel.innerHTML = 'LAND';
      autolandLabel.style = 'position: absolute; left: 500px;';
      container.appendChild(autolandLabel);

      this.#altHoldButton = document.createElement('input');
      this.#altHoldButton.type = 'checkbox';
      this.#altHoldButton.id = 'althold';
      this.#altHoldButton.className = 'airbus-switch';
      this.#altHoldButton.addEventListener('change', e => {this.setMode_ALTITUDE(e.target.checked)});
      container.appendChild(this.#altHoldButton);

      let altLabel = document.createElement('label');
      altLabel.htmlFor = 'althold';
      altLabel.className = 'airbus-label';
      altLabel.innerHTML = 'ALT';
      altLabel.style = 'position: absolute; left: 600px;';
      container.appendChild(altLabel);


      const targetAltitudeLabel = document.createElement('label');

      this.#targetAltInput = document.createElement('input');
      this.#targetAltInput.type = 'number';
      this.#targetAltInput.id = 'altitude';
      this.#targetAltInput.className = 'autopilotNumberInput';
      this.#targetAltInput.name = 'altitude';
      this.#targetAltInput.min = '0';
      this.#targetAltInput.max = '40000';
      this.#targetAltInput.step = '100';
      this.#targetAltInput.value = '10000';
      this.#targetAltInput.style.width = '55px';
      this.#targetAltInput.style = 'position: absolute; left: 670px;';
      this.#targetAltInput.addEventListener('wheel', (e) => { e.stopPropagation(); });
      this.#targetAltInput.addEventListener('keydown', (e) => { e.stopPropagation(); });
      targetAltitudeLabel.appendChild(this.#targetAltInput);

      const targetAltSpan = document.createElement('span');
      targetAltSpan.textContent = 'ft';
      targetAltSpan.style = 'position: absolute; right: 70px;';
      targetAltitudeLabel.appendChild(targetAltSpan);

      container.appendChild(targetAltitudeLabel);


      container.style = 'height: 60px; display: flex; justify-content: space-between; align-items: center; background-color: #222222; color: white';

      panelDiv.appendChild(container);

      this.setMode_ALTITUDE();
    }

    setTargetIAS(targetIAS) { this.#targetIASInput.value = targetIAS.toFixed(0); }


    getTargetAlt() { return this.#targetAltInput.value / mToFt; }
    getTargetIAS() { return knotsToMs(this.#targetIASInput.value); }
    getTargetGlideslope() { return -this.#targetGlideslopeInput.value; }

    remove()
    {
      if (this._onResize)
        window.removeEventListener('resize', this._onResize);
      this.#instrumentCanvas.remove();
      this.#panelDiv.remove();
    }

    async loadImages() { this.#panelImg = await loadImage('resources/img/Panel.png'); }

    async display(pitchAngle, airAngle, altitude, radarAltitude, IAS, trueVel, OAT_C, throttle, N1, elevator, targetPitch, autopilotEn, gearStatus, runwayPointer, vecToRunway, brake)
    {
      let ctx = this.#instrumentCanvas.getContext('2d');
      let width = this.#instrumentCanvas.width - 50;
      let height = this.#instrumentCanvas.height;
      const topBarHeight = 50;
      let mainHeight = height - topBarHeight; // height of virtual horizon part

      let targetAltitude = this.getTargetAlt();
      let targetIAS = this.getTargetIAS();

      // ATTITUDE INDICATOR / VIRTUAL HORIZON:

      const pixPerDeg = 15.0;

      let y0 = mainHeight / 2 + topBarHeight + pitchAngle * pixPerDeg; // y pos of 0 deg pitch line

      ctx.beginPath();
      ctx.rect(0, -1000, width, 1000 + y0);
      ctx.fillStyle = '#05A3ED'; // blue
      ctx.fill();
      ctx.beginPath();
      ctx.rect(0, y0, width, 1500);
      ctx.fillStyle = '#F0843C'; // brown
      ctx.fill();


      ctx.strokeStyle = 'white';
      ctx.fillStyle = 'white';
      ctx.beginPath();
      for (let i = Math.round((pitchAngle) / 10) * 10 - 50; i < pitchAngle + 50; i += 2.5) {
        let y = y0 - i * pixPerDeg;
        if (i % 10 == 0) {
          ctx.moveTo(width / 2 - width * 0.15, y);
          ctx.lineTo(width / 2 + width * 0.15, y);
          if (i != 0) {
            ctx.fillText(i, width / 2 - width * 0.25, y + 12);
            ctx.fillText(i, width / 2 + width * 0.21, y + 12);
          }
        } else if (i % 5 == 0) {
          ctx.moveTo(width / 2 - width * 0.075, y);
          ctx.lineTo(width / 2 + width * 0.075, y);
        } else { // 2.5 deg
          ctx.moveTo(width / 2 - width * 0.0375, y);
          ctx.lineTo(width / 2 + width * 0.0375, y);
        }
      }
      ctx.stroke();
      ctx.strokeStyle = 'yellow';
      ctx.beginPath();
      let moveIndY = mainHeight / 2 + topBarHeight + (pitchAngle - trueVel.angle() * radToDeg) * pixPerDeg; // airAngle
      ctx.moveTo(width / 2 - width * 0.15, moveIndY);
      ctx.lineTo(width / 2 + width * 0.15, moveIndY);
      ctx.stroke();

      ctx.strokeStyle = 'green';
      ctx.beginPath();
      let targIndY = mainHeight / 2 + topBarHeight + (pitchAngle - targetPitch) * pixPerDeg;
      ctx.moveTo(width / 2 - width * 0.15, targIndY);
      ctx.lineTo(width / 2 + width * 0.15, targIndY);
      ctx.stroke();

      if (vecToRunway.x < 150000) {
        ctx.strokeStyle = 'blue';
        ctx.beginPath();
        let runwayIndY = mainHeight / 2 + topBarHeight + (pitchAngle - runwayPointer) * pixPerDeg;
        ctx.moveTo(width / 2 - width * 0.15, runwayIndY);
        ctx.lineTo(width / 2 + width * 0.15, runwayIndY);
        ctx.stroke();
        ctx.fillStyle = 'blue';
        ctx.font = '20px serif';
        ctx.fillText(printDistance(vecToRunway.x), width / 2 - width * 0.15 - 70, runwayIndY - 5);
        ctx.fillText(printDistance(vecToRunway.y + 7.5), width / 2 + width * 0.15, runwayIndY - 5);
        ctx.fillText((vecToRunway.angle() * radToDeg).toFixed(1) + ' °', width / 2 + width * 0.23, runwayIndY - 5);
      }

      if (this.#panelImg)
        ctx.drawImage(this.#panelImg, 0, topBarHeight, width, mainHeight);

      // ALTITUDE INDICATOR:

      const altIndXpos = 640; // pos of vertical line

      ctx.beginPath();
      ctx.moveTo(altIndXpos, topBarHeight);
      ctx.lineTo(altIndXpos, height);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'white';
      ctx.fillStyle = 'white';
      ctx.stroke();
      ctx.font = '30px serif';

      let unit = ' m'

      if (guiControls.lengthUnit == 'LENGTH_UNIT_IMPERIAL')
      {
        altitude *= mToFt;
        radarAltitude *= mToFt;
        targetAltitude *= mToFt;
        unit = ' ft'
      }

      const pxPerAlt = 0.65;
      const altRange = 500; // + and -

      ctx.beginPath();
      for (let i = Math.round((altitude - altRange) / 100) * 100; i < altitude + altRange; i += 50) {
        let y = mainHeight / 2 + topBarHeight - (i - altitude) * pxPerAlt;
        if (i % 100 == 0) {
          ctx.moveTo(altIndXpos, y);
          ctx.lineTo(altIndXpos + 20, y);
          ctx.fillText(i, altIndXpos + 25, y + 12);
        } else {
          ctx.moveTo(altIndXpos, y);
          ctx.lineTo(altIndXpos + 10, y);
        }
      }
      ctx.stroke();
      ctx.fillStyle = 'black';
      ctx.fillRect(altIndXpos - 3, mainHeight / 2 + topBarHeight - 25, 113, 50);
      ctx.fillStyle = 'white';
      ctx.fillText(altitude.toFixed(0) + unit, altIndXpos, mainHeight / 2 + topBarHeight + 10);

      // Show ground level
      ctx.beginPath();
      ctx.fillStyle = '#aa0000aa';
      ctx.fillRect(altIndXpos - 3, mainHeight / 2 + topBarHeight + radarAltitude * pxPerAlt, 100, 500);

      // Show target altitude
      ctx.beginPath();
      let targetAltY = mainHeight / 2 + topBarHeight + (altitude - targetAltitude) * pxPerAlt;
      ctx.moveTo(altIndXpos, targetAltY);
      ctx.lineTo(altIndXpos + 100, targetAltY);
      ctx.strokeStyle = 'green';
      ctx.stroke();

      // VELOCITY INDICATOR:
      const velIndXpos = 110;
      ctx.beginPath();
      ctx.moveTo(velIndXpos, topBarHeight);
      ctx.lineTo(velIndXpos, height);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'white';
      ctx.fillStyle = 'white';
      ctx.stroke();
      ctx.font = '30px serif';

      let stallSpeed = 70.0; // m/s
      let overSpeed = 173.0; // m/s

      if (guiControls.speedUnit == 'SPEED_UNIT_KT') {
        IAS = msToKnots(IAS);
        targetIAS = msToKnots(targetIAS);
        stallSpeed = msToKnots(stallSpeed);
        overSpeed = msToKnots(overSpeed);
        unit = ' kt'
      } else {
        unit = ' km/h'
        IAS *= 3.6; // convert m/s to km/h
        targetIAS *= 3.6;
        stallSpeed *= 3.6;
        overSpeed *= 3.6;
      }

      const pxPerVel = 10.0;
      const velRange = 35; // + and -

      ctx.beginPath();
      for (let i = Math.max(Math.round((IAS) / 10) * 10 - velRange, 0); i < IAS + velRange; i += 5) {
        let y = mainHeight / 2 + topBarHeight - (i - IAS) * pxPerVel;
        if (i % 10 == 0) {
          ctx.moveTo(velIndXpos - 20, y);
          ctx.lineTo(velIndXpos, y);
          ctx.fillText(i, 0, y + 12);
        } else {
          ctx.moveTo(velIndXpos - 10, y);
          ctx.lineTo(velIndXpos, y);
        }
      }
      ctx.stroke();
      ctx.fillStyle = 'black';
      ctx.fillRect(0, mainHeight / 2 + topBarHeight - 25, velIndXpos + 3, 50);
      ctx.fillStyle = 'white';
      ctx.fillText(IAS.toFixed(0) + unit, 0, mainHeight / 2 + topBarHeight + 10);

      // Show stall speed
      ctx.beginPath();
      ctx.fillStyle = '#aa0000aa';
      ctx.fillRect(0, mainHeight / 2 + topBarHeight + (IAS - stallSpeed) * pxPerVel, velIndXpos + 3, 5000);

      // Show over speed
      ctx.beginPath();
      ctx.fillStyle = '#aa0000aa';
      ctx.fillRect(0, mainHeight / 2 + topBarHeight + (IAS - overSpeed) * pxPerVel - 5000, velIndXpos + 3, 5000);

      // Show target IAS
      ctx.beginPath();
      let targetIasY = mainHeight / 2 + topBarHeight + (IAS - targetIAS) * pxPerVel;
      ctx.moveTo(0, targetIasY);
      ctx.lineTo(velIndXpos + 3, targetIasY);
      ctx.strokeStyle = 'green';
      ctx.stroke();

      // VERTICAL VElOCITY INDICATOR
      ctx.fillStyle = 'black';
      ctx.fillRect(width, topBarHeight, 50, mainHeight);
      let hue = clamp(120.0 + trueVel.y * 10.0, 0.0, 200.0);
      ctx.fillStyle = `hsl(${hue}, 100%, 50%)`;

      let verticalSpeedIndicatorVal = trueVel.y < 0 ? Math.sqrt(-trueVel.y) : -Math.sqrt(trueVel.y);
      ctx.fillRect(width + 10, mainHeight / 2 + topBarHeight, 30, verticalSpeedIndicatorVal * 40.);

      ctx.fillStyle = 'black';
      ctx.fillRect(width, mainHeight / 2 + topBarHeight - 13, 50, 26);

      const [veloStr, unitStr] = printVerticalVelocity(trueVel.y);

      ctx.font = '20px serif';
      ctx.fillStyle = 'white';
      ctx.fillText(veloStr, width, mainHeight / 2 + topBarHeight + 6);
      ctx.fillText(unitStr, width + 10, mainHeight / 2 + topBarHeight + 22);

      // OVERHEAD
      ctx.fillStyle = '#222222';
      ctx.fillRect(0, 0, this.#instrumentCanvas.width, topBarHeight);

      ctx.fillStyle = '#00FFFF';
      ctx.font = '24px sans-serif';
      wcsDrawCanvasGlyph(ctx, 'temp', 11, 30, 18, '#00FFFF');
      ctx.fillText(printTemp(OAT_C), 25, 39);

      ctx.fillStyle = '#FFFF00';
      wcsDrawCanvasGlyph(ctx, 'throttle', 152, 30, 20, '#FFFF00');
      ctx.fillText(throttle.toFixed() + ' %', 168, 39);

      this.#N1Indicator.update(N1);

      let gearStatusIndicator = '';
      if (gearStatus == 'UP') {
        gearStatusIndicator = 'UP';
        ctx.fillStyle = '#666666';
        ctx.fillText(gearStatusIndicator, 290, 39);
      } else if (gearStatus == 'EXTENDING' || gearStatus == 'RETRACTING') {
        gearStatusIndicator = 'UNLK';
        ctx.fillStyle = '#FF3B3B';
        ctx.fillText(gearStatusIndicator, 290, 39);
      } else if (gearStatus == 'DOWN') {
        wcsDrawCanvasGlyph(ctx, 'gear_down', 322, 30, 26, '#00FF7F');
      }


      let AOA = pitchAngle - airAngle;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('∠ ' + AOA.toFixed(1) + '°', 410, 40);

      if (AOA > 14.0) {
        ctx.fillStyle = '#FF0000';
        ctx.fillText('STALL!', 605, 40);
      }

      if (autopilotEn) {
        ctx.fillStyle = '#00FF00';
        ctx.fillText('AP', 540, 40);
      }

      if (IAS > overSpeed) {
        ctx.fillStyle = '#FF0000';
        ctx.fillText('Overspeed!', 605, 40);
      }

      // BELOW VIRTUAL HORIZON

      ctx.fillStyle = '#AAA';
      ctx.fillText('GS: ' + printVelocity(trueVel.mag()), 130, 640);

      if (brake) {
        ctx.fillStyle = '#F00';
        ctx.fillText('BRAKE', 340, 640);
      }

      ctx.fillStyle = '#AAA';
      ctx.fillText('ELE: ' + elevator.toFixed(2), 500, 640);
    }
  }


  const dt = 1. / FPS;

  class PhysicsObject
  {        // 2D PhysicsObject
    m;     // mass in kg
    I;     // moment of inertia
    pos;   // in meters
    vel;   // in m/s
    angle; // radians
    aVel;  // angular velocity in rad/s

    constructor(m, I, x, y, vx, vy)
    {
      this.m = m;
      this.I = I;
      this.pos = new Vec2D(x, y);
      this.vel = new Vec2D(vx, vy);
      this.angle = 0.0;
      this.aVel = 0.0;
    }

    applyAcceleration(a) { this.vel.add(a.mult(dt)); }

    applyForce(F, pos) // position relative to center
    {
      F.mult(dt);
      this.vel.add(F.copy().div(this.m)); // simply apply force at center of mass
      if (pos != null) {                  // apply torque if force not applied at the center of mass

        let angleToCm = pos.angle();      // angle to center of mass

                                          // console.log(F);
        F.rotate(-angleToCm); // make force vector perpendicular to vector to center off mass

                              // console.log('After rotating ', F, angleToCm * radToDeg);

        let torque = -F.y * pos.mag(); // if force perpendicular to vector from center, mult by dist from center
        this.aVel += torque / this.I;
      }
    }

    move(directionIsLeft)
    {
      let movementPerFrame = this.vel.copy();
      movementPerFrame.mult(dt);
      if (!directionIsLeft)
        movementPerFrame.x = -movementPerFrame.x;
      this.pos.add(movementPerFrame);
      this.pos.x = mod(this.pos.x, sim_res_x * cellHeight); // make sure airplane position stays within sim area
      this.angle += this.aVel * dt;                         // rotate
    }
  }

  class JetEngine
  {
    N1;     // 0. to 1.
    thrust; // 0. to 1.
    starting;
    started;

    constructor()
    {
      this.N1 = 0.186;
      this.starting = false;
      this.started = true;
    }

    toggle()
    {
      if (this.started) {
        this.stop();
      } else {
        this.start();
      }
    }

    start()
    {
      if (!this.started) {
        this.starting = true;
      }
    }

    stop()
    {
      this.started = false;
      this.starting = false;
    }

    update(throttle)
    {
      if (this.starting) {
        this.N1 += 0.00008;
        this.N1 *= 1.006;
        if (this.N1 >= 0.15) {
          this.starting = false;
          this.started = true;
        }
      } else if (this.started)
        this.N1 += (Math.abs(throttle) + 0.223) * 0.0042;

      this.N1 *= 0.995; // drag

      this.thrust = Math.pow(this.N1, 2.0);

      return throttle < 0. ? this.thrust * -0.7 : this.thrust;
    }
  }

  class Airplane
  {
    #instrumentPanel;
    #autopilot;

    directionIsLeft; // false means right

    #relVelAngle;    // angle of velocity relative to air
    #airspeed;       // true airspeed, m/s
    #groundSpeed;
    #IAS;            // indicated airspeed, m/s
    #camFollow;
    #OAT;            // outdoor air temperature

    #radarAltitude;  // meters above ground
    #framesSinceCrash;
    #gearExtPos;     // down: 0.0  up: 7.0
    #gearOnGround;   // if the wheels are touching the ground
    #braking;

    #runwayThresholdPos;

    // Controls
    elevator;
    throttle;
    prevThrottle;

    #gearStatus; // UP EXTENDING DOWN RETRACTING
    #autopilotEnabled;

    jetEngine;

    phys; // physics object, containing all physical properties including position and velocity

    getClosestRunwayPos()
    {
      let Xpos = Math.floor(mod(this.phys.pos.x / cellHeight, sim_res_x));
      // let Ypos = Math.floor(clamp(this.phys.pos.y / cellHeight + 1.0, 100, sim_res_y - 1));

      let Ypos = 90;

      // console.log(Ypos);

      gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
      gl.readBuffer(gl.COLOR_ATTACHMENT2); // walltexture
      var wallTextureValues = new Int32Array(sim_res_x * 4);
      gl.readPixels(0, Ypos, sim_res_x, 1, gl.RGBA_INTEGER, gl.INT, wallTextureValues);

      if (this.directionIsLeft) {
        let x = Xpos - 1;
        while (x != Xpos) {
          if (x < 0)
            x = sim_res_x - 1;

          if (wallTextureValues[x * 4 + 0] == 5) // found runway
          {
            return new Vec2D(x * cellHeight, (Ypos - wallTextureValues[x * 4 + 2]) * cellHeight + 15);
          }
          x--;
        }
      } else { // direction is right
        let x = Xpos + 1;
        while (x != Xpos) {
          if (x > sim_res_x - 1)
            x = 0;

          if (wallTextureValues[x * 4 + 0] == 5) // found runway
          {
            return new Vec2D(x * cellHeight, (Ypos - wallTextureValues[x * 4 + 2]) * cellHeight + 15);
          }
          x++;
        }
      }
      return new Vec2D(0, 0);
    }

    constructor()
    {
      this.#camFollow = true;
      this.phys = new PhysicsObject(1, 1, 0, 0);
      this.phys.pos.x = -99.0;
      this.phys.pos.y = -99.0;
      this.#IAS = 0.0;
      this.#OAT = 0.0;
      this.#airspeed = 0.0;
      this.#groundSpeed = 0.0;
      this.#autopilotEnabled = false;
      this.#gearOnGround = false;
      this.#braking = false;
      this.#runwayThresholdPos = new Vec2D(0, 0);
    }

    toggleCamFollow()
    {
      if (airplaneMode)
        this.#camFollow = !this.#camFollow;
    }

    enableAirplaneMode(autopilotEn)
    {
      this.#autopilot = new Autopilot(this);
      this.setAutopilot(autopilotEn);
      this.#instrumentPanel = new InstrumentPanel(this.#autopilot);
      this.#autopilot.bindInstrumentPanel(this.#instrumentPanel);
      airplaneMode = true;
      this.directionIsLeft = true; // left
      this.#camFollow = true;
      let M = 400 * 1000;          // mass: 400 tons
      let L = 50.0;                // effective length in meters
      let I = 1 / 12 * M * L * L;  // moment of inertia

      let spawnNormX = Number.isFinite(mouseXinSim) ? mouseXinSim : ((-cam.curXpos + 1.0) * 0.5);
      let spawnNormY = Number.isFinite(mouseYinSim) ? mouseYinSim : 0.45;
      mouseXinSim = spawnNormX;
      mouseYinSim = spawnNormY;
      let simXpos = clamp(Math.floor(spawnNormX * sim_res_x), 0, sim_res_x - 1);
      let simYpos = findSimYposAboveSurfaceAtMouseX();
      if (simYpos === undefined)
        simYpos = Math.floor(sim_res_y * 0.45);

      let startsOnSurface = simYpos > (spawnNormY * sim_res_y); // It is placed above the mouse position

      let planePosX = simXpos * cellHeight;
      let planePosY = Math.min(simYpos * cellHeight - (startsOnSurface ? 32.0 : 0.0), 15000.0);

      let velX = startsOnSurface ? 0.0 : map_range_C(spawnNormY, 0.0, 1.0, -100.0, -200);

      this.phys = new PhysicsObject(M, I, planePosX, planePosY, velX, 0.0);
      this.phys.angle = startsOnSurface ? 0.0 : 5.0 * degToRad;
      this.throttle = startsOnSurface ? 0.00 : 0.40; // %

      if (startsOnSurface) {
        this.#gearStatus = 'DOWN';
        this.#gearExtPos = 0.0;
      } else {
        this.#gearStatus = 'UP';
        this.#gearExtPos = 7.0;

        this.#runwayThresholdPos = this.getClosestRunwayPos();
      }

      cam.tarZoom = 100.0;

      this.jetEngine = new JetEngine();
      soundSystem?.jetEngineSound?.start();

      const planeHud = document.getElementById('airplaneTouchHud');
      const throttleSlider = document.getElementById('planeThrottleSlider');
      if (planeHud)
        planeHud.style.display = 'flex';
      if (throttleSlider)
        throttleSlider.value = Math.round(this.throttle * 100);
    }

    changeDirection()
    {
      if (this.directionIsLeft) {
        if (!confirm('Do you want to change the flight direction to Right?'))
          return;
      } else {
        if (!confirm('Do you want to change the flight direction to Left?'))
          return;
      }
      this.directionIsLeft = !this.directionIsLeft;
      this.#instrumentPanel.setDisplaySideRight(this.directionIsLeft);
      this.#runwayThresholdPos = this.getClosestRunwayPos();
    }

    disableAirplaneMode()
    {
      airplaneMode = false;
      this.#framesSinceCrash = -1;
      this.phys.pos.x = -99.0;
      this.phys.pos.y = -99.0;
      this.#camFollow = false;
      this.display(); // run display function one more time to update uniforms
      this.#instrumentPanel.remove();
      document.body.style.cursor = 'default';
      soundSystem?.jetEngineSound?.stop();
      const planeHud = document.getElementById('airplaneTouchHud');
      if (planeHud)
        planeHud.style.display = 'none';
    }

    getN1() { return this.jetEngine ? this.jetEngine.N1 : 0.0; }

    onUpPressed()
    {
      if (this.throttle == 0.) {
        this.throttle = +0.01;
      }
    }

    onDownPressed()
    {
      if (this.throttle == 0.) {
        this.throttle = -0.01;
      }
    }

    setBrakes(enabled) { this.#braking = enabled; }

    toggleEngine() { this.jetEngine.toggle(); }

    toggleGear() { this.setGear(this.#gearStatus == 'UP'); }

    setGear(boolDown)
    {
      if (boolDown) {
        if (this.#gearStatus == 'UP')
          this.#gearStatus = 'EXTENDING';

      } else {
        if (this.#gearStatus == 'DOWN')
          this.#gearStatus = 'RETRACTING';
      }
    }

    // https://aviation.stackexchange.com/questions/64490/is-there-a-simple-relationship-between-angle-of-attack-and-lift-coefficient/97747#97747?newreg=547ea95b1d784abf993b7d1850dcc938
    Cl(AOA) // lift coefficient https://www.desmos.com/calculator/aeeizqvarp
    {
      let lift = 0.0;
      if ((AOA > 0. && AOA < PI / 7.23) || (AOA > 7. / 8.124 * PI && AOA < PI)) {
        lift = Math.sin(6. * AOA);
      } else {
        lift = Math.sin(2. * AOA);
      }
      return lift;
    }

    Cd(AOA) // drag coefficient
    {
      return 1.0 - Math.cos(2 * AOA);
    }

    move()
    {
      if (this.#framesSinceCrash >= 0) {
        this.#framesSinceCrash++;
        if (this.#framesSinceCrash > 30)
          this.disableAirplaneMode();
        return;
      }

      let Xpos = mod(this.phys.pos.x / cellHeight - 1., sim_res_x);
      let Ypos = Math.min(this.phys.pos.y / cellHeight + 1.0, sim_res_y - 1);

      let fractX = fract(Xpos);
      let fractY = fract(Ypos);

      Xpos = Math.floor(Xpos);
      Ypos = Math.floor(Ypos);

      gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);                                   // basetexture
      var baseTextureValues = new Float32Array(4 * 2 * 2);
      gl.readPixels(Xpos, Ypos, 2, 2, gl.RGBA, gl.FLOAT, baseTextureValues); // order bottem up: x0y0 x1y0 x0y1 x1y1

      let temperature = KtoC(potentialToRealT(baseTextureValues[3], Ypos));

      function fract(f) { return f % 1.; }
      function mix(x, y, a) { return x * (1. - a) + y * a; }

      function bilerp(array, ind, fractX, fractY) // ind: index of value in array to get
      {
        let top = mix(array[2 * 4 + ind], array[3 * 4 + ind], fractX);
        let bottem = mix(array[0 * 4 + ind], array[1 * 4 + ind], fractX);
        return mix(bottem, top, fractY);
      }


      // Linearly interpolatate velocity
      let Vx = bilerp(baseTextureValues, 0, fractX, fractY);
      let Vy = bilerp(baseTextureValues, 1, fractX, fractY);

      let airVel = new Vec2D(this.directionIsLeft ? Vx : -Vx, Vy);

      if (this.phys.pos.y > guiControls.simHeight) {
        airVel.mult(0.0);              // still air above sim area
      } else {
        airVel.mult(cellHeight * 3.6); // convert to m/s
      }

      this.#OAT = temperature;

      // gl.readBuffer(gl.COLOR_ATTACHMENT1); // watertexture
      // var waterTextureValues = new Float32Array(4);
      // gl.readPixels(Xpos, Ypos, 1, 1, gl.RGBA, gl.FLOAT, waterTextureValues);
      // let dewpoint = KtoC(dewpoint(waterTextureValues[0]));

      gl.readBuffer(gl.COLOR_ATTACHMENT2);
      var wallTextureValues = new Int32Array(4 * 3 * 1);
      gl.readPixels(Xpos, Ypos, 3, 1, gl.RGBA_INTEGER, gl.INT, wallTextureValues);

      // wrap arround the edge of the sim area
      if (Xpos == sim_res_x - 2) {
        gl.readPixels(0, Ypos, 1, 1, gl.RGBA_INTEGER, gl.INT, wallTextureValues.subarray(2 * 4));
      } else if (Xpos == sim_res_x - 1) {
        gl.readPixels(0, Ypos, 2, 1, gl.RGBA_INTEGER, gl.INT, wallTextureValues.subarray(1 * 4));
      }

      let radarAltL = (wallTextureValues[0 * 4 + 2] + fractY - 1.) * cellHeight;
      let radarAltM = (wallTextureValues[1 * 4 + 2] + fractY - 1.) * cellHeight;
      let radarAltR = (wallTextureValues[2 * 4 + 2] + fractY - 1.) * cellHeight;


      let radarAltFrontGear = this.directionIsLeft ? mix(radarAltL, radarAltM, Math.min(fractX + 0.14, 1.)) : mix(radarAltM, radarAltR, Math.min(fractX, 1.));

      this.#radarAltitude = Math.min(mix(radarAltL, radarAltM, fractX), mix(radarAltM, radarAltR, fractX));

      // console.log(Xpos, Ypos, radarAltL.toFixed(1), radarAltM.toFixed(1), radarAltR.toFixed(1), fractX);

      if (this.#gearStatus == 'EXTENDING') {
        this.#gearExtPos = Math.max(this.#gearExtPos - 0.01, 0.0);
        if (this.#gearExtPos == 0.0)
          this.#gearStatus = 'DOWN';
      } else if (this.#gearStatus == 'RETRACTING') {
        this.#gearExtPos = Math.min(this.#gearExtPos + 0.01, 7.0);
        if (this.#gearExtPos == 7.0)
          this.#gearStatus = 'UP';
      }

      let heightAboveGround = this.#radarAltitude;

      let heightAboveObstacles = radarAltM;

      let gearTouchAlt = 8.0 - this.#gearExtPos;

      let bounceForceMult = 100000.0;

      if (wallTextureValues[1 * 4 + 0] == 1) { // over land

        let treeHeight = map_range_C(wallTextureValues[1 * 4 + 3], 80, 127, 0., 15.);
        heightAboveObstacles -= treeHeight;

      } else if (wallTextureValues[1 * 4 + 0] == 2) { // over water
        heightAboveObstacles += 20.;
        gearTouchAlt = -5.0;                          // + (7.0 - this.#gearExtPos) * 0.2;
        bounceForceMult = 9000.0 + Math.abs(this.phys.vel.x) * 600.0;

        let draught = gearTouchAlt - heightAboveGround;
        if (draught > 0.0) {
          let waterDragForce = this.phys.vel.x * -50000.0 * draught;
          // console.log(waterDragForce);
          if (waterDragForce > 3000000 || this.#gearExtPos < 7.0) { // crash on water
            guiControls.IterPerFrame = 1;
            guiControls.auto_IterPerFrame = false;
            this.#framesSinceCrash = 0;
            soundSystem.jetEngineSound.stop();
          }

          this.phys.applyForce(new Vec2D(waterDragForce, 0.));

          this.jetEngine.stop();
        }

      } else if (wallTextureValues[1 * 4 + 0] == 4) { // over urban
        heightAboveObstacles -= 80.0;
      }

      let mainGearForce = Math.max(gearTouchAlt - heightAboveGround, 0.0) * bounceForceMult * 100.0;

      if (mainGearForce > 0.0) {
        this.#gearOnGround = true;
        mainGearForce -= this.phys.vel.y * 500000; // damping
      } else {
        this.#gearOnGround = false;
      }

      this.phys.applyForce(new Vec2D(0.0, mainGearForce), new Vec2D(1., 0.));

      let frontGearPosX = 36.0;                                                         // m

      let frontGearAlt = radarAltFrontGear + Math.sin(this.phys.angle) * frontGearPosX; // front gear altitude is not completely acurate yet

      let frontGearForce = Math.max(gearTouchAlt - frontGearAlt, 0.0) * bounceForceMult * 5.0;

      if (frontGearForce > 0.0)
        frontGearForce -= this.phys.aVel * 5000000; // damping

      this.phys.applyForce(new Vec2D(0.0, -frontGearForce), new Vec2D(-frontGearPosX, 0.));

      let gearPos = clamp(-(heightAboveGround - gearTouchAlt), 0.0, 5.0) + this.#gearExtPos; // 0 is all the way down, positive is up into the airplane

      gl.useProgram(skyBackgroundDisplayProgram);
      gl.uniform2f(gl.getUniformLocation(skyBackgroundDisplayProgram, 'planeDirectionAndGearPos'), this.directionIsLeft, gearPos);

      if (wallTextureValues[0] != 2 && (heightAboveObstacles < 6.0 || radarAltL < 6.0 || (heightAboveObstacles < 10.0 && Math.abs(this.phys.angle) > 0.25))) { // crash into the surface
        guiControls.IterPerFrame = 1;
        guiControls.auto_IterPerFrame = false;
        this.#framesSinceCrash = 0;
        soundSystem.jetEngineSound.stop();
      }

      this.#groundSpeed = this.phys.vel.mag();

      let relVel = this.phys.vel.copy().subtract(airVel);           // velocity relative to air
      this.#airspeed = relVel.mag();                                // true airspeed in m/s
      let relAlt = this.phys.pos.y / 12000.0;                       // 12000 m = 1.0
      let relAirDensity = Math.pow(1. - relAlt * 0.47, 2.0);        // 1.0 is sea level, 0.28 is 12000 meters
      let relIndVel = relVel.copy().mult(Math.sqrt(relAirDensity)); // convert velocity relative to air to indicated, wich is also what the airplane feels

      this.#IAS = relIndVel.mag();

      // this.phys.angle += this.elevator * 0.001; // simple pitch control for testing

      // this.#relVelAngle = this.phys.vel.angle(); // ignore air movement for testing
      this.#relVelAngle = relVel.angle();


      let AOA = this.phys.angle - this.#relVelAngle;
      let dynamicPressMult = relIndVel.magSq(); // dynamic pressure
      let liftForce = this.Cl(AOA) * dynamicPressMult * 800.0;
      let dragForce = this.Cd(AOA) * dynamicPressMult * 800.0;

      // console.log(Math.round(liftForce, 1), Math.round(dragForce, 1));
      // console.log((liftForce / dragForce).toFixed(1));
      // console.log(Math.abs(this.phys.vel.x));

      let mainWingForce = new Vec2D(dragForce, liftForce);
      mainWingForce.rotate(this.#relVelAngle);
      this.phys.applyForce(mainWingForce); // Apply Main wing force at center off mass

      // console.log('this.elevator ' + this.elevator);

      let vertStabilAOA = AOA - (this.elevator * 15.0 + 3.0) * degToRad; // angled at -12 to 18 degrees relative to main wing with 3 deg center position

      // console.log('vertStabilAOA ', vertStabilAOA * radToDeg);

      let vertStabilPos = new Vec2D(35., 0.); // 35 meters to the right of the center of mass
      vertStabilPos.rotate(this.phys.angle);
      // console.log('vertStabilPos ', vertStabilPos);
      let vertStabilForce = new Vec2D(this.Cd(vertStabilAOA) * dynamicPressMult * 40.0, this.Cl(vertStabilAOA) * dynamicPressMult * 40.0);
      vertStabilForce.rotate(this.#relVelAngle);

      // console.log((vertStabilAOA * radToDeg).toFixed(2), vertStabilForce.copy().div(10000));

      let thrust = this.jetEngine.update(this.throttle);

      let thrustAltMult = 0.5 + relAirDensity * 0.5;

      this.phys.applyForce(vertStabilForce, vertStabilPos);                                        // apply vertical stabiliser force
      this.phys.applyForce(Vec2D.fromAngle(this.phys.angle, thrust * thrustAltMult * 311000 * 4)); // Thrust 4 X 311 kN
      this.phys.applyAcceleration(new Vec2D(0.0, -9.81));                                          // gravity

      let normRelVel = new Vec2D(Math.cos(this.#relVelAngle), Math.sin(this.#relVelAngle));
      let dragMult = (this.#gearStatus == 'UP' ? 25.0 : 35.0) + Math.abs(Math.sin(AOA) * 150.0);
      let dragMag = dynamicPressMult * dragMult;

      this.phys.applyForce(new Vec2D(normRelVel.x * dragMag, -normRelVel.y * dragMag));

      if (this.#gearOnGround) {
        let gearDragForce = (this.#braking ? 1100000.0 : 50000.0); // braking and wheel friction

        this.phys.applyForce(new Vec2D(this.phys.vel.x > 0.0 ? -gearDragForce : gearDragForce, 0.));
      }

      this.phys.aVel *= 1. - 0.15 * dt; // angular velocity drag

      this.phys.move(this.directionIsLeft);
    }

    hasCrashed() { return this.#framesSinceCrash >= 0; }

    setAutopilot(enabledIn)
    {
      document.body.style.cursor = enabledIn ? 'default' : 'crosshair';
      this.#autopilotEnabled = enabledIn;

      if (enabledIn == true) {
        this.#runwayThresholdPos = this.getClosestRunwayPos();
        this.#autopilot.resetState();
        this.#autopilot.targetPitch = this.phys.angle * radToDeg;
      }
    }

    calcVecToRunway()
    {
      if (this.directionIsLeft) {
        let distToRunwayY = this.phys.pos.y - this.#runwayThresholdPos.y;
        let distToRunwayX = 0;
        if (this.phys.pos.x > this.#runwayThresholdPos.x) {               // to the right of runway
          distToRunwayX = this.phys.pos.x - this.#runwayThresholdPos.x;
        } else if (this.phys.pos.x > this.#runwayThresholdPos.x - 3000) { // above runway
          distToRunwayX = 0;
        } else {                                                          // to the left of runway, wrap around map
          distToRunwayX = sim_res_x * cellHeight + (this.phys.pos.x - this.#runwayThresholdPos.x);
        }
        let vecToRunway = new Vec2D(distToRunwayX, distToRunwayY);
        return vecToRunway;
      } else {
        let distToRunwayY = this.phys.pos.y - this.#runwayThresholdPos.y;
        let distToRunwayX = 0;
        if (this.phys.pos.x < this.#runwayThresholdPos.x) {               // to the left of runway
          distToRunwayX = this.#runwayThresholdPos.x - this.phys.pos.x;
        } else if (this.phys.pos.x < this.#runwayThresholdPos.x + 3000) { // above runway
          distToRunwayX = 0;
        } else {                                                          // to the left of runway, wrap around map
          distToRunwayX = sim_res_x * cellHeight + (this.phys.pos.x - this.#runwayThresholdPos.x);
        }
        let vecToRunway = new Vec2D(distToRunwayX, distToRunwayY);
        return vecToRunway;
      }
    }

    takeUserInput()
    {
      this.prevThrottle = this.throttle;

      if (upPressed) {
        this.throttle += 0.01;
      } else if (downPressed) {
        this.throttle -= 0.01;
      }

      const [autopilotElevator, autopilotThrottle] = this.#autopilot.update(this.phys.angle * radToDeg, this.phys.pos.y, this.phys.vel, this.#IAS, this.calcVecToRunway(), this.#gearOnGround);

      this.#autopilot.targetAltitude = this.#instrumentPanel.getTargetAlt();
      this.#autopilot.targetIAS = this.#instrumentPanel.getTargetIAS();
      this.#autopilot.targetGlideslope = this.#instrumentPanel.getTargetGlideslope();

      if (this.#autopilot.autoThrottleEnabled) {
        this.throttle = autopilotThrottle;

        if (this.throttle < 0.0)
          this.#braking = true;
      }

      const gp = navigator.getGamepads()[0];

      if (this.#autopilotEnabled) {

        this.elevator = autopilotElevator;
      } else if (gp) {
        this.elevator = -gp.axes[1];
      } else {                                                              // manual elevator control
        this.elevator = (mouseY - canvas.height / 2) / canvas.height * 2.0; // pitch input -1.0 to +1.0
      }

      // this.elevator /= 1.0 + Math.max(this.#airspeed - 80, 0.) * 0.01;          // limit elevator throw at higher airspeed
      this.elevator += Math.max(-this.phys.angle * radToDeg - 50.0, 0.) * 0.03; // limit elevator to prevent going down steeper than vertical
      this.elevator -= Math.max(this.phys.angle * radToDeg - 50.0, 0.) * 0.03;  // limit elevator to prevent going up steeper than vertical

      // console.log(this.phys.angle * radToDeg, this.elevator);

      if (gp) {
        if (!this.#autopilot.autoThrottleEnabled) {
          this.throttle = (gp.axes[2] + 1.) / 2.;
          this.throttle *= -gp.axes[4]; // reverse thrust
        }
        this.#braking = gp.buttons[0].pressed;

        this.setGear(gp.axes[7] > 0.)
      }

      this.throttle = clamp(this.throttle, (this.#gearOnGround && (this.prevThrottle < 0. || this.#autopilot.autoThrottleEnabled || gp)) ? -0.3 : 0.0,
                            (this.prevThrottle > 0. || this.#autopilot.autoThrottleEnabled || gp) ? 1.0 : 0.0);
    }

    display()
    {
      let normXpos = this.phys.pos.x / cellHeight / sim_res_x;
      let normYpos = (this.phys.pos.y / cellHeight + 1.0) / sim_res_y;

      // console.log(normXpos, normYpos);
      gl.useProgram(skyBackgroundDisplayProgram);
      gl.uniform3f(gl.getUniformLocation(skyBackgroundDisplayProgram, 'planePos'), normXpos, normYpos, this.directionIsLeft ? this.phys.angle : -this.phys.angle);
      gl.useProgram(advectionProgram);
      gl.uniform4f(gl.getUniformLocation(advectionProgram, 'airplaneValues'), normXpos, normYpos, this.throttle, this.#framesSinceCrash > 0 ? 1.0 : (zPressed ? -1.0 : 0.0));
      gl.useProgram(skyBackgroundDisplayProgram);

      if (this.#camFollow) {
        cam.tarXpos = -normXpos * 2.0 + 1.0;
        cam.tarYpos = -normYpos * 2.0 * (sim_res_y / sim_res_x) + (sim_res_y / sim_res_x);
      }

      let vecToRunway = this.calcVecToRunway();

      this.#instrumentPanel.display(this.phys.angle * radToDeg, this.#relVelAngle * radToDeg, this.phys.pos.y, this.#radarAltitude, this.#IAS, this.phys.vel, this.#OAT, this.throttle * 100.0,
                                    this.jetEngine.N1, this.elevator, this.#autopilot.targetPitch, this.#autopilotEnabled, this.#gearStatus, vecToRunway.angle() * radToDeg, vecToRunway,
                                    this.#braking);
    }
  }

  var airplane = new Airplane();

  document.body.style.overflow = 'hidden'; // prevent scrolling bar from apearing

  canvas = document.getElementById('mainCanvas');

  var contextAttributes = {
    alpha : false,
    desynchronized : false,
    antialias : false,
    depth : false,
    failIfMajorPerformanceCaveat : false,
    powerPreference : 'high-performance',
    premultipliedAlpha : true, // true
    preserveDrawingBuffer : false,
    stencil : false,
  };
  gl = canvas.getContext('webgl2', contextAttributes);
  // console.log(gl.getContextAttributes());

  if (!gl) {
    alert('Your browser does not support WebGL2, Download a new browser.');
    throw ' Error: Your browser does not support WebGL2';
  }

  // SETUP GUI

  if (guiControlsFromSaveFile == null) { // use default settings
    setupDatGui(JSON.stringify(guiControls_default));
    guiControls.simHeight = sim_height;
    guiControls.globalEffectsEndAlt = sim_height;

    if (startDate) {
      guiControls.month = startDate.getMonth() + 1 + startDate.getDate() / 30.5;
    }

    if (startLatitude) {
      guiControls.latitude = startLatitude;
    }

  } else {
    setupDatGui(guiControlsFromSaveFile);                     // use settings from save file

    for (const [key, value] of Object.entries(guiControls)) { // set numerical values that could not be loaded from the savefile to their defaults.
      if (value === -1) {
        guiControls[key] = guiControls_default[key];
      }
    }
  }

  function setGuiUniforms()
  { // set all uniforms to new values
    if (typeof hydroSurfaceProgram !== 'undefined' && uLoc_hydroSurf_landEvap) {
      gl.useProgram(hydroSurfaceProgram);
      gl.uniform1f(uLoc_hydroSurf_landEvap, guiControls.landEvaporation);
      gl.uniform1f(uLoc_hydroSurf_waterEvap, guiControls.waterEvaporation);
    }
    gl.useProgram(boundaryProgram);
    gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'vorticity'), guiControls.vorticity);
    gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'landEvaporation'), guiControls.landEvaporation);
    gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'waterEvaporation'), guiControls.waterEvaporation);
    gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'dynamicWaterTemperature'), guiControls.dynamicWaterTemperature ? 1.0 : 0.0);
    gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'evapHeat'), guiControls.evapHeat);
    gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'waterWeight'), guiControls.waterWeight);
    gl.useProgram(velocityProgram);
    gl.uniform1f(gl.getUniformLocation(velocityProgram, 'dragMultiplier'), guiControls.dragMultiplier);
    gl.uniform1f(gl.getUniformLocation(velocityProgram, 'wind'), guiControls.wind);
    gl.useProgram(lightingProgram);
    gl.uniform1f(gl.getUniformLocation(lightingProgram, 'waterTemperature'), CtoK(guiControls.waterTemperature));
    gl.uniform1f(gl.getUniformLocation(lightingProgram, 'greenhouseGases'), guiControls.greenhouseGases);
    gl.uniform1f(gl.getUniformLocation(lightingProgram, 'waterGreenHouseEffect'), guiControls.waterGreenHouseEffect);
    gl.uniform1f(gl.getUniformLocation(lightingProgram, 'IR_rate'), guiControls.IR_rate);
    gl.useProgram(advectionProgram);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'evapHeat'), guiControls.evapHeat);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'meltingHeat'), guiControls.meltingHeat);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'condensationRate'), guiControls.condensationRate);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalDrying'), guiControls.globalDrying);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalHeating'), guiControls.globalHeating);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'soundingForcing'), guiControls.soundingForcing);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalEffectsStartAlt'), guiControls.globalEffectsStartAlt / guiControls.simHeight);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalEffectsEndAlt'), guiControls.globalEffectsEndAlt / guiControls.simHeight);
    gl.uniform1f(gl.getUniformLocation(advectionProgram, 'waterTemperature'), CtoK(guiControls.waterTemperature));
    gl.useProgram(precipitationProgram);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'evapHeat'), guiControls.evapHeat);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'meltingHeat'), guiControls.meltingHeat);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'aboveZeroThreshold'), guiControls.aboveZeroThreshold);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'subZeroThreshold'), guiControls.subZeroThreshold);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'spawnChanceMult'), guiControls.spawnChance);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'snowDensity'), guiControls.snowDensity);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'fallSpeed'), guiControls.fallSpeed);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'growthRate0C'), guiControls.growthRate0C);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'growthRate_30C'), guiControls.growthRate_30C);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'freezingRate'), guiControls.freezingRate);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'meltingRate'), guiControls.meltingRate);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'evapRate'), guiControls.evapRate);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'numDroplets'), NUM_DROPLETS);
    gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'inactiveDroplets'), (guiControls.inactiveDroplets > 0 ? guiControls.inactiveDroplets : NUM_DROPLETS));
    gl.useProgram(postProcessingProgram);
    gl.uniform1f(gl.getUniformLocation(postProcessingProgram, 'exposure'), guiControls.exposure);
  }

  function setupDatGui(strGuiControls)
  {
    datGui = new dat.GUI();
    guiControls = JSON.parse(strGuiControls); // load settings object

    guiControls.tool = 'TOOL_NONE';
    guiControls.showDrops = true;

    cam.wrapHorizontally = guiControls.wrapHorizontally;
    cam.smooth = guiControls.SmoothCam;

    if (guiControls.wrapHorizontally)
      horizontalDisplayMult = 3.0;
    else
      horizontalDisplayMult = 1.0;


    if (frameNum == 0) {
      // only hide during initial setup. When resetting settings and
      // reinitializing datGui, H key no longer works to unhide it
      datGui.hide();
    }
    // add functions to guicontrols object
    guiControls.download = function() { prepareDownload(); };
    guiControls.restartStage = function() { if (typeof window.restartCurrentStage === 'function') window.restartCurrentStage(); };
    guiControls.mainMenu = function() { if (typeof window.returnToMainMenu === 'function') window.returnToMainMenu(); };

    guiControls.resetSettings = function() {
      if (confirm('Are you sure you want to reset all settings to default?')) {
        datGui.destroy();                                 // remove datGui completely
        setupDatGui(JSON.stringify(guiControls_default)); // generate new one with new settings
        setGuiUniforms();
        hideOrShowGraph();
        updateSunlight();
      }
    };

    var fluidParams_folder = datGui.addFolder('Fluid');

    fluidParams_folder.add(guiControls, 'vorticity', 0.0, 0.010, 0.001)
      .onChange(function() {
        gl.useProgram(boundaryProgram);
        gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'vorticity'), guiControls.vorticity);
      })
      .name('Vorticity');

    fluidParams_folder.add(guiControls, 'dragMultiplier', 0.0, 1.0, 0.01)
      .onChange(function() {
        gl.useProgram(velocityProgram);
        gl.uniform1f(gl.getUniformLocation(velocityProgram, 'dragMultiplier'), guiControls.dragMultiplier);
      })
      .name('Drag');

    fluidParams_folder.add(guiControls, 'wind', -1.0, 1.0, 0.01)
      .onChange(function() {
        gl.useProgram(velocityProgram);
        gl.uniform1f(gl.getUniformLocation(velocityProgram, 'wind'), guiControls.wind);
      })
      .name('Wind');

    fluidParams_folder.add(guiControls, 'globalDrying', 0.0, 0.0001, 0.000001)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalDrying'), guiControls.globalDrying);
      })
      .name('Global Drying');

    fluidParams_folder.add(guiControls, 'globalHeating', -0.001, 0.001, 0.00001)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalHeating'), guiControls.globalHeating);
      })
      .name('Global Heating');

    // , 0, 1.0, 0.01
    fluidParams_folder.add(guiControls, 'soundingForcing', 0, 1.0, 0.01)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'soundingForcing'), guiControls.soundingForcing);
      })
      .name('Sounding Forcing');

    fluidParams_folder.add(guiControls, 'globalEffectsEndAlt', 0, guiControls.simHeight, 10)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        if (guiControls.globalEffectsEndAlt < guiControls.globalEffectsStartAlt) {
          guiControls.globalEffectsStartAlt = guiControls.globalEffectsEndAlt;
          gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalEffectsStartAlt'), guiControls.globalEffectsStartAlt / guiControls.simHeight);
        }
        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalEffectsEndAlt'), guiControls.globalEffectsEndAlt / guiControls.simHeight);
      })
      .listen()
      .name('Apply below altitude');

    fluidParams_folder.add(guiControls, 'globalEffectsStartAlt', 0, guiControls.simHeight, 10)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        if (guiControls.globalEffectsStartAlt > guiControls.globalEffectsEndAlt) {
          guiControls.globalEffectsEndAlt = guiControls.globalEffectsStartAlt;
          gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalEffectsEndAlt'), guiControls.globalEffectsEndAlt / guiControls.simHeight);
        }

        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'globalEffectsStartAlt'), guiControls.globalEffectsStartAlt / guiControls.simHeight);
      })
      .listen()
      .name('Apply above altitude');


    var UI_folder = datGui.addFolder('User Interaction');

    UI_folder
      .add(guiControls, 'tool', {
        'Flashlight' : 'TOOL_NONE',
        'Temperature' : 'TOOL_TEMPERATURE',
        'Cool Air' : 'TOOL_COOL',
        'Cloud / Steam' : 'TOOL_CLOUD',
        'Clear Clouds' : 'TOOL_CLEAR_CLOUD',
        'Water Vapor / Cloud' : 'TOOL_WATER',
        'Land' : 'TOOL_WALL_LAND',
        'Lower Terrain' : 'TOOL_ERASE_LAND',
        'Lake / Sea' : 'TOOL_WALL_SEA',
        'Urban' : 'TOOL_WALL_URBAN',
        'Runway' : 'TOOL_WALL_RUNWAY',
        'Industrial' : 'TOOL_WALL_INDUSTRIAL',
        'Fire' : 'TOOL_WALL_FIRE',
        'Smoke / Dust' : 'TOOL_SMOKE',
        'Soil Moisture' : 'TOOL_WALL_MOIST',
        'Vegetation' : 'TOOL_VEGETATION',
        'Snow' : 'TOOL_WALL_SNOW',
        'Clear Snow' : 'TOOL_CLEAR_SNOW',
        'Wind' : 'TOOL_WIND',
        'Weather Station' : 'TOOL_STATION',
        'Remove Weather Station' : 'TOOL_ERASE_STATION',
      })
      .name('Tool')
      .listen();
    UI_folder.add(guiControls, 'brushSize', 1, 200, 1).name('Brush Diameter').listen();
    UI_folder.add(guiControls, 'wholeWidth').name('Whole Width Brush').listen();
    UI_folder.add(guiControls, 'brushIntensity', 0.005, 0.05, 0.001).name('Brush Intensity');
    UI_folder.add(guiControls, 'allowCaves')
      .onChange(function() {
        gl.useProgram(boundaryProgram);
        gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'allowCaves'), guiControls.allowCaves ? 1 : 0);
      })
      .name('Allow Caves');

    var radiation_folder = datGui.addFolder('Radiation');

    radiation_folder.add(guiControls, 'timeOfDay', 0.0, 23.96, 0.01).onChange(onUpdateTimeOfDaySlider).name('Time of day').listen();

    radiation_folder.add(guiControls, 'dayNightCycle').name('Day/Night Cycle').listen();

    radiation_folder.add(guiControls, 'accelerateNight').name('Accelerate Night').listen();

    radiation_folder.add(guiControls, 'latitude', -90.0, 90.0, 0.1).onChange(function() { updateSunlight(); }).name('Latitude').listen();

    radiation_folder.add(guiControls, 'month', 1.0, 12.99, 0.01).onChange(onUpdateMonthSlider).name('Month').listen();

    radiation_folder.add(guiControls, 'sunAngle', -10.0, 190.0, 0.1)
      .onChange(function() {
        updateSunlight('MANUAL_ANGLE');
        guiControls.dayNightCycle = false;
      })
      .name('Sun Angle')
      .listen();

    radiation_folder.add(guiControls, 'sunIntensity', 0.0, 2.0, 0.01).onChange(function() { updateSunlight('MANUAL_ANGLE'); }).name('Sun Intensity');

    radiation_folder.add(guiControls, 'greenhouseGases', 0.0, 0.01, 0.0001)
      .onChange(function() {
        gl.useProgram(lightingProgram);
        gl.uniform1f(gl.getUniformLocation(lightingProgram, 'greenhouseGases'), guiControls.greenhouseGases);
      })
      .name('Greenhouse Gases');

    radiation_folder.add(guiControls, 'waterGreenHouseEffect', 0.0, 0.01, 0.0001)
      .onChange(function() {
        gl.useProgram(lightingProgram);
        gl.uniform1f(gl.getUniformLocation(lightingProgram, 'waterGreenHouseEffect'), guiControls.waterGreenHouseEffect);
      })
      .name('Water Vapor Greenhouse Effect');

    radiation_folder
      .add(guiControls, 'IR_rate', 0.0, 10.0, 0.1)
      /*.onChange(function() {
        gl.useProgram(lightingProgram);
        gl.uniform1f(gl.getUniformLocation(lightingProgram, 'IR_rate'), guiControls.IR_rate);
      })*/
      .name('IR Multiplier');

    var water_folder = datGui.addFolder('Water');

    water_folder.add(guiControls, 'waterTemperature', 0.0, 40.0, 0.1)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'waterTemperature'), CtoK(guiControls.waterTemperature));
        gl.useProgram(lightingProgram);
        gl.uniform1f(gl.getUniformLocation(lightingProgram, 'waterTemperature'), CtoK(guiControls.waterTemperature));
      })
      .name('Lake / Sea Temperature (°C)');

    water_folder.add(guiControls, 'dynamicWaterTemperature').name('Dynamic Water Temperature').onChange(function() {
      gl.useProgram(boundaryProgram);
      gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'dynamicWaterTemperature'), guiControls.dynamicWaterTemperature ? 1.0 : 0.0);
    });

    water_folder.add(guiControls, 'landEvaporation', 0.0, 0.0002, 0.00001)
      .onChange(function() {
        gl.useProgram(boundaryProgram);
        gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'landEvaporation'), guiControls.landEvaporation);
        if (uLoc_hydroSurf_landEvap) {
          gl.useProgram(hydroSurfaceProgram);
          gl.uniform1f(uLoc_hydroSurf_landEvap, guiControls.landEvaporation);
        }
      })
      .name('Land Evaporation');
    water_folder.add(guiControls, 'waterEvaporation', 0.0, 0.0004, 0.00001)
      .onChange(function() {
        gl.useProgram(boundaryProgram);
        gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'waterEvaporation'), guiControls.waterEvaporation);
        if (uLoc_hydroSurf_waterEvap) {
          gl.useProgram(hydroSurfaceProgram);
          gl.uniform1f(uLoc_hydroSurf_waterEvap, guiControls.waterEvaporation);
        }
      })
      .name('Lake / Sea Evaporation');
    water_folder.add(guiControls, 'evapHeat', 0.0, 5.0, 0.1)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'evapHeat'), guiControls.evapHeat);
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'evapHeat'), guiControls.evapHeat);
        gl.useProgram(boundaryProgram);
        gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'evapHeat'), guiControls.evapHeat);
      })
      .name('Evaporation Heat');
    water_folder.add(guiControls, 'meltingHeat', 0.0, 5.0, 0.1)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'meltingHeat'), guiControls.meltingHeat);
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'meltingHeat'), guiControls.meltingHeat);
      })
      .name('Melting Heat');
    water_folder.add(guiControls, 'condensationRate', 0.001, 0.020, 0.001)
      .onChange(function() {
        gl.useProgram(advectionProgram);
        gl.uniform1f(gl.getUniformLocation(advectionProgram, 'condensationRate'), guiControls.condensationRate);
      })
      .listen()
      .name('Condensation Rate');
    water_folder.add(guiControls, 'waterWeight', 0.0, 2.0, 0.01)
      .onChange(function() {
        gl.useProgram(boundaryProgram);
        gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'waterWeight'), guiControls.waterWeight);
      })
      .name('Water Weight');

    var precipitation_folder = datGui.addFolder('Precipitation');

    precipitation_folder.add(guiControls, 'aboveZeroThreshold', 0.1, 2.0, 0.001)
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'aboveZeroThreshold'), guiControls.aboveZeroThreshold);
      })
      .name('Precipitation Threshold +°C');

    precipitation_folder.add(guiControls, 'subZeroThreshold', 0.0, 1.0, 0.001)
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'subZeroThreshold'), guiControls.subZeroThreshold);
      })
      .name('Precipitation Threshold -°C');

    precipitation_folder.add(guiControls, 'spawnChance', 0.00005, 0.0025, 0.00005)
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'spawnChanceMult'), guiControls.spawnChance);
      })
      .name('Spawn Rate')
      .listen();

    precipitation_folder.add(guiControls, 'snowDensity', 0.1, 0.9, 0.01)
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'snowDensity'), guiControls.snowDensity);
      })
      .name('Snow Density');

    precipitation_folder.add(guiControls, 'fallSpeed', 0.0001, 0.001, 0.0001)
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'fallSpeed'), guiControls.fallSpeed);
      })
      .name('Fall Speed');

    precipitation_folder.add(guiControls, 'growthRate0C', 0.0001, 0.005, 0.0001)
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'growthRate0C'), guiControls.growthRate0C);
      })
      .name('Growth Rate 0°C');

    precipitation_folder.add(guiControls, 'growthRate_30C', 0.0001, 0.005, 0.0001)
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'growthRate_30C'), guiControls.growthRate_30C);
      })
      .name('Growth Rate -30°C');

    precipitation_folder
      .add(guiControls, 'freezingRate', 0.0005, 0.01, 0.0001) // 0.0035
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'freezingRate'), guiControls.freezingRate);
      })
      .name('Freezing Rate');

    precipitation_folder
      .add(guiControls, 'meltingRate', 0.0005, 0.01, 0.0001) // 0.0035
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'meltingRate'), guiControls.meltingRate);
      })
      .name('Melting Rate');

    precipitation_folder.add(guiControls, 'evapRate', 0.0001, 0.005, 0.0001)
      .onChange(function() {
        gl.useProgram(precipitationProgram);
        gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'evapRate'), guiControls.evapRate);
      })
      .name('Evaporation Rate');

    precipitation_folder.add(guiControls, 'inactiveDroplets', 0, NUM_DROPLETS).listen().name('Inactive Droplets');


    var display_folder = datGui.addFolder('Display');

    display_folder
      .add(guiControls, 'displayMode', {
        '1 Temperature -26°C to 30°C' : 'DISP_TEMPERATURE',
        '2 Water Vapor' : 'DISP_WATER',
        '3 Realistic' : 'DISP_REAL',
        '4 Horizontal Velocity' : 'DISP_HORIVEL',
        '5 Vertical Velocity' : 'DISP_VERTVEL',
        '6 IR Heating / Cooling' : 'DISP_IRHEATING',
        '7 IR Down -60°C to 26°C' : 'DISP_IRDOWNTEMP',
        '8 IR Up -26°C to 30°C' : 'DISP_IRUPTEMP',
        '9 Precipitation Mass' : 'DISP_PRECIPFEEDBACK_MASS',
        'Precipitation Heating/Cooling' : 'DISP_PRECIPFEEDBACK_HEAT',
        'Precipitation Condensation/Evaporation' : 'DISP_PRECIPFEEDBACK_VAPOR',
        'Rain Deposition' : 'DISP_PRECIPFEEDBACK_RAIN',
        'Snow Deposition' : 'DISP_PRECIPFEEDBACK_SNOW',
        'Precipitation/Soil Moisture' : 'DISP_SOIL_MOISTURE',
        'Curl' : 'DISP_CURL',
        'Relative Humidity / Cloud Density' : 'DISP_HUMD',
        'Air Quality' : 'DISP_AIRQUALITY'
      })
      .name('Display Mode')
      .listen();
    display_folder.add(guiControls, 'exposure', 0.5, 5.0, 0.01)
      .onChange(function() {
        gl.useProgram(postProcessingProgram);
        gl.uniform1f(gl.getUniformLocation(postProcessingProgram, 'exposure'), guiControls.exposure);
      })
      .name('Exposure');

    display_folder.add(guiControls, 'camSpeed', 0.001, 0.050, 0.001).name('Camera Pan Speed');


    display_folder.add(guiControls, 'wrapHorizontally')
      .onChange(function() {
        cam.wrapHorizontally = guiControls.wrapHorizontally;
        cam.center();
        if (guiControls.wrapHorizontally)
          horizontalDisplayMult = 3.0;
        else
          horizontalDisplayMult = 1.0;
      })
      .name('Wrap Horizontally');

    display_folder.add(guiControls, 'SmoothCam').onChange(function() { cam.smooth = guiControls.SmoothCam; }).name('Smooth Camera');

    display_folder.add(guiControls, 'showGraph').onChange(hideOrShowGraph).name('Show Sounding Graph').listen();
    display_folder.add(guiControls, 'showDrops').name('Show Droplets').listen();
    display_folder.add(guiControls, 'realDewPoint').name('Show Real Dew Point');


    display_folder.add(guiControls, 'twelveHourClock').name('12-hour clock');

    display_folder.add(uiThemeState, 'liquidGlass')
      .name('Liquid Glass UI')
      .listen()
      .onChange(function(val) {
        if (typeof window.setLiquidGlassEnabled === 'function')
          window.setLiquidGlassEnabled(val);
      });

    display_folder.add({
      clearProbes : function() {
        while (weatherStations.length > 0) {
          weatherStations[weatherStations.length - 1].destroy();
        }
        lgLayoutDirty = true;
      }
    }, 'clearProbes').name('Clear All Probes');

    display_folder
      .add(guiControls, 'lengthUnit', {
        'km / meters / cm / mm' : 'LENGTH_UNIT_METRIC',
        'miles / ft / inch' : 'LENGTH_UNIT_IMPERIAL',
      })
      .name('Length Unit')
      .onChange(function() {
        for (i = 0; i < weatherStations.length; i++) {
          weatherStations[i].clearChart();
        }
      });

    display_folder
      .add(guiControls, 'speedUnit', {
        'km/h' : 'SPEED_UNIT_KMH',
        'm/s' : 'SPEED_UNIT_MS',
        'mph' : 'SPEED_UNIT_MPH',
        'kt' : 'SPEED_UNIT_KT',
      })
      .name('Speed Unit')
      .onChange(function() {
        for (i = 0; i < weatherStations.length; i++) {
          weatherStations[i].clearChart();
        }
      });

    display_folder
      .add(guiControls, 'tempUnit', {
        '°C' : 'TEMP_UNIT_C',
        '°F' : 'TEMP_UNIT_F',
        'K' : 'TEMP_UNIT_K',
      })
      .name('Temperature Unit')
      .onChange(function() {
        for (i = 0; i < weatherStations.length; i++) {
          weatherStations[i].clearChart();
        }
      });


    var advanced_folder = datGui.addFolder('Advanced');

    advanced_folder.add(guiControls, 'enablePrecipitation')
      .onChange(function() {
        initRainDrops();
        setupPrecipitationBuffers();
        guiControls.inactiveDroplets = NUM_DROPLETS;
        gl.useProgram(precipitationProgram);
        gl.uniform1f(uLoc_precip_inactiveDroplets, NUM_DROPLETS);
        gl.bindFramebuffer(gl.FRAMEBUFFER, precipitationFeedbackFrameBuff);
        gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2 ]);
        gl.clearColor(0.0, 0.0, 0.0, 0.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      })
      .name('Enable Precipitation');

    advanced_folder.add(guiControls, 'IterPerFrame', 1, 50, 1).onChange(function() { guiControls.auto_IterPerFrame = false; }).name('Iterations / Frame').listen();

    advanced_folder.add(guiControls, 'auto_IterPerFrame').name('Auto Adjust').listen();


    advanced_folder.add(guiControls, 'sound').name('Enable Sound').onChange(function() {
      if (guiControls.sound) {
        if (soundSystem == null) {
          soundSystem = new SoundSystem();
        }
      } else {
        soundSystem?.mute();
      }
    });

    advanced_folder.add(guiControls, 'resetSettings').name('Reset all settings');

    datGui.add(guiControls, 'paused').onChange(handlePause).name('Paused').listen();
    datGui.add(guiControls, 'download').name('Save Simulation to File');
    datGui.add(guiControls, 'restartStage').name('Restart Stage');
    datGui.add(guiControls, 'mainMenu').name('Main Menu');

    const compactUi = isMobileDevice || window.innerWidth <= 960;
    datGui.width = compactUi ? Math.min(300, Math.floor(window.innerWidth * 0.82)) : 400;
    if (compactUi) {
      datGui.close();
    }
  }

  // guiControls.paused = true; // pause before first iteration for debugging

  await loadingBar.set(3, 'Initializing Sounding Graph');
  // END OF GUI

  function updateMobileHudVisibility()
  {
    const setupBanner = document.getElementById('setupBanner');
    const mobileHud = document.getElementById('mobileHud');
    const mobileHudToggle = document.getElementById('mobileHudToggle');
    const topSpeedBar = document.getElementById('topSpeedBar');
    if (SETUP_MODE) {
      if (setupBanner)
        setupBanner.style.display = 'flex';
      if (topSpeedBar)
        topSpeedBar.style.display = 'none';
      if (mobileHud)
        mobileHud.style.display = 'none';
      if (mobileHudToggle)
        mobileHudToggle.style.display = 'none';
    } else {
      if (setupBanner)
        setupBanner.style.display = 'none';
      if (topSpeedBar)
        topSpeedBar.style.display = 'inline-flex';
      if (isMobileDevice || window.innerWidth <= 960) {
        if (mobileHud)
          mobileHud.style.display = 'flex';
        if (mobileHudToggle)
          mobileHudToggle.style.display = 'none';
      } else {
        // Desktop users can also open the compact touch bar if they want (e.g. tablet/2-in-1)
        if (mobileHud)
          mobileHud.style.display = 'none';
        if (mobileHudToggle)
          mobileHudToggle.style.display = 'inline-flex';
      }
    }
  }

  function closeHudDrawers()
  {
    const toolsDrawer = document.getElementById('hudToolsDrawer');
    const viewDrawer = document.getElementById('hudViewDrawer');
    const hudToolsBtn = document.getElementById('hudToolsBtn');
    const hudViewBtn = document.getElementById('hudViewBtn');
    if (toolsDrawer)
      toolsDrawer.classList.remove('open');
    if (viewDrawer)
      viewDrawer.classList.remove('open');
    if (hudToolsBtn)
      hudToolsBtn.classList.remove('active');
    if (hudViewBtn)
      hudViewBtn.classList.remove('active');
    document.body.classList.remove('hud-drawer-open');
    if (typeof markGlassLayoutDirty === 'function') markGlassLayoutDirty(360);
  }

  function setupMobileHud()
  {
    const setupStartBtn = document.getElementById('setupStartBtn');
    const mobileHud = document.getElementById('mobileHud');
    const mobileHudToggle = document.getElementById('mobileHudToggle');
    const hudHideBtn = document.getElementById('hudHideBtn');
    const hudPauseBtn = document.getElementById('hudPauseBtn');
    const hudToolsBtn = document.getElementById('hudToolsBtn');
    const hudViewBtn = document.getElementById('hudViewBtn');
    const toolsDrawer = document.getElementById('hudToolsDrawer');
    const viewDrawer = document.getElementById('hudViewDrawer');
    const closeToolsDrawerBtn = document.getElementById('closeToolsDrawerBtn');
    const closeViewDrawerBtn = document.getElementById('closeViewDrawerBtn');
    const hudInvertBtn = document.getElementById('hudInvertBtn');
    const hudBrushSize = document.getElementById('hudBrushSize');
    const hudBrushIntensity = document.getElementById('hudBrushIntensity');
    const hudWholeWidthBtn = document.getElementById('hudWholeWidthBtn');
    const hudResetViewBtn = document.getElementById('hudResetViewBtn');
    const hudGraphBtn = document.getElementById('hudGraphBtn');
    const hudDropsBtn = document.getElementById('hudDropsBtn');
    const hudVecBtn = document.getElementById('hudVecBtn');
    const hudPlaneBtn = document.getElementById('hudPlaneBtn');
    const hudGuiBtn = document.getElementById('hudGuiBtn');
    const hudFullscreenBtn = document.getElementById('hudFullscreenBtn');

    const toolChips = document.querySelectorAll('#hudToolsDrawer [data-tool]');
    const displayChips = document.querySelectorAll('#hudViewDrawer [data-display]');

    function selectTool(toolId)
    {
      guiControls.tool = toolId;
      if (toolId === 'TOOL_STATION' || toolId === 'TOOL_ERASE_STATION') {
        displayWeatherStations = true;
        for (let i = 0; i < weatherStations.length; i++)
          weatherStations[i].setHidden(false);
      }
      if (toolId === 'TOOL_NONE' || toolId === 'TOOL_STATION' || toolId === 'TOOL_ERASE_STATION') {
        guiControls.wholeWidth = false;
        if (hudWholeWidthBtn)
          hudWholeWidthBtn.classList.remove('active');
      }
      let label = 'Pan';
      let iconName = 'pan';
      toolChips.forEach((chip) => {
        const isMatch = chip.getAttribute('data-tool') === toolId;
        chip.classList.toggle('active', isMatch);
        if (isMatch) {
          label = chip.textContent.trim();
          iconName = chip.getAttribute('data-icon') || 'pan';
        }
      });
      if (hudToolsBtn)
        hudToolsBtn.innerHTML = wcsIconMarkup(iconName) + '<span class="wcs-lbl">' + label + '</span>';
    }

    function selectDisplay(dispId)
    {
      guiControls.displayMode = dispId;
      displayChips.forEach((chip) => {
        chip.classList.toggle('active', chip.getAttribute('data-display') === dispId);
      });
    }

    if (setupStartBtn) {
      setupStartBtn.onclick = () => {
        if (SETUP_MODE)
          startSimulation();
      };
    }

    if (hudHideBtn && mobileHud && mobileHudToggle) {
      hudHideBtn.onclick = () => {
        closeHudDrawers();
        mobileHud.style.display = 'none';
        mobileHudToggle.style.display = 'inline-flex';
      };
      mobileHudToggle.onclick = () => {
        mobileHud.style.display = 'flex';
        mobileHudToggle.style.display = 'none';
      };
    }

    if (hudToolsBtn && toolsDrawer) {
      hudToolsBtn.onclick = () => {
        const willOpen = !toolsDrawer.classList.contains('open');
        closeHudDrawers();
        if (willOpen) {
          if ((isMobileDevice || window.innerWidth <= 960) && datGuiVisibleCompact)
            setCompactDatGuiVisible(false);
          toolsDrawer.classList.add('open');
          hudToolsBtn.classList.add('active');
          document.body.classList.add('hud-drawer-open');
          if (typeof markGlassLayoutDirty === 'function') markGlassLayoutDirty(420);
        }
      };
    }

    if (hudViewBtn && viewDrawer) {
      hudViewBtn.onclick = () => {
        const willOpen = !viewDrawer.classList.contains('open');
        closeHudDrawers();
        if (willOpen) {
          if ((isMobileDevice || window.innerWidth <= 960) && datGuiVisibleCompact)
            setCompactDatGuiVisible(false);
          viewDrawer.classList.add('open');
          hudViewBtn.classList.add('active');
          document.body.classList.add('hud-drawer-open');
          if (typeof markGlassLayoutDirty === 'function') markGlassLayoutDirty(420);
        }
      };
    }

    if (closeToolsDrawerBtn)
      closeToolsDrawerBtn.onclick = closeHudDrawers;
    if (closeViewDrawerBtn)
      closeViewDrawerBtn.onclick = closeHudDrawers;

    if (hudPauseBtn) {
      hudPauseBtn.onclick = () => {
        guiControls.paused = !guiControls.paused;
        handlePause();
        hudPauseBtn.innerHTML = wcsIconMarkup(guiControls.paused ? 'play' : 'pause');
        hudPauseBtn.classList.toggle('active', guiControls.paused);
      };
    }
    const hudSlowBtn = document.getElementById('hudSlowBtn');
    const hudFastBtn = document.getElementById('hudFastBtn');
    const hudSpeedLabel = document.getElementById('hudSpeedLabel');
    const syncSpeedLabel = () => {
      if (hudSpeedLabel)
        hudSpeedLabel.textContent = 'x' + Math.max(1, Math.round(guiControls.IterPerFrame || 1));
    };
    syncSpeedLabel();
    if (hudSlowBtn) {
      hudSlowBtn.onclick = () => {
        guiControls.auto_IterPerFrame = false;
        adjIterPerFrame(-1);
        syncSpeedLabel();
        hudSlowBtn.classList.add('active');
        setTimeout(() => hudSlowBtn.classList.remove('active'), 160);
      };
    }
    if (hudFastBtn) {
      hudFastBtn.onclick = () => {
        if (guiControls.paused) {
          guiControls.paused = false;
          handlePause();
          if (hudPauseBtn) {
            hudPauseBtn.innerHTML = wcsIconMarkup('pause');
            hudPauseBtn.classList.remove('active');
          }
        }
        guiControls.auto_IterPerFrame = false;
        adjIterPerFrame(1);
        syncSpeedLabel();
        hudFastBtn.classList.add('active');
        setTimeout(() => hudFastBtn.classList.remove('active'), 160);
      };
    }

    toolChips.forEach((chip) => {
      chip.onclick = () => {
        selectTool(chip.getAttribute('data-tool'));
        closeHudDrawers();
      };
    });

    displayChips.forEach((chip) => {
      chip.onclick = () => {
        selectDisplay(chip.getAttribute('data-display'));
      };
    });

    selectTool(guiControls.tool);
    selectDisplay(guiControls.displayMode);

    if (hudInvertBtn) {
      hudInvertBtn.onclick = () => {
        touchInvertActive = !touchInvertActive;
        hudInvertBtn.classList.toggle('active', touchInvertActive);
      };
    }

    if (hudBrushSize) {
      hudBrushSize.value = Math.round(guiControls.brushSize);
      hudBrushSize.oninput = () => { guiControls.brushSize = parseFloat(hudBrushSize.value); };
    }

    if (hudBrushIntensity) {
      hudBrushIntensity.value = guiControls.brushIntensity;
      hudBrushIntensity.oninput = () => { guiControls.brushIntensity = parseFloat(hudBrushIntensity.value); };
    }

    if (hudWholeWidthBtn) {
      hudWholeWidthBtn.onclick = () => {
        if (guiControls.tool !== 'TOOL_NONE') {
          guiControls.wholeWidth = !guiControls.wholeWidth;
          hudWholeWidthBtn.classList.toggle('active', guiControls.wholeWidth);
        }
      };
    }

    if (hudResetViewBtn) {
      hudResetViewBtn.onclick = () => {
        cam.center();
        closeHudDrawers();
      };
    }

    if (hudGraphBtn) {
      hudGraphBtn.classList.toggle('active', !!guiControls.showGraph);
      hudGraphBtn.onclick = () => {
        guiControls.showGraph = !guiControls.showGraph;
        hideOrShowGraph();
        hudGraphBtn.classList.toggle('active', guiControls.showGraph);
      };
    }

    if (hudDropsBtn) {
      hudDropsBtn.classList.toggle('active', !!guiControls.showDrops);
      hudDropsBtn.onclick = () => {
        guiControls.showDrops = !guiControls.showDrops;
        hudDropsBtn.classList.toggle('active', guiControls.showDrops);
      };
    }

    if (hudVecBtn) {
      hudVecBtn.onclick = () => {
        displayVectorField = !displayVectorField;
        hudVecBtn.classList.toggle('active', displayVectorField);
      };
    }

    if (hudPlaneBtn) {
      hudPlaneBtn.onclick = () => {
        closeHudDrawers();
        if (airplaneMode) {
          airplane.disableAirplaneMode();
          hudPlaneBtn.classList.remove('active');
        } else if (!SETUP_MODE) {
          airplane.enableAirplaneMode(false);
          hudPlaneBtn.classList.add('active');
        }
      };
    }

    var datGuiVisibleCompact = false;
    function setCompactDatGuiVisible(show)
    {
      if (!datGui)
        return;
      datGuiVisibleCompact = show;
      if (show) {
        datGui.show();
        datGui.open();
      } else {
        datGui.close();
        if (isMobileDevice || window.innerWidth <= 960) {
          datGui.hide();
        }
      }
      if (hudGuiBtn)
        hudGuiBtn.classList.toggle('active', show);
    }

    if (hudGuiBtn) {
      hudGuiBtn.onclick = () => {
        if (!datGui)
          return;
        closeHudDrawers();
        if (isMobileDevice || window.innerWidth <= 960) {
          setCompactDatGuiVisible(!datGuiVisibleCompact);
        } else {
          if (datGui.closed)
            datGui.open();
          else
            datGui.close();
        }
      };
    }

    const hudStationsBtn = document.getElementById('hudStationsBtn');
    if (hudStationsBtn) {
      hudStationsBtn.classList.toggle('active', !!displayWeatherStations);
      hudStationsBtn.onclick = () => {
        displayWeatherStations = !displayWeatherStations;
        for (let i = 0; i < weatherStations.length; i++) {
          weatherStations[i].setHidden(!displayWeatherStations);
        }
        if (!displayWeatherStations && (guiControls.tool == 'TOOL_STATION' || guiControls.tool == 'TOOL_ERASE_STATION')) {
          guiControls.tool = 'TOOL_NONE';
        }
        hudStationsBtn.classList.toggle('active', displayWeatherStations);
      };
    }

    const hudClearStationsBtn = document.getElementById('hudClearStationsBtn');
    if (hudClearStationsBtn) {
      hudClearStationsBtn.onclick = () => {
        while (weatherStations.length > 0) {
          weatherStations[weatherStations.length - 1].destroy();
        }
        lgLayoutDirty = true;
        closeHudDrawers();
      };
    }

    const hudLiquidGlassBtn = document.getElementById('hudLiquidGlassBtn');
    if (hudLiquidGlassBtn) {
      hudLiquidGlassBtn.classList.toggle('active', window.isLiquidGlassEnabled());
      hudLiquidGlassBtn.onclick = () => {
        window.setLiquidGlassEnabled(!window.isLiquidGlassEnabled());
      };
    }

    const hudRestartBtn = document.getElementById('hudRestartBtn');
    const hudRestartDrawerBtn = document.getElementById('hudRestartDrawerBtn');
    const handleRestartStage = () => {
      closeHudDrawers();
      soundSystem?.playUiTick(0.92);
      setTimeout(() => { window.restartCurrentStage?.(); }, 45);
    };
    if (hudRestartBtn) hudRestartBtn.onclick = handleRestartStage;
    if (hudRestartDrawerBtn) hudRestartDrawerBtn.onclick = handleRestartStage;

    const hudHomeBtn = document.getElementById('hudHomeBtn');
    const hudHomeDrawerBtn = document.getElementById('hudHomeDrawerBtn');
    const handleReturnMenu = () => {
      closeHudDrawers();
      soundSystem?.playUiTick(0.82);
      setTimeout(() => { window.returnToMainMenu?.(); }, 45);
    };
    if (hudHomeBtn) hudHomeBtn.onclick = handleReturnMenu;
    if (hudHomeDrawerBtn) hudHomeDrawerBtn.onclick = handleReturnMenu;

    // Subtle organic tactile sound feedback for HUD buttons (zero 8-bit beeps)
    document.querySelectorAll('#mobileHud .dock-btn, #hudToolsDrawer .hud-chip, #hudViewDrawer .hud-chip, .drawer-close').forEach((btn) => {
      if (btn.id === 'hudRestartBtn' || btn.id === 'hudRestartDrawerBtn' || btn.id === 'hudHomeBtn' || btn.id === 'hudHomeDrawerBtn') return;
      btn.addEventListener('click', () => {
        const pitch = btn.classList.contains('drawer-close') ? 0.84 : (btn.hasAttribute('data-tool') ? 1.08 : 1.0);
        soundSystem?.playUiTick(pitch);
      }, {passive : true});
    });

    const _lastHud = {
      tool : null,
      displayMode : null,
      paused : null,
      brushSize : null,
      brushIntensity : null,
      wholeWidth : null,
      invert : null,
      showGraph : null,
      showDrops : null,
      vec : null,
      stations : null,
      plane : null,
      glass : null
    };

    window.syncHudFromState = function() {
      if (_lastHud.tool !== guiControls.tool) {
        _lastHud.tool = guiControls.tool;
        selectTool(guiControls.tool);
      }
      if (_lastHud.displayMode !== guiControls.displayMode) {
        _lastHud.displayMode = guiControls.displayMode;
        selectDisplay(guiControls.displayMode);
      }
      const paused = !!guiControls.paused;
      if (_lastHud.paused !== paused && hudPauseBtn) {
        _lastHud.paused = paused;
        hudPauseBtn.innerHTML = wcsIconMarkup(paused ? 'play' : 'pause');
        hudPauseBtn.classList.toggle('active', paused);
      }
      const bSize = Math.round(guiControls.brushSize);
      if (_lastHud.brushSize !== bSize && hudBrushSize) {
        _lastHud.brushSize = bSize;
        hudBrushSize.value = bSize;
      }
      if (_lastHud.brushIntensity !== guiControls.brushIntensity && hudBrushIntensity) {
        _lastHud.brushIntensity = guiControls.brushIntensity;
        hudBrushIntensity.value = guiControls.brushIntensity;
      }
      const wholeWidth = !!guiControls.wholeWidth;
      if (_lastHud.wholeWidth !== wholeWidth && hudWholeWidthBtn) {
        _lastHud.wholeWidth = wholeWidth;
        hudWholeWidthBtn.classList.toggle('active', wholeWidth);
      }
      const invert = !!(touchInvertActive || ctrlPressed || penBarrelInverted);
      if (_lastHud.invert !== invert && hudInvertBtn) {
        _lastHud.invert = invert;
        hudInvertBtn.classList.toggle('active', invert);
      }
      const showGraph = !!guiControls.showGraph;
      if (_lastHud.showGraph !== showGraph && hudGraphBtn) {
        _lastHud.showGraph = showGraph;
        hudGraphBtn.classList.toggle('active', showGraph);
      }
      const showDrops = !!guiControls.showDrops;
      if (_lastHud.showDrops !== showDrops && hudDropsBtn) {
        _lastHud.showDrops = showDrops;
        hudDropsBtn.classList.toggle('active', showDrops);
      }
      const vec = !!displayVectorField;
      if (_lastHud.vec !== vec && hudVecBtn) {
        _lastHud.vec = vec;
        hudVecBtn.classList.toggle('active', vec);
      }
      const stations = !!displayWeatherStations;
      if (_lastHud.stations !== stations && hudStationsBtn) {
        _lastHud.stations = stations;
        hudStationsBtn.classList.toggle('active', stations);
      }
      const plane = !!airplaneMode;
      if (_lastHud.plane !== plane && hudPlaneBtn) {
        _lastHud.plane = plane;
        hudPlaneBtn.classList.toggle('active', plane);
      }
      const glass = window.isLiquidGlassEnabled();
      if (_lastHud.glass !== glass && hudLiquidGlassBtn) {
        _lastHud.glass = glass;
        hudLiquidGlassBtn.classList.toggle('active', glass);
      }
    };

    if (hudFullscreenBtn) {
      hudFullscreenBtn.onclick = () => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
      };
    }

    // Airplane touch controls
    const planeThrottleSlider = document.getElementById('planeThrottleSlider');
    const planeGearBtn = document.getElementById('planeGearBtn');
    const planeBrakeBtn = document.getElementById('planeBrakeBtn');
    const planeDropBtn = document.getElementById('planeDropBtn');
    const planeApBtn = document.getElementById('planeApBtn');
    const planeTurnBtn = document.getElementById('planeTurnBtn');
    const planeCamBtn = document.getElementById('planeCamBtn');
    const planeEngBtn = document.getElementById('planeEngBtn');
    const planeExitBtn = document.getElementById('planeExitBtn');

    if (planeThrottleSlider) {
      planeThrottleSlider.oninput = () => {
        if (airplaneMode)
          airplane.throttle = parseFloat(planeThrottleSlider.value) / 100.0;
      };
    }
    if (planeGearBtn)
      planeGearBtn.onclick = () => { if (airplaneMode) airplane.toggleGear(); };
    if (planeBrakeBtn) {
      const setBrk = (on) => { if (airplaneMode) airplane.setBrakes(on); planeBrakeBtn.classList.toggle('active', on); };
      planeBrakeBtn.addEventListener('pointerdown', () => setBrk(true));
      planeBrakeBtn.addEventListener('pointerup', () => setBrk(false));
      planeBrakeBtn.addEventListener('pointercancel', () => setBrk(false));
      planeBrakeBtn.addEventListener('pointerleave', () => setBrk(false));
    }
    if (planeDropBtn) {
      const setDrop = (on) => { zPressed = on; planeDropBtn.classList.toggle('active', on); };
      planeDropBtn.addEventListener('pointerdown', () => setDrop(true));
      planeDropBtn.addEventListener('pointerup', () => setDrop(false));
      planeDropBtn.addEventListener('pointercancel', () => setDrop(false));
      planeDropBtn.addEventListener('pointerleave', () => setDrop(false));
    }
    if (planeApBtn) {
      let apOn = false;
      planeApBtn.onclick = () => {
        if (!airplaneMode)
          return;
        apOn = !apOn;
        airplane.setAutopilot(apOn);
        planeApBtn.classList.toggle('active', apOn);
      };
    }
    if (planeTurnBtn)
      planeTurnBtn.onclick = () => { if (airplaneMode) airplane.changeDirection(); };
    if (planeCamBtn) {
      planeCamBtn.onclick = () => {
        if (!airplaneMode)
          return;
        airplane.toggleCamFollow();
        planeCamBtn.classList.toggle('active');
      };
    }
    if (planeEngBtn) {
      planeEngBtn.onclick = () => {
        if (!airplaneMode)
          return;
        airplane.toggleEngine();
        planeEngBtn.classList.toggle('active');
      };
    }
    if (planeExitBtn) {
      planeExitBtn.onclick = () => {
        if (airplaneMode) {
          airplane.disableAirplaneMode();
          if (hudPlaneBtn)
            hudPlaneBtn.classList.remove('active');
        }
      };
    }

    updateMobileHudVisibility();
  }

  function startSimulation()
  {
    SETUP_MODE = false;
    if (typeof stepHydrology === 'function') stepHydrology(baseTexture_1, waterTexture_1, wallTexture_1, precipPhaseTexture_1, lightTexture_0, true, true);
    gl.useProgram(postProcessingProgram);
    gl.uniform1f(gl.getUniformLocation(postProcessingProgram, 'exposure'), guiControls.exposure);
    if (isMobileDevice || window.innerWidth <= 960) {
      datGui.close();
      datGui.hide(); // opened cleanly via bottom dock gear button with zero top-bar overlap
    } else {
      datGui.show(); // unhide on wide desktop
    }
    updateMobileHudVisibility();

    clockEl = document.createElement('div');
    clockEl.id = 'simClockPill';
    clockEl.className = 'sim-clock-pill';
    document.body.appendChild(clockEl);

    clockEl.innerHTML = '';

    simDateTime = new Date(2000, Math.floor(guiControls.month) - 1, (guiControls.month % 1) * 30.417);

    // initialize time and solar angle
    if (guiControls.dayNightCycle) {
      onUpdateTimeOfDaySlider();
      onUpdateMonthSlider();
    } else {
      updateSunlight('MANUAL_ANGLE'); // set angle from savefile
    }
  }

  var soundingGraph = {
    graphCanvas : null,
    ctx : null,
    init : function() {
      this.graphCanvas = document.getElementById('graphCanvas');
      const initGraphSize = Math.min(window.innerWidth, window.innerHeight);
      this.graphCanvas.height = initGraphSize;
      this.graphCanvas.width = initGraphSize;
      this.ctx = this.graphCanvas.getContext('2d');
      var style = this.graphCanvas.style;
      if (guiControls.showGraph)
        style.display = 'block';
      else
        style.display = 'none';
    },
    draw : function(simXpos, simYpos) {
      // draw graph
      // mouse positions in sim coordinates

      gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      var baseTextureValues = new Float32Array(4 * sim_res_y);
      gl.readPixels(simXpos, 0, 1, sim_res_y, gl.RGBA, gl.FLOAT,
                    baseTextureValues); // read a vertical culumn of cells

      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      var waterTextureValues = new Float32Array(4 * sim_res_y);
      gl.readPixels(simXpos, 0, 1, sim_res_y, gl.RGBA, gl.FLOAT, waterTextureValues); // read a vertical culumn of cells

      gl.readBuffer(gl.COLOR_ATTACHMENT2);
      var wallTextureValues = new Int32Array(4 * sim_res_y);
      gl.readPixels(simXpos, 0, 1, sim_res_y, gl.RGBA_INTEGER, gl.INT, wallTextureValues); // read a vertical column of cells


      const graphBottem = this.graphCanvas.height - 40; // in pixels

      var c = this.ctx;

      c.clearRect(0, 0, graphCanvas.width, graphCanvas.height);
      c.fillStyle = '#00000055';
      c.fillRect(0, 0, graphCanvas.width, graphCanvas.height);

      drawIsotherms();

      var reachedAir = false;
      var surfaceLevel;

      // Draw temperature line
      c.beginPath();
      for (var y = 0; y < sim_res_y; y++) {
        var potentialTemp = baseTextureValues[4 * y + 3];

        var temp = potentialTemp - ((y / sim_res_y) * guiControls.simHeight * guiControls.dryLapseRate) / 1000.0 - 273.15;

        var scrYpos = map_range(y, sim_res_y, 0, 0, graphBottem);

        c.font = '15px Arial';
        c.fillStyle = 'white';

        if (wallTextureValues[4 * y + 1] != 0) { // if this is fluid cell
          if (!reachedAir) {
            // first non wall cell
            reachedAir = true;
            surfaceLevel = y;

            if (simYpos < surfaceLevel)
              simYpos = surfaceLevel;
          }
          if (reachedAir && y == simYpos) {
            // c.fillText('' + Math.round(map_range(y-1, 0, sim_res_y, 0,
            // guiControls.simHeight)) + ' m', 5, scrYpos + 5);
            c.strokeStyle = '#FFF';
            c.lineWidth = 1.0;
            c.strokeRect(T_to_Xpos(temp, scrYpos), scrYpos, 10,
                         1); // vertical position indicator
            c.fillText('' + printTemp(temp), T_to_Xpos(temp, scrYpos) + 20, scrYpos + 5);
          }

          c.lineTo(T_to_Xpos(temp, scrYpos), scrYpos);  // temperature
        } else if (wallTextureValues[4 * y + 2] == 0) { // is surface layer
          if (wallTextureValues[4 * y + 0] != 2) {      // is land, urban or fire
            c.fillStyle = 'white';
            c.lineWidth = 1.0;

            let soilMoisture_mm = waterTextureValues[4 * y + 2];
            if (soilMoisture_mm > 0.) {
              wcsDrawCanvasGlyph(c, 'moisture', 60, scrYpos + 13, 10, '#7dd3fc');
              c.fillText(printSoilMoisture(soilMoisture_mm), 68, scrYpos + 17);
            }

            let snowHeight_cm = waterTextureValues[4 * y + 3];
            if (snowHeight_cm > 0.) {
              wcsDrawCanvasGlyph(c, 'snow', 155, scrYpos + 13, 10, '#e2f1ff');
              c.fillText(printSnowHeight(snowHeight_cm), 164, scrYpos + 17); // display snow height
            }
          } else if (wallTextureValues[4 * y + 0] == 2) {                          // is water
            c.fillStyle = 'lightblue';
            c.lineWidth = 1.0;
            let waterTempC = KtoC(potentialTemp);                                                           // water temperature is stored as absolute, not dependant on height
            let wx = T_to_Xpos(waterTempC, scrYpos) - 33;
            wcsDrawCanvasGlyph(c, 'sea', wx - 16, scrYpos + 13, 10, '#7dd3fc');
            wcsDrawCanvasGlyph(c, 'temp', wx - 4, scrYpos + 13, 10, '#bae6fd');
            c.fillText(printTemp(waterTempC), wx + 3, scrYpos + 17); // display water surface temperature
          }
        }
      }
      c.lineWidth = 2.0; // 3
      c.strokeStyle = '#FF0000';
      c.stroke();


      // Draw wind indicators
      c.beginPath();
      for (var y = surfaceLevel; y < sim_res_y; y++) {

        var scrYpos = map_range(y, sim_res_y, 0, 0, graphBottem);

        var velocity = rawVelocityTo_ms(baseTextureValues[4 * y]); // horizontal wind velocity

        let Xpos = this.graphCanvas.width - 70;

        c.moveTo(Xpos, scrYpos);
        c.lineTo(Xpos + velocity * 2.5, scrYpos); // draw line segment
      }

      c.lineWidth = 2.0; // 3
      c.strokeStyle = '#666666';
      c.stroke();


      // Draw Dew point line
      c.beginPath();
      for (var y = surfaceLevel; y < sim_res_y; y++) {

        if (wallTextureValues[4 * y + 1] != 0) { // fluid cell

          var dewPoint = KtoC(dewpoint(waterTextureValues[4 * y]));

          var temp = baseTextureValues[4 * y + 3] - ((y / sim_res_y) * guiControls.simHeight * guiControls.dryLapseRate) / 1000.0;
          if (guiControls.realDewPoint) {
            dewPoint = Math.min(KtoC(temp), dewPoint);
          }

          var scrYpos = map_range(y, sim_res_y, 0, 0, graphBottem);

          var velocity = rawVelocityTo_ms(Math.sqrt(Math.pow(baseTextureValues[4 * y], 2) + Math.pow(baseTextureValues[4 * y + 1], 2)));

          c.font = '15px Arial';
          c.fillStyle = 'white';

          // c.fillText('Surface: ' + y, 10, scrYpos);
          if (y == simYpos) {
            c.fillText('' + printAltitude(map_range(y - 1, 0, sim_res_y, 0, guiControls.simHeight)), 5, scrYpos + 5);

            let rh = relativeHumd(temp, waterTextureValues[4 * y]);

            if (guiControls.realDewPoint) {
              rh = Math.min(rh, 100.0);
            }

            c.fillText(rh.toFixed(1) + ' %', this.graphCanvas.width - 180, scrYpos + 20);

            c.fillText('' + printVelocity(velocity), this.graphCanvas.width - 113, scrYpos + 20);


            c.strokeStyle = '#FFF';
            c.lineWidth = 1.0;


            c.strokeRect(T_to_Xpos(dewPoint, scrYpos) - 10, scrYpos, 10,
                         1); // vertical position indicator
            c.fillText('' + printTemp(dewPoint), T_to_Xpos(dewPoint, scrYpos) - 70, scrYpos + 5);
          }

          c.lineTo(T_to_Xpos(dewPoint, scrYpos), scrYpos); // draw line segment
        }
      }

      c.lineWidth = 2.0; // 3
      c.strokeStyle = '#0055FF';
      c.stroke();

      // Draw rising parcel temperature line
      var water = waterTextureValues[4 * simYpos];
      var potentialTemp = baseTextureValues[4 * simYpos + 3];
      var initialTemperature = potentialTemp - ((simYpos / sim_res_y) * guiControls.simHeight * guiControls.dryLapseRate) / 1000.0;
      var initialCloudWater = waterTextureValues[4 * simYpos + 1];
      // var temp = potentialTemp - ((y / sim_res_y) * guiControls.simHeight *
      // guiControls.dryLapseRate) / 1000.0 - 273.15;
      var prevTemp = initialTemperature;
      var prevCloudWater = initialCloudWater;

      var drylapsePerCell = ((-1.0 / sim_res_y) * guiControls.simHeight * guiControls.dryLapseRate) / 1000.0;

      reachedSaturation = false;

      c.beginPath();
      var scrYpos = map_range(simYpos, sim_res_y, 0, 0, graphBottem);
      c.moveTo(T_to_Xpos(KtoC(initialTemperature), scrYpos), scrYpos);
      for (var y = simYpos + 1; y < sim_res_y; y++) {
        var dT = drylapsePerCell;

        var cloudWater = Math.max(water - maxWater(prevTemp + dT),
                                  0.0); // how much cloud water there would be after that
        // temperature change

        var dWt = (cloudWater - prevCloudWater) * guiControls.evapHeat; // how much that water phase change would
        // change the temperature

        var actualTempChange = dT_saturated(dT, dWt);

        var T = prevTemp + actualTempChange;

        var scrYpos = map_range(y, sim_res_y, 0, 0, graphBottem);

        c.lineTo(T_to_Xpos(KtoC(T), scrYpos), scrYpos); // temperature

        prevTemp = T;
        prevCloudWater = Math.max(water - maxWater(prevTemp), 0.0);

        if (!reachedSaturation && prevCloudWater > 0.0) {
          reachedSaturation = true;
          c.strokeStyle = '#008800'; // dark green for dry lapse rate
          c.stroke();

          if (y - simYpos > 5) {
            c.beginPath();
            c.moveTo(T_to_Xpos(KtoC(T), scrYpos) - 0, scrYpos); // temperature
            c.lineTo(T_to_Xpos(KtoC(T), scrYpos) + 40,
                     scrYpos);                                  // Horizontal ceiling line
            c.strokeStyle = '#FFFFFF';
            c.stroke();
            c.fillText('' + printAltitude(Math.round(map_range(y - 1, 0, sim_res_y, 0, guiControls.simHeight))), T_to_Xpos(KtoC(T), scrYpos) + 50, scrYpos + 5);
          }

          c.beginPath();
          c.moveTo(T_to_Xpos(KtoC(T), scrYpos), scrYpos); // temperature
        }
      }

      c.lineWidth = 2.0;           // 3
      if (reachedSaturation) {
        c.strokeStyle = '#00FF00'; // light green for saturated lapse rate
      } else
        c.strokeStyle = '#008800';

      c.stroke();


      c.fillText('' + printDistance(map_range(simXpos, 0, sim_res_y, 0, guiControls.simHeight)), this.graphCanvas.width - 70, 20);


      function T_to_Xpos(T, y)
      {
        // temperature to horizontal position
        var normX = T * 0.0115 + 1.18 - (y / graphBottem) * 0.8; // -30 to 50
        return normX * this.graphCanvas.width;                   // T * 7.5 + 780.0 - 600.0 * (y / graphBottem);
      }

      function drawIsotherms()
      {
        c.strokeStyle = '#964B00';
        c.beginPath();
        c.fillStyle = 'white';

        for (var T = -80.0; T <= 50.0; T += 10.0) {
          c.moveTo(T_to_Xpos(T, graphBottem), graphBottem);
          c.lineTo(T_to_Xpos(T, 0), 0);

          if (T >= -30.0)
            c.fillText(printTemp(Math.round(T)), T_to_Xpos(T, graphBottem) - 20, this.graphCanvas.height - 5);
        }
        c.lineWidth = 1.0;
        c.stroke();
        // draw 0 degree line thicker
        c.beginPath();
        c.moveTo(T_to_Xpos(0, graphBottem), graphBottem);
        c.lineTo(T_to_Xpos(0, 0), 0);
        c.lineWidth = 3.0;
        c.stroke();
      }
    }, // end of draw()
  };
  soundingGraph.init();

  await loadingBar.set(6, 'Setting up eventlisteners');
  // END OF GRAPH


  sim_aspect = sim_res_x / sim_res_y;

  var canvas_aspect;

  function syncCanvasSize()
  {
    canvasDpr = getCanvasDpr();
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.width = Math.max(1, Math.round(cssW * canvasDpr));
    canvas.height = Math.max(1, Math.round(cssH * canvasDpr));
    canvas_aspect = canvas.width / canvas.height;

    if (soundingGraph && soundingGraph.graphCanvas) {
      const graphSize = Math.min(cssW, cssH);
      soundingGraph.graphCanvas.height = graphSize;
      soundingGraph.graphCanvas.width = graphSize;
    }

    if (datGui && (isMobileDevice || cssW <= 960)) {
      datGui.width = Math.min(300, Math.floor(cssW * 0.82));
    }
  }

  syncCanvasSize();
  cam.center();
  canvas.style.display = 'block';

  var mouseXinSim, mouseYinSim;
  var prevMouseXinSim, prevMouseYinSim;

  window.addEventListener('resize', function() {
    const prevWasPortrait = canvas_aspect < 1.0;
    syncCanvasSize();
    const isNowPortrait = canvas_aspect < 1.0;
    if (prevWasPortrait !== isNowPortrait && !airplaneMode) {
      cam.center();
    }

    // Render output framebuffers need to match canvas resolution
    createBloomFBOs(); // recreate bloom framebuffers
    createHdrFBO();    // recreate hdr framebuffer
    createGlassFBOs(); // recreate liquid glass framebuffers
  });

  function logSample()
  {
    // mouse position in sim coordinates
    var simXpos = Math.floor(Math.abs(mod(mouseXinSim * sim_res_x, sim_res_x)));
    var simYpos = Math.min(Math.max(Math.floor(mouseYinSim * sim_res_y), 0), sim_res_y - 1);

    gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);                                         // basetexture
    var baseTextureValues = new Float32Array(4);
    gl.readPixels(simXpos, simYpos, 1, 1, gl.RGBA, gl.FLOAT, baseTextureValues); // read single cell at mouse position

    // gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
    gl.readBuffer(gl.COLOR_ATTACHMENT1); // watertexture
    var waterTextureValues = new Float32Array(4);
    gl.readPixels(simXpos, simYpos, 1, 1, gl.RGBA, gl.FLOAT, waterTextureValues);

    gl.readBuffer(gl.COLOR_ATTACHMENT2); // walltexture
    var wallTextureValues = new Int32Array(4);
    gl.readPixels(simXpos, simYpos, 1, 1, gl.RGBA_INTEGER, gl.INT, wallTextureValues);

    gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_0);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); // lighttexture_1
    var lightTextureValues = new Float32Array(4);
    gl.readPixels(simXpos, simYpos, 1, 1, gl.RGBA, gl.FLOAT, lightTextureValues);

    gl.bindFramebuffer(gl.FRAMEBUFFER, precipitationFeedbackFrameBuff);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    var precipitationFeedbackTextureValues = new Float32Array(4);
    gl.readPixels(simXpos, simYpos, 1, 1, gl.RGBA, gl.FLOAT, precipitationFeedbackTextureValues);

    console.log(' ');
    console.log(' ');
    console.log('Sample at:      X: ' + simXpos + ' (' + simXpos * cellHeight / 1000 + ' km)', '  Y: ' + simYpos + ' (' + simYpos * cellHeight / 1000 + ' km)');
    console.log('BASE-----------------------------------------');
    console.log('[0] X-vel:', baseTextureValues[0]);
    console.log('[1] Y-vel:', baseTextureValues[1]);
    console.log('[2] Press:', baseTextureValues[2]);
    console.log('[3] Temp :', baseTextureValues[3].toFixed(2) + ' K   ', KtoC(baseTextureValues[3]).toFixed(2) + ' °C   ', KtoC(potentialToRealT(baseTextureValues[3], simYpos)).toFixed(2) + ' °C');

    console.log('WATER-----------------------------------------');
    console.log('[0] Water:     ', waterTextureValues[0]);
    console.log('[1] Cloudwater:', waterTextureValues[1]);
    console.log('[2] Soil Moisture / Precipitation:', waterTextureValues[2]);
    console.log('[3] Smoke/snow:', waterTextureValues[3]);

    console.log('WALL-----------------------------------------');
    console.log('[0] walltype :         ', wallTextureValues[0]);
    console.log('[1] distance:          ', wallTextureValues[1]);
    console.log('[2] Vertical distance :', wallTextureValues[2]);
    console.log('[3] Vegetation:        ', wallTextureValues[3]);

    console.log('LIGHT-----------------------------------------');
    console.log('[0] Sunlight:  ', lightTextureValues[0].toFixed(2), 'W/m²');
    console.log('[1] IR Heating:', (lightTextureValues[1] / 0.000002).toFixed(2), 'W/m²  (includes sunlight absorbed by smoke)'); // net effect of ir
    console.log('[2] IR down:   ', lightTextureValues[2].toFixed(2), 'W/m²', KtoC(IR_temp(lightTextureValues[2])).toFixed(2) + ' °C');
    console.log('[3] IR up:     ', lightTextureValues[3].toFixed(2), 'W/m²', KtoC(IR_temp(lightTextureValues[3])).toFixed(2) + ' °C');
    console.log('Net IR up:     ', (lightTextureValues[3] - lightTextureValues[2]).toFixed(2), 'W/m²');

    console.log('PRECIPITATION FEEDBACK-------------------------');
    console.log('[0] Mass:  ', precipitationFeedbackTextureValues[0]);
    console.log('[1] Heat:', precipitationFeedbackTextureValues[1]); // net effect of ir
    console.log('[2] Vapor:   ', precipitationFeedbackTextureValues[2]);
    console.log('[3] Snow deposition:     ', precipitationFeedbackTextureValues[3]);
  }


  var middleMousePressed = false;
  var leftMousePressed = false;
  var prevMouseX = 0;
  var prevMouseY = 0;
  var mouseX = 0;
  var mouseY = 0;
  var ctrlPressed = false;
  var rightCtrlPressed = false;
  var bPressed = false;
  var leftPressed = false;
  var downPressed = false;
  var rightPressed = false;
  var upPressed = false;
  var plusPressed = false;
  var minusPressed = false;
  var zPressed = false;


  // EVENT LISTENERS

  addEventListener('beforeunload', (event) => {
    if (window.__wsSkipUnloadConfirm) return;
    if (new Date() - lastSaveTime > 120000) { // more than 120 seconds
      event.preventDefault();
      // custom message not showing for some reason
      confirm('Are you sure you want to quit without saving?');
      event.returnValue = 0; // Google Chrome requires returnValue to be set.
    }
  });

  window.addEventListener('wheel', function(event) {
    var delta = 0.1;
    if (event.deltaY > 0)
      delta *= -1;
    if (typeof lastWheel == 'undefined')
      lastWheel = 0; // init static variable
    const now = new Date().getTime();

    if (bPressed) {
      guiControls.brushSize *= 1.0 + delta * 1.0;
      if (guiControls.brushSize < 1)
        guiControls.brushSize = 1;
      else if (guiControls.brushSize > 200)
        guiControls.brushSize = 200;
    } else {
      if (now - lastWheel > 20) {
        // change zoom
        lastWheel = now;

        cam.zoomAtMousePos(delta);
      }
    }
  });

  var touchInvertActive = false;
  var penBarrelInverted = false;
  var touchPanning = false;
  var pendingBrushTap = false;
  var lastTouchTime = 0;
  var wasTwoFingerTouchBefore = false;
  var prevPinchDist = 0;
  var prevPinchMidX = 0;
  var prevPinchMidY = 0;

  function setMouseFromClient(clientX, clientY, lockSeaY)
  {
    var rect = canvas.getBoundingClientRect();
    mouseX = (clientX - rect.left) * canvasDpr;
    if (!(lockSeaY && guiControls.tool == 'TOOL_WALL_SEA')) // lock y pos while drawing lake / sea
      mouseY = (clientY - rect.top) * canvasDpr;
  }

  function syncSimMouseImmediate()
  {
    mouseXinSim = screenToSimX(mouseX);
    mouseYinSim = screenToSimY(mouseY);
    prevMouseXinSim = mouseXinSim;
    prevMouseYinSim = mouseYinSim;
  }

  var leftPanActive = false;

  window.addEventListener('mousemove', function(event) {
    if (performance.now() - lastTouchTime < 500)
      return; // ignore synthetic mousemove fired by mobile browsers after touch
    setMouseFromClient(event.clientX, event.clientY, leftMousePressed);

    if (middleMousePressed || leftPanActive) {
      cam.changeViewXpos(((mouseX - prevMouseX) / cam.curZoom / canvas.width) * 2.0);
      cam.changeViewYpos(-((mouseY - prevMouseY) / cam.curZoom / canvas.width) * 2.0);
      prevMouseX = mouseX;
      prevMouseY = mouseY;
    } else if (leftMousePressed && guiControls.tool == 'TOOL_ERASE_STATION') {
      eraseNearestWeatherStation(event.clientX, event.clientY);
    }
  });

  // S-Pen hover preview & barrel-button invert support for Galaxy S24 Ultra
  canvas.addEventListener('pointermove', function(event) {
    if (event.pointerType === 'pen') {
      setMouseFromClient(event.clientX, event.clientY, leftMousePressed);
      penBarrelInverted = (event.buttons & 32) !== 0;
    }
  });
  canvas.addEventListener('pointerup', function(event) {
    if (event.pointerType === 'pen') {
      penBarrelInverted = false;
    }
  });
  canvas.addEventListener('pointercancel', function(event) {
    if (event.pointerType === 'pen') {
      penBarrelInverted = false;
    }
  });

  canvas.addEventListener('mousedown', function(e) { mouseDownEvent(e); });
  graphCanvas.addEventListener('mousedown', function(e) { mouseDownEvent(e); });


  function getWrappedSimXCell()
  {
    let normX = guiControls.wrapHorizontally ? mod(mouseXinSim, 1.0) : mouseXinSim;
    return Math.floor(normX * sim_res_x);
  }

  function findSimYposAboveSurfaceAtMouseX() // find the lowest location that is not underground
  {
    let simXpos = clamp(getWrappedSimXCell(), 0, sim_res_x - 1);
    let simYpos = clamp(Math.floor(mouseYinSim * sim_res_y), 0, sim_res_y - 1);
    // console.log(simYpos)

    gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
    gl.readBuffer(gl.COLOR_ATTACHMENT2); // walltexture

    var wallTextureValues = new Int32Array(4 * sim_res_y);
    gl.readPixels(simXpos, 0, 1, sim_res_y, gl.RGBA_INTEGER, gl.INT, wallTextureValues); // read a vertical culumn of cells

    if (wallTextureValues[simYpos * 4 + 1] > 0) {                                         // place at mouse position of cell is not wall
      return simYpos;
    } else {
      for (let curSimYpos = simYpos; curSimYpos < sim_res_y; curSimYpos++) { // find first cell above that is not wall
        if (wallTextureValues[curSimYpos * 4 + 1] > 0) {                     // surface reached
          return curSimYpos;
        }
      }
    }
    return simYpos;
  }

  function eraseNearestWeatherStation(clientX, clientY)
  {
    let bestIdx = -1;
    let bestDist = 72; // generous touch radius in CSS px around probe card/anchor
    for (let i = 0; i < weatherStations.length; i++) {
      const a = weatherStations[i].getScreenAnchor();
      const cardCx = a.x;
      const cardCy = a.y - a.height * 0.5;
      const dAnchor = Math.hypot(clientX - a.x, clientY - a.y);
      const dCard = Math.hypot(clientX - cardCx, clientY - cardCy);
      const d = Math.min(dAnchor, dCard);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      weatherStations[bestIdx].destroy();
      lgLayoutDirty = true;
      return true;
    }
    return false;
  }

  function mouseDownEvent(e)
  {
    if (performance.now() - lastTouchTime < 500)
      return; // ignore synthetic mousedown fired by mobile browsers after touch
    if (typeof closeHudDrawers === 'function')
      closeHudDrawers();
    setMouseFromClient(e.clientX, e.clientY, false);
    syncSimMouseImmediate();
    if (e.button == 0) { // left
      leftMousePressed = true;
      if (SETUP_MODE) {
        startSimulation();
      } else if (guiControls.tool == 'TOOL_ERASE_STATION') {
        eraseNearestWeatherStation(e.clientX, e.clientY);
      } else if (guiControls.tool == 'TOOL_STATION') {
        if (ctrlPressed || touchInvertActive || penBarrelInverted) {
          eraseNearestWeatherStation(e.clientX, e.clientY);
        } else if (!eraseNearestWeatherStation(e.clientX, e.clientY)) {
          let simXpos = getWrappedSimXCell();
          let simYpos = findSimYposAboveSurfaceAtMouseX();

          if (simXpos >= 0 && simXpos < sim_res_x && simYpos !== undefined) {
            const st = new Weatherstation(simXpos, simYpos);
            weatherStations.push(st); // add weather station
            st.measure(true);         // immediate real local reading
          }
        }
      } else if (guiControls.tool == 'TOOL_NONE' && !airplaneMode) {
        leftPanActive = true;
        prevMouseX = mouseX;
        prevMouseY = mouseY;
      } else if (guiControls.tool != 'TOOL_NONE') {
        pendingBrushTap = true;
      }
    } else if (e.button == 1) {
      // middle mouse button
      middleMousePressed = true;
      prevMouseX = mouseX;
      prevMouseY = mouseY;
    }
  }


  window.addEventListener('mouseup', function(event) {
    if (event.button == 0) {
      leftMousePressed = false;
      leftPanActive = false;
    } else if (event.button == 1) {
      // middle mouse button
      middleMousePressed = false;
    }
  });


  function resetTouchState()
  {
    leftMousePressed = false;
    touchPanning = false;
    wasTwoFingerTouchBefore = false;
    prevPinchDist = 0;
  }

  canvas.addEventListener('touchstart', function(event) {
    event.preventDefault();
    lastTouchTime = performance.now();
    if (typeof closeHudDrawers === 'function')
      closeHudDrawers();

    if (event.touches.length == 1) {
      wasTwoFingerTouchBefore = false;
      prevPinchDist = 0;
      setMouseFromClient(event.touches[0].clientX, event.touches[0].clientY, false);
      prevMouseX = mouseX;
      prevMouseY = mouseY;
      syncSimMouseImmediate();

      if (SETUP_MODE) {
        // Drag to preview terrain; tap the Start Simulation button to begin
        leftMousePressed = false;
        touchPanning = false;
      } else if (airplaneMode) {
        // Single-finger drag adjusts elevator pitch in airplane mode
        leftMousePressed = false;
        touchPanning = false;
      } else if (guiControls.tool == 'TOOL_NONE') {
        // Intuitive 1-finger camera pan when no brush tool is selected
        touchPanning = true;
        leftMousePressed = false;
      } else if (guiControls.tool == 'TOOL_ERASE_STATION') {
        touchPanning = false;
        leftMousePressed = false;
        eraseNearestWeatherStation(event.touches[0].clientX, event.touches[0].clientY);
      } else if (guiControls.tool == 'TOOL_STATION') {
        touchPanning = false;
        leftMousePressed = false;
        setMouseFromClient(event.touches[0].clientX, event.touches[0].clientY, false);
        syncSimMouseImmediate();
        if (ctrlPressed || touchInvertActive || penBarrelInverted) {
          eraseNearestWeatherStation(event.touches[0].clientX, event.touches[0].clientY);
        } else if (!eraseNearestWeatherStation(event.touches[0].clientX, event.touches[0].clientY)) {
          let simXpos = getWrappedSimXCell();
          let simYpos = findSimYposAboveSurfaceAtMouseX();
          if (simXpos >= 0 && simXpos < sim_res_x && simYpos !== undefined) {
            const st = new Weatherstation(simXpos, simYpos);
            weatherStations.push(st);
            st.measure(true); // immediate real local reading
          }
        }
      } else {
        touchPanning = false;
        leftMousePressed = true;
        pendingBrushTap = true; // guarantee even a quick tap paints at least one stroke
      }
    } else if (event.touches.length >= 2) {
      leftMousePressed = false;
      pendingBrushTap = false;
      touchPanning = false;
      wasTwoFingerTouchBefore = true;

      var rect = canvas.getBoundingClientRect();
      let x0 = (event.touches[0].clientX - rect.left) * canvasDpr;
      let y0 = (event.touches[0].clientY - rect.top) * canvasDpr;
      let x1 = (event.touches[1].clientX - rect.left) * canvasDpr;
      let y1 = (event.touches[1].clientY - rect.top) * canvasDpr;
      prevPinchMidX = (x0 + x1) * 0.5;
      prevPinchMidY = (y0 + y1) * 0.5;
      prevPinchDist = Math.hypot(x0 - x1, y0 - y1);
      mouseX = prevPinchMidX;
      mouseY = prevPinchMidY;
    }
  }, {passive : false});

  canvas.addEventListener('touchend', function(event) {
    event.preventDefault();
    lastTouchTime = performance.now();
    if (event.touches.length == 0) { // all fingers released
      resetTouchState();
    } else if (event.touches.length == 1) {
      // Transitioning from 2 fingers to 1: keep painting off until all fingers lift
      leftMousePressed = false;
      touchPanning = false;
      prevPinchDist = 0;
    }
  }, {passive : false});

  canvas.addEventListener('touchcancel', function(event) {
    event.preventDefault();
    lastTouchTime = performance.now();
    pendingBrushTap = false;
    resetTouchState();
  }, {passive : false});

  canvas.addEventListener('touchmove', function(event) {
    event.preventDefault();
    lastTouchTime = performance.now();

    if (event.touches.length == 1) { // single finger
      if (!wasTwoFingerTouchBefore) {
        if (SETUP_MODE || airplaneMode) {
          setMouseFromClient(event.touches[0].clientX, event.touches[0].clientY, false);
        } else if (touchPanning) {
          setMouseFromClient(event.touches[0].clientX, event.touches[0].clientY, false);
          cam.changeViewXpos(((mouseX - prevMouseX) / cam.curZoom / canvas.width) * 2.0);
          cam.changeViewYpos(-((mouseY - prevMouseY) / cam.curZoom / canvas.width) * 2.0);
          prevMouseX = mouseX;
          prevMouseY = mouseY;
        } else if (guiControls.tool == 'TOOL_ERASE_STATION') {
          eraseNearestWeatherStation(event.touches[0].clientX, event.touches[0].clientY);
        } else if (guiControls.tool != 'TOOL_STATION') {
          leftMousePressed = true;
          setMouseFromClient(event.touches[0].clientX, event.touches[0].clientY, true);
        }
      }
    } else if (event.touches.length >= 2) {
      leftMousePressed = false;
      pendingBrushTap = false;
      touchPanning = false;

      var rect = canvas.getBoundingClientRect();
      let x0 = (event.touches[0].clientX - rect.left) * canvasDpr;
      let y0 = (event.touches[0].clientY - rect.top) * canvasDpr;
      let x1 = (event.touches[1].clientX - rect.left) * canvasDpr;
      let y1 = (event.touches[1].clientY - rect.top) * canvasDpr;

      let midX = (x0 + x1) * 0.5;
      let midY = (y0 + y1) * 0.5;
      let curDist = Math.hypot(x0 - x1, y0 - y1);

      mouseX = midX;
      mouseY = midY;

      if (wasTwoFingerTouchBefore && prevPinchDist > 10) {
        let zoomDelta = clamp((curDist / prevPinchDist) - 1.0, -0.3, 0.3);
        cam.zoomAtMousePos(zoomDelta);
        cam.changeViewXpos(((midX - prevPinchMidX) / cam.curZoom / canvas.width) * 2.0);
        cam.changeViewYpos(-((midY - prevPinchMidY) / cam.curZoom / canvas.width) * 2.0);
      }

      wasTwoFingerTouchBefore = true;
      prevPinchDist = curDist;
      prevPinchMidX = midX;
      prevPinchMidY = midY;
    }
  }, {passive : false});


  var lastBpressTime;

  function handlePause()
  {
    if (guiControls.paused) {
      soundSystem?.mute();
    }
  }

  document.addEventListener('keydown', (event) => {
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (event.code === 'Escape')
        event.target.blur();
      return;
    }
    if (event.code == 'ControlLeft') {
      ctrlPressed = true;
    }
    if (event.code == 'ControlRight') {
      // ctrl or cmd on mac
      rightCtrlPressed = true;
    } else if (event.code == 'Space') {
      // space bar
      guiControls.paused = !guiControls.paused;
      handlePause();
    } else if (event.code == 'KeyD') {
      // D
      guiControls.showDrops = !guiControls.showDrops;
    } else if (event.code == 'KeyB') {
      // B: scrolling to change brush size
      bPressed = true;
      if (new Date().getTime() - lastBpressTime < 300 && guiControls.tool != 'TOOL_NONE')
        // double pressed B
        guiControls.wholeWidth = !guiControls.wholeWidth; // toggle whole width brush

      // lastBpressTime = new Date().getTime();
    } else if (event.code == 'KeyF') {
      airplane.toggleCamFollow();
    } else if (event.code == 'KeyV') {
      // V: reset view to full simulation area
      cam.center();
    } else if (event.code == 'KeyG') {
      // G
      guiControls.showGraph = !guiControls.showGraph;
      hideOrShowGraph();
    } else if (event.code == 'Tab') {
      // TAB
      event.preventDefault();
      displayVectorField = !displayVectorField;
    } else if (event.code == 'KeyS') {
      // S: log sample at mouse location
      logSample();
    } else if (event.code == 'KeyZ') {
      zPressed = true;
    } else if (event.code == 'KeyX') {
      // Sample droplets around mouse location
      logDropletsAndToggleFollow();
    } else if (event.code == 'KeyA') {
      if (airplaneMode) {
        airplane.changeDirection();
      } else if (!SETUP_MODE)
        airplane.enableAirplaneMode(event.getModifierState('CapsLock'));
    } else if (event.code == 'CapsLock') {
      if (airplaneMode)
        airplane.setAutopilot(event.getModifierState('CapsLock'));
    } else if (event.code == 'ShiftLeft') {
      airplane.toggleGear();
    } else if (event.key == 1) { // number keys for displaymodes
      guiControls.displayMode = 'DISP_TEMPERATURE';
    } else if (event.key == 2) {
      guiControls.displayMode = 'DISP_WATER';
    } else if (event.key == 3) {
      guiControls.displayMode = 'DISP_REAL';
    } else if (event.key == 4) {
      guiControls.displayMode = 'DISP_HORIVEL';
    } else if (event.key == 5) {
      guiControls.displayMode = 'DISP_VERTVEL';
    } else if (event.key == 6) {
      guiControls.displayMode = 'DISP_IRHEATING';
    } else if (event.key == 7) {
      guiControls.displayMode = 'DISP_IRDOWNTEMP';
    } else if (event.key == 8) {
      guiControls.displayMode = 'DISP_IRUPTEMP';
    } else if (event.key == 9) {
      guiControls.displayMode = 'DISP_PRECIPFEEDBACK_MASS';
    } else if (event.key == 0) {
      guiControls.displayMode = 'DISP_PRECIPFEEDBACK_HEAT';
    } else if (event.code == 'KeyK') {
      guiControls.displayMode = 'DISP_AIRQUALITY';
    } else if (event.code == 'KeyC') {
      guiControls.displayMode = 'DISP_HUMD';
    } else if (event.key == 'ArrowLeft') {
      leftPressed = true; // <
    } else if (event.key == 'ArrowUp') {
      if (!upPressed)
        airplane.onUpPressed();
      upPressed = true;    // ^
    } else if (event.key == 'ArrowRight') {
      rightPressed = true; // >
    } else if (event.key == 'ArrowDown') {
      if (!downPressed)
        airplane.onDownPressed();
      downPressed = true; // v
    } else if (event.key == '=' || event.key == '+') {
      event.preventDefault();
      plusPressed = true; // +
    } else if (event.key == '-') {
      event.preventDefault();
      minusPressed = true; // -
    } else if (event.code == 'Escape') {
      if (guiControls.tool == 'TOOL_NONE' && airplaneMode && confirm('Exit airplane mode?')) {
        airplane.disableAirplaneMode();
      } else {
        guiControls.tool = 'TOOL_NONE';
        guiControls.wholeWidth = false; // flashlight can't be whole width
      }
    } else if (event.code == 'KeyQ') {
      guiControls.tool = 'TOOL_TEMPERATURE';
    } else if (event.code == 'KeyW') {
      guiControls.tool = 'TOOL_WATER';
    } else if (event.code == 'KeyE') {
      guiControls.tool = 'TOOL_WALL_LAND';
    } else if (event.code == 'KeyR') {
      guiControls.tool = 'TOOL_WALL_SEA';
    } else if (event.code == 'KeyT') {
      guiControls.tool = 'TOOL_WALL_FIRE';
    } else if (event.code == 'KeyY') {
      guiControls.tool = 'TOOL_SMOKE';
    } else if (event.code == 'KeyU') {
      guiControls.tool = 'TOOL_WALL_MOIST';
    } else if (event.code == 'KeyI') {
      guiControls.tool = 'TOOL_VEGETATION';
    } else if (event.code == 'KeyO') {
      guiControls.tool = 'TOOL_WALL_SNOW';
    } else if (event.code == 'KeyP') {
      guiControls.tool = 'TOOL_WIND';
    } else if (event.code == 'BracketLeft') {
      guiControls.tool = 'TOOL_WALL_URBAN';
    } else if (event.code == 'BracketRight') {
      guiControls.tool = 'TOOL_WALL_RUNWAY';
    } else if (event.code == 'Backslash') {
      guiControls.tool = 'TOOL_WALL_INDUSTRIAL';
    } else if (event.code == 'KeyN') {
      if (displayWeatherStations) {
        displayWeatherStations = false;
        for (i = 0; i < weatherStations.length; i++) {
          weatherStations[i].setHidden(true);
        }
      } else {
        displayWeatherStations = true;
        for (i = 0; i < weatherStations.length; i++) {
          weatherStations[i].setHidden(false);
        }
      }

      if (guiControls.tool == 'TOOL_STATION' || guiControls.tool == 'TOOL_ERASE_STATION') // prevent placing/erasing weather stations when not visible
        guiControls.tool = 'TOOL_NONE';
    } else if (event.code == 'KeyM') {
      guiControls.tool = 'TOOL_STATION';
      displayWeatherStations = true;
      for (i = 0; i < weatherStations.length; i++) {
        weatherStations[i].setHidden(false);
      }
    } else if (event.code == 'Period') {
      airplane.setBrakes(true);
    } else if (event.code == 'Slash') {
      airplane.toggleEngine();
    } else if (event.code == 'KeyL') {
      if (new Date() - lastSaveTime > 120000) // more than 120 seconds)
        if (!confirm('Are you sure you want to reload without saving?'))
          return;                             // abort

      // reload simulation
      if (initialRainDrops) { // if loaded from save file
        setupPrecipitationBuffers();
        setupTextures();
        gl.bindVertexArray(fluidVao);
        // iterNum = 0;
        // frameNum = 0;
      }
    } else if (event.code == 'PageUp') {
      adjIterPerFrame(1);
      guiControls.auto_IterPerFrame = false;
    } else if (event.code == 'PageDown') {
      adjIterPerFrame(-1);
      guiControls.auto_IterPerFrame = false;
    } else if (event.code == 'End') {
      guiControls.auto_IterPerFrame = true;
    } else if (event.code == 'Home') {
      guiControls.auto_IterPerFrame = false;
      guiControls.IterPerFrame = 1;
    }
  });

  document.addEventListener('keyup', (event) => {
    if (event.code == 'ControlLeft') {
      ctrlPressed = false;
    }
    if (event.code == 'ControlRight') {
      // ctrl or cmd on mac
      rightCtrlPressed = false;
    } else if (event.code == 'KeyB') {
      bPressed = false;
      lastBpressTime = new Date().getTime();
    } else if (event.code == 'KeyZ') {
      zPressed = false;
    } else if (event.key == 'ArrowLeft') {
      leftPressed = false;  // <
    } else if (event.key == 'ArrowUp') {
      upPressed = false;    // ^
    } else if (event.key == 'ArrowRight') {
      rightPressed = false; // >
    } else if (event.key == 'ArrowDown') {
      downPressed = false;  // v
    } else if (event.key == '=' || event.key == '+') {
      plusPressed = false;  // +
    } else if (event.key == '-') {
      minusPressed = false; // -
    } else if (event.code == 'Period') {
      airplane.setBrakes(false);
    }
  });

  await loadingBar.set(9, 'Setting up WebGL');

  const extColorBufferFloat = gl.getExtension('EXT_color_buffer_float');
  const extColorBufferHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
  const extFloatBlend = gl.getExtension('EXT_float_blend');
  const extFloatLinear = gl.getExtension('OES_texture_float_linear');
  const extHalfFloatLinear = gl.getExtension('OES_texture_half_float_linear');
  const floatLinearFilter = extFloatLinear ? gl.LINEAR : gl.NEAREST;
  halfFloatLinearFilter = extHalfFloatLinear ? gl.LINEAR : gl.NEAREST;
  if (!extColorBufferFloat && !extColorBufferHalfFloat) {
    alert('Your browser/GPU does not support WebGL2 floating-point render targets required for this simulation.');
  }

  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST);
  // gl.disable(gl.BLEND);
  // gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  await loadingBar.set(15, 'Loading shaders...');

  // Single-request shader bundle (falls back automatically to individual files if missing)
  const _shaderBundle = await _preloadedShaderBundlePromise;
  async function _getSource(fileName)
  {
    if (_shaderBundle && typeof _shaderBundle[fileName] === 'string') {
      return _shaderBundle[fileName];
    }
    return await loadSourceFile(fileName);
  }

  var [commonSource, commonDisplaySource] = await Promise.all([
    _getSource('shaders/common.glsl'),
    _getSource('shaders/commonDisplay.glsl'),
  ]);

  const _shaderSpec = [
    ['simShader.vert', gl.VERTEX_SHADER],
    ['dispShader.vert', gl.VERTEX_SHADER],
    ['realDispShader.vert', gl.VERTEX_SHADER],
    ['precipDisplayShader.vert', gl.VERTEX_SHADER],
    ['postProcessingShader.vert', gl.VERTEX_SHADER],
    ['precipitationShader.vert', gl.VERTEX_SHADER],
    ['pressureShader.frag', gl.FRAGMENT_SHADER],
    ['velocityShader.frag', gl.FRAGMENT_SHADER],
    ['advectionShader.frag', gl.FRAGMENT_SHADER],
    ['curlShader.frag', gl.FRAGMENT_SHADER],
    ['vorticityShader.frag', gl.FRAGMENT_SHADER],
    ['boundaryShader.frag', gl.FRAGMENT_SHADER],
    ['lightingShader.frag', gl.FRAGMENT_SHADER],
    ['lightningLocationShader.frag', gl.FRAGMENT_SHADER],
    ['setupShader.frag', gl.FRAGMENT_SHADER],
    ['temperatureDisplayShader.frag', gl.FRAGMENT_SHADER],
    ['airQualityDisplayShader.frag', gl.FRAGMENT_SHADER],
    ['humidityDisplayShader.frag', gl.FRAGMENT_SHADER],
    ['precipDisplayShader.frag', gl.FRAGMENT_SHADER],
    ['universalDisplayShader.frag', gl.FRAGMENT_SHADER],
    ['skyBackgroundDisplayShader.frag', gl.FRAGMENT_SHADER],
    ['realisticDisplayShader.frag', gl.FRAGMENT_SHADER],
    ['IRtempDisplayShader.frag', gl.FRAGMENT_SHADER],
    ['postProcessingShader.frag', gl.FRAGMENT_SHADER],
    ['isolateBrightPartsShader.frag', gl.FRAGMENT_SHADER],
    ['bloomBlurShader.frag', gl.FRAGMENT_SHADER],
    ['liquidGlassShader.frag', gl.FRAGMENT_SHADER],
    ['precipitationShader.frag', gl.FRAGMENT_SHADER],
    ['hydroSurfaceShader.frag', gl.FRAGMENT_SHADER],
    ['hydroFluxShader.frag', gl.FRAGMENT_SHADER],
  ];

  // Fetch any missing sources (0 extra requests when bundle.json loaded)
  const _shaderSources = await Promise.all(_shaderSpec.map(([name, stype]) => {
    const dir = (stype === gl.VERTEX_SHADER) ? 'vertex' : 'fragment';
    return _getSource('shaders/' + dir + '/' + name);
  }));

  await loadingBar.set(35, 'Compiling shaders on GPU...');

  // Phase 1: Submit ALL 28 shaders to GPU driver first so multi-threaded drivers compile them in parallel
  const _compiledShaders = {};
  for (let i = 0; i < _shaderSpec.length; i++) {
    const [name, stype] = _shaderSpec[i];
    let src = _shaderSources[i];
    if (src.includes('#include "common.glsl"')) {
      src = src.replace('#include "common.glsl"', commonSource);
    }
    if (src.includes('#include "commonDisplay.glsl"')) {
      src = src.replace('#include "commonDisplay.glsl"', commonDisplaySource);
    }
    const sh = gl.createShader(stype);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    _compiledShaders[name] = sh;
  }

  const simVertexShader = _compiledShaders['simShader.vert'];
  const dispVertexShader = _compiledShaders['dispShader.vert'];
  const realDispVertexShader = _compiledShaders['realDispShader.vert'];
  const precipDisplayVertexShader = _compiledShaders['precipDisplayShader.vert'];
  const postProcessingVertexShader = _compiledShaders['postProcessingShader.vert'];
  const precipitationVertexShader = _compiledShaders['precipitationShader.vert'];

  const pressureShader = _compiledShaders['pressureShader.frag'];
  const velocityShader = _compiledShaders['velocityShader.frag'];
  const advectionShader = _compiledShaders['advectionShader.frag'];
  const curlShader = _compiledShaders['curlShader.frag'];
  const vorticityShader = _compiledShaders['vorticityShader.frag'];
  const boundaryShader = _compiledShaders['boundaryShader.frag'];
  const lightingShader = _compiledShaders['lightingShader.frag'];
  const lightningLocationShader = _compiledShaders['lightningLocationShader.frag'];
  const setupShader = _compiledShaders['setupShader.frag'];
  const temperatureDisplayShader = _compiledShaders['temperatureDisplayShader.frag'];
  const airQualityDisplayShader = _compiledShaders['airQualityDisplayShader.frag'];
  const humidityDisplayShader = _compiledShaders['humidityDisplayShader.frag'];
  const precipDisplayShader = _compiledShaders['precipDisplayShader.frag'];
  const universalDisplayShader = _compiledShaders['universalDisplayShader.frag'];
  const skyBackgroundDisplayShader = _compiledShaders['skyBackgroundDisplayShader.frag'];
  const realisticDisplayShader = _compiledShaders['realisticDisplayShader.frag'];
  const IRtempDisplayShader = _compiledShaders['IRtempDisplayShader.frag'];
  const postProcessingShader = _compiledShaders['postProcessingShader.frag'];
  const isolateBrightPartsShader = _compiledShaders['isolateBrightPartsShader.frag'];
  const bloomBlurShader = _compiledShaders['bloomBlurShader.frag'];
  const liquidGlassShader = _compiledShaders['liquidGlassShader.frag'];
  const precipitationShader = _compiledShaders['precipitationShader.frag'];
  const hydroSurfaceShader = _compiledShaders['hydroSurfaceShader.frag'];
  const hydroFluxShader = _compiledShaders['hydroFluxShader.frag'];

  await loadingBar.set(55, 'Linking GPU programs...');

  // Phase 2: Submit ALL 22 linkProgram calls before querying any LINK_STATUS (avoids 22 pipeline stalls)
  const _pendingPrograms = [];
  function _queueProgram(label, vs, fs, tfVaryings)
  {
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    if (tfVaryings != null) {
      gl.transformFeedbackVaryings(prog, tfVaryings, gl.INTERLEAVED_ATTRIBS);
    }
    gl.linkProgram(prog);
    _pendingPrograms.push({label, prog, vs, fs});
    return prog;
  }

  const pressureProgram = _queueProgram('pressure', simVertexShader, pressureShader);
  const velocityProgram = _queueProgram('velocity', simVertexShader, velocityShader);
  const advectionProgram = _queueProgram('advection', simVertexShader, advectionShader);
  const curlProgram = _queueProgram('curl', simVertexShader, curlShader);
  const vorticityProgram = _queueProgram('vorticity', simVertexShader, vorticityShader);
  const boundaryProgram = _queueProgram('boundary', simVertexShader, boundaryShader);
  const lightingProgram = _queueProgram('lighting', simVertexShader, lightingShader);
  const lightningLocationProgram = _queueProgram('lightningLocation', simVertexShader, lightningLocationShader);
  const setupProgram = _queueProgram('setup', simVertexShader, setupShader);
  var hydroSurfaceProgram = _queueProgram('hydroSurface', postProcessingVertexShader, hydroSurfaceShader);
  var hydroFluxProgram = _queueProgram('hydroFlux', postProcessingVertexShader, hydroFluxShader);

  const temperatureDisplayProgram = _queueProgram('temperatureDisplay', dispVertexShader, temperatureDisplayShader);
  const airQualityDisplayProgram = _queueProgram('airQualityDisplay', dispVertexShader, airQualityDisplayShader);
  const humidityDisplayProgram = _queueProgram('humidityDisplay', dispVertexShader, humidityDisplayShader);
  const precipDisplayProgram = _queueProgram('precipDisplay', precipDisplayVertexShader, precipDisplayShader);
  const universalDisplayProgram = _queueProgram('universalDisplay', dispVertexShader, universalDisplayShader);
  const skyBackgroundDisplayProgram = _queueProgram('skyBackgroundDisplay', realDispVertexShader, skyBackgroundDisplayShader);
  const realisticDisplayProgram = _queueProgram('realisticDisplay', realDispVertexShader, realisticDisplayShader);
  const IRtempDisplayProgram = _queueProgram('IRtempDisplay', dispVertexShader, IRtempDisplayShader);

  const postProcessingProgram = _queueProgram('postProcessing', postProcessingVertexShader, postProcessingShader);
  const isolateBrightPartsProgram = _queueProgram('isolateBrightParts', postProcessingVertexShader, isolateBrightPartsShader);
  const bloomBlurProgram = _queueProgram('bloomBlur', postProcessingVertexShader, bloomBlurShader);
  const liquidGlassProgram = _queueProgram('liquidGlass', postProcessingVertexShader, liquidGlassShader);
  const precipitationProgram = _queueProgram('precipitation', precipitationVertexShader, precipitationShader, [ 'position_out', 'mass_out', 'density_out' ]);

  // Phase 3: Check LINK_STATUS once all links are queued (and surface exact shader/link errors if any fail)
  for (let i = 0; i < _pendingPrograms.length; i++) {
    const item = _pendingPrograms[i];
    if (!gl.getProgramParameter(item.prog, gl.LINK_STATUS)) {
      let detail = gl.getProgramInfoLog(item.prog) || '';
      if (!gl.getShaderParameter(item.vs, gl.COMPILE_STATUS)) {
        detail = 'VS: ' + (gl.getShaderInfoLog(item.vs) || detail);
      }
      if (!gl.getShaderParameter(item.fs, gl.COMPILE_STATUS)) {
        detail = 'FS: ' + (gl.getShaderInfoLog(item.fs) || detail);
      }
      await loadingBar.showError('GPU shader error (' + item.label + '): ' + detail);
      throw new Error('Shader link failed (' + item.label + '): ' + detail);
    }
  }

  await loadingBar.set(75, 'Setting up simulation buffers...');

  // // quad that fills the screen, so fragment shader is run for every pixel //
  // X, Y,  U, V  (x4)

  // Don't ask me why, but the * 1.0000001 is nesesary to get exactly round half
  // ( x.5 ) fragcoordinates in the fragmentshaders I figured this out
  // experimentally. It took me days! Without it the linear interpolation would
  // get fucked up because of the tiny offsets
  const fluidQuadVertices = [
    // X, Y,  U, V
    1.0,
    -1.0,
    sim_res_x * 1.0000001,
    0.0,
    -1.0,
    -1.0,
    0.0,
    0.0,
    1.0,
    1.0,
    sim_res_x * 1.0000001,
    sim_res_y * 1.0000001,
    -1.0,
    1.0,
    0.0,
    sim_res_y * 1.0000001,
  ];

  var fluidVao = gl.createVertexArray(); // vertex array object to store
  // bufferData and vertexAttribPointer
  gl.bindVertexArray(fluidVao);
  var fluidVertexBufferObject = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, fluidVertexBufferObject);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(fluidQuadVertices), gl.STATIC_DRAW);
  var positionAttribLocation = gl.getAttribLocation(pressureProgram,
                                                    'vertPosition'); // 0 these positions are the same for every program,
  // since they all use the same vertex shader
  var texCoordAttribLocation = gl.getAttribLocation(pressureProgram, 'vertTexCoord'); // 1
  gl.enableVertexAttribArray(positionAttribLocation);
  gl.enableVertexAttribArray(texCoordAttribLocation);
  gl.vertexAttribPointer(
    positionAttribLocation,             // Attribute location
    2,                                  // Number of elements per attribute
    gl.FLOAT,                           // Type of elements
    gl.FALSE,
    4 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
    0                                   // Offset from the beginning of a single vertex to this attribute
  );
  gl.vertexAttribPointer(
    texCoordAttribLocation,             // Attribute location
    2,                                  // Number of elements per attribute
    gl.FLOAT,                           // Type of elements
    gl.FALSE,
    4 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
    2 * Float32Array.BYTES_PER_ELEMENT  // Offset from the beginning of a
    // single vertex to this attribute
  );

  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);


  const postProcessingQuadVertices = [
    1.0,  // X
    -1.0, // Y
    1.0,  // U
    0.0,  // V
    -1.0,
    -1.0,
    0.0,
    0.0,
    1.0,
    1.0,
    1.0,
    1.0,
    -1.0,
    1.0,
    0.0,
    1.0,
  ];

  var postProcessingVao = gl.createVertexArray(); // vertex array object to store
  // bufferData and vertexAttribPointer
  gl.bindVertexArray(postProcessingVao);
  var postProcessingVertexBufferObject = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, postProcessingVertexBufferObject);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(postProcessingQuadVertices), gl.STATIC_DRAW);
  positionAttribLocation = gl.getAttribLocation(postProcessingProgram,
                                                'vertPosition'); // 0 these positions are the same for every program,
  // since they all use the same vertex shader
  texCoordAttribLocation = gl.getAttribLocation(postProcessingProgram, 'vertTexCoord'); // 1
  gl.enableVertexAttribArray(positionAttribLocation);
  gl.enableVertexAttribArray(texCoordAttribLocation);
  gl.vertexAttribPointer(
    positionAttribLocation,             // Attribute location
    2,                                  // Number of elements per attribute
    gl.FLOAT,                           // Type of elements
    gl.FALSE,
    4 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
    0                                   // Offset from the beginning of a single vertex to this attribute
  );
  gl.vertexAttribPointer(
    texCoordAttribLocation,             // Attribute location
    2,                                  // Number of elements per attribute
    gl.FLOAT,                           // Type of elements
    gl.FALSE,
    4 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
    2 * Float32Array.BYTES_PER_ELEMENT  // Offset from the beginning of a
    // single vertex to this attribute
  );

  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);


  // Precipitation setup (precipitationProgram already compiled & linked in the parallel batch above)
  gl.useProgram(precipitationProgram);

  const dropPositionAttribLocation = 0;
  const massAttribLocation = 1;
  const densityAttribLocation = 2;

  var even = true; // used to switch between precipitation buffers

  const precipitationVao_0 = gl.createVertexArray();
  const precipVertexBuffer_0 = gl.createBuffer();
  const precipitationTF_0 = gl.createTransformFeedback();
  const precipitationVao_1 = gl.createVertexArray();
  const precipVertexBuffer_1 = gl.createBuffer();
  const precipitationTF_1 = gl.createTransformFeedback();


  var rainDrops;

  function initRainDrops()
  {
    const arr = new Float32Array(NUM_DROPLETS * 5);
    // generate inactive droplets with random values to be used as seeds for random spawning
    for (var i = 0, o = 0; i < NUM_DROPLETS; i++, o += 5) {
      arr[o]     = Math.random() * 2.0 - 1.0; // X
      arr[o + 1] = Math.random() * 2.0 - 1.0; // Y
      arr[o + 2] = -10.0 + Math.random(); // water negative to disable
      arr[o + 3] = Math.random();         // ice
      arr[o + 4] = Math.random();         // density
    }
    rainDrops = arr;
  }

  function setupPrecipitationBuffers()
  {
    const dropBufData = (rainDrops instanceof Float32Array) ? rainDrops : new Float32Array(rainDrops);
    gl.bindVertexArray(precipitationVao_0);

    gl.bindBuffer(gl.ARRAY_BUFFER, precipVertexBuffer_0);
    gl.bufferData(gl.ARRAY_BUFFER, dropBufData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(dropPositionAttribLocation);
    gl.enableVertexAttribArray(massAttribLocation);
    gl.enableVertexAttribArray(densityAttribLocation);
    gl.vertexAttribPointer(
      dropPositionAttribLocation,         // Attribute location
      2,                                  // Number of elements per attribute
      gl.FLOAT,                           // Type of elements
      gl.FALSE,
      5 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
      0                                   // Offset from the beginning of a single vertex to this attribute
    );
    gl.vertexAttribPointer(
      massAttribLocation,                 // Attribute location
      2,                                  // Number of elements per attribute
      gl.FLOAT,                           // Type of elements
      gl.FALSE,
      5 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
      2 * Float32Array.BYTES_PER_ELEMENT  // Offset from the beginning of a
      // single vertex to this attribute
    );
    gl.vertexAttribPointer(
      densityAttribLocation,              // Attribute location
      1,                                  // Number of elements per attribute
      gl.FLOAT,                           // Type of elements
      gl.FALSE,
      5 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
      4 * Float32Array.BYTES_PER_ELEMENT  // Offset from the beginning of a
      // single vertex to this attribute
    );

    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, precipitationTF_0);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0,
                      precipVertexBuffer_0); // this binds the default (id = 0)
    // TRANSFORM_FEEBACK buffer
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);

    // var precipitationVao_1 = gl.createVertexArray();
    gl.bindVertexArray(precipitationVao_1);

    gl.bindBuffer(gl.ARRAY_BUFFER, precipVertexBuffer_1);
    gl.bufferData(gl.ARRAY_BUFFER, dropBufData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(dropPositionAttribLocation);
    gl.enableVertexAttribArray(massAttribLocation);
    gl.enableVertexAttribArray(densityAttribLocation);
    gl.vertexAttribPointer(
      dropPositionAttribLocation,         // Attribute location
      2,                                  // Number of elements per attribute
      gl.FLOAT,                           // Type of elements
      gl.FALSE,
      5 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
      0                                   // Offset from the beginning of a single vertex to this attribute
    );
    gl.vertexAttribPointer(
      massAttribLocation,                 // Attribute location
      2,                                  // Number of elements per attribute
      gl.FLOAT,                           // Type of elements
      gl.FALSE,
      5 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
      2 * Float32Array.BYTES_PER_ELEMENT  // Offset from the beginning of a
      // single vertex to this attribute
    );
    gl.vertexAttribPointer(
      densityAttribLocation,              // Attribute location
      1,                                  // Number of elements per attribute
      gl.FLOAT,                           // Type of elements
      gl.FALSE,
      5 * Float32Array.BYTES_PER_ELEMENT, // Size of an individual vertex
      4 * Float32Array.BYTES_PER_ELEMENT  // Offset from the beginning of a
      // single vertex to this attribute
    );

    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, precipitationTF_1);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0,
                      precipVertexBuffer_1); // this binds the default (id = 0)
    // TRANSFORM_FEEBACK buffer
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);

    gl.bindBuffer(gl.ARRAY_BUFFER, null); // buffers are bound via VAO's
    gl.bindVertexArray(fluidVao);         // set screenfilling rect again
  }


  const valsPerDroplet = 5;

  function logDropletsAndToggleFollow()
  {
    if (dropletFollowID >= 0) { // disable follow droplet
      dropletFollowID = -1;
      let dropletInfoCanvas = document.getElementById('dropletInfoCanvas');
      dropletInfoCanvas.style.display = 'none';
      return;
    }

    // log data of all the droplets within the brush
    let tempDroplets = new Float32Array(valsPerDroplet * NUM_DROPLETS);
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, even ? precipVertexBuffer_0 : precipVertexBuffer_1); // x, y, water, ice, density
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, tempDroplets);

    console.log(' ');
    console.log(' ');
    console.log('DROPLETS:-----------------------------------------');
    console.log(' ');

    let numInBrush = 0;
    let duplicates = 0;

    for (let n = 0; n < NUM_DROPLETS; n++) {
      let i = n * valsPerDroplet;
      let X = tempDroplets[i + 0];
      let Y = tempDroplets[i + 1];
      let x = (X + 1.0) / 2.0;
      let y = (Y + 1.0) / 2.0;
      let water = tempDroplets[i + 2];
      let ice = tempDroplets[i + 3];
      let density = tempDroplets[i + 4];

      let dx = (mouseXinSim - x) * sim_aspect;
      let dy = mouseYinSim - y;
      let dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < guiControls.brushSize / 2.0 / sim_res_y && water >= 0) { // if droplet is within the brush and active
        console.log('n:', n);
        console.log('x:', x);
        console.log('y:', y);
        console.log('water:', water);
        console.log('Ice:', ice);
        console.log('Density:', density);
        console.log(' ');
        numInBrush++;


        if (numInBrush == 1) { // first droplet found
          dropletFollowID = n;
          dropletInfoCanvas.style.display = 'block';
        }
      }
      /*
        // check for duplicates. Very slow!
        if (n < NUM_DROPLETS - 1) {
          for (let d = n + 1; d < NUM_DROPLETS; d++) {
            let j = d * valsPerDroplet;
            if (X == tempDroplets[j + 0] && Y == tempDroplets[j + 1]) {
              duplicates++;
              break;
            }
          }
        }
      */
    }
    console.log(NUM_DROPLETS, 'total droplets. ', numInBrush, 'droplets logged. ', duplicates, ' duplicates found');


    // dropletFollowMode = true;
  }


  function readDropletData(n)
  {
    let i = n * valsPerDroplet;
    let byteOffset = i * 4; // Convert to byte offset

    let dropletData = new Float32Array(valsPerDroplet);
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, even ? precipVertexBuffer_0 : precipVertexBuffer_1);
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, byteOffset, dropletData, 0, valsPerDroplet);

    dropletData[0] = (dropletData[0] + 1.0) / 2.0;
    dropletData[1] = (dropletData[1] + 1.0) / 2.0;

    // let x = dropletData[0];
    // let y = dropletData[1];
    // let water = dropletData[2];
    // let ice = dropletData[3];
    // let density = dropletData[4];

    // console.log('Droplet ', n);
    // console.log('x:', x);
    // console.log('y:', y);
    // console.log('water:', water);
    // console.log('Ice:', ice);
    // console.log('Density:', density);
    // console.log(' ');

    return dropletData;
  }


  if (initialRainDrops) {
    rainDrops = initialRainDrops;
  } else {
    initRainDrops();
  }

  setupPrecipitationBuffers();


  /*

  TEXTURE DESCRIPTIONS

  base texture: RGBA32F
  [0] = Horizontal velocity                              -1.0 to 1.0
  [1] = Vertical   velocity                              -1.0 to 1.0
  [2] = Pressure                                          >= 0
  [3] = Temperature in air, indicator in wall

  water texture: RGBA32F
  [0] = total water                                        >= 0
  [1] = cloud water                                        >= 0
  [2] = precipitation in air, moisture in surface          >= 0
  [3] = smoke/dust in air, snow in surface                 >= 0 for smoke/dust
  0 to 100 for snow

  wall texture: RGBA8I
  [0] walltype
  [1] manhattan distance to nearest wall                   0 to 127
  [2] height above/below ground. Surface = 0               -127 to 127
  [3] vegetation                                           0 to 127     grass from 0 to 50, trees from 50 to 127

  lighting texture: RGBA32F
  [0] sunlight                                             0 to 1.0
  [1] net heating effect of IR + sun absorbed by smoke
  [2] IR coming down                                       >= 0
  [3] IR going  up                                         >= 0

  */

  const baseTexture_0 = gl.createTexture();
  const baseTexture_1 = gl.createTexture();
  const waterTexture_0 = gl.createTexture();
  const waterTexture_1 = gl.createTexture();
  const wallTexture_0 = gl.createTexture();
  const wallTexture_1 = gl.createTexture();
  const precipPhaseTexture_0 = gl.createTexture();
  const precipPhaseTexture_1 = gl.createTexture();
  const hydroTexture_0 = gl.createTexture();
  const hydroTexture_1 = gl.createTexture();

  const curlTexture = gl.createTexture();
  const vortForceTexture = gl.createTexture();

  const lightTexture_0 = gl.createTexture();
  const lightTexture_1 = gl.createTexture();
  const precipitationFeedbackTexture = gl.createTexture();
  const precipitationDepositionTexture = gl.createTexture();
  const precipTypeFeedbackTexture = gl.createTexture();
  const lightningDataTexture = gl.createTexture(); // single pixel texture holding location and timing of current lightning strike

  // Static texures:
  const noiseTexture = gl.createTexture();
  const A380Texture = gl.createTexture();
  const A380_R_Texture = gl.createTexture();
  const A380GearTexture = gl.createTexture();
  const surfaceTextureMap = gl.createTexture();
  const colorScalesTexture = gl.createTexture();

  const lightningTextures = [];
  const numLightningTextures = 10;


  frameBuff_0 = gl.createFramebuffer(); // global for weather stations
  const frameBuff_1 = gl.createFramebuffer();
  hydroFrameBuff_0 = gl.createFramebuffer();
  const hydroFrameBuff_1 = gl.createFramebuffer();

  const curlFrameBuff = gl.createFramebuffer();
  const vortForceFrameBuff = gl.createFramebuffer();

  lightFrameBuff_0 = gl.createFramebuffer();
  const lightFrameBuff_1 = gl.createFramebuffer();
  const precipitationFeedbackFrameBuff = gl.createFramebuffer();
  const lightningDataFrameBuff = gl.createFramebuffer();

  // Set up Textures
  async function setupTextures()
  {
    gl.bindTexture(gl.TEXTURE_2D, baseTexture_0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.FLOAT, initialBaseTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);


    gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.FLOAT, initialBaseTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);


    gl.bindTexture(gl.TEXTURE_2D, waterTexture_0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.FLOAT, initialWaterTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);


    gl.bindTexture(gl.TEXTURE_2D, waterTexture_1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.FLOAT, initialWaterTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);


    gl.bindTexture(gl.TEXTURE_2D, wallTexture_0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8I, sim_res_x, sim_res_y, 0, gl.RGBA_INTEGER, gl.BYTE, initialWallTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);


    gl.bindTexture(gl.TEXTURE_2D, wallTexture_1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8I, sim_res_x, sim_res_y, 0, gl.RGBA_INTEGER, gl.BYTE, initialWallTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const _zeroPhase = new Float32Array(sim_res_x * sim_res_y * 4);
    gl.bindTexture(gl.TEXTURE_2D, precipPhaseTexture_0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.FLOAT, _zeroPhase);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindTexture(gl.TEXTURE_2D, precipPhaseTexture_1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.FLOAT, _zeroPhase);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const _initHydro = new Float32Array(sim_res_x * 4);
    for (let _hx = 0; _hx < sim_res_x; _hx++) _initHydro[_hx * 4 + 3] = -1.0;
    gl.bindTexture(gl.TEXTURE_2D, hydroTexture_0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, 1, 0, gl.RGBA, gl.FLOAT, _initHydro);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindTexture(gl.TEXTURE_2D, hydroTexture_1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, 1, 0, gl.RGBA, gl.FLOAT, _initHydro);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    lastSaveTime = new Date();
  }

  setupTextures();

  createAmbientLightFBOs();

  // Set up Framebuffers


  gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, baseTexture_0, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, waterTexture_0, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, wallTexture_0, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT3, gl.TEXTURE_2D, precipPhaseTexture_0, 0);


  gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, baseTexture_1, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, waterTexture_1, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, wallTexture_1, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT3, gl.TEXTURE_2D, precipPhaseTexture_1, 0);

  gl.bindFramebuffer(gl.FRAMEBUFFER, hydroFrameBuff_0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hydroTexture_0, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, hydroFrameBuff_1);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hydroTexture_1, 0);

  if (initialBaseTex == null) {
    const _zF = new Float32Array([ 0.0, 0.0, 0.0, 0.0 ]);
    const _zI = new Int32Array([ 0, 0, 0, 0 ]);
    gl.viewport(0, 0, sim_res_x, sim_res_y);
    for (const _fb of [ frameBuff_0, frameBuff_1 ]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, _fb);
      gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
      gl.clearBufferfv(gl.COLOR, 0, _zF);
      gl.clearBufferfv(gl.COLOR, 1, _zF);
      gl.clearBufferiv(gl.COLOR, 2, _zI);
      gl.clearBufferfv(gl.COLOR, 3, _zF);
    }
  }


  gl.bindTexture(gl.TEXTURE_2D, curlTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, sim_res_x, sim_res_y, 0, gl.RED, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindFramebuffer(gl.FRAMEBUFFER, curlFrameBuff);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, curlTexture,
                          0); // attach the texture as the first color attachment
  gl.clearColor(0.0, 0.0, 0.0, 0.0);
  gl.clear(gl.COLOR_BUFFER_BIT);


  gl.bindTexture(gl.TEXTURE_2D, vortForceTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, sim_res_x, sim_res_y, 0, gl.RG, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindFramebuffer(gl.FRAMEBUFFER, vortForceFrameBuff);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, vortForceTexture, 0);
  gl.clearColor(0.0, 0.0, 0.0, 0.0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  gl.bindTexture(gl.TEXTURE_2D, lightTexture_0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.FLOAT,
                null);                                               // HALF_FLOAT before, but problems with acuracy
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, floatLinearFilter); // LINEAR if supported
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, floatLinearFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T,
                   gl.CLAMP_TO_EDGE); // prevent light from shining trough at bottem or top

  gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lightTexture_0, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, emittedLightFBO.texture, 0);
  gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1 ]);
  gl.clearColor(0.0, 0.0, 0.0, 0.0);
  gl.clear(gl.COLOR_BUFFER_BIT);


  gl.bindTexture(gl.TEXTURE_2D, lightTexture_1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, floatLinearFilter);    // LINEAR if supported
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, floatLinearFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); // prevent light from shining trough at bottem or top

  gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_1);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lightTexture_1, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, emittedLightFBO.texture, 0);
  gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1 ]);
  gl.clearColor(0.0, 0.0, 0.0, 0.0);
  gl.clear(gl.COLOR_BUFFER_BIT);


  const precipFeedbackInternalFmt = extFloatBlend ? gl.RGBA32F : gl.RGBA16F;
  const precipFeedbackType = extFloatBlend ? gl.FLOAT : gl.HALF_FLOAT;

  gl.bindTexture(gl.TEXTURE_2D, precipitationFeedbackTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, precipFeedbackInternalFmt, sim_res_x, sim_res_y, 0, gl.RGBA, precipFeedbackType, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindTexture(gl.TEXTURE_2D, precipitationDepositionTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindTexture(gl.TEXTURE_2D, precipTypeFeedbackTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, sim_res_x, sim_res_y, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindFramebuffer(gl.FRAMEBUFFER, precipitationFeedbackFrameBuff);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, precipitationFeedbackTexture, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, precipitationDepositionTexture, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, precipTypeFeedbackTexture, 0);
  gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2 ]);
  gl.clearColor(0.0, 0.0, 0.0, 0.0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  let precipFeedbackReadType = precipFeedbackType;
  let precipFeedbackReadIsFloat = !!extFloatBlend;
  if (!extFloatBlend) {
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    const implReadType = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
    if (implReadType === gl.FLOAT || (extColorBufferFloat && implReadType !== gl.HALF_FLOAT)) {
      precipFeedbackReadType = gl.FLOAT;
      precipFeedbackReadIsFloat = true;
    } else {
      precipFeedbackReadType = gl.HALF_FLOAT;
      precipFeedbackReadIsFloat = false;
    }
    console.warn('EXT_float_blend unavailable: using RGBA16F precipitation feedback; lightning trigger gated past iterNum=2048 to avoid FP16 START_ITERNUM overflow.');
  }
  const precipFeedbackReadBytes = precipFeedbackReadIsFloat ? 16 : 8;

  gl.bindTexture(gl.TEXTURE_2D, lightningDataTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array([0.0, 0.0, -999.0, 0.0]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindFramebuffer(gl.FRAMEBUFFER, lightningDataFrameBuff);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lightningDataTexture, 0);

  // Reuse texture images that started downloading at the very beginning of mainScript()
  await loadingBar.set(82, 'Uploading textures...');
  const [noiseImg, a380Img, a380RImg, a380GearImg, surfaceMapImg, colorScalesImg] = await _preloadedImagesPromise;
  const _freeBitmap = (bmp) => { if (bmp && typeof bmp.close === 'function') { try { bmp.close(); } catch (_) {} } };

  gl.bindTexture(gl.TEXTURE_2D, noiseTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, noiseImg.width, noiseImg.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseImg);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  _freeBitmap(noiseImg);

  gl.bindTexture(gl.TEXTURE_2D, A380Texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, a380Img.width, a380Img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, a380Img);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  _freeBitmap(a380Img);

  gl.bindTexture(gl.TEXTURE_2D, A380_R_Texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, a380RImg.width, a380RImg.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, a380RImg);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  _freeBitmap(a380RImg);

  gl.bindTexture(gl.TEXTURE_2D, A380GearTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, a380GearImg.width, a380GearImg.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, a380GearImg);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  _freeBitmap(a380GearImg);

  gl.bindTexture(gl.TEXTURE_2D, surfaceTextureMap);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, surfaceMapImg.width, surfaceMapImg.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, surfaceMapImg);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  _freeBitmap(surfaceMapImg);

  gl.bindTexture(gl.TEXTURE_2D, colorScalesTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, colorScalesImg.width, colorScalesImg.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, colorScalesImg);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  _freeBitmap(colorScalesImg);


  function downloadImageData(imgData)
  {
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');
    canvas.width = imgData.width;
    canvas.height = imgData.height
    ctx.putImageData(imgData, 0, 0);
    var dataUrl = canvas.toDataURL('image/png');
    var link = document.createElement('a');
    link.href = dataUrl;
    link.download = 'Lightning_image.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }


  function generateLightningTexture(i, imgData)
  {
    if (!lightningTextures[i]) {
      lightningTextures[i] = gl.createTexture();
    }
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, lightningTextures[i]);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (imgData && imgData.data instanceof Uint8Array) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, imgData.width, imgData.height, 0, gl.RED, gl.UNSIGNED_BYTE, imgData.data);
    } else if (imgData && imgData.data) {
      const r8 = new Uint8Array(imgData.width * imgData.height);
      const src = imgData.data;
      for (let p = 0, j = 0; p < r8.length; p++, j += 4)
        r8[p] = src[j];
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, imgData.width, imgData.height, 0, gl.RED, gl.UNSIGNED_BYTE, r8);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  // Initialize 1x1 black placeholder textures immediately so WebGL never stalls or warns
  const emptyLightningPx = new Uint8Array([0]);
  gl.activeTexture(gl.TEXTURE7);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  for (let i = 0; i < numLightningTextures; i++) {
    lightningTextures[i] = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, lightningTextures[i]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, emptyLightningPx);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

  // Generate all 10 lightning textures sequentially (1 worker at a time) after startup
  // to avoid a ~500 MB simultaneous worker spike that freezes mobile browsers at 86%
  const startLightningQueue = () => {
    let idx = 0;
    const worker = new Worker('./lightningGenerator.js');
    worker.onmessage = (imgElement) => {
      generateLightningTexture(idx, imgElement.data);
      idx++;
      if (idx < numLightningTextures) {
        setTimeout(() => worker.postMessage({width : 2500, height : 5000}), 60);
      } else {
        worker.terminate();
      }
    };
    worker.onerror = (err) => {
      console.warn('Lightning worker error:', err);
      worker.terminate();
    };
    worker.postMessage({width : 2500, height : 5000});
  };
  setTimeout(startLightningQueue, 250);

  await loadingBar.set(90, 'Setting up FBO`s');

  createHdrFBO();

  createBloomFBOs();

  createGlassFBOs();

  var texelSizeX = 1.0 / sim_res_x;
  var texelSizeY = 1.0 / sim_res_y;

  dryLapse = (guiControls.simHeight * guiControls.dryLapseRate) / 1000.0; // total lapse rate from bottem to top of atmosphere


  // generate sounding data for forcing in sim

  var realWorldSounding_T = new Float32Array(504);   // sim_res_y + 1
  var realWorldSounding_W = new Float32Array(504);   // sim_res_y + 1
  var realWorldSounding_Vel = new Float32Array(504); // sim_res_y + 1
  if (soundingData && soundingData.length > 10) {
    var soundingForSim = rawSoundingToSimSounding(soundingData, guiControls.simHeight, sim_res_y + 1);

    for (var y = 0; y < sim_res_y + 1; y++) {

      let soundingSample = soundingForSim[y];

      realWorldSounding_T[y] = realToPotentialT(CtoK(soundingSample.t), y); // initial temperature profile
      realWorldSounding_W[y] = maxWater(CtoK(soundingSample.td), y);        // initial temperature profile
      realWorldSounding_Vel[y] = soundingSample.vel;
    }
    // console.log(realWorldSounding_T);
    // console.log(realWorldSounding_W);
    // console.log(realWorldSounding_Vel);
  } else {
    console.log('No valid sounding loaded!');
  }

  // generate Initial temperature profile

  var initial_T = new Float32Array(504); // sim_res_y + 1

  for (var y = 0; y < sim_res_y + 1; y++) {
    let altitude = y / (sim_res_y + 1) * guiControls.simHeight;
    var realTemp = Math.max(map_range(altitude, 0, 12000, 15.0, -70.0), -60);

    initial_T[y] = realToPotentialT(CtoK(realTemp), y); // initial temperature profile
  }

  cellHeight = guiControls.simHeight / sim_res_y; // in meters

  // Set constant uniforms
  gl.useProgram(setupProgram);
  gl.uniform2f(gl.getUniformLocation(setupProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform2f(gl.getUniformLocation(setupProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform1f(gl.getUniformLocation(setupProgram, 'dryLapse'), dryLapse);
  gl.uniform1f(gl.getUniformLocation(setupProgram, 'simHeight'), guiControls.simHeight);

  gl.uniform4fv(gl.getUniformLocation(setupProgram, 'initial_Tv'), initial_T);

  gl.useProgram(advectionProgram);
  gl.uniform1i(gl.getUniformLocation(advectionProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(advectionProgram, 'waterTex'), 1);
  gl.uniform1i(gl.getUniformLocation(advectionProgram, 'wallTex'), 2);
  gl.uniform1i(gl.getUniformLocation(advectionProgram, 'precipPhaseTex'), 3);
  gl.uniform2f(gl.getUniformLocation(advectionProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform2f(gl.getUniformLocation(advectionProgram, 'resolution'), sim_res_x, sim_res_y);
  // Pack initial_T and realWorldSounding_* into a single 504x1 RGBA32F texture (avoids exceeding MAX_FRAGMENT_UNIFORM_VECTORS=256 on mobile GPUs)
  var soundingTexData = new Float32Array(504 * 4);
  for (var _sy = 0; _sy < 504; _sy++) {
    soundingTexData[_sy * 4 + 0] = (_sy < initial_T.length) ? initial_T[_sy] : 0.0;
    soundingTexData[_sy * 4 + 1] = realWorldSounding_T[_sy];
    soundingTexData[_sy * 4 + 2] = realWorldSounding_W[_sy];
    soundingTexData[_sy * 4 + 3] = realWorldSounding_Vel[_sy];
  }
  var soundingTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_2D, soundingTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 504, 1, 0, gl.RGBA, gl.FLOAT, soundingTexData);
  gl.uniform1i(gl.getUniformLocation(advectionProgram, 'soundingTex'), 4);
  gl.uniform1f(gl.getUniformLocation(advectionProgram, 'dryLapse'), dryLapse);
  gl.uniform1f(gl.getUniformLocation(advectionProgram, 'waterTemperature'),
               CtoK(guiControls.waterTemperature)); // can be changed by GUI input

  gl.useProgram(pressureProgram);
  gl.uniform1i(gl.getUniformLocation(pressureProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(pressureProgram, 'wallTex'), 1);
  gl.uniform2f(gl.getUniformLocation(pressureProgram, 'texelSize'), texelSizeX, texelSizeY);

  gl.useProgram(velocityProgram);
  gl.uniform1i(gl.getUniformLocation(velocityProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(velocityProgram, 'wallTex'), 1);
  gl.uniform2f(gl.getUniformLocation(velocityProgram, 'texelSize'), texelSizeX, texelSizeY);

  // gl.uniform1fv(gl.getUniformLocation(velocityProgram, 'initial_T'), initial_T);
  gl.uniform4fv(gl.getUniformLocation(velocityProgram, 'initial_Tv'), initial_T);

  gl.useProgram(vorticityProgram);
  gl.uniform2f(gl.getUniformLocation(vorticityProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1i(gl.getUniformLocation(vorticityProgram, 'curlTex'), 0);

  gl.useProgram(boundaryProgram);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'waterTex'), 1);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'vortForceTex'), 2);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'wallTex'), 3);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'lightTex'), 4);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'precipFeedbackTex'), 5);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'precipDepositionTex'), 6);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'precipPhaseTex'), 7);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'precipTypeFeedbackTex'), 8);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'hydroTex'), 9);
  gl.uniform2f(gl.getUniformLocation(boundaryProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(boundaryProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'vorticity'),
               guiControls.vorticity);              // can be changed by GUI input
  gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'waterTemperature'),
               CtoK(guiControls.waterTemperature)); // can be changed by GUI input
  gl.uniform1f(gl.getUniformLocation(boundaryProgram, 'dryLapse'), dryLapse);
  // gl.uniform1fv(gl.getUniformLocation(boundaryProgram, 'initial_T'), initial_T);
  gl.uniform4fv(gl.getUniformLocation(boundaryProgram, 'initial_Tv'), initial_T);
  gl.uniform1i(gl.getUniformLocation(boundaryProgram, 'allowCaves'), guiControls.allowCaves ? 1 : 0);

  gl.useProgram(hydroSurfaceProgram);
  gl.uniform1i(gl.getUniformLocation(hydroSurfaceProgram, 'hydroTex'), 0);
  gl.uniform1i(gl.getUniformLocation(hydroSurfaceProgram, 'wallTex'), 1);
  gl.uniform1i(gl.getUniformLocation(hydroSurfaceProgram, 'waterTex'), 2);
  gl.uniform1i(gl.getUniformLocation(hydroSurfaceProgram, 'baseTex'), 3);
  gl.uniform1i(gl.getUniformLocation(hydroSurfaceProgram, 'precipDepositionTex'), 4);
  gl.uniform1i(gl.getUniformLocation(hydroSurfaceProgram, 'precipPhaseTex'), 5);
  gl.uniform1i(gl.getUniformLocation(hydroSurfaceProgram, 'lightTex'), 6);
  gl.uniform2f(gl.getUniformLocation(hydroSurfaceProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(hydroSurfaceProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1f(gl.getUniformLocation(hydroSurfaceProgram, 'dryLapse'), dryLapse);
  var uLoc_hydroSurf_sunAngle = gl.getUniformLocation(hydroSurfaceProgram, 'sunAngle');
  var uLoc_hydroSurf_landEvap = gl.getUniformLocation(hydroSurfaceProgram, 'landEvaporation');
  var uLoc_hydroSurf_waterEvap = gl.getUniformLocation(hydroSurfaceProgram, 'waterEvaporation');
  var uLoc_hydroSurf_iterNum = gl.getUniformLocation(hydroSurfaceProgram, 'iterNum');
  var uLoc_hydroSurf_terrainDirty = gl.getUniformLocation(hydroSurfaceProgram, 'terrainDirty');
  var uLoc_hydroSurf_resetHydro = gl.getUniformLocation(hydroSurfaceProgram, 'resetHydro');
  gl.uniform1f(uLoc_hydroSurf_landEvap, guiControls.landEvaporation);
  gl.uniform1f(uLoc_hydroSurf_waterEvap, guiControls.waterEvaporation);
  gl.uniform1f(uLoc_hydroSurf_terrainDirty, 0.0);
  gl.uniform1f(uLoc_hydroSurf_resetHydro, 0.0);

  gl.useProgram(hydroFluxProgram);
  gl.uniform1i(gl.getUniformLocation(hydroFluxProgram, 'hydroTex'), 0);
  gl.uniform1i(gl.getUniformLocation(hydroFluxProgram, 'wallTex'), 1);
  gl.uniform1i(gl.getUniformLocation(hydroFluxProgram, 'baseTex'), 2);
  gl.uniform2f(gl.getUniformLocation(hydroFluxProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(hydroFluxProgram, 'texelSize'), texelSizeX, texelSizeY);
  var uLoc_hydroFlux_dt = gl.getUniformLocation(hydroFluxProgram, 'hydroDt');
  gl.uniform1f(uLoc_hydroFlux_dt, 0.24);

  function stepHydrology(srcBase, srcWater, srcWall, srcPhase, srcLight, terrainDirtyFlag, resetFlag)
  {
    gl.bindVertexArray(postProcessingVao);
    gl.viewport(0, 0, sim_res_x, 1);

    gl.useProgram(hydroSurfaceProgram);
    gl.uniform1f(uLoc_hydroSurf_iterNum, iterNum);
    gl.uniform1f(uLoc_hydroSurf_terrainDirty, terrainDirtyFlag ? 1.0 : 0.0);
    gl.uniform1f(uLoc_hydroSurf_resetHydro, resetFlag ? 1.0 : 0.0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, resetFlag ? hydroTexture_1 : hydroTexture_0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, srcWall);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, srcWater);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, srcBase);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, precipitationDepositionTexture);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, srcPhase);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, srcLight);
    gl.bindFramebuffer(gl.FRAMEBUFFER, resetFlag ? hydroFrameBuff_0 : hydroFrameBuff_1);
    gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (!resetFlag) {
      // 5 conservative well-balanced shallow-water substeps (1 -> 0 -> 1 -> 0 -> 1 -> 0): always ends cleanly in hydroTexture_0!
      gl.useProgram(hydroFluxProgram);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, srcWall);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, srcBase);
      for (let _hs = 0; _hs < 5; _hs++) {
        const readTex = (_hs % 2 === 0) ? hydroTexture_1 : hydroTexture_0;
        const writeFbo = (_hs % 2 === 0) ? hydroFrameBuff_0 : hydroFrameBuff_1;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, readTex);
        gl.bindFramebuffer(gl.FRAMEBUFFER, writeFbo);
        gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    gl.bindVertexArray(fluidVao);
    gl.viewport(0, 0, sim_res_x, sim_res_y);
  }

  gl.useProgram(curlProgram);
  gl.uniform2f(gl.getUniformLocation(curlProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1i(gl.getUniformLocation(curlProgram, 'baseTex'), 0);

  gl.useProgram(lightingProgram);
  gl.uniform2f(gl.getUniformLocation(lightingProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(lightingProgram, 'texelSize'), texelSizeX, texelSizeY);

  gl.uniform1i(gl.getUniformLocation(lightingProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(lightingProgram, 'waterTex'), 1);
  gl.uniform1i(gl.getUniformLocation(lightingProgram, 'wallTex'), 2);
  gl.uniform1i(gl.getUniformLocation(lightingProgram, 'lightTex'), 3);
  gl.uniform1f(gl.getUniformLocation(lightingProgram, 'dryLapse'), dryLapse);

  // Display programs:
  gl.useProgram(temperatureDisplayProgram);
  gl.uniform2f(gl.getUniformLocation(temperatureDisplayProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(temperatureDisplayProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1i(gl.getUniformLocation(temperatureDisplayProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(temperatureDisplayProgram, 'wallTex'), 2);
  gl.uniform1i(gl.getUniformLocation(temperatureDisplayProgram, 'colorScalesTex'), 9);
  gl.uniform1f(gl.getUniformLocation(temperatureDisplayProgram, 'dryLapse'), dryLapse);

  gl.useProgram(airQualityDisplayProgram);
  gl.uniform2f(gl.getUniformLocation(airQualityDisplayProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(airQualityDisplayProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1i(gl.getUniformLocation(airQualityDisplayProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(airQualityDisplayProgram, 'waterTex'), 1);
  gl.uniform1i(gl.getUniformLocation(airQualityDisplayProgram, 'wallTex'), 2);
  gl.uniform1i(gl.getUniformLocation(airQualityDisplayProgram, 'colorScalesTex'), 9);
  gl.uniform1f(gl.getUniformLocation(airQualityDisplayProgram, 'dryLapse'), dryLapse);

  gl.useProgram(humidityDisplayProgram);
  gl.uniform2f(gl.getUniformLocation(humidityDisplayProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(humidityDisplayProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1i(gl.getUniformLocation(humidityDisplayProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(humidityDisplayProgram, 'waterTex'), 1);
  gl.uniform1i(gl.getUniformLocation(humidityDisplayProgram, 'wallTex'), 2);
  gl.uniform1i(gl.getUniformLocation(humidityDisplayProgram, 'colorScalesTex'), 9);
  gl.uniform1f(gl.getUniformLocation(humidityDisplayProgram, 'dryLapse'), dryLapse);

  gl.useProgram(precipDisplayProgram);
  gl.uniform2f(gl.getUniformLocation(precipDisplayProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform2f(gl.getUniformLocation(precipDisplayProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform1i(gl.getUniformLocation(precipDisplayProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(precipDisplayProgram, 'waterTex'), 1);
  gl.uniform1i(gl.getUniformLocation(precipDisplayProgram, 'wallTex'), 2);
  gl.uniform1i(gl.getUniformLocation(precipDisplayProgram, 'lightTex'), 3);
  gl.uniform1f(gl.getUniformLocation(precipDisplayProgram, 'dryLapse'), dryLapse);
  gl.uniform1f(gl.getUniformLocation(precipDisplayProgram, 'minShadowLight'), minShadowLight);
  gl.uniform1f(gl.getUniformLocation(precipDisplayProgram, 'fallSpeed'), guiControls.fallSpeed);
  gl.uniform1f(gl.getUniformLocation(precipDisplayProgram, 'wrapX'), guiControls.wrapHorizontally ? 1.0 : 0.0);

  gl.useProgram(skyBackgroundDisplayProgram);
  gl.uniform2f(gl.getUniformLocation(skyBackgroundDisplayProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(skyBackgroundDisplayProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1f(gl.getUniformLocation(skyBackgroundDisplayProgram, 'simHeight'), guiControls.simHeight);
  gl.uniform1f(gl.getUniformLocation(skyBackgroundDisplayProgram, 'minShadowLight'), minShadowLight);
  gl.uniform1i(gl.getUniformLocation(skyBackgroundDisplayProgram, 'lightTex'), 3);
  gl.uniform1i(gl.getUniformLocation(skyBackgroundDisplayProgram, 'ambientLightTex'), 9);
  gl.uniform1i(gl.getUniformLocation(skyBackgroundDisplayProgram, 'precipFeedbackTex'), 7);
  gl.uniform1i(gl.getUniformLocation(skyBackgroundDisplayProgram, 'planeTex'), 8);
  gl.uniform1i(gl.getUniformLocation(skyBackgroundDisplayProgram, 'planeGearTex'), 10);

  gl.useProgram(universalDisplayProgram);
  gl.uniform2f(gl.getUniformLocation(universalDisplayProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(universalDisplayProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1i(gl.getUniformLocation(universalDisplayProgram, 'anyTex'), 0);
  gl.uniform1i(gl.getUniformLocation(universalDisplayProgram, 'wallTex'), 2);

  gl.useProgram(realisticDisplayProgram);
  gl.uniform2f(gl.getUniformLocation(realisticDisplayProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(realisticDisplayProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1f(gl.getUniformLocation(realisticDisplayProgram, 'minShadowLight'), minShadowLight);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'waterTex'), 1);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'wallTex'), 2);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'lightTex'), 3);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'noiseTex'), 4);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'surfaceTextureMap'), 5);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'curlTex'), 6);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'lightningTex'), 7);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'lightningDataTex'), 8);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'ambientLightTex'), 9);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'precipPhaseTex'), 10);
  gl.uniform1i(gl.getUniformLocation(realisticDisplayProgram, 'hydroTex'), 11);
  gl.uniform1f(gl.getUniformLocation(realisticDisplayProgram, 'dryLapse'), dryLapse);
  gl.uniform1f(gl.getUniformLocation(realisticDisplayProgram, 'cellHeight'), cellHeight);

  gl.useProgram(precipitationProgram);
  gl.uniform1i(gl.getUniformLocation(precipitationProgram, 'baseTex'), 0);
  gl.uniform1i(gl.getUniformLocation(precipitationProgram, 'waterTex'), 1);
  gl.uniform1i(gl.getUniformLocation(precipitationProgram, 'lightningDataTex'), 2);
  gl.uniform1i(gl.getUniformLocation(precipitationProgram, 'wallTex'), 3);
  gl.uniform1i(gl.getUniformLocation(precipitationProgram, 'hydroTex'), 4);
  gl.uniform2f(gl.getUniformLocation(precipitationProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(precipitationProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'dryLapse'), dryLapse);
  guiControls.inactiveDroplets = NUM_DROPLETS;
  gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'numDroplets'), NUM_DROPLETS);
  gl.uniform1f(gl.getUniformLocation(precipitationProgram, 'inactiveDroplets'), NUM_DROPLETS);
  gl.useProgram(IRtempDisplayProgram);
  gl.uniform2f(gl.getUniformLocation(IRtempDisplayProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(IRtempDisplayProgram, 'texelSize'), texelSizeX, texelSizeY);
  gl.uniform1i(gl.getUniformLocation(IRtempDisplayProgram, 'lightTex'), 0);
  gl.uniform1i(gl.getUniformLocation(IRtempDisplayProgram, 'wallTex'), 2);

  gl.useProgram(postProcessingProgram);
  gl.uniform1i(gl.getUniformLocation(postProcessingProgram, 'hdrTex'), 0);
  gl.uniform1i(gl.getUniformLocation(postProcessingProgram, 'bloomTex'), 1);


  gl.useProgram(isolateBrightPartsProgram);
  gl.uniform1i(gl.getUniformLocation(isolateBrightPartsProgram, 'hdrTex'), 0);

  gl.useProgram(lightningLocationProgram);
  gl.uniform1i(gl.getUniformLocation(lightningLocationProgram, 'precipFeedbackTex'), 0);
  gl.uniform2f(gl.getUniformLocation(lightningLocationProgram, 'resolution'), sim_res_x, sim_res_y);
  gl.uniform2f(gl.getUniformLocation(lightningLocationProgram, 'texelSize'), texelSizeX, texelSizeY);


  // console.time('Set uniforms');
  setGuiUniforms(); // all uniforms changed by gui
  // console.timeEnd('Set uniforms')

  gl.bindVertexArray(fluidVao);

  // if no save file was loaded
  // Use setup shader to set initial conditions
  gl.viewport(0, 0, sim_res_x, sim_res_y);
  if (initialWallTex == null) {
    gl.useProgram(setupProgram);
    // Render to both framebuffers
    gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
    gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
    gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // Seed both light FBOs with sunlit baseline (0 at night) and run 2 lighting passes
  // so frame 0 starts cleanly lit instead of showing a black lower sky band on fresh start or save load
  {
    const _initSun = Number.isFinite(guiControls.sunAngle)
      ? Math.max(0.0, Math.min(4000.0, (guiControls.sunIntensity || 0.0) * Math.pow(Math.max(Math.sin((180.0 - guiControls.sunAngle) * degToRad), 0.0), 0.1) * 1300.0))
      : 0.0;
    const _lightSeed = new Float32Array([ _initSun, 0.0, 0.0, 0.0 ]);
    const _emitZero = new Float32Array([ 0.0, 0.0, 0.0, 0.0 ]);
    for (const _lfb of [ lightFrameBuff_0, lightFrameBuff_1 ]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, _lfb);
      gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1 ]);
      gl.clearBufferfv(gl.COLOR, 0, _lightSeed);
      gl.clearBufferfv(gl.COLOR, 1, _emitZero);
    }
    gl.useProgram(lightingProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, waterTexture_1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, wallTexture_1);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, lightTexture_0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_1);
    gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1 ]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindTexture(gl.TEXTURE_2D, lightTexture_1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_0);
    gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1 ]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.clearColor(0.0, 0.0, 0.0, 0.0);
  }


  if (!SETUP_MODE) {
    startSimulation();
  }

  if (guiControls.sound) {
    soundSystem = new SoundSystem();
  }

  await loadingBar.set(95, 'Loading sounds and generating lightning textures'); // loading complete
  await loadingBar.remove();

  var srcVAO;
  var destVAO;
  var destTF;

  // preload uniform locations to eliminate per-frame JS->WebGL lookups
  const uniformLocation_boundaryProgram_iterNum = gl.getUniformLocation(boundaryProgram, 'iterNum');
  var uLoc_boundary_sunAngle = gl.getUniformLocation(boundaryProgram, 'sunAngle');
  const uLoc_adv_userInputValues = gl.getUniformLocation(advectionProgram, 'userInputValues');
  const uLoc_adv_userInputMove = gl.getUniformLocation(advectionProgram, 'userInputMove');
  const uLoc_adv_wrapHorizontally = gl.getUniformLocation(advectionProgram, 'wrapHorizontally');
  const uLoc_adv_userInputType = gl.getUniformLocation(advectionProgram, 'userInputType');
  const uLoc_precip_iterNum = gl.getUniformLocation(precipitationProgram, 'iterNum');
  const uLoc_precip_inactiveDroplets = gl.getUniformLocation(precipitationProgram, 'inactiveDroplets');
  const uLoc_precip_countInactive = gl.getUniformLocation(precipitationProgram, 'u_countInactive');
  const uLoc_lightning_iterNum = gl.getUniformLocation(lightningLocationProgram, 'iterNum');
  const uLoc_lighting_IR_rate = gl.getUniformLocation(lightingProgram, 'IR_rate');
  var uLoc_lighting_sunIntensity = gl.getUniformLocation(lightingProgram, 'sunIntensity');
  var uLoc_lighting_sunAngle = gl.getUniformLocation(lightingProgram, 'sunAngle');
  const uLoc_bloom_texture = gl.getUniformLocation(bloomBlurProgram, 'bloomTexture');
  const uLoc_bloom_texelSize = gl.getUniformLocation(bloomBlurProgram, 'texelSize');
  const uLoc_post_exposure = gl.getUniformLocation(postProcessingProgram, 'exposure');

  // Display program uniform caches
  const uLoc_sky_aspectRatios = gl.getUniformLocation(skyBackgroundDisplayProgram, 'aspectRatios');
  const uLoc_sky_view = gl.getUniformLocation(skyBackgroundDisplayProgram, 'view');
  const uLoc_sky_Xmult = gl.getUniformLocation(skyBackgroundDisplayProgram, 'Xmult');
  const uLoc_sky_iterNum = gl.getUniformLocation(skyBackgroundDisplayProgram, 'iterNum');
  var uLoc_sky_minShadowLight = gl.getUniformLocation(skyBackgroundDisplayProgram, 'minShadowLight');

  const uLoc_real_aspectRatios = gl.getUniformLocation(realisticDisplayProgram, 'aspectRatios');
  const uLoc_real_view = gl.getUniformLocation(realisticDisplayProgram, 'view');
  const uLoc_real_cursor = gl.getUniformLocation(realisticDisplayProgram, 'cursor');
  const uLoc_real_Xmult = gl.getUniformLocation(realisticDisplayProgram, 'Xmult');
  const uLoc_real_iterNum = gl.getUniformLocation(realisticDisplayProgram, 'iterNum');
  const uLoc_real_displayVectorField = gl.getUniformLocation(realisticDisplayProgram, 'displayVectorField');
  var uLoc_real_sunAngle = gl.getUniformLocation(realisticDisplayProgram, 'sunAngle');
  var uLoc_real_minShadowLight = gl.getUniformLocation(realisticDisplayProgram, 'minShadowLight');

  const uLoc_pdisp_aspectRatios = gl.getUniformLocation(precipDisplayProgram, 'aspectRatios');
  const uLoc_pdisp_view = gl.getUniformLocation(precipDisplayProgram, 'view');
  const uLoc_pdisp_iterNum = gl.getUniformLocation(precipDisplayProgram, 'iterNum');
  const uLoc_pdisp_minShadowLight = gl.getUniformLocation(precipDisplayProgram, 'minShadowLight');
  const uLoc_pdisp_sunAngle = gl.getUniformLocation(precipDisplayProgram, 'sunAngle');
  const uLoc_pdisp_dpr = gl.getUniformLocation(precipDisplayProgram, 'dpr');
  const uLoc_pdisp_fallSpeed = gl.getUniformLocation(precipDisplayProgram, 'fallSpeed');
  const uLoc_pdisp_wrapX = gl.getUniformLocation(precipDisplayProgram, 'wrapX');

  const uLoc_temp_aspectRatios = gl.getUniformLocation(temperatureDisplayProgram, 'aspectRatios');
  const uLoc_temp_view = gl.getUniformLocation(temperatureDisplayProgram, 'view');
  const uLoc_temp_cursor = gl.getUniformLocation(temperatureDisplayProgram, 'cursor');
  const uLoc_temp_Xmult = gl.getUniformLocation(temperatureDisplayProgram, 'Xmult');
  const uLoc_temp_displayVectorField = gl.getUniformLocation(temperatureDisplayProgram, 'displayVectorField');

  const uLoc_aq_aspectRatios = gl.getUniformLocation(airQualityDisplayProgram, 'aspectRatios');
  const uLoc_aq_view = gl.getUniformLocation(airQualityDisplayProgram, 'view');
  const uLoc_aq_cursor = gl.getUniformLocation(airQualityDisplayProgram, 'cursor');
  const uLoc_aq_Xmult = gl.getUniformLocation(airQualityDisplayProgram, 'Xmult');

  const uLoc_humd_aspectRatios = gl.getUniformLocation(humidityDisplayProgram, 'aspectRatios');
  const uLoc_humd_view = gl.getUniformLocation(humidityDisplayProgram, 'view');
  const uLoc_humd_cursor = gl.getUniformLocation(humidityDisplayProgram, 'cursor');
  const uLoc_humd_Xmult = gl.getUniformLocation(humidityDisplayProgram, 'Xmult');

  const uLoc_ir_aspectRatios = gl.getUniformLocation(IRtempDisplayProgram, 'aspectRatios');
  const uLoc_ir_view = gl.getUniformLocation(IRtempDisplayProgram, 'view');
  const uLoc_ir_cursor = gl.getUniformLocation(IRtempDisplayProgram, 'cursor');
  const uLoc_ir_upOrDown = gl.getUniformLocation(IRtempDisplayProgram, 'upOrDown');
  const uLoc_ir_Xmult = gl.getUniformLocation(IRtempDisplayProgram, 'Xmult');

  const uLoc_univ_aspectRatios = gl.getUniformLocation(universalDisplayProgram, 'aspectRatios');
  const uLoc_univ_view = gl.getUniformLocation(universalDisplayProgram, 'view');
  const uLoc_univ_cursor = gl.getUniformLocation(universalDisplayProgram, 'cursor');
  const uLoc_univ_Xmult = gl.getUniformLocation(universalDisplayProgram, 'Xmult');
  const uLoc_univ_quantityIndex = gl.getUniformLocation(universalDisplayProgram, 'quantityIndex');
  const uLoc_univ_dispMultiplier = gl.getUniformLocation(universalDisplayProgram, 'dispMultiplier');

  const scratchSampleValues = new Float32Array(4);
  const scratchInactiveFloat = new Float32Array(64 * 4);
  const scratchInactiveHalf = new Uint16Array(64 * 4);
  const scratchLightningValues = new Float32Array(4);
  function decodeHalfFloat(h)
  {
    const s = (h & 0x8000) ? -1 : 1;
    const e = (h >> 10) & 0x1F;
    const f = h & 0x03FF;
    if (e === 0)
      return s * Math.pow(2, -14) * (f / 1024);
    if (e === 31)
      return f ? NaN : s * Infinity;
    return s * Math.pow(2, e - 15) * (1 + f / 1024);
  }
  const inactiveDropletsPbo = new AsyncPboReader(64 * 16);
  const lightningPbo = new AsyncPboReader(16);
  let ambientLightDirty = true;
  let pausedPainted = false;
  var lastPostExposure = NaN;
  var lastClockKey = -1;
  var lastClockDisplay = null;

  // Real WebGL2 Optical Liquid Glass Renderer state
  const LG_MAX_PANELS = 12;
  const lgRectsBuf = new Float32Array(LG_MAX_PANELS * 4);
  const lgParamsBuf = new Float32Array(LG_MAX_PANELS * 4);
  const lgStyleBuf = new Float32Array(LG_MAX_PANELS * 4);

  const uLoc_lg_sceneTex = gl.getUniformLocation(liquidGlassProgram, 'u_sceneTex');
  const uLoc_lg_blurTex = gl.getUniformLocation(liquidGlassProgram, 'u_blurTex');
  const uLoc_lg_viewportCss = gl.getUniformLocation(liquidGlassProgram, 'u_viewportCss');
  const uLoc_lg_panelCount = gl.getUniformLocation(liquidGlassProgram, 'u_panelCount');
  const uLoc_lg_panelRects = gl.getUniformLocation(liquidGlassProgram, 'u_panelRects');
  const uLoc_lg_panelParams = gl.getUniformLocation(liquidGlassProgram, 'u_panelParams');
  const uLoc_lg_panelStyle = gl.getUniformLocation(liquidGlassProgram, 'u_panelStyle');
  const uLoc_lg_sunDir = gl.getUniformLocation(liquidGlassProgram, 'u_sunDir');
  const uLoc_lg_pointer = gl.getUniformLocation(liquidGlassProgram, 'u_pointer');
  const uLoc_lg_time = gl.getUniformLocation(liquidGlassProgram, 'u_time');

  gl.useProgram(liquidGlassProgram);
  gl.uniform1i(uLoc_lg_sceneTex, 0);
  gl.uniform1i(uLoc_lg_blurTex, 1);

  if (document.body) {
    document.body.classList.add('lg-webgl-active');
    window.setLiquidGlassEnabled(window.isLiquidGlassEnabled());
  }

  let lgPointerX = 0;
  let lgPointerY = 0;
  let lgPointerTargetActive = 0;
  let lgPointerActive = 0;
  let lgPressTarget = 0;
  let lgPressGlow = 0;

  // Cached Liquid Glass panel layout + merged disjoint scissor boxes (eliminates per-frame DOM reflows)
  var lgLayoutDirty = true;
  var lgAnimUntil = 0;
  let lgCachedPanelCount = 0;
  let lgCachedCssW = 0;
  let lgCachedCssH = 0;
  let lgCachedStateSig = -1;
  let lgBlurBoxes1 = [];
  let lgBlurBoxes2 = [];
  let lgBlurBoxes3 = [];
  let lgGlassBoxes = [];

  function markGlassLayoutDirty(animMs)
  {
    lgLayoutDirty = true;
    if (animMs > 0) {
      const until = performance.now() + animMs;
      if (until > lgAnimUntil)
        lgAnimUntil = until;
    }
  }

  const LG_INTERACTIVE_SELECTOR = '#mobileHud, .hud-drawer, #mobileHudToggle, #setupBanner, #airplaneTouchHud, .dg.main, .ws-chart-card';

  document.addEventListener('pointermove', function(e) {
    if (!window.isLiquidGlassEnabled())
      return;
    const cssH = Math.max(1, window.innerHeight);
    lgPointerX = e.clientX;
    lgPointerY = cssH - e.clientY;
    const surface = e.target && e.target.closest ? e.target.closest(LG_INTERACTIVE_SELECTOR) : null;
    if (surface) {
      lgPointerTargetActive = 1.0;
      const r = surface.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const px = ((e.clientX - r.left) / r.width) * 100;
        const py = ((e.clientY - r.top) / r.height) * 100;
        surface.style.setProperty('--lg-mx', px.toFixed(1) + '%');
        surface.style.setProperty('--lg-my', py.toFixed(1) + '%');
      }
    } else {
      lgPointerTargetActive = 0.0;
    }
  }, {passive : true});

  document.addEventListener('pointerdown', function(e) {
    if (e.target !== canvas)
      markGlassLayoutDirty(320);
    if (!window.isLiquidGlassEnabled())
      return;
    const surface = e.target && e.target.closest ? e.target.closest(LG_INTERACTIVE_SELECTOR) : null;
    if (surface) {
      const cssH = Math.max(1, window.innerHeight);
      lgPointerX = e.clientX;
      lgPointerY = cssH - e.clientY;
      lgPointerTargetActive = 1.0;
      lgPressTarget = 1.0;
    }
  }, {passive : true});

  document.addEventListener('pointerup', function(e) {
    lgPointerTargetActive = 0.0;
    lgPressTarget = 0.0;
    if (e.target !== canvas)
      markGlassLayoutDirty(320);
  }, {passive : true});
  document.addEventListener('click', function(e) {
    if (e.target !== canvas)
      markGlassLayoutDirty(320);
  }, {passive : true});
  document.addEventListener('keydown', function() { markGlassLayoutDirty(260); }, {passive : true});
  document.addEventListener('transitionstart', function() { markGlassLayoutDirty(360); }, {passive : true});
  document.addEventListener('transitionend', function() { markGlassLayoutDirty(80); }, {passive : true});
  document.addEventListener('animationstart', function() { markGlassLayoutDirty(420); }, {passive : true});
  document.addEventListener('animationend', function() { markGlassLayoutDirty(80); }, {passive : true});
  window.addEventListener('resize', function() { markGlassLayoutDirty(200); }, {passive : true});
  document.addEventListener('pointercancel', function() { lgPointerTargetActive = 0.0; lgPressTarget = 0.0; }, {passive : true});
  document.addEventListener('pointerleave', function() { lgPointerTargetActive = 0.0; lgPressTarget = 0.0; }, {passive : true});

  const lgElGraph = document.getElementById('graphCanvas');
  const lgElSetupBanner = document.getElementById('setupBanner');
  const lgElAirplaneHud = document.getElementById('airplaneTouchHud');
  const lgElToolsDrawer = document.getElementById('hudToolsDrawer');
  const lgElViewDrawer = document.getElementById('hudViewDrawer');
  const lgElMobileHud = document.getElementById('mobileHud');
  const lgElMobileHudToggle = document.getElementById('mobileHudToggle');

  function pushGlassPanelRect(count, left, top, width, height, cssH, radius, bezel, frost, thickness, opacity, darkTint, spec, disp)
  {
    if (count >= LG_MAX_PANELS || width < 4 || height < 4 || opacity <= 0.01)
      return count;
    const base = count * 4;
    const cx = left + width * 0.5;
    const cy = cssH - (top + height * 0.5);
    lgRectsBuf[base] = cx;
    lgRectsBuf[base + 1] = cy;
    lgRectsBuf[base + 2] = width * 0.5;
    lgRectsBuf[base + 3] = height * 0.5;

    lgParamsBuf[base] = radius;
    lgParamsBuf[base + 1] = bezel;
    lgParamsBuf[base + 2] = frost;
    lgParamsBuf[base + 3] = thickness;

    lgStyleBuf[base] = opacity;
    lgStyleBuf[base + 1] = darkTint;
    lgStyleBuf[base + 2] = spec;
    lgStyleBuf[base + 3] = disp;
    return count + 1;
  }

  function pushGlassElement(count, el, cssH, radius, bezel, frost, thickness, darkTint, spec, disp, requireText)
  {
    if (!el || count >= LG_MAX_PANELS)
      return count;
    if (el.style.display === 'none')
      return count;
    if (requireText && !el.textContent.trim())
      return count;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4)
      return count;
    const effRadius = radius < 0 ? Math.min(r.width, r.height) * 0.5 : radius;
    return pushGlassPanelRect(count, r.left, r.top, r.width, r.height, cssH, effRadius, bezel, frost, thickness, 1.0, darkTint, spec, disp);
  }

  function computeMergedScissorBoxes(panelCount, padCss, cssW, cssH)
  {
    const boxes = [];
    for (let i = 0; i < panelCount; i++) {
      const b = i * 4;
      const cx = lgRectsBuf[b];
      const cy = lgRectsBuf[b + 1];
      const hw = lgRectsBuf[b + 2];
      const hh = lgRectsBuf[b + 3];
      boxes.push({
        x0 : Math.max(0, cx - hw - padCss),
        y0 : Math.max(0, cy - hh - padCss),
        x1 : Math.min(cssW, cx + hw + padCss),
        y1 : Math.min(cssH, cy + hh + padCss)
      });
    }
    let changed = true;
    while (changed && boxes.length > 1) {
      changed = false;
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          if (a.x0 <= b.x1 + 6 && a.x1 >= b.x0 - 6 && a.y0 <= b.y1 + 6 && a.y1 >= b.y0 - 6) {
            a.x0 = Math.min(a.x0, b.x0);
            a.y0 = Math.min(a.y0, b.y0);
            a.x1 = Math.max(a.x1, b.x1);
            a.y1 = Math.max(a.y1, b.y1);
            boxes.splice(j, 1);
            changed = true;
            break;
          }
        }
        if (changed)
          break;
      }
    }
    return boxes;
  }

  function drawScissoredQuad(boxes, cssW, cssH, fbW, fbH)
  {
    const sx = fbW / cssW;
    const sy = fbH / cssH;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      const ix0 = Math.max(0, Math.floor(box.x0 * sx));
      const iy0 = Math.max(0, Math.floor(box.y0 * sy));
      const ix1 = Math.min(fbW, Math.ceil(box.x1 * sx));
      const iy1 = Math.min(fbH, Math.ceil(box.y1 * sy));
      const sw = ix1 - ix0;
      const sh = iy1 - iy0;
      if (sw > 0 && sh > 0) {
        gl.scissor(ix0, iy0, sw, sh);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
  }

  function refreshGlassPanelLayout(cssW, cssH)
  {
    // Gather visible UI glass panels in painter (z-index) order
    let panelCount = 0;

    // 1. Sounding Graph (z-index 2)
    if (lgElGraph && guiControls.showGraph) {
      panelCount = pushGlassElement(panelCount, lgElGraph, cssH, 16, 10, 0.36, 20, 0.34, 0.72, 0.75, false);
    }

    // 2. Clock Pill (z-index 15) + Top Speed Pill (z-index 16)
    if (clockEl && guiControls.dayNightCycle) {
      panelCount = pushGlassElement(panelCount, clockEl, cssH, -1, 10, 0.28, 20, 0.26, 0.85, 0.90, true);
    }
    const lgTopSpeedBar = document.getElementById('topSpeedBar');
    if (lgTopSpeedBar && !SETUP_MODE) {
      panelCount = pushGlassElement(panelCount, lgTopSpeedBar, cssH, -1, 10, 0.28, 20, 0.26, 0.85, 0.90, true);
    }

    // 3. Weather Station History Charts (z-index 28)
    if (weatherStations.length > 0) {
      const charts = document.querySelectorAll('.ws-chart-card');
      for (let cIdx = 0; cIdx < charts.length; cIdx++) {
        panelCount = pushGlassElement(panelCount, charts[cIdx], cssH, 18, 11, 0.54, 22, 0.48, 0.82, 0.85, false);
      }
    }

    // 4. Setup Banner (z-index 30)
    if (SETUP_MODE) {
      panelCount = pushGlassElement(panelCount, lgElSetupBanner, cssH, 22, 11, 0.34, 22, 0.30, 0.88, 0.95, false);
    }

    // 5. Airplane Touch Controls (z-index 32)
    if (airplaneMode) {
      panelCount = pushGlassElement(panelCount, lgElAirplaneHud, cssH, 18, 11, 0.48, 22, 0.42, 0.82, 0.85, false);
    }

    // 6. Slide-up Drawers (z-index 33)
    if (lgElToolsDrawer && lgElToolsDrawer.classList.contains('open')) {
      panelCount = pushGlassElement(panelCount, lgElToolsDrawer, cssH, 22, 12, 0.52, 24, 0.44, 0.85, 0.90, false);
    }
    if (lgElViewDrawer && lgElViewDrawer.classList.contains('open')) {
      panelCount = pushGlassElement(panelCount, lgElViewDrawer, cssH, 22, 12, 0.52, 24, 0.44, 0.85, 0.90, false);
    }

    // 7. Bottom Floating Dock & Desktop Toggle Pill (z-index 34 / 35)
    panelCount = pushGlassElement(panelCount, lgElMobileHud, cssH, -1, 12, 0.32, 26, 0.30, 0.92, 1.05, false);
    panelCount = pushGlassElement(panelCount, lgElMobileHudToggle, cssH, -1, 10, 0.28, 22, 0.28, 0.90, 1.00, false);

    // 8. Classic dat.GUI Panel (z-index 40)
    if (datGui && datGui.domElement && datGui.domElement.style.display !== 'none') {
      const dgEl = datGui.domElement;
      const r = dgEl.getBoundingClientRect();
      if (r.width >= 4 && r.height >= 4) {
        let bottom = r.bottom;
        const closeBtn = dgEl.querySelector('.close-button');
        if (closeBtn) {
          const cr = closeBtn.getBoundingClientRect();
          if (cr.width > 0 && cr.height > 0)
            bottom = Math.max(bottom, cr.bottom);
        }
        const totalH = Math.min(bottom - r.top, cssH - r.top - 4);
        const dgRadius = datGui.closed ? Math.min(16, totalH * 0.5) : 16;
        panelCount = pushGlassPanelRect(panelCount, r.left, r.top, r.width, totalH, cssH, dgRadius, 11, 0.58, 22, 1.0, 0.50, 0.80, 0.80);
      }
    }

    lgCachedPanelCount = panelCount;
    lgCachedCssW = cssW;
    lgCachedCssH = cssH;
    lgBlurBoxes1 = panelCount > 0 ? computeMergedScissorBoxes(panelCount, 50, cssW, cssH) : [];
    lgBlurBoxes2 = panelCount > 0 ? computeMergedScissorBoxes(panelCount, 44, cssW, cssH) : [];
    lgBlurBoxes3 = panelCount > 0 ? computeMergedScissorBoxes(panelCount, 36, cssW, cssH) : [];
    lgGlassBoxes = panelCount > 0 ? computeMergedScissorBoxes(panelCount, 30, cssW, cssH) : [];
  }

  function renderLiquidGlassOverlay()
  {
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);

    const stateSig =
      (SETUP_MODE ? 1 : 0) |
      (airplaneMode ? 2 : 0) |
      (guiControls.showGraph ? 4 : 0) |
      (guiControls.dayNightCycle ? 8 : 0) |
      (datGui && datGui.closed ? 16 : 0) |
      (datGui && datGui.domElement && datGui.domElement.style.display !== 'none' ? 32 : 0) |
      (lgElToolsDrawer && lgElToolsDrawer.classList.contains('open') ? 64 : 0) |
      (lgElViewDrawer && lgElViewDrawer.classList.contains('open') ? 128 : 0) |
      (lgElMobileHud && lgElMobileHud.style.display !== 'none' ? 256 : 0) |
      ((weatherStations.length & 31) << 9);

    const now = performance.now();
    if (lgLayoutDirty || now < lgAnimUntil || stateSig !== lgCachedStateSig || cssW !== lgCachedCssW || cssH !== lgCachedCssH || frameNum % 45 === 0) {
      lgLayoutDirty = false;
      lgCachedStateSig = stateSig;
      refreshGlassPanelLayout(cssW, cssH);
    }

    const panelCount = lgCachedPanelCount;

    gl.bindVertexArray(postProcessingVao);
    gl.disable(gl.BLEND);

    // Fast hardware copy of base scene into default framebuffer (no fragment shader overdraw outside glass panels)
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, glassSceneFBO.frameBuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, glassSceneFBO.width, glassSceneFBO.height, 0, 0, canvas.width, canvas.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);

    if (panelCount <= 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bindVertexArray(fluidVao);
      return;
    }

    // Run the 3 Kawase frosted-diffusion passes ONLY inside the padded glass panel scissor regions
    gl.enable(gl.SCISSOR_TEST);
    gl.useProgram(bloomBlurProgram);
    gl.uniform1i(uLoc_bloom_texture, 0);

    // Pass 1: 1/2 res downsample blur
    gl.uniform2f(uLoc_bloom_texelSize, glassSceneFBO.texelSizeX * 1.4, glassSceneFBO.texelSizeY * 1.4);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glassSceneFBO.texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, glassBlurFBO_A.frameBuffer);
    gl.viewport(0, 0, glassBlurFBO_A.width, glassBlurFBO_A.height);
    gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
    drawScissoredQuad(lgBlurBoxes1, cssW, cssH, glassBlurFBO_A.width, glassBlurFBO_A.height);

    // Pass 2: 1/4 res smooth Kawase blur
    gl.uniform2f(uLoc_bloom_texelSize, glassBlurFBO_A.texelSizeX * 1.65, glassBlurFBO_A.texelSizeY * 1.65);
    gl.bindTexture(gl.TEXTURE_2D, glassBlurFBO_A.texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, glassBlurFBO_B.frameBuffer);
    gl.viewport(0, 0, glassBlurFBO_B.width, glassBlurFBO_B.height);
    gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
    drawScissoredQuad(lgBlurBoxes2, cssW, cssH, glassBlurFBO_B.width, glassBlurFBO_B.height);

    // Pass 3: 1/2 res silky upsample
    gl.uniform2f(uLoc_bloom_texelSize, glassBlurFBO_B.texelSizeX * 1.35, glassBlurFBO_B.texelSizeY * 1.35);
    gl.bindTexture(gl.TEXTURE_2D, glassBlurFBO_B.texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, glassBlurFBO_A.frameBuffer);
    gl.viewport(0, 0, glassBlurFBO_A.width, glassBlurFBO_A.height);
    gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
    drawScissoredQuad(lgBlurBoxes3, cssW, cssH, glassBlurFBO_A.width, glassBlurFBO_A.height);

    // Smooth critically-damped pointer illumination
    lgPointerActive += (lgPointerTargetActive - lgPointerActive) * 0.16;
    lgPressGlow += (lgPressTarget - lgPressGlow) * 0.22;

    // Live simulation sun direction for dynamic Fresnel/specular reflection
    const sunRad = (guiControls ? (180.0 - guiControls.sunAngle) : 60.0) * degToRad;
    const sunDirX = Math.cos(sunRad);
    const sunDirY = Math.max(0.25, Math.sin(sunRad));

    // Composite physically refracted Liquid Glass ONLY inside panel + shadow scissor regions
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.drawBuffers([ gl.BACK ]);

    gl.useProgram(liquidGlassProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glassSceneFBO.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glassBlurFBO_A.texture);

    gl.uniform2f(uLoc_lg_viewportCss, cssW, cssH);
    gl.uniform1i(uLoc_lg_panelCount, panelCount);
    gl.uniform4fv(uLoc_lg_panelRects, lgRectsBuf);
    gl.uniform4fv(uLoc_lg_panelParams, lgParamsBuf);
    gl.uniform4fv(uLoc_lg_panelStyle, lgStyleBuf);
    gl.uniform2f(uLoc_lg_sunDir, sunDirX, sunDirY);
    gl.uniform4f(uLoc_lg_pointer, lgPointerX, lgPointerY, lgPointerActive, lgPressGlow);
    gl.uniform1f(uLoc_lg_time, performance.now() * 0.001);

    drawScissoredQuad(lgGlassBoxes, cssW, cssH, canvas.width, canvas.height);

    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(fluidVao);
  }


  for (i = 0; i < weatherStations.length; i++) { // initial measurement at weather stations
    weatherStations[i].measure();
  }

  setupMobileHud();

  setInterval(calcFps, 1000); // log fps
  requestAnimationFrame(draw);

  function draw()
  { // Runs for every frame
    let camPanSpeed = guiControls.camSpeed;

    if (rightCtrlPressed) {
      camPanSpeed *= 0.2;
    }

    if (!airplaneMode) {
      if (upPressed) {
        // ^
        cam.changeViewYpos(-camPanSpeed / cam.curZoom);
      }
      if (downPressed) {
        // v
        cam.changeViewYpos(camPanSpeed / cam.curZoom);
      }
    }
    if (leftPressed) {
      // <
      cam.changeViewXpos(camPanSpeed / cam.curZoom);
    }
    if (rightPressed) {
      // >
      cam.changeViewXpos(-camPanSpeed / cam.curZoom);
    }
    if (plusPressed) {
      // +
      cam.changeViewZoom(camPanSpeed);
    }
    if (minusPressed) {
      // -
      cam.changeViewZoom(-camPanSpeed);
    }

    cam.move();

    prevMouseXinSim = mouseXinSim;
    prevMouseYinSim = mouseYinSim;

    mouseXinSim = screenToSimX(mouseX);
    mouseYinSim = screenToSimY(mouseY);

    if (SETUP_MODE) {
      gl.disable(gl.BLEND);
      gl.viewport(0, 0, sim_res_x, sim_res_y);
      gl.useProgram(setupProgram);
      const safeSeed = Number.isFinite(mouseXinSim) ? mouseXinSim : 0.0;
      const rawH = (canvas.height > 0) ? ((canvas.height - mouseY) / canvas.height) * 2.0 : 1.0;
      const safeHeightMult = Number.isFinite(rawH) ? rawH : 1.0;
      gl.uniform1f(gl.getUniformLocation(setupProgram, 'seed'), safeSeed);
      gl.uniform1f(gl.getUniformLocation(setupProgram, 'heightMult'), safeHeightMult);
      // Render to both framebuffers
      gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
      gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
      gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else {
      // NOT SETUP MODE:

      // gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.useProgram(advectionProgram);

      var inputType = -1;
      const brushActive = leftMousePressed || pendingBrushTap;
      pendingBrushTap = false;
      if (brushActive) {
        let customInvertMult = 1.0;
        if (guiControls.tool == 'TOOL_NONE')
          inputType = 0; // only flashlight on
        else if (guiControls.tool == 'TOOL_TEMPERATURE')
          inputType = 1;
        else if (guiControls.tool == 'TOOL_COOL') {
          inputType = 1;
          customInvertMult = -5.0;
        } else if (guiControls.tool == 'TOOL_WATER')
          inputType = 2;
        else if (guiControls.tool == 'TOOL_CLOUD')
          inputType = 2; // Use 100% original game cloud/water physics
        else if (guiControls.tool == 'TOOL_CLEAR_CLOUD') {
          inputType = 5;
          customInvertMult = -1.8;
        } else if (guiControls.tool == 'TOOL_SMOKE')
          inputType = 3;
        else if (guiControls.tool == 'TOOL_WIND')
          inputType = 4;
        else if (guiControls.tool == 'TOOL_WALL')
          inputType = 10;
        else if (guiControls.tool == 'TOOL_WALL_LAND')
          inputType = 11;
        else if (guiControls.tool == 'TOOL_ERASE_LAND') {
          inputType = 11;
          customInvertMult = -1.0;
        } else if (guiControls.tool == 'TOOL_WALL_SEA')
          inputType = 12;
        else if (guiControls.tool == 'TOOL_WALL_FIRE')
          inputType = 13;
        else if (guiControls.tool == 'TOOL_WALL_URBAN')
          inputType = 14;
        else if (guiControls.tool == 'TOOL_WALL_RUNWAY')
          inputType = 15;
        else if (guiControls.tool == 'TOOL_WALL_INDUSTRIAL')
          inputType = 16;

        // Surface environment modifiers
        else if (guiControls.tool == 'TOOL_WALL_MOIST')
          inputType = 20;
        else if (guiControls.tool == 'TOOL_WALL_SNOW')
          inputType = 21;
        else if (guiControls.tool == 'TOOL_CLEAR_SNOW') {
          inputType = 21;
          customInvertMult = -1.8;
        } else if (guiControls.tool == 'TOOL_VEGETATION')
          inputType = 22;

        var intensity = guiControls.brushIntensity;

        // Keep paused brush taps gentle and controllable (avoid 10x spike on single taps)
        if (guiControls.paused && (inputType == 1 || inputType == 2 || inputType == 3 || inputType == 5 || inputType == 20 || inputType == 21)) {
          intensity *= 2.0;
        }

        if (customInvertMult !== 1.0) {
          intensity *= customInvertMult;
        }

        if (ctrlPressed || touchInvertActive || penBarrelInverted) {
          intensity *= -1;
        }

        var posXinSim;

        if (guiControls.wholeWidth)
          posXinSim = -1.0;
        else if (guiControls.wrapHorizontally)
          posXinSim = mod(mouseXinSim, 1.0); // wrap mouse position around borders
        else
          posXinSim = clamp(mouseXinSim, 0.0, 1.0);


        let moveX = mouseXinSim - prevMouseXinSim;
        if (guiControls.wrapHorizontally) {
          moveX = mod(moveX + 0.5, 1.0) - 0.5;
        }
        let moveY = mouseYinSim - prevMouseYinSim;

        gl.uniform4f(uLoc_adv_userInputValues, posXinSim, mouseYinSim, intensity, guiControls.brushSize * 0.5);
        gl.uniform2f(uLoc_adv_userInputMove, moveX, moveY);
        gl.uniform1i(uLoc_adv_wrapHorizontally, guiControls.wrapHorizontally);
      }
      gl.uniform1i(uLoc_adv_userInputType, inputType);


      // Allow brush painting even while simulation is paused
      if (guiControls.paused && inputType > 0) {
        gl.viewport(0, 0, sim_res_x, sim_res_y);
        gl.useProgram(advectionProgram);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, baseTexture_0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, waterTexture_0);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, wallTexture_0);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, precipPhaseTexture_0);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, soundingTex);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
        gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.useProgram(boundaryProgram);
        gl.uniform1f(uniformLocation_boundaryProgram_iterNum, iterNum);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, waterTexture_1);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, vortForceTexture);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, wallTexture_1);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, lightTexture_0);
        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_2D, precipitationFeedbackTexture);
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, precipitationDepositionTexture);
        gl.activeTexture(gl.TEXTURE7);
        gl.bindTexture(gl.TEXTURE_2D, precipPhaseTexture_1);
        gl.activeTexture(gl.TEXTURE8);
        gl.bindTexture(gl.TEXTURE_2D, precipTypeFeedbackTexture);
        gl.activeTexture(gl.TEXTURE9);
        gl.bindTexture(gl.TEXTURE_2D, hydroTexture_0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
        gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (inputType >= 10 && inputType <= 16) {
          stepHydrology(baseTexture_0, waterTexture_0, wallTexture_0, precipPhaseTexture_0, lightTexture_0, true, false);
        }

        // Update lighting/emitted light immediately so newly painted terrain, clouds, or fire light up while paused
        gl.useProgram(lightingProgram);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, baseTexture_0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, waterTexture_0);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, wallTexture_0);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, lightTexture_1);
        gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_0);
        gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1 ]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        pausedPainted = true;
        ambientLightDirty = true;
      }

      if (!guiControls.paused) { // Simulation part
        pausedPainted = false;
        ambientLightDirty = true;

        let nightAccelerationActive = !airplaneMode && guiControls.dayNightCycle && guiControls.accelerateNight && (guiControls.sunAngle < 0. || guiControls.sunAngle > 180.);

        if (guiControls.dayNightCycle) {
          if (airplaneMode) {
            updateSunlight(1.0 / 3600.0 / 60);                                                                    // increase solar time at real speed: 1/60 seconds per frame
          } else {
            updateSunlight(timePerIteration * guiControls.IterPerFrame * (nightAccelerationActive ? 10.0 : 1.0)); // increase solar time
          }
        }

        gl.useProgram(lightingProgram);
        gl.uniform1f(uLoc_lighting_IR_rate, guiControls.IR_rate * (nightAccelerationActive ? 10.0 : 1.0));

        gl.viewport(0, 0, sim_res_x, sim_res_y);
        gl.clearColor(0.0, 0.0, 0.0, 0.0);

        const airplaneSimInterval = Math.max(1, Math.round(Math.max(FPS, 30) * 0.288));
        if (!airplaneMode || airplane.hasCrashed() || frameNum % airplaneSimInterval == 0) {
          let numIterations = guiControls.IterPerFrame;
          if (airplaneMode)
            numIterations = 1;
          for (var i = 0; i < numIterations; i++) { // Simulation loop
            // calc and apply velocity
            gl.useProgram(velocityProgram);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, baseTexture_0);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, wallTexture_0);
            gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
            gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.NONE, gl.COLOR_ATTACHMENT2 ]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            // calc curl
            gl.useProgram(curlProgram);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
            gl.bindFramebuffer(gl.FRAMEBUFFER, curlFrameBuff);
            gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            // calculate vorticity
            gl.useProgram(vorticityProgram);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, curlTexture);
            gl.bindFramebuffer(gl.FRAMEBUFFER, vortForceFrameBuff);
            gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            // apply vorticity, boundary conditions and user input
            gl.useProgram(boundaryProgram);
            gl.uniform1f(uniformLocation_boundaryProgram_iterNum, iterNum);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, waterTexture_1);
            gl.activeTexture(gl.TEXTURE2);
            gl.bindTexture(gl.TEXTURE_2D, vortForceTexture);
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, wallTexture_1);
            gl.activeTexture(gl.TEXTURE4);
            gl.bindTexture(gl.TEXTURE_2D, lightTexture_0);
            gl.activeTexture(gl.TEXTURE5);
            gl.bindTexture(gl.TEXTURE_2D, precipitationFeedbackTexture);
            gl.activeTexture(gl.TEXTURE6);
            gl.bindTexture(gl.TEXTURE_2D, precipitationDepositionTexture);
            gl.activeTexture(gl.TEXTURE7);
            gl.bindTexture(gl.TEXTURE_2D, precipPhaseTexture_1);
            gl.activeTexture(gl.TEXTURE8);
            gl.bindTexture(gl.TEXTURE_2D, precipTypeFeedbackTexture);
            gl.activeTexture(gl.TEXTURE9);
            gl.bindTexture(gl.TEXTURE_2D, hydroTexture_0);


            gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
            gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            // calc and apply advection
            gl.useProgram(advectionProgram);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, baseTexture_0);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, waterTexture_0);
            gl.activeTexture(gl.TEXTURE2);
            gl.bindTexture(gl.TEXTURE_2D, wallTexture_0);
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, precipPhaseTexture_0);
            gl.activeTexture(gl.TEXTURE4);
            gl.bindTexture(gl.TEXTURE_2D, soundingTex);
            gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
            gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3 ]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            // Dynamic 1D shallow-water hydrology update (rainfall/snowmelt balance + 3 conservative flux substeps on sim_res_x x 1)
            stepHydrology(baseTexture_1, waterTexture_1, wallTexture_1, precipPhaseTexture_1, lightTexture_0, (inputType >= 10 && inputType <= 16), false);

            // calc and apply pressure
            gl.useProgram(pressureProgram);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, wallTexture_1);
            gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
            gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.NONE, gl.COLOR_ATTACHMENT2 ]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            // calc light
            gl.useProgram(lightingProgram);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, waterTexture_1);
            gl.activeTexture(gl.TEXTURE2);
            gl.bindTexture(gl.TEXTURE_2D, wallTexture_1);
            gl.activeTexture(gl.TEXTURE3);

            if (even) {
              gl.bindTexture(gl.TEXTURE_2D, lightTexture_0);
              gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_1);

              srcVAO = precipitationVao_0;
              destTF = precipitationTF_1;
              destVAO = precipitationVao_1;
            } else {
              gl.bindTexture(gl.TEXTURE_2D, lightTexture_1);
              gl.bindFramebuffer(gl.FRAMEBUFFER, lightFrameBuff_0);

              srcVAO = precipitationVao_1;
              destTF = precipitationTF_0;
              destVAO = precipitationVao_0;
            }
            even = !even;

            // emittedLightFBO (COLOR_ATTACHMENT1) is only consumed once per frame after the loop
            gl.drawBuffers(i === numIterations - 1 ? [ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1 ] : [ gl.COLOR_ATTACHMENT0, gl.NONE ]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            if (guiControls.enablePrecipitation) {
              gl.bindFramebuffer(gl.FRAMEBUFFER, precipitationFeedbackFrameBuff);
              gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2 ]);
              gl.clearColor(0.0, 0.0, 0.0, 0.0);
              gl.clear(gl.COLOR_BUFFER_BIT); // clear precipitation feedback + deposition + phase

              gl.useProgram(precipitationProgram);
              const inactiveBins = Math.min(64, Math.max(1, sim_res_x - 2));
              if (inactiveDropletsPbo.pending) {
                const dstInactive = (precipFeedbackReadIsFloat ? scratchInactiveFloat : scratchInactiveHalf).subarray(0, inactiveBins * 4);
                if (inactiveDropletsPbo.poll(dstInactive)) {
                  let rawInactive = 0.0;
                  let valid = true;
                  for (let b = 0; b < inactiveBins; b++) {
                    const binVal = precipFeedbackReadIsFloat ? dstInactive[b * 4 + 3] : decodeHalfFloat(dstInactive[b * 4 + 3]);
                    if (!Number.isFinite(binVal) || binVal < 0) {
                      valid = false;
                      break;
                    }
                    rawInactive += binVal;
                  }
                  if (valid) {
                    const clampedInactive = Math.min(rawInactive, NUM_DROPLETS);
                    guiControls.inactiveDroplets = clampedInactive;
                    gl.uniform1f(uLoc_precip_inactiveDroplets, clampedInactive);
                  }
                }
              }
              const needInactiveCount = ((iterNum === 2 || iterNum % 120 === 0) && !inactiveDropletsPbo.pending);
              gl.uniform1f(uLoc_precip_iterNum, iterNum);
              gl.uniform1i(uLoc_precip_countInactive, needInactiveCount ? 1 : 0);
              gl.enable(gl.BLEND);
              gl.blendFunc(gl.ONE, gl.ONE); // add everything together
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
              gl.activeTexture(gl.TEXTURE1);
              gl.bindTexture(gl.TEXTURE_2D, waterTexture_1);
              gl.activeTexture(gl.TEXTURE2);
              gl.bindTexture(gl.TEXTURE_2D, lightningDataTexture);
              gl.activeTexture(gl.TEXTURE3);
              gl.bindTexture(gl.TEXTURE_2D, wallTexture_1);
              gl.activeTexture(gl.TEXTURE4);
              gl.bindTexture(gl.TEXTURE_2D, hydroTexture_0);

              gl.bindVertexArray(srcVAO);
              gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, destTF);
              gl.beginTransformFeedback(gl.POINTS);
              gl.drawArrays(gl.POINTS, 0, NUM_DROPLETS);
              gl.endTransformFeedback();

              // Non-blocking async PBO readback for inactive droplet count (zero GPU stall)
              if (needInactiveCount) {
                gl.readBuffer(gl.COLOR_ATTACHMENT0);
                inactiveDropletsPbo.start(2, 0, inactiveBins, 1, gl.RGBA, precipFeedbackReadType, inactiveBins * precipFeedbackReadBytes);
              }

              gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
              gl.disable(gl.BLEND);
              gl.bindVertexArray(fluidVao); // set screenfilling rect again


              // Extract lightningLocation from precipitationfeedback into 1x1 FBO
              // Guard FP16 fallback past iterNum=2048 where HALF_FLOAT loses integer precision for START_ITERNUM
              if (extFloatBlend || iterNum <= 2048) {
                gl.useProgram(lightningLocationProgram);
                gl.uniform1f(uLoc_lightning_iterNum, iterNum);

                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, precipitationFeedbackTexture);

                gl.bindFramebuffer(gl.FRAMEBUFFER, lightningDataFrameBuff);
                gl.viewport(0, 0, 1, 1);
                gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                gl.viewport(0, 0, sim_res_x, sim_res_y);
              }
            }

            if (displayWeatherStations && weatherStations.length > 0) {
              if (iterNum % 208 == 0) { // ~every 60 in game seconds:  0.00008 *3600 * 208 = 59.9
                for (let s = weatherStations.length - 1; s >= 0; s--) {
                  weatherStations[s].measure(true);
                }
              } else if (iterNum % 40 == 0) { // responsive live weather/precip readout without altering chart history cadence
                for (let s = weatherStations.length - 1; s >= 0; s--) {
                  weatherStations[s].measure(false);
                }
              }
            }
            if (!airplaneMode) {
              iterNum++;
            }
          }

          // Non-blocking async PBO lightning thunder check (zero GPU stall)
          if (guiControls.enablePrecipitation && guiControls.sound) {
            if (lightningPbo.pending && lightningPbo.poll(scratchLightningValues)) {
              let strikeIter = Math.round(scratchLightningValues[2]);
              if (strikeIter > lastThunderIterNum && strikeIter <= iterNum) {
                lastThunderIterNum = strikeIter;
                soundSystem.soundThunder(scratchLightningValues[0], scratchLightningValues[1], Math.pow(scratchLightningValues[3], 2.0));
              }
            }
            if (frameNum % 3 == 0 && !lightningPbo.pending) {
              gl.bindFramebuffer(gl.FRAMEBUFFER, lightningDataFrameBuff);
              gl.readBuffer(gl.COLOR_ATTACHMENT0);
              lightningPbo.start(0, 0, 1, 1, gl.RGBA, gl.FLOAT, 16);
            }
          }
        }

        if (airplaneMode) {
          iterNum++; // make sure iterNum increases every frame for nice lightning
          airplane.takeUserInput();
          airplane.move();
        }

      } // end of simulation part

      if (guiControls.showGraph) {
        soundingGraph.draw(Math.floor(Math.abs(mod(mouseXinSim * sim_res_x, sim_res_x))), Math.floor(mouseYinSim * sim_res_y));
      }

    } // END OF NOT SETUP MODE


    let cursorType = 1.0; // normal circular brush
    if (guiControls.wholeWidth) {
      cursorType = 2.0;   // cursor whole width brush
    } else if (SETUP_MODE || (inputType <= 0 && !bPressed && (guiControls.tool == 'TOOL_NONE' || guiControls.tool == 'TOOL_STATION' || guiControls.tool == 'TOOL_ERASE_STATION'))) {
      cursorType = 0;     // cursor off sig
    }

    const targetExposure = SETUP_MODE ? 50.0 : ((cursorType != 0 && !sunIsUp) ? 2.0 : guiControls.exposure);
    if (targetExposure !== lastPostExposure) {
      gl.useProgram(postProcessingProgram);
      gl.uniform1f(uLoc_post_exposure, targetExposure);
      lastPostExposure = targetExposure;
    }

    if (inputType == 0) {
      // clicking while tool is set to flashlight(NONE)
      // enable flashlight
      cursorType += 0.55;
    }

    // Follow droplet
    if (dropletFollowID >= 0) {
      let dropletInfo = readDropletData(dropletFollowID);
      cam.setPosition(-dropletInfo[0] * 2.0 + 1.0, -dropletInfo[1] * 2.0 * (sim_res_y / sim_res_x) + (sim_res_y / sim_res_x));

      let dropletInfoCanvas = document.getElementById('dropletInfoCanvas');
      let ctx = dropletInfoCanvas.getContext('2d');

      ctx.clearRect(0, 0, dropletInfoCanvas.width, dropletInfoCanvas.height);
      ctx.fillStyle = '#00000055';
      ctx.fillRect(0, 0, dropletInfoCanvas.width, dropletInfoCanvas.height);

      ctx.fillStyle = '#FF0000';
      ctx.fillRect(0, 0, 2, 2);

      ctx.font = '15px Arial';
      ctx.fillStyle = '#00AAFF';
      ctx.fillText('Water: ' + dropletInfo[2].toFixed(2), 0, 15);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('Ice     : ' + dropletInfo[3].toFixed(2), 0, 30);
      ctx.fillStyle = '#00FF00';
      ctx.fillText('Dens : ' + dropletInfo[4].toFixed(2), 0, 45);
    }

    if (airplaneMode) {
      airplane.display();
    }

    const useLiquidGlassPass = !!(window.isLiquidGlassEnabled() && glassSceneFBO && glassBlurFBO_A && glassBlurFBO_B && liquidGlassProgram);
    const finalSceneFB = useLiquidGlassPass ? glassSceneFBO.frameBuffer : null;
    const finalSceneDrawBuf = useLiquidGlassPass ? gl.COLOR_ATTACHMENT0 : gl.BACK;

    if (guiControls.displayMode == 'DISP_REAL') {

      if (ambientLightDirty) { //  Ambient Light Calculation (skipped when paused and unchanged)
        ambientLightDirty = false;
        gl.bindVertexArray(postProcessingVao);

        gl.bindFramebuffer(gl.FRAMEBUFFER, ambientLightFBOs[0].frameBuffer);
        gl.viewport(0, 0, ambientLightFBOs[0].width, ambientLightFBOs[0].height);
        gl.clearColor(0.0, 0.0, 0.0, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        let prevFBO = emittedLightFBO; // the previous FBO

        gl.useProgram(bloomBlurProgram);
        gl.uniform1i(uLoc_bloom_texture, 0);
        gl.disable(gl.BLEND);

        // Single normalized downsample/upsample pyramid (prevents ~56x double-pass additive blowout)
        for (let i = 1; i < ambientLightFBOs.length; i++) {
          let destFBO = ambientLightFBOs[i];
          gl.uniform2f(uLoc_bloom_texelSize, prevFBO.texelSizeX, prevFBO.texelSizeY);
          gl.viewport(0, 0, destFBO.width, destFBO.height);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, prevFBO.texture);
          gl.bindFramebuffer(gl.FRAMEBUFFER, destFBO.frameBuffer);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          prevFBO = destFBO;
        }

        gl.blendColor(0.0, 0.0, 0.0, 0.5);
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);

        for (let i = ambientLightFBOs.length - 2; i >= 0; i--) {
          let destFBO = ambientLightFBOs[i];
          if (i === 0) {
            gl.disable(gl.BLEND); // level 0 was cleared, so copy directly instead of halving
          } else {
            gl.enable(gl.BLEND);
          }
          gl.uniform2f(uLoc_bloom_texelSize, prevFBO.texelSizeX, prevFBO.texelSizeY);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, prevFBO.texture);
          gl.viewport(0, 0, destFBO.width, destFBO.height);
          gl.bindFramebuffer(gl.FRAMEBUFFER, destFBO.frameBuffer);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          prevFBO = destFBO;
        }
        gl.disable(gl.BLEND);
        gl.bindVertexArray(fluidVao);
      }

      const dispBaseTex = pausedPainted ? baseTexture_0 : baseTexture_1;
      const dispWaterTex = pausedPainted ? waterTexture_0 : waterTexture_1;
      const dispWallTex = pausedPainted ? wallTexture_0 : wallTexture_1;
      const dispPhaseTex = pausedPainted ? precipPhaseTexture_0 : precipPhaseTexture_1;
      const dispLightTex = pausedPainted ? lightTexture_0 : (even ? lightTexture_0 : lightTexture_1);

      gl.bindFramebuffer(gl.FRAMEBUFFER, hdrFBO.frameBuffer); // render to hdr framebuffer
      // gl.viewport(0, 0, sim_res_x, sim_res_y);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.0, 0.0, 0.0, 1.0); // background color
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dispBaseTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, dispWaterTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, dispWallTex);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, dispLightTex);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, noiseTexture);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, surfaceTextureMap);
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, curlTexture);
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, precipitationFeedbackTexture);


      // draw background
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, airplane.directionIsLeft ? A380Texture : A380_R_Texture); // A380Texture
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, ambientLightFBOs[0].texture);
      gl.activeTexture(gl.TEXTURE10);
      gl.bindTexture(gl.TEXTURE_2D, A380GearTexture);

      gl.useProgram(skyBackgroundDisplayProgram);
      gl.uniform2f(uLoc_sky_aspectRatios, sim_aspect, canvas_aspect);
      gl.uniform3f(uLoc_sky_view, cam.curXpos, cam.curYpos, cam.curZoom);
      gl.uniform1f(uLoc_sky_Xmult, horizontalDisplayMult);
      gl.uniform1f(uLoc_sky_iterNum, iterNum);

      gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // draw to hdrFramebuffer

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);


      // draw clouds and terrain
      gl.useProgram(realisticDisplayProgram);
      gl.uniform2f(uLoc_real_aspectRatios, sim_aspect, canvas_aspect);
      gl.uniform3f(uLoc_real_view, cam.curXpos, cam.curYpos, cam.curZoom);
      gl.uniform4f(uLoc_real_cursor, mouseXinSim, mouseYinSim, guiControls.brushSize * 0.5, cursorType);
      gl.uniform1f(uLoc_real_Xmult, horizontalDisplayMult);
      gl.uniform1f(uLoc_real_iterNum, iterNum);

      // Don't display vectors when zoomed out because you would just see noise
      if (cam.curZoom / sim_res_x > 0.003) {
        gl.uniform1f(uLoc_real_displayVectorField, displayVectorField);
      } else {
        gl.uniform1f(uLoc_real_displayVectorField, 0.0);
      }


      let lightningTexNum = Math.floor(iterNum / 400) % numLightningTextures;
      // console.log(lightningTexNum)

      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, lightningTextures[lightningTexNum]);
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, lightningDataTexture);

      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, ambientLightFBOs[0].texture);
      gl.activeTexture(gl.TEXTURE10);
      gl.bindTexture(gl.TEXTURE_2D, dispPhaseTex);
      gl.activeTexture(gl.TEXTURE11);
      gl.bindTexture(gl.TEXTURE_2D, hydroTexture_0);


      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // draw to hdr framebuffer

      gl.disable(gl.BLEND);

      // Post processing:

      gl.bindVertexArray(postProcessingVao);


      gl.useProgram(isolateBrightPartsProgram);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, hdrFBO.texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFBOs[0].frameBuffer); // brightPartsFrameBuffer
      gl.viewport(0, 0, bloomFBOs[0].width, bloomFBOs[0].height);
      gl.clearColor(0.0, 0.0, 0.0, 1.0);                            // background color
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // render bright parts to seperate texture


      // BLOOM

      let prevFBO = bloomFBOs[0]; // the previous FBO

      gl.useProgram(bloomBlurProgram);
      gl.uniform1i(uLoc_bloom_texture, 0);


      // downsample
      for (let i = 1; i < bloomFBOs.length; i++) {
        let destFBO = bloomFBOs[i];
        gl.uniform2f(uLoc_bloom_texelSize, prevFBO.texelSizeX, prevFBO.texelSizeY);

        gl.viewport(0, 0, destFBO.width, destFBO.height);

        // bind texture
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, prevFBO.texture);

        gl.bindFramebuffer(gl.FRAMEBUFFER, destFBO.frameBuffer);
        // gl.drawBuffers([ gl.BACK ]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // draw to destFBO

        prevFBO = destFBO;
      }

      // upsample and add
      gl.blendFunc(gl.ONE, gl.ONE); // add to the existing texture in the framebuffer
      gl.enable(gl.BLEND);

      for (let i = bloomFBOs.length - 2; i >= 0; i--) {
        let destFBO = bloomFBOs[i];

        gl.uniform2f(uLoc_bloom_texelSize, prevFBO.texelSizeX, prevFBO.texelSizeY);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, prevFBO.texture);

        gl.viewport(0, 0, destFBO.width, destFBO.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, destFBO.frameBuffer);
        // gl.drawBuffers([ gl.BACK ]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // draw to destFBO

        prevFBO = destFBO;
      }

      gl.disable(gl.BLEND);

      gl.useProgram(postProcessingProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, hdrFBO.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bloomFBOs[0].texture);

      gl.bindFramebuffer(gl.FRAMEBUFFER, finalSceneFB);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.0, 0.0, 0.0, 1.0);        // background color
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.drawBuffers([ finalSceneDrawBuf ]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // draw to canvas or Liquid Glass scene FBO

      gl.bindVertexArray(fluidVao);

      if (guiControls.showDrops) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        // draw drops over clouds
        // draw precipitation
        gl.useProgram(precipDisplayProgram);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, dispBaseTex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, dispWaterTex);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, dispWallTex);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, dispLightTex);
        gl.uniform2f(uLoc_pdisp_aspectRatios, sim_aspect, canvas_aspect);
        gl.uniform3f(uLoc_pdisp_view, cam.curXpos, cam.curYpos, cam.curZoom);
        gl.uniform1f(uLoc_pdisp_iterNum, iterNum);
        gl.uniform1f(uLoc_pdisp_minShadowLight, minShadowLight);
        gl.uniform1f(uLoc_pdisp_sunAngle, (guiControls.sunAngle - 90.0) * degToRad);
        gl.uniform1f(uLoc_pdisp_dpr, canvasDpr);
        gl.uniform1f(uLoc_pdisp_fallSpeed, guiControls.fallSpeed);
        gl.uniform1f(uLoc_pdisp_wrapX, guiControls.wrapHorizontally ? 1.0 : 0.0);
        gl.bindVertexArray(destVAO || precipitationVao_0);
        gl.drawArraysInstanced(gl.POINTS, 0, NUM_DROPLETS, guiControls.wrapHorizontally ? 3 : 1);
        gl.bindVertexArray(fluidVao); // set screenfilling rect again
        gl.disable(gl.BLEND);
      }


    } else {
      // render diagnostic display mode directly to canvas (or Liquid Glass scene texture)
      gl.bindFramebuffer(gl.FRAMEBUFFER, finalSceneFB);
      gl.drawBuffers([ finalSceneDrawBuf ]);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.0, 0.0, 0.0, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, baseTexture_1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, waterTexture_1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, wallTexture_1);
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, colorScalesTexture);

      if (guiControls.displayMode == 'DISP_TEMPERATURE') {
        gl.useProgram(temperatureDisplayProgram);
        gl.uniform2f(uLoc_temp_aspectRatios, sim_aspect, canvas_aspect);
        gl.uniform3f(uLoc_temp_view, cam.curXpos, cam.curYpos, cam.curZoom);
        gl.uniform4f(uLoc_temp_cursor, mouseXinSim, mouseYinSim, guiControls.brushSize * 0.5, cursorType);
        gl.uniform1f(uLoc_temp_Xmult, horizontalDisplayMult);


        // Don't display vectors when zoomed out because you would just see
        // noise
        if (cam.curZoom / sim_res_x > 0.003) {
          gl.uniform1f(uLoc_temp_displayVectorField, displayVectorField);
        } else {
          gl.uniform1f(uLoc_temp_displayVectorField, 0.0);
        }

      } else if (guiControls.displayMode == 'DISP_AIRQUALITY') {
        gl.useProgram(airQualityDisplayProgram);
        gl.uniform2f(uLoc_aq_aspectRatios, sim_aspect, canvas_aspect);
        gl.uniform3f(uLoc_aq_view, cam.curXpos, cam.curYpos, cam.curZoom);
        gl.uniform4f(uLoc_aq_cursor, mouseXinSim, mouseYinSim, guiControls.brushSize * 0.5, cursorType);
        gl.uniform1f(uLoc_aq_Xmult, horizontalDisplayMult);

      } else if (guiControls.displayMode == 'DISP_HUMD') {
        gl.useProgram(humidityDisplayProgram);
        gl.uniform2f(uLoc_humd_aspectRatios, sim_aspect, canvas_aspect);
        gl.uniform3f(uLoc_humd_view, cam.curXpos, cam.curYpos, cam.curZoom);
        gl.uniform4f(uLoc_humd_cursor, mouseXinSim, mouseYinSim, guiControls.brushSize * 0.5, cursorType);
        gl.uniform1f(uLoc_humd_Xmult, horizontalDisplayMult);

      } else if (guiControls.displayMode == 'DISP_IRDOWNTEMP') {
        gl.useProgram(IRtempDisplayProgram);
        gl.uniform2f(uLoc_ir_aspectRatios, sim_aspect, canvas_aspect);
        gl.uniform3f(uLoc_ir_view, cam.curXpos, cam.curYpos, cam.curZoom);
        gl.uniform4f(uLoc_ir_cursor, mouseXinSim, mouseYinSim, guiControls.brushSize * 0.5, cursorType);
        gl.uniform1i(uLoc_ir_upOrDown, 0);
        gl.uniform1f(uLoc_ir_Xmult, horizontalDisplayMult);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, lightTexture_0);
      } else if (guiControls.displayMode == 'DISP_IRUPTEMP') {
        gl.useProgram(IRtempDisplayProgram);
        gl.uniform2f(uLoc_ir_aspectRatios, sim_aspect, canvas_aspect);
        gl.uniform3f(uLoc_ir_view, cam.curXpos, cam.curYpos, cam.curZoom);
        gl.uniform4f(uLoc_ir_cursor, mouseXinSim, mouseYinSim, guiControls.brushSize * 0.5, cursorType);
        gl.uniform1i(uLoc_ir_upOrDown, 1);
        gl.uniform1f(uLoc_ir_Xmult, horizontalDisplayMult);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, lightTexture_0);
      } else {
        gl.useProgram(universalDisplayProgram);
        gl.uniform2f(uLoc_univ_aspectRatios, sim_aspect, canvas_aspect);
        gl.uniform3f(uLoc_univ_view, cam.curXpos, cam.curYpos, cam.curZoom);
        gl.uniform4f(uLoc_univ_cursor, mouseXinSim, mouseYinSim, guiControls.brushSize * 0.5, cursorType);
        gl.uniform1f(uLoc_univ_Xmult, horizontalDisplayMult);

        switch (guiControls.displayMode) {
        case 'DISP_HORIVEL':
          gl.uniform1i(uLoc_univ_quantityIndex, 0);
          gl.uniform1f(uLoc_univ_dispMultiplier, 10.0); // 20.0
          break;
        case 'DISP_VERTVEL':
          gl.uniform1i(uLoc_univ_quantityIndex, 1);
          gl.uniform1f(uLoc_univ_dispMultiplier, 10.0); // 20.0
          break;
        case 'DISP_WATER':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, waterTexture_1);
          gl.uniform1i(uLoc_univ_quantityIndex, 0);
          gl.uniform1f(uLoc_univ_dispMultiplier, -0.06); // negative number so positive amount is blue
          break;
        case 'DISP_IRHEATING':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, lightTexture_0);
          gl.uniform1i(uLoc_univ_quantityIndex, 1);
          gl.uniform1f(uLoc_univ_dispMultiplier, 50000.0);
          break;
        case 'DISP_PRECIPFEEDBACK_MASS':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, precipitationFeedbackTexture);
          gl.uniform1i(uLoc_univ_quantityIndex, 0);
          gl.uniform1f(uLoc_univ_dispMultiplier, 0.3);
          break;
        case 'DISP_PRECIPFEEDBACK_HEAT':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, precipitationFeedbackTexture);
          gl.uniform1i(uLoc_univ_quantityIndex, 1);
          gl.uniform1f(uLoc_univ_dispMultiplier, 500.0);
          break;
        case 'DISP_PRECIPFEEDBACK_VAPOR':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, precipitationFeedbackTexture);
          gl.uniform1i(uLoc_univ_quantityIndex, 2);
          gl.uniform1f(uLoc_univ_dispMultiplier, 500.0);
          break;
        case 'DISP_PRECIPFEEDBACK_RAIN':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, precipitationDepositionTexture);
          gl.uniform1i(uLoc_univ_quantityIndex, 0);
          gl.uniform1f(uLoc_univ_dispMultiplier, 1.0);
          break;
        case 'DISP_PRECIPFEEDBACK_SNOW':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, precipitationDepositionTexture);
          gl.uniform1i(uLoc_univ_quantityIndex, 1);
          gl.uniform1f(uLoc_univ_dispMultiplier, 1.0);
          break;
        case 'DISP_SOIL_MOISTURE':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, waterTexture_0);
          gl.uniform1i(uLoc_univ_quantityIndex, 2);
          gl.uniform1f(uLoc_univ_dispMultiplier, 0.02);
          break;
        case 'DISP_CURL':
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, curlTexture);
          gl.uniform1i(uLoc_univ_quantityIndex, 0);
          gl.uniform1f(uLoc_univ_dispMultiplier, 7.0);
          break;
        }
      }

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // draw to canvas or Liquid Glass scene FBO
    }

    if (useLiquidGlassPass) {
      renderLiquidGlassOverlay();
    }

    if (displayWeatherStations) {
      for (i = 0; i < weatherStations.length; i++) {
        weatherStations[i].updateCanvas(); // update weather stations
      }
    }

    if (frameNum % 15 == 0 && typeof window.syncHudFromState === 'function') {
      window.syncHudFromState();
    }

    frameNum++;
    requestAnimationFrame(draw);
  }

  //////////////////////////////////////////////////////// functions:

  function hideOrShowGraph()
  {
    if (guiControls.showGraph) {
      soundingGraph.graphCanvas.style.display = 'block';
    } else {
      soundingGraph.graphCanvas.style.display = 'none';
    }
  }

  function pad(num, size)
  {
    num = num.toString();
    while (num.length < size)
      num = '0' + num;
    return num;
  }

  function dateTimeStr()
  {
    var timeStr;
    if (guiControls.twelveHourClock) { // 12 hour clock for Americans
      timeStr = simDateTime.toLocaleString('en-US', {hour12 : true, hour : 'numeric', minute : 'numeric'});
    } else {                           // 24 hour clock
      timeStr = simDateTime.toLocaleString('nl-NL', {hour12 : false, hour : 'numeric', minute : 'numeric'});
    }

    const monthStr = simDateTime.toLocaleString('en-us', {month : 'short', day : 'numeric'});
    return timeStr + '&nbsp; ' + monthStr;
  }

  function onUpdateTimeOfDaySlider()
  {
    let minutes = (guiControls.timeOfDay % 1) * 60;
    simDateTime.setHours(guiControls.timeOfDay, minutes);
    updateSunlight();
  }

  function onUpdateMonthSlider()
  {
    let month = guiControls.month - 0.96;
    let date = (month % 1) * 30;
    simDateTime.setMonth(month, date);
    updateSunlight();
  }

  function updateSunlight(deltaT_hours)
  {
    if (deltaT_hours != 'MANUAL_ANGLE') {
      if (deltaT_hours != null) {                                                   // increment time
        simDateTime = new Date(simDateTime.getTime() + deltaT_hours * 3600 * 1000); // convert hours to ms and add to current date
        guiControls.timeOfDay = simDateTime.getHours() + simDateTime.getMinutes() / 60. + simDateTime.getSeconds() / 3600.;
        guiControls.month = simDateTime.getMonth() + 1 + simDateTime.getDate() / 30.5 + simDateTime.getHours() / 720.;
      } else {
        for (i = 0; i < weatherStations.length; i++) {
          weatherStations[i].clearChart();
        }
      }

      let timeOfDayRad = (guiControls.timeOfDay / 24.0) * 2.0 * Math.PI; // convert to radians

      timeOfDayRad -= Math.PI / 2.0;

      let tiltDeg = Math.sin(guiControls.month * 0.5236 - 1.92) * 23.5; // axis tilt
      let t = tiltDeg * degToRad;                                       // axis tilt in radians
      let l = guiControls.latitude * degToRad;                          // latitude

      guiControls.sunAngle = Math.asin(Math.sin(t) * Math.sin(l) + Math.cos(t) * Math.cos(l) * Math.sin(timeOfDayRad)) * radToDeg;

      if (guiControls.latitude - tiltDeg < 0.0) {
        // If sun is to the north, flip angle
        guiControls.sunAngle = 180.0 - guiControls.sunAngle;
      }
    }
    let solarZenithAngleDeg = (guiControls.sunAngle - 90);
    let solarZenithAngle = solarZenithAngleDeg * degToRad; // Solar zenith angle centered around 0. (0 = vertical)
    // Calculations visualized: https://www.desmos.com/calculator/kzr76zj5hq
    if (Math.abs(solarZenithAngle) < 85.0 * degToRad) {
      sunIsUp = true;
    } else {
      sunIsUp = false;
    }
    //		console.log(solarZenithAngle, sunIsUp);
    //	let sunIntensity = guiControls.sunIntensity *
    // Math.pow(Math.max(Math.sin((90.0 - Math.abs(guiControls.sunAngle)) *
    // degToRad) - 0.1, 0.0) * 1.111, 0.4);
    let sunIntensity = guiControls.sunIntensity * Math.pow(Math.max(Math.sin((180.0 - guiControls.sunAngle) * degToRad), 0.0), 0.1) * 1300.0; // max 1300 w/m2 at 12 km
    // console.log('sunIntensity: ', sunIntensity);

    // minShadowLight = clamp(((90 + 10) - Math.abs(solarZenithAngleDeg)) * 0.006, 0.005, 0.040); // decrease until the sun goes 10 deg below the horizon

    minShadowLight = map_range_C(Math.abs(solarZenithAngleDeg), 100.0, 85.0, 0.005, 0.040); // decrease until the sun goes 10 deg below the horizon

    if (!uLoc_boundary_sunAngle) {
      uLoc_boundary_sunAngle = gl.getUniformLocation(boundaryProgram, 'sunAngle');
      uLoc_lighting_sunIntensity = gl.getUniformLocation(lightingProgram, 'sunIntensity');
      uLoc_lighting_sunAngle = gl.getUniformLocation(lightingProgram, 'sunAngle');
      uLoc_real_sunAngle = gl.getUniformLocation(realisticDisplayProgram, 'sunAngle');
      uLoc_real_minShadowLight = gl.getUniformLocation(realisticDisplayProgram, 'minShadowLight');
      uLoc_sky_minShadowLight = gl.getUniformLocation(skyBackgroundDisplayProgram, 'minShadowLight');
    }

    if (typeof uLoc_hydroSurf_sunAngle !== 'undefined' && uLoc_hydroSurf_sunAngle) {
      gl.useProgram(hydroSurfaceProgram);
      gl.uniform1f(uLoc_hydroSurf_sunAngle, solarZenithAngle);
    }
    gl.useProgram(boundaryProgram);
    gl.uniform1f(uLoc_boundary_sunAngle, solarZenithAngle);
    gl.useProgram(lightingProgram);
    gl.uniform1f(uLoc_lighting_sunIntensity, sunIntensity);
    gl.uniform1f(uLoc_lighting_sunAngle, solarZenithAngle);
    gl.useProgram(realisticDisplayProgram);
    gl.uniform1f(uLoc_real_sunAngle, solarZenithAngle);
    gl.uniform1f(uLoc_real_minShadowLight, minShadowLight);
    gl.useProgram(skyBackgroundDisplayProgram);
    gl.uniform1f(uLoc_sky_minShadowLight, minShadowLight);

    if (clockEl) {
      if (guiControls.dayNightCycle) {
        if (lastClockDisplay !== '') {
          clockEl.style.display = '';
          lastClockDisplay = '';
          lgLayoutDirty = true;
        }
        const clockKey =
          ((simDateTime.getMonth() * 32 + simDateTime.getDate()) * 1440 + simDateTime.getHours() * 60 + simDateTime.getMinutes()) * 2 +
          (guiControls.twelveHourClock ? 1 : 0);
        if (clockKey !== lastClockKey) {
          lastClockKey = clockKey;
          clockEl.innerHTML = dateTimeStr(); // update clock only when minute/date/format changes
          lgLayoutDirty = true;
        }
      } else {
        if (lastClockDisplay !== 'none') {
          clockEl.innerHTML = '';
          clockEl.style.display = 'none';
          lastClockDisplay = 'none';
          lastClockKey = -1;
          lgLayoutDirty = true;
        }
      }
    }
  }


  async function prepareDownload()
  {
    let prevIterPerFrame = guiControls.IterPerFrame;
    var newFileName = prompt('Please enter a file name. Can not include \'.\'', saveFileName);

    if (newFileName != null) {
      if (newFileName != '' && !newFileName.includes('.')) {
        saveFileName = newFileName;

        gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_0);
        gl.readBuffer(gl.COLOR_ATTACHMENT0);
        let baseTextureValues = new Float32Array(4 * sim_res_x * sim_res_y);
        gl.readPixels(0, 0, sim_res_x, sim_res_y, gl.RGBA, gl.FLOAT, baseTextureValues);
        gl.readBuffer(gl.COLOR_ATTACHMENT1);
        let waterTextureValues = new Float32Array(4 * sim_res_x * sim_res_y);
        gl.readPixels(0, 0, sim_res_x, sim_res_y, gl.RGBA, gl.FLOAT, waterTextureValues);
        gl.readBuffer(gl.COLOR_ATTACHMENT2);
        let wallTextureValuesI32 = new Int32Array(4 * sim_res_x * sim_res_y);
        gl.readPixels(0, 0, sim_res_x, sim_res_y, gl.RGBA_INTEGER, gl.INT, wallTextureValuesI32);
        let wallTextureValues = new Int8Array(wallTextureValuesI32);

        let precipBufferValues = new ArrayBuffer(rainDrops.length * Float32Array.BYTES_PER_ELEMENT);
        gl.bindBuffer(gl.ARRAY_BUFFER, precipVertexBuffer_0);
        gl.getBufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(precipBufferValues));
        gl.bindBuffer(gl.ARRAY_BUFFER, null); // unbind again


        let weatherStationsPositions = new Int16Array(weatherStations.length * 2);
        for (i = 0; i < weatherStations.length; i++) {
          weatherStationsPositions[i * 2] = weatherStations[i].getXpos();
          weatherStationsPositions[i * 2 + 1] = weatherStations[i].getYpos();
        }


        let strGuiControls = JSON.stringify(guiControls);

        let saveDataArray = [
          Uint16Array.of(sim_res_x), Uint16Array.of(sim_res_y), baseTextureValues, waterTextureValues, wallTextureValues, precipBufferValues, Uint16Array.of(weatherStations.length),
          weatherStationsPositions, strGuiControls
        ];
        let blob = new Blob(saveDataArray);        // combine everything into a single blob
        let arrBuff = await blob.arrayBuffer();    // turn into array for pako
        let arr = new Uint8Array(arrBuff);
        let compressed = window.pako.deflate(arr); // compress
        let compressedBlob = new Blob([ Uint32Array.of(saveFileVersionID), compressed ], {
          type : 'application/x-binary',
        }); // turn back into blob and add version id in front
        download(saveFileName + '.weathersandbox', compressedBlob);
      } else {
        alert('You didn\'t enter a valid file name!');
      }
    }
    guiControls.IterPerFrame = prevIterPerFrame;
    lastSaveTime = new Date(); // reset timer
  }

  function createProgram(vertexShader, fragmentShader, transform_feedback_varyings)
  {
    var program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);

    if (transform_feedback_varyings != null)
      gl.transformFeedbackVaryings(program, transform_feedback_varyings, gl.INTERLEAVED_ATTRIBS);

    gl.linkProgram(program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
      return program; // linked succesfully
    } else {
      const info = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw 'ERROR: ' + info;
    }
  }

  async function loadSourceFile(fileName, maxRetries = 3)
  {
    let lastErr;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
      try {
        const response = await fetch(fileName, {cache : 'no-store', signal : controller ? controller.signal : undefined});
        if (timer) clearTimeout(timer);
        if (response.ok)
          return await response.text();
        if (response.status === 404)
          throw 'File not found: ' + fileName;
        lastErr = 'File loading error ' + response.status + ' (' + fileName + ')';
      } catch (error) {
        if (timer) clearTimeout(timer);
        lastErr = error;
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 200 * attempt));
      }
    }
    await loadingBar.showError('ERROR loading ' + fileName + ': ' + lastErr);
    throw lastErr;
  }

  async function loadShader(nameIn)
  {
    const re = /(?:\.([^.]+))?$/;

    let extension = re.exec(nameIn)[1]; // extract file extension

    let shaderType;
    let type;

    if (extension == 'vert') {
      type = 'vertex';
      shaderType = gl.VERTEX_SHADER;
    } else if (extension == 'frag') {
      type = 'fragment';
      shaderType = gl.FRAGMENT_SHADER;
    } else {
      throw 'Invalid shadertype: ' + extension;
    }

    let filename = 'shaders/' + type + '/' + nameIn;

    var shaderSource = await loadSourceFile(filename);
    if (shaderSource.includes('#include "common.glsl"')) {
      shaderSource = shaderSource.replace('#include "common.glsl"', commonSource);
    }

    if (shaderSource.includes('#include "commonDisplay.glsl"')) {
      shaderSource = shaderSource.replace('#include "commonDisplay.glsl"', commonDisplaySource);
    }

    const shader = gl.createShader(shaderType);
    gl.shaderSource(shader, shaderSource);
    // console.time('compileShader');
    gl.compileShader(shader);
    // console.timeEnd('compileShader')

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
      try { await loadingBar.showError('Shader error (' + nameIn + '): ' + log); } catch (_) {}
      throw filename + ' COMPILATION ' + log;
    }
    return new Promise(async (resolve) => {
      await loadingBar.add(3, 'Loading shader: ' + nameIn);
      resolve(shader);
    });
  }

  function adjIterPerFrame(adj) { guiControls.IterPerFrame = Math.round(clamp(guiControls.IterPerFrame + adj, 1, 50)); }

  function isPageHidden() { return document.hidden || document.msHidden || document.webkitHidden || document.mozHidden; }

  var lastThunderIterNum = -1;

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      soundSystem?.mute();
    } else {
      lastFrameNum = frameNum;
    }
  });

  function calcFps()
  {
    if (!isPageHidden()) {
      FPS = frameNum - lastFrameNum;
      lastFrameNum = frameNum;


      if (!guiControls.paused && FPS > 0) {
        console.log(FPS + ' FPS   ' + guiControls.IterPerFrame + ' Iterations / frame      ' + FPS * guiControls.IterPerFrame + ' Iterations / second');

        if (guiControls.auto_IterPerFrame && !airplaneMode) {
          const fpsTarget = isMobileDevice ? (FPS > 80 ? 90 : 55) : 60;
          const maxAutoIter = isMobileDevice ? Math.max(1, Math.min(16, Math.round(540 / Math.max(FPS, 30)))) : 50;
          if (FPS < fpsTarget - 3) {
            adjIterPerFrame((FPS / fpsTarget - 1.0) * 5.0);
          } else if (FPS >= fpsTarget + 2 && guiControls.IterPerFrame < maxAutoIter) {
            adjIterPerFrame(1);
          } else if (guiControls.IterPerFrame > maxAutoIter) {
            guiControls.IterPerFrame = maxAutoIter;
          }
        }
      }
      // calculate total amounts of water and smoke for verification of fluid simulation
      /*
            gl.bindFramebuffer(gl.FRAMEBUFFER, frameBuff_1);
            gl.readBuffer(gl.COLOR_ATTACHMENT1); // watertexture
            var waterTextureValues = new Float32Array(sim_res_x * sim_res_y * 4);
            gl.readPixels(0, 0, sim_res_x, sim_res_y, gl.RGBA, gl.FLOAT, waterTextureValues);

            let totalWaterVapor = 0.0;
            let totalCloudWater = 0.0;
            let totalSmoke = 0.0;

            for (let x = 0; x < sim_res_x; x++) {
              for (let y = 0; y < sim_res_y; y++) {
                let cellInd = (x + y * sim_res_x) * 4;
                let vapor = waterTextureValues[cellInd + 0];
                if (vapor < 1000.0) { // ignore wall
                  totalCloudWater += waterTextureValues[cellInd + 1];
                  totalWaterVapor += vapor;

                  totalSmoke += waterTextureValues[cellInd + 3];
                }
              }
            }

            let totalWater = totalWaterVapor + totalCloudWater;
            console.log('Water  Vapor  Cloud  Smoke\n', Math.round(totalWater), Math.round(totalWaterVapor), Math.round(totalCloudWater), Math.round(totalSmoke));
            */
    }
  }
} // end of mainscript