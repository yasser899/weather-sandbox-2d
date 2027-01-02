precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;

#define PI 3.1415926535897932384626433832795
#define rad2deg 57.2958
#define deg2rad 0.0174533

#define MAX_VEL 0.45
#define MAX_PRESSURE 1.5
#define MIN_AIR_REAL_T 165.0
#define MAX_AIR_REAL_T 360.0
#define MAX_BRUSH_CLOUD 4.5
#define MAX_BRUSH_TOTAL 60.0
#define MAX_CLOUD_WATER 12.0
#define MAX_TOTAL_WATER 80.0
#define MAX_PRECIP_FIELD 20.0
#define MAX_SMOKE_VAL 15.0

#define lightHeatingConst 0.000002   // how much a unit of IR or sunlight (W/m2) changes the temperature per iteration

#define standardSunBrightness 1250.0 // W/m2

#define maxWaterTemp 40.0

#define waterHeatExchangeRate 0.0002

#define waterHeatCapacity 50.0     // as multiple of airs heat capacity

#define fullGreenSoilMoisture 50.0 // level of soil moisture where vegetation reaches the greenest color

#define fullWhiteSnowHeight 10.0   // snow height at witch full whiteness is displayed and max albedo is achieved
#define snowMassToHeight 0.05

#define snowMeltRate 0.000015


#define ALBEDO_SNOW 0.85        // above 10 cm of snow cover without vegetation
#define ALBEDO_SNOW_FOREST 0.30 // at max vegetation and above 10 cm of snow
#define ALBEDO_FOREST 0.10
#define ALBEDO_DRYSOIL 0.30     // desert sand
#define ALBEDO_WETSOIL 0.15     // above 20 mm of soil moisture
#define ALBEDO_URBAN 0.08
#define ALBEDO_INDUSTRIAL 0.08
#define ALBEDO_RUNWAY 0.04
#define ALBEDO_WATER 0.05

// TEXTURE DESCRIPTIONS AND DEFINES

// base texture: RGBA32F
// .x  Horizontal velocity                              -1.0 to 1.0
// .y  Vertical   velocity                              -1.0 to 1.0
#define VX 0
#define VY 1
#define PRESSURE 2    // Pressure                                          >= 0
#define TEMPERATURE 3 // Temperature in air and water, indicator in wall

// water texture: RGBA32F
#define TOTAL 0         // Vapor + cloud water             >= 0
#define CLOUD 1         // cloud water in air              >= 0
#define GROUND_TEMP 1   // ground temperature in land wall (K)
#define PRECIPITATION 2 // precipitation in air            >= 0
#define SOIL_MOISTURE 2 // moisture in surface             >= 0
#define SMOKE 3         // smoke/dust in air               >= 0 for smoke/dust
#define SNOW 3          // snow at surface in cm           0 to 40000

// wall texture: RGBA8I
#define TYPE 0 //             walltype:

#define WALLTYPE_INERT 0
#define WALLTYPE_LAND 1
#define WALLTYPE_WATER 2 // lake / sea
#define WALLTYPE_FIRE 3
#define WALLTYPE_URBAN 4
#define WALLTYPE_RUNWAY 5
#define WALLTYPE_INDUSTRIAL 6

#define DISTANCE 1      // manhattan distance to nearest wall                   0 to 127
#define VERT_DISTANCE 2 // height above/below ground. Surface = 0               -127 to 127
#define VEGETATION 3    // vegetation 0 to 127     grass from 0 to 50, trees from 51 to 127


//  light texture: RGBA32F
#define SUNLIGHT 0    // sunlight                                             0 to 1.0
#define NET_HEATING 1 // net heating effect of IR + sun absorbed by smoke
#define IR_DOWN 2     // IR coming down                                       >= 0
#define IR_UP 3       // IR going  up                                         >= 0

// Precipitation mass:
#define WATER 0
#define ICE 1

// Precipitation feedback
#define MASS 0
#define HEAT 1
#define VAPOR 2
// 3 used for lightning INTENSITY at pixel (1,0)

// Lightning Location
// #define POSX 0
// #define POSY 1
#define START_ITERNUM 2
#define INTENSITY 3

// Precipitation deposition (RGBA)
#define RAIN_DEPOSITION 0
#define SNOW_DEPOSITION 1
#define HAIL_DEPOSITION 2
#define FREEZING_RAIN_DEPOSITION 3

// Advected precipitation phase texture (RGBA16F)
// In air (wall[DISTANCE] != 0): actual mass-weighted hydrometeor species along fall path
#define PHASE_RAIN 0   // liquid rain, freezing rain, and liquid meltwater of wet snow/mix
#define PHASE_SNOW 1   // dry snow and ice skeleton of wet snow / mixed precip
#define PHASE_PELLET 2 // rimed graupel & refrozen sleet / ice pellets
#define PHASE_HAIL 3   // true convective hail
// In land surface cells (wall[DISTANCE] == 0): physical surface winter & storm state
#define SURF_GLAZE 0   // freezing rain glaze ice thickness (mm)
#define SURF_SLUSH 1   // wet/melting snow liquid fraction (0..1)
#define SURF_HAIL 2    // ground hail & sleet accumulation/impact intensity
#define SURF_RUNOFF 3  // active rainwater & snowmelt surface film (0..1)

// Dynamic 1D Shallow-Water Hydrology Texture (sim_res_x x 1, RGBA32F, wrapped horizontally)
#define HYDRO_DEPTH 0  // physical surface water depth in simulation cells (land: >=0, lake/sea: dynamic surge above baseline)
#define HYDRO_VEL 1    // horizontal shallow-water flow velocity (cells/substep)
#define HYDRO_TURB 2   // turbulence, rapids foam & rain-impact ripple energy (0..1)
#define HYDRO_BED 3    // cached top solid/water surface cell index z_b(x)
#define MAX_HYDRO_DEPTH 4.5
#define MAX_HYDRO_VEL 1.45
#define HYDRO_SEA_BASE 0.80


// Universal Functions
float map_range(float value, float min1, float max1, float min2, float max2) { return min2 + (value - min1) * (max2 - min2) / (max1 - min1); }

float map_rangeC(float value, float min1, float max1, float min2, float max2) { return clamp(map_range(value, min1, max1, min2, max2), min(min2, max2), max(min2, max2)); }

uint hash(uint x)
{
  x += (x << 10u);
  x ^= (x >> 6u);
  x += (x << 3u);
  x ^= (x >> 11u);
  x += (x << 15u);
  return x;
}
float random(float f)
{
  const uint mantissaMask = 0x007FFFFFu;
  const uint one = 0x3F800000u;

  uint h = hash(floatBitsToUint(f));
  h &= mantissaMask;
  h |= one;

  float r2 = uintBitsToFloat(h);
  // return mod(r2 - 1.0, 1.0);
  return fract(r2);
}

float random2d(vec2 s)
{
  const uint mantissaMask = 0x007FFFFFu;
  const uint one = 0x3F800000u;

  uint h = hash(floatBitsToUint(s.x) + hash(floatBitsToUint(s.y)));
  h &= mantissaMask;
  h |= one;

  float r2 = uintBitsToFloat(h);
  return mod(r2, 1.0);
}

float rand2d(vec2 co)
{
  const float a = 12.9898;
  const float b = 78.233;
  const float c = 43758.5453123;
  float dt = dot(co.xy, vec2(a, b));
  float sn = mod(dt, 3.14);
  return fract(sin(sn) * c);
}

// Temperature Functions

float potentialToRealT(float potential) { return potential - texCoord.y * dryLapse; }

float potentialToRealT(float potential, float texCoordY) { return potential - texCoordY * dryLapse; }

float realToPotentialT(float real) { return real + texCoord.y * dryLapse; }

float CtoK(float c) { return c + 273.15; }

float KtoC(float k) { return k - 273.15; }

float dT_saturated(float dTdry,
                   float dTl) // dTl = temperature difference because of latent heat
{
  if (dTl == 0.0)
    return dTdry;
  else {
    float multiplier = dTdry / (dTdry - dTl);

    return dTdry * multiplier;
  }
}
////////////// Water Functions ///////////////
#define wf_devider 250.0 // 250.0 Real water 	230 less steep curve
#define wf_pow 17.0      // 17.0						10
// https://www.geogebra.org/calculator/jc9hkfq4

float sanitizeFloat(float v, float fallback)
{
  return (isnan(v) || isinf(v)) ? fallback : v;
}

vec2 sanitizeVec2(vec2 v, vec2 fallback)
{
  return vec2(sanitizeFloat(v.x, fallback.x), sanitizeFloat(v.y, fallback.y));
}

vec4 sanitizeVec4(vec4 v, vec4 fallback)
{
  return vec4(
    sanitizeFloat(v.x, fallback.x),
    sanitizeFloat(v.y, fallback.y),
    sanitizeFloat(v.z, fallback.z),
    sanitizeFloat(v.w, fallback.w)
  );
}

vec2 wrapSimUv(vec2 uv)
{
  return vec2(fract(uv.x), clamp(uv.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
}

int wrapIx(int ix, int w)
{
  return ((ix % w) + w) % w;
}

// Physical snowpack height in simulation cells strictly derived from real accumulated water[SNOW] mass (cm)
// Linear for individual flakes (zero pop-in threshold), self-compacting under overburden weight up to ~3.4 cells
float snowHeightInCells(float snowCm, float slushFrac)
{
  float s = max(sanitizeFloat(snowCm, 0.0), 0.0);
  if (s <= 0.0)
    return 0.0;
  float wetCompact = mix(1.0, 0.64, clamp(sanitizeFloat(slushFrac, 0.0), 0.0, 1.0));
  float linearCells = (s / 13.5) * wetCompact;
  return linearCells / (1.0 + linearCells * 0.24);
}

float maxWater(float T)
{
  float safeT = clamp(sanitizeFloat(T, 273.15), 150.0, 355.0); // prevents negative pow() NaN & FP16/FP32 overflow
  return pow(safeT / wf_devider, wf_pow); // T in Kelvin, w in grams per m^3
}

float dewpoint(float W)
{
  float safeW = clamp(sanitizeFloat(W, 0.0), 0.0, 500.0);
  if (safeW < 0.00001)
    return 0.0;
  else
    return wf_devider * pow(safeW, 1.0 / wf_pow);
}

float relativeHumd(float T, float W)
{
  return clamp(max(sanitizeFloat(W, 0.0), 0.0) / max(maxWater(T), 1e-6), 0.0, 20.0);
}

// Stull (2011) wet-bulb temperature in Kelvin (accounts for evaporative cooling in subsaturated air)
float wetBulbTempK(float T_K, float W)
{
  float safeTK = clamp(sanitizeFloat(T_K, 273.15), 150.0, 355.0);
  float T = KtoC(safeTK);
  float RH = clamp(relativeHumd(safeTK, W) * 100.0, 5.0, 100.0);
  float TwStull = T * atan(0.151977 * sqrt(RH + 8.313659))
                + atan(T + RH)
                - atan(RH - 1.676331)
                + 0.00391838 * pow(RH, 1.5) * atan(0.023101 * RH)
                - 4.686035;
  // Smoothly blend to exact cold-air limit below -15 C where saturation vapor pressure is tiny
  float coldApprox = T - (1.0 - RH * 0.01) * 1.1;
  float TwC = mix(coldApprox, TwStull, smoothstep(-24.0, -12.0, T));
  return CtoK(min(TwC, T));
}

// interpolation

vec4 bilerp(sampler2D tex, vec2 pos)
{
  vec2 st = pos - 0.5; // calc pixel coordinats

  vec2 ipos = vec2(floor(st));
  vec2 fpos = fract(st);

  vec2 uvA = wrapSimUv((ipos + vec2(0.5, 0.5)) * texelSize);
  vec2 uvB = wrapSimUv((ipos + vec2(1.5, 0.5)) * texelSize);
  vec2 uvC = wrapSimUv((ipos + vec2(0.5, 1.5)) * texelSize);
  vec2 uvD = wrapSimUv((ipos + vec2(1.5, 1.5)) * texelSize);

  vec4 a = texture(tex, uvA);
  vec4 b = texture(tex, uvB);
  vec4 c = texture(tex, uvC);
  vec4 d = texture(tex, uvD);

  float mixAB = fpos.x;
  float mixCD = fpos.x;
  float mixAB_CD = fpos.y;

  return mix(mix(a, b, mixAB), mix(c, d, mixCD), mixAB_CD);
}

vec4 bilerpWall(sampler2D tex, isampler2D wallTex,
                vec2 pos) // prevents sampeling from wall cell
{
  vec2 st = pos - 0.5;    // calc pixel coordinats

  vec2 ipos = vec2(floor(st));
  vec2 fpos = fract(st);

  vec2 uvA = wrapSimUv((ipos + vec2(0.5, 0.5)) * texelSize);
  vec2 uvB = wrapSimUv((ipos + vec2(1.5, 0.5)) * texelSize);
  vec2 uvC = wrapSimUv((ipos + vec2(0.5, 1.5)) * texelSize);
  vec2 uvD = wrapSimUv((ipos + vec2(1.5, 1.5)) * texelSize);

  vec4 a = texture(tex, uvA);
  vec4 b = texture(tex, uvB);
  vec4 c = texture(tex, uvC);
  vec4 d = texture(tex, uvD);

  ivec4 wa = texture(wallTex, uvA);
  ivec4 wb = texture(wallTex, uvB);
  ivec4 wc = texture(wallTex, uvC);
  ivec4 wd = texture(wallTex, uvD);

  if (wa[DISTANCE] == 0 && wb[DISTANCE] == 0 && wc[DISTANCE] == 0 && wd[DISTANCE] == 0) {
    return texture(tex, wrapSimUv(texCoord)); // never leak wall sentinels (1000K / SNOW->SMOKE) into air
  }

  float mixAB = fpos.x;
  float mixCD = fpos.x;
  float mixAB_CD = fpos.y;

  if (wa[DISTANCE] == 0)
    mixAB = 1.;
  else if (wb[DISTANCE] == 0)
    mixAB = 0.;

  if (wc[DISTANCE] == 0)
    mixCD = 1.;
  else if (wd[DISTANCE] == 0)
    mixCD = 0.;

  if (wa[DISTANCE] == 0 && wb[1] == 0)
    mixAB_CD = 1.;
  else if (wc[DISTANCE] == 0 && wd[DISTANCE] == 0)
    mixAB_CD = 0.;

  return mix(mix(a, b, mixAB), mix(c, d, mixCD), mixAB_CD);
}

#define IR_constant 5.670374419 // ×10−8

float IR_emitted(float T)
{
  float safeT = clamp(sanitizeFloat(T, 273.15), 150.0, 450.0);
  return pow(safeT * 0.01, 4.) * IR_constant; // Stefan–Boltzmann law
}

float IR_temp(float IR) // inversed Stefan–Boltzmann law
{
  return pow(max(sanitizeFloat(IR, 0.0), 0.0) / IR_constant, 1. / 4.) * 100.0;
}

float absHorizontalDist(float a, float b) // shortest wrapped horizontal distance across u=0/1
{
  float d = abs(fract(a) - fract(b));
  return min(d, 1.0 - d);
}
/*
float realMod(float a, float b)
{
    // proper modulo to handle negative numbers
    return mod(mod(a, b) + b, b);
}
*/


// new hash funtions:


// Standard 2x2 hash algorithm.
vec2 hash22(vec2 p, float seed)
{
  float n = sin(dot(p, vec2(41, 289)));
  p = fract(vec2(2097152, 262144) * n);
  return cos(p * 6.283 + seed * 2.);
  return abs(fract(p + seed * .5) - .5) * 4. - 1.;  // Snooker.
  return abs(cos(p * 6.283 + seed * 2.)) * 2. - 1.; // Bounce.
}

float simplesque2D(vec2 p, float seed)
{
  vec2 s = floor(p + (p.x + p.y) * .3660254); // Skew the current point.
  p -= s - (s.x + s.y) * .2113249;            // Vector to unskewed base vertice.

  // Clever way to perform an "if" statement to determine which of two triangles we need.
  float i = p.x < p.y ? 1. : 0.; // Apparently, faster than: step(p.x, p.y);

  vec2 ioffs = vec2(1. - i, i);  // Vertice offset, based on above.

  // Vectors to the other two triangle vertices.
  vec2 p1 = p - ioffs + .2113249, p2 = p - .5773502;

  // Vector to hold the falloff value of the current pixel with respect to each vertice.
  vec3 d = max(.5 - vec3(dot(p, p), dot(p1, p1), dot(p2, p2)), 0.); // Range [0, 0.5]

  d *= d * d * 12.;                                                 //(2*2*2*1.5)
  // d *= d*d*d*36.;

  vec3 w = vec3(dot(hash22(s, seed), p), dot(hash22(s + ioffs, seed), p1), dot(hash22(s + 1., seed), p2));
  return .5 + dot(w, d); // Range [0, 1]... Hopefully. Needs more attention.
}

float func2D(vec2 p, float seed) { return simplesque2D(p * 4., seed) * .66 + simplesque2D(p * 8., seed) * 0.34; }


// src: https://www.shadertoy.com/view/WttXWX

// --- choose one:
// #define hashi(x) lowbias32(x)
// #define hashi(x) triple32(x)

// #define hash(x) (float(hashi(x)) / float(0xffffffffU))


// bias: 0.17353355999581582 ( very probably the best of its kind )
uint lowbias32(uint x)
{
  x ^= x >> 16;
  x *= 0x7feb352dU;
  x ^= x >> 15;
  x *= 0x846ca68bU;
  x ^= x >> 16;
  return x;
}

// bias: 0.020888578919738908 = minimal theoretic limit
uint triple32(uint x)
{
  x ^= x >> 17;
  x *= 0xed5ad4bbU;
  x ^= x >> 11;
  x *= 0xac4c1b51U;
  x ^= x >> 15;
  x *= 0x31848babU;
  x ^= x >> 14;
  return x;
}

float hash2(int x) { return float(triple32(uint(x))) / float(0xffffffffU); }


// float h = hash( V.x + hashi(V.y) ); // clean 2D hash
//  float h = hash( V.x + (V.y<<16) );  // 2D hash (should be ok too )

float rand2(vec2 s)
{
  // return hash( x + hashi(y) ); // clean 2D hash
  return hash2(int(s.x * 379071.) + int(s.y * 756398.) << 16); // 2D hash (should be ok too )
}

// Color Functions

vec3 hsv2rgb(vec3 c)
{
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

vec3 sunColor(float scattering) // 0.0 = white     0.5 = orange     1.0 = red
{
  float val = 1.0 - scattering;
  return hsv2rgb(vec3(0.015 + val * 0.15, min(2.0 - val * 2.0, 1.), 1.));
}