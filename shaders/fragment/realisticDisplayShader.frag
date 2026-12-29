#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 fragCoord;    // pixel
in vec2 texCoord;     // this normalized

in vec2 texCoordXmY0; // left
in vec2 texCoordX0Ym; // down
in vec2 texCoordXpY0; // right
in vec2 texCoordX0Yp; // up

in vec2 onScreenUV;

uniform sampler2D baseTex;
uniform sampler2D waterTex;
uniform isampler2D wallTex;
uniform sampler2D lightTex;
uniform sampler2D noiseTex;
uniform sampler2D surfaceTextureMap;
uniform sampler2D curlTex;
uniform sampler2D lightningTex;
uniform sampler2D lightningDataTex;

uniform sampler2D ambientLightTex;
uniform sampler2D precipPhaseTex;

uniform vec2 aspectRatios; // [0] Sim       [1] canvas

#define URBAN 0
#define FIRE_FOREST 1
#define SNOW_FOREST 2
#define FOREST 3
#define INDUS 4


uniform vec2 resolution; // sim resolution
uniform vec2 texelSize;

uniform float cellHeight; // in meters

uniform float dryLapse;
uniform float sunAngle;

uniform float minShadowLight;

uniform vec3 view;   // Xpos  Ypos    Zoom
uniform vec4 cursor; // Xpos   Ypos  Size   type

uniform float displayVectorField;

uniform float iterNum;

out vec4 fragmentColor;

#include "common.glsl"

#include "commonDisplay.glsl"

vec4 base, water, precipPhase;
ivec4 wall;
float lightIntensity;
float cellPx = 0.05;

vec3 color;
float opacity = 1.0;

vec3 emittedLight = vec3(0.); // pure light, like lightning

float shadowLight;

vec3 onLight; // extra light that lights up objects, just like sunlight and shadowlight


const vec3 bareDrySoilCol = pow(vec3(0.85, 0.60, 0.40), vec3(GAMMA));
const vec3 bareWetSoilCol = pow(vec3(0.5, 0.2, 0.1), vec3(GAMMA));
const vec3 greenGrassCol = pow(vec3(0.0, 0.7, 0.2), vec3(GAMMA));
const vec3 dryGrassCol = pow(vec3(0.843, 0.588, 0.294), vec3(GAMMA));


vec4 surfaceTexture(int index, vec2 pos)
{
#define numTextures 5.;             // number of textures in the map
  const float texRelHeight = 1. / numTextures;
  pos.y = clamp(pos.y, 0.01, 0.99); // make sure position is within the subtexture
  pos /= numTextures;
  pos.y += float(index) * texRelHeight;
  return texture(surfaceTextureMap, pos);
}


vec3 getWallColorEx(float depth, float surfDepth, float slopeSteep, float slopeDir, float airRainAbove, vec4 surfState, float wallVeg, float surfSnowVal)
{
  vec3 vegetationCol = mix(greenGrassCol, dryGrassCol, max(1.0 - water[SOIL_MOISTURE] * (1. / fullGreenSoilMoisture), 0.)); // green to brown

  vec3 bareSoilCol = mix(bareDrySoilCol, bareWetSoilCol, map_rangeC(water[SOIL_MOISTURE], 0.0, 20.0, 0.0, 1.0));

  vec3 surfCol = mix(bareSoilCol, vegetationCol, min(wallVeg / 50., 1.));

  const vec3 rockCol = vec3(0.70);                                 // gray rock

  vec3 col = mix(surfCol, rockCol, clamp(depth * 0.35, 0., 1.));   // * 0.15

  vec3 noiseSample = texture(noiseTex, vec2(texCoord.x * resolution.x, texCoord.y * resolution.y) * 0.2).rgb;
  col *= noiseSample;                                              // add noise texture

  float surfGlaze = clamp(surfState[SURF_GLAZE], 0.0, 10.0);
  float surfSlush = clamp(surfState[SURF_SLUSH], 0.0, 1.0);
  float surfHail = clamp(surfState[SURF_HAIL], 0.0, 20.0);
  float surfRunoff = clamp(surfState[SURF_RUNOFF], 0.0, 1.0);

  // Soft terrain-hugging snow cover that blends organically into underlying soil/grass (no crisp white ribbon / dark outline)
  float snowNorm = clamp(surfSnowVal / fullWhiteSnowHeight, 0.0, 1.5);
  float snowMask = 0.0;
  if (snowNorm > 0.004 && surfDepth < 0.95) {
    float driftNoise = mix(0.82, 1.20, texture(noiseTex, vec2(fragCoord.x * 0.08, 0.37)).r);
    float maxSkin = mix(0.24, 0.68, clamp(pow(snowNorm, 0.65), 0.0, 1.0)) * mix(1.0, 0.80, clamp(slopeSteep, 0.0, 1.0)) * driftNoise;
    float skinMask = 1.0 - smoothstep(maxSkin * 0.12, maxSkin + max(cellPx * 1.1, 0.12), surfDepth);
    float coverStrength = smoothstep(0.025, 0.34, pow(snowNorm, 0.65) * driftNoise);
    snowMask = clamp(coverStrength * skinMask, 0.0, 1.0);
    // Subtle individual settled snow-grain texture so snow cover reads as accumulated flakes, not a flat stripe
    float sgScale = (cellPx > 0.70) ? 2.6 : 5.2;
    vec2 sg = fragCoord * sgScale;
    vec2 sgId = floor(sg);
    vec2 sgF = fract(sg) - 0.5;
    float sh1 = random2d(sgId + vec2(9.1, 4.3));
    float sh2 = random2d(sgId * 1.47 + vec2(2.7, 13.5));
    float sgR = mix(0.14, 0.30, sh2);
    float sgGrain = (1.0 - smoothstep(sgR * 0.3, sgR + 0.16, length(sgF))) * mix(0.45, 1.0, sh1);
    vec3 drySnowCol = mix(vec3(0.48, 0.53, 0.60), vec3(0.84, 0.88, 0.94), clamp(1.0 - surfDepth * 1.25 + noiseSample.r * 0.10 + sgGrain * 0.18, 0.0, 1.0));
    vec3 slushSnowCol = mix(vec3(0.32, 0.37, 0.44), vec3(0.62, 0.68, 0.76), clamp(1.0 - surfDepth * 1.25 + noiseSample.r * 0.08 + sgGrain * 0.12, 0.0, 1.0));
    vec3 snowCol = mix(drySnowCol, slushSnowCol, surfSlush * 0.75);
    col = mix(col, snowCol, snowMask);
    // Subtle wet specular sheen on partially melted slushy snow
    if (surfSlush > 0.15 && surfDepth < 0.35) {
      onLight += vec3(0.78, 0.86, 0.96) * snowMask * surfSlush * (1.0 - smoothstep(0.0, 0.32, surfDepth)) * (0.03 + 0.09 * lightIntensity);
    }
  }

  // Distinct individual resting hailstones sitting cleanly along the terrain surface (visible stone-by-stone at all zooms)
  if (surfHail > 0.05 && surfDepth < 0.46) {
    float hailCover = smoothstep(0.05, 1.4, surfHail) * (1.0 - smoothstep(0.0, 0.40, surfDepth));
    float hScale = mix(3.4, 1.65, smoothstep(0.45, 1.45, cellPx));
    vec2 hg = fragCoord * hScale;
    vec2 hcid = floor(hg);
    vec2 hf = fract(hg) - 0.5;
    float hh1 = random2d(hcid + vec2(3.7, 8.9));
    float hh2 = random2d(hcid * 1.7 + vec2(11.3, 2.1));
    if (hh1 < mix(0.28, 0.92, hailCover)) {
      vec2 stoneOff = vec2(hh2 - 0.5, hh1 - 0.5) * 0.16;
      vec2 sRel = hf - stoneOff;
      float sR = length(sRel);
      float stoneR = mix(0.16, 0.28, hh2);
      float ang = atan(sRel.y, sRel.x) + hh1 * 6.28318;
      float lump = 1.0 + 0.12 * cos(3.0 * ang + hh2 * 6.28) + 0.07 * cos(5.0 * ang + hh1 * 6.28);
      float effR = sR / lump;
      float aa = clamp(cellPx * 0.18, 0.05, 0.14);
      // Tiny contact shadow directly beneath each hailstone
      float shadowMask = (1.0 - smoothstep(stoneR * 0.5, stoneR + aa * 1.3, length(sRel + vec2(0.0, stoneR * 0.42)))) * hailCover;
      col *= mix(1.0, 0.72, shadowMask * 0.55);
      // Crisp bright faceted hailstone
      float stoneMask = (1.0 - smoothstep(stoneR * 0.45, stoneR + aa, effR)) * hailCover;
      vec3 stoneCol = mix(vec3(0.84, 0.90, 0.97), vec3(0.98, 0.995, 1.0), clamp(0.55 + sRel.y * 2.4, 0.0, 1.0));
      col = mix(col, stoneCol, stoneMask * 0.96);
      onLight += vec3(0.92, 0.97, 1.0) * stoneMask * (0.12 + 0.18 * lightIntensity);
    }
  }

  // Clear glassy freezing-rain glaze ice sheen (distinct from opaque white snow!)
  if (surfGlaze > 0.05 && surfDepth < 0.38 && snowMask < 0.85) {
    float glazeAmt = smoothstep(0.05, 1.4, surfGlaze) * (1.0 - smoothstep(0.0, 0.34, surfDepth)) * (1.0 - snowMask * 0.65);
    col = mix(col, col * 0.80 + vec3(0.18, 0.28, 0.38), glazeAmt * 0.48);
    float glazeGlint = pow(max(cos(sunAngle), 0.22), 1.15) * lightIntensity;
    onLight += vec3(0.82, 0.93, 1.0) * glazeAmt * (0.12 + 0.32 * glazeGlint);
  }

  // Wet-surface darkening, reflective standing puddles with rain ripples, and downhill water runoff on rain-exposed terrain
  if (surfDepth < 0.88 && snowMask < 0.85) {
    float wetness = clamp(smoothstep(18.0, 48.0, water[SOIL_MOISTURE]) * 0.58 + smoothstep(0.004, 0.10, airRainAbove) * 0.78 + surfRunoff * 0.92, 0.0, 1.0);
    wetness *= (1.0 - snowMask);
    if (wetness > 0.01) {
      float surfaceSkin = 1.0 - smoothstep(0.0, 0.78, surfDepth);
      col *= mix(1.0, 0.58, wetness * surfaceSkin);

      float topSheen = 1.0 - smoothstep(0.0, 0.38, surfDepth);
      float bareFactor = mix(1.25, 0.74, min(wallVeg / 60.0, 1.0));
      float sunGlint = pow(max(cos(sunAngle), 0.20), 1.25) * lightIntensity;
      float wetReflect = wetness * topSheen * bareFactor * (0.07 + 0.20 * sunGlint);
      onLight += vec3(0.72, 0.85, 1.0) * wetReflect;

      // Reflective standing puddles in flat / gentle terrain basins during and after rain
      float flatFactor = 1.0 - smoothstep(0.18, 0.56, slopeSteep);
      float puddleSupply = smoothstep(0.08, 0.48, surfRunoff) * 0.88 + smoothstep(24.0, 56.0, water[SOIL_MOISTURE]) * 0.50;
      float puddleMaskRaw = clamp(puddleSupply, 0.0, 1.0) * flatFactor * (1.0 - smoothstep(0.0, 0.42, surfDepth));
      if (puddleMaskRaw > 0.03) {
        float basinNoise = texture(noiseTex, vec2(fragCoord.x * 0.045, 0.19)).r;
        float puddleMask = smoothstep(0.24, 0.58, basinNoise + puddleMaskRaw * 0.55) * puddleMaskRaw;
        if (puddleMask > 0.01) {
          vec3 puddleSky = mix(vec3(0.16, 0.32, 0.52), vec3(0.42, 0.64, 0.86), clamp(lightIntensity, 0.0, 1.0));
          // Animated raindrop ripple rings on puddle surface during active rainfall
          float ripple = 0.0;
          if (airRainAbove > 0.004) {
            float rt = mod(iterNum, 4096.0) * 0.14;
            float r1 = sin(fragCoord.x * 9.0 - rt + basinNoise * 12.0) * sin(fragCoord.x * 5.3 + rt * 0.8);
            ripple = smoothstep(0.42, 0.94, r1) * smoothstep(0.004, 0.09, airRainAbove);
          }
          col = mix(col, puddleSky, puddleMask * 0.74);
          onLight += vec3(0.74, 0.88, 1.0) * puddleMask * (0.10 + 0.22 * lightIntensity + ripple * 0.26);
        }
      }

      float slopeAbs = abs(slopeDir);
      if (slopeAbs > 0.12 && surfDepth < 0.38) {
        float tFlow = mod(iterNum, 4096.0);
        float downhill = fragCoord.x * sign(slopeDir);
        float flowNoise = texture(noiseTex, vec2(fragCoord.x * 0.09, 0.61)).r;
        float w1 = sin(downhill * 10.5 - tFlow * 0.17 + flowNoise * 6.28318);
        float w2 = sin(downhill * 21.0 - tFlow * 0.28 + 1.9);
        float rivulet = smoothstep(0.36, 0.92, w1 * 0.62 + w2 * 0.38);
        float skinBand = 1.0 - smoothstep(0.0, 0.36, surfDepth);
        float runoff = rivulet * skinBand * wetness * smoothstep(0.12, 0.68, slopeAbs);
        col = mix(col, vec3(0.34, 0.50, 0.68), runoff * 0.40);
        onLight += vec3(0.74, 0.87, 1.0) * runoff * (0.09 + 0.22 * lightIntensity);
      }
    }
  }

  return col;
}

vec3 getWallColor(float depth)
{
  return getWallColorEx(depth, max(1.0 + depth, 0.0), 0.0, 0.0, 0.0, vec4(0.0), float(wall[VEGETATION]), water[SNOW]);
}

// Single parallax layer of wind-responsive, non-flickering tapered raindrops (padded inside cell to prevent edge slicing)
float evalRainLayer(vec2 pos, vec2 fallDir, vec2 acrossDir, float cellSize, float baseRate, float density, float modHeavy, float seed)
{
  vec2 g = pos / cellSize;
  vec2 cid = floor(g);
  vec2 f = fract(g);

  float h1 = random2d(cid + vec2(seed * 13.7, seed * 7.3));
  if (h1 > density)
    return 0.0;

  float h2 = random2d(cid * 1.37 + vec2(seed * 3.1, 19.7));
  float h3 = random2d(cid * 2.13 + vec2(11.3, seed * 5.9));

  float speedVar = mix(0.82, 1.22, h2);
  float age = fract(mod(iterNum, 16384.0) * baseRate * speedVar + h3);
  float env = smoothstep(0.0, 0.18, age) * smoothstep(1.0, 0.80, age);
  if (env <= 0.001)
    return 0.0;

  // Keep streak head + tail + travel cleanly inside [0, cellSize] so drops never clip at cell borders
  float streakLen = cellSize * mix(0.14, 0.24, h3) * mix(0.84, 1.18, modHeavy);
  float travel = cellSize * 0.42;
  vec2 anchor = vec2(mix(0.36, 0.64, h2), mix(0.38, 0.62, fract(h1 * 9.73 + h3)));
  vec2 dropPos = anchor * cellSize + fallDir * ((age - 0.5) * travel);
  vec2 rel = f * cellSize - dropPos;

  float along = dot(rel, fallDir);
  float across = abs(dot(rel, acrossDir));

  float tailT = clamp(-along / max(streakLen, 0.01), 0.0, 1.0);
  if (along > streakLen * 0.14 || along < -streakLen)
    return 0.0;

  float baseHalfW = cellSize * mix(0.015, 0.025, h2) * mix(1.0, 0.40, tailT);
  float aaHalfW = clamp(max(baseHalfW, cellPx * 0.65), baseHalfW, cellSize * 0.12);
  float latMask = 1.0 - smoothstep(aaHalfW * 0.30, aaHalfW * 1.45, across);
  float headMask = 1.0 - smoothstep(0.0, max(streakLen * 0.14, min(cellPx * 0.70, streakLen * 0.25)), along);
  float tailMask = pow(1.0 - tailT, 1.25);
  float edgeMargin = smoothstep(0.0, 0.06, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
  float energyComp = clamp(baseHalfW / max(aaHalfW, 1e-4), 0.58, 1.0);

  return latMask * headMask * tailMask * env * edgeMargin * energyComp * mix(0.72, 1.0, h1 / max(density, 0.01));
}

// Single parallax layer of gently fluttering, wind-drifting varied dry/wet snowflakes (zero cell-edge clipping)
float evalSnowLayer(vec2 pos, float windX, float cellSize, float baseRate, float density, float baseRad, float seed, float groundCalm, float flutterScale)
{
  vec2 g = pos / cellSize;
  vec2 cid = floor(g);
  vec2 f = fract(g);

  float h1 = random2d(cid + vec2(seed * 17.1, seed * 5.3));
  if (h1 > density)
    return 0.0;

  float h2 = random2d(cid * 1.91 + vec2(7.7, seed * 4.3));
  float h3 = random2d(cid * 2.71 + vec2(seed * 8.9, 13.1));
  float h4 = random2d(cid * 3.17 + vec2(4.1, seed * 11.7));

  // speedVar depends ONLY on per-cell hash h2 so age never scrambles near the ground
  float speedVar = mix(0.78, 1.22, h2);
  float age = fract(mod(iterNum, 16384.0) * baseRate * speedVar + h3);
  float env = smoothstep(0.0, 0.22, age) * smoothstep(1.0, 0.76, age);
  if (env <= 0.001)
    return 0.0;

  float driftX = clamp(windX * 4.2, -0.45, 0.45);
  float flutterFreq = mix(0.85, 1.55, h4);
  float flutter = sin(age * 6.28318 * flutterFreq + h2 * 6.28318) * 0.09 * cellSize * flutterScale * (1.0 - groundCalm * 0.45);

  vec2 anchor = vec2(mix(0.32, 0.68, h2), mix(0.34, 0.66, h4));
  vec2 travelVec = vec2(driftX, -1.0) * (cellSize * 0.36 * (age - 0.5));
  vec2 flakePos = anchor * cellSize + travelVec + vec2(flutter, 0.0);
  vec2 rel = f * cellSize - flakePos;

  float r = length(rel);
  float rad = min(baseRad * mix(0.70, 1.32, h3), cellSize * 0.13);
  float aaRad = clamp(max(rad, cellPx * 0.85), rad, cellSize * 0.18);
  float maxR = aaRad * 1.55;
  if (r > maxR)
    return 0.0;

  float effR = r;
  if (rad > cellPx * 1.35) {
    float ang = atan(rel.y, rel.x) + h4 * 6.28318 + age * mix(-1.2, 1.2, h2);
    float shapeVar = mix(0.18, 0.78, h4);
    float petal = 1.0 + shapeVar * (0.16 * cos(6.0 * ang) + 0.04 * cos(3.0 * ang + h2 * 6.28318));
    effR = r / petal;
  }

  float softDisc = 1.0 - smoothstep(aaRad * 0.12, maxR, effR);
  softDisc = pow(clamp(softDisc, 0.0, 1.0), 1.30);
  float coreGlow = 0.24 * (1.0 - smoothstep(0.0, aaRad * 0.65, r));
  float edgeMargin = smoothstep(0.0, 0.08, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
  float energyComp = clamp(rad / max(aaRad, 1e-4), 0.45, 1.0);

  return clamp(softDisc + coreGlow, 0.0, 1.0) * env * edgeMargin * energyComp * mix(0.66, 1.0, h2);
}

// Single parallax layer of Graupel (opaque soft pellets) or Sleet (fast crisp translucent ice pellets)
float evalPelletLayer(vec2 pos, vec2 fallDir, vec2 acrossDir, float cellSize, float baseRate, float density, bool isSleet, float seed)
{
  vec2 g = pos / cellSize;
  vec2 cid = floor(g);
  vec2 f = fract(g);

  float h1 = random2d(cid + vec2(seed * 11.3, seed * 9.7));
  if (h1 > density)
    return 0.0;

  float h2 = random2d(cid * 1.73 + vec2(5.1, seed * 6.7));
  float h3 = random2d(cid * 2.41 + vec2(seed * 4.3, 17.9));

  float age = fract(mod(iterNum, 16384.0) * baseRate * mix(0.82, 1.20, h2) + h3);
  float env = smoothstep(0.0, 0.16, age) * smoothstep(1.0, 0.82, age);
  if (env <= 0.001)
    return 0.0;

  vec2 anchor = vec2(mix(0.34, 0.66, h2), mix(0.34, 0.66, h3));
  vec2 pPos = anchor * cellSize + fallDir * ((age - 0.5) * cellSize * 0.40);
  vec2 rel = f * cellSize - pPos;

  float along = dot(rel, fallDir);
  float across = abs(dot(rel, acrossDir));

  float rad = cellSize * (isSleet ? mix(0.024, 0.040, h3) : mix(0.036, 0.060, h3));
  float aaRad = clamp(max(rad, cellPx * 0.72), rad, cellSize * 0.14);
  vec2 scaled = isSleet ? vec2(across, along * 0.56) : vec2(across, along * 0.90);
  float d = length(scaled);
  float maxD = aaRad * 1.5;
  if (d > maxD)
    return 0.0;

  float mask = 1.0 - smoothstep(aaRad * (isSleet ? 0.35 : 0.25), maxD, d);
  float edgeMargin = smoothstep(0.0, 0.07, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
  float energyComp = clamp(rad / max(aaRad, 1e-4), 0.55, 1.0);
  return mask * env * edgeMargin * energyComp * mix(0.72, 1.0, h2);
}

// Single parallax layer of true convective Hailstones (varied irregular faceted sizes + faint fast trail, zero edge clipping)
float evalHailLayer(vec2 pos, vec2 fallDir, vec2 acrossDir, float cellSize, float baseRate, float density, float heavyInt, float seed)
{
  vec2 g = pos / cellSize;
  vec2 cid = floor(g);
  vec2 f = fract(g);

  float h1 = random2d(cid + vec2(seed * 15.1, seed * 8.3));
  if (h1 > density)
    return 0.0;

  float h2 = random2d(cid * 1.63 + vec2(9.1, seed * 5.7));
  float h3 = random2d(cid * 2.29 + vec2(seed * 7.3, 14.9));
  float h4 = random2d(cid * 3.47 + vec2(3.7, seed * 12.1));

  // Larger hailstones fall faster (physically size-dependent fall speed!)
  float sizeClass = mix(0.58, 1.35, h3 * h3) * mix(0.86, 1.20, heavyInt);
  float age = fract(mod(iterNum, 16384.0) * baseRate * mix(0.84, 1.28, clamp(sizeClass * 0.7, 0.0, 1.0)) + h4);
  float env = smoothstep(0.0, 0.16, age) * smoothstep(1.0, 0.82, age);
  if (env <= 0.001)
    return 0.0;

  vec2 anchor = vec2(mix(0.32, 0.68, h2), mix(0.34, 0.66, h4));
  vec2 hPos = anchor * cellSize + fallDir * ((age - 0.5) * cellSize * 0.42);
  vec2 rel = f * cellSize - hPos;

  float along = dot(rel, fallDir);
  float across = abs(dot(rel, acrossDir));
  float r = length(rel);

  float rad = min(cellSize * 0.044 * sizeClass, cellSize * 0.11);
  float aaRad = clamp(max(rad, cellPx * 0.78), rad, cellSize * 0.15);
  float hailMask = 0.0;

  if (r < aaRad * 1.55) {
    float ang = atan(rel.y, rel.x) + h4 * 6.28318 + age * mix(-2.0, 2.0, h2);
    float lump = 1.0 + 0.13 * cos(3.0 * ang + h2 * 6.28) + 0.08 * cos(5.0 * ang + h3 * 6.28);
    float effR = r / lump;
    hailMask = 1.0 - smoothstep(aaRad * 0.52, aaRad * 1.42, effR);
  }

  // Subtle translucent fast motion streak trailing behind the stone
  float trailLen = min(cellSize * 0.18 * sizeClass, cellSize * 0.24);
  if (along < 0.0 && along > -trailLen && across < aaRad * 0.85) {
    float tT = clamp(-along / max(trailLen, 0.01), 0.0, 1.0);
    float trail = (1.0 - smoothstep(0.0, aaRad * 0.75, across)) * pow(1.0 - tT, 1.8) * 0.24;
    hailMask = max(hailMask, trail);
  }

  float edgeMargin = smoothstep(0.0, 0.08, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
  float energyComp = clamp(rad / max(aaRad, 1e-4), 0.62, 1.0);
  return hailMask * env * edgeMargin * energyComp * mix(0.78, 1.0, h2);
}

float evalSlopeSurfY(float x, bool leftSlope, bool rightSlope)
{
  if (leftSlope && !rightSlope)
    return 1.0 - x;
  if (rightSlope && !leftSlope)
    return x;
  if (leftSlope && rightSlope)
    return max(1.0 - x, x);
  return 0.0;
}

// Subtle slope-responsive raindrop splashes & tiny rebound droplets strictly above ground surface
float evalGroundRainSplash(float localX, float localY, float surfY, vec2 surfN, bool leftSlope, bool rightSlope, float precip, float rainPhase)
{
  float hAbove = localY - surfY;
  float zoomScale = clamp(max(1.0, cellPx * 1.45), 1.0, 1.9);
  if (hAbove <= 0.0 || hAbove > 0.58 * zoomScale)
    return 0.0;

  float intensity = smoothstep(0.006, 0.18, precip) * rainPhase;
  if (intensity <= 0.01)
    return 0.0;

  float splashScale = 1.65;
  float gx = fragCoord.x * splashScale;
  float cid = floor(gx);
  float fx = fract(gx);

  float h1 = random2d(vec2(cid * 1.31, 4.71));
  float h2 = random2d(vec2(cid * 2.77, 9.13));
  float h3 = random2d(vec2(cid * 3.89, 1.97));
  if (h1 > mix(0.30, 0.90, intensity))
    return 0.0;

  float t = fract(mod(iterNum, 4096.0) * mix(0.048, 0.088, h2) + h3);
  if (t > 0.72)
    return 0.0;
  float tn = t / 0.72;

  float originX = mix(0.38, 0.62, h2);
  float xOff = (fx - originX) / splashScale;
  float hitSurfY = evalSlopeSurfY(localX - xOff, leftSlope, rightSlope);
  vec2 pLocal = vec2(xOff, localY - hitSurfY);
  vec2 surfT = vec2(surfN.y, -surfN.x);

  float maxHalfX = (min(originX, 1.0 - originX) - 0.09) / splashScale;
  float splash = 0.0;

  if (tn < 0.50) {
    float ct = tn / 0.50;
    float crownR = min(mix(0.020, 0.105 * zoomScale, ct), max(maxHalfX * 0.85, 0.03));
    float ringDist = abs(abs(dot(pLocal, surfT)) - crownR) + abs(dot(pLocal, surfN) - 0.034 * zoomScale * sin(ct * PI)) * 1.5;
    float ringW = clamp(max(0.022, cellPx * 0.95), 0.022, maxHalfX * 0.35);
    splash += (1.0 - smoothstep(ringW * 0.25, ringW * 1.45, ringDist)) * (1.0 - ct) * 0.76;
  }

  float dropR = clamp(max(0.024, cellPx * 0.95), 0.024, maxHalfX * 0.28);
  float arcFade = smoothstep(0.0, 0.14, tn) * (1.0 - smoothstep(0.55, 1.0, tn));
  for (int k = 0; k < 2; k++) {
    float sgn = (k == 0) ? -1.0 : 1.0;
    float spread = min(mix(0.065, 0.135, (k == 0) ? h2 : h3) * zoomScale, max(maxHalfX * 0.82, 0.03));
    float launch = min(mix(0.26, 0.44, (k == 0) ? h3 : h1) * zoomScale, 0.52 * zoomScale);
    vec2 dropOff = (surfN * launch + surfT * sgn * spread) * tn - vec2(0.0, 0.46 * zoomScale * tn * tn);
    if (dot(dropOff, surfN) > 0.0) {
      float d = length(pLocal - dropOff);
      splash += (1.0 - smoothstep(dropR * 0.3, dropR * 1.45, d)) * arcFade * 0.82;
    }
  }

  float fxEdge = smoothstep(0.0, 0.10, min(fx, 1.0 - fx));
  float topFade = 1.0 - smoothstep(0.42 * zoomScale, 0.58 * zoomScale, hAbove);
  return clamp(splash, 0.0, 1.0) * intensity * fxEdge * topFade;
}

// Distinct crisp bouncing hailstones & tiny ice fragments strictly above terrain surface
float evalGroundHailBounce(float localX, float localY, float surfY, vec2 surfN, bool leftSlope, bool rightSlope, float hailActivity, float hailShare)
{
  float hAbove = localY - surfY;
  float zoomScale = clamp(max(1.0, cellPx * 1.40), 1.0, 1.9);
  if (hAbove <= 0.0 || hAbove > 0.92 * zoomScale)
    return 0.0;

  float intensity = smoothstep(0.004, 0.18, hailActivity);
  if (intensity <= 0.01)
    return 0.0;

  float scale = 1.45;
  float gx = fragCoord.x * scale;
  float cid = floor(gx);
  float fx = fract(gx);

  float h1 = random2d(vec2(cid * 1.73, 6.41));
  float h2 = random2d(vec2(cid * 3.11, 2.83));
  float h3 = random2d(vec2(cid * 4.57, 8.29));
  if (h1 > mix(0.26, 0.88, intensity))
    return 0.0;

  float t = fract(mod(iterNum, 4096.0) * mix(0.055, 0.095, h2) + h3);
  if (t > 0.84)
    return 0.0;
  float tn = t / 0.84;

  float originX = mix(0.38, 0.62, h2);
  float xOff = (fx - originX) / scale;
  float hitSurfY = evalSlopeSurfY(localX - xOff, leftSlope, rightSlope);
  vec2 pLocal = vec2(xOff, localY - hitSurfY);
  vec2 surfT = vec2(surfN.y, -surfN.x);

  float maxHalfX = (min(originX, 1.0 - originX) - 0.10) / scale;
  float bounceVal = 0.0;
  float sizeScale = mix(0.75, 1.25, hailShare) * zoomScale;

  // Main rebounding hailstone along terrain normal + downhill bias
  float dirBias = (abs(surfN.x) > 0.1) ? sign(surfN.x) : ((h2 > 0.5) ? 1.0 : -1.0);
  float hopH = min(mix(0.40, 0.74, h3) * sizeScale, 0.84 * zoomScale);
  float hopS = min(mix(0.08, 0.18, h1) * zoomScale, max(maxHalfX * 0.72, 0.04)) * dirBias;
  vec2 stoneOff = (surfN * hopH + surfT * hopS) * tn - vec2(0.0, 0.84 * sizeScale * tn * tn);
  if (dot(stoneOff, surfN) > 0.0) {
    float sr = clamp(max(0.036 * sizeScale, cellPx * 1.05), 0.032, maxHalfX * 0.34);
    float d = length(pLocal - stoneOff);
    float fade = smoothstep(0.0, 0.08, tn) * (1.0 - smoothstep(0.78, 1.0, tn));
    bounceVal += (1.0 - smoothstep(sr * 0.45, sr * 1.38, d)) * fade * 0.98;
  }

  // Two tiny shattering ice chips on initial impact (only for larger hail)
  if (hailShare > 0.22 && tn < 0.58) {
    float ct = tn / 0.58;
    float chipR = clamp(max(0.022 * zoomScale, cellPx * 0.82), 0.020, maxHalfX * 0.24);
    float chipFade = (1.0 - ct) * 0.80;
    for (int k = 0; k < 2; k++) {
      float sgn = (k == 0) ? -1.0 : 1.0;
      float chipSpread = min(mix(0.10, 0.20, (k == 0) ? h3 : h2) * zoomScale, max(maxHalfX * 0.78, 0.03));
      vec2 chipOff = (surfN * mix(0.24, 0.44, (k == 0) ? h1 : h3) * zoomScale + surfT * sgn * chipSpread) * ct - vec2(0.0, 0.46 * zoomScale * ct * ct);
      if (dot(chipOff, surfN) > 0.0) {
        bounceVal += (1.0 - smoothstep(chipR * 0.3, chipR * 1.40, length(pLocal - chipOff))) * chipFade;
      }
    }
  }

  float fxEdge = smoothstep(0.0, 0.10, min(fx, 1.0 - fx));
  float topFade = 1.0 - smoothstep(0.72 * zoomScale, 0.92 * zoomScale, hAbove);
  return clamp(bounceVal, 0.0, 1.0) * intensity * fxEdge * topFade;
}

const vec2 lightningTexRes = vec2(2500, 5000);
const float lightningTexAspect = lightningTexRes.x / lightningTexRes.y;

float calcLightningTime(float startIterNum)
{
  float lightningTime = iterNum - startIterNum;
  return lightningTime / 5.0; // 30.0    0. to 1. leader stage, 1. + Flash stage
}

float lightningIntensityOverTime(float Tin, vec2 lightningPos, float intensity)
{
  float T0 = Tin - 1.;

  float repeatPeriod = map_range(random2d(lightningPos), 0., 1., 1.5, 3.0);                                            // 2.5
  float numFlashes = floor(map_range(random2d(lightningPos * 2.737250), 0., 1., 1.0, max(intensity - 0.5, 0.) * 2.0)); // 0.4

  float minT = max(T0 - (repeatPeriod * numFlashes), 0.);

  float T = max(mod(T0, repeatPeriod), minT);

  return max((1. / (0.05 + pow(T * 2.0, 3.))) - 0.005, 0.) * pow(intensity, 2.0); // fading out curve
}

vec3 displayLightning(vec2 pos, float lightningTime, float currentLightningIntensity)
{
  vec2 lightningTexCoord = texCoord;

  lightningTexCoord.x -= mod(pos.x, 1.);

  lightningTexCoord.y -= pos.y;

  float scaleMult = 1. / pos.y; // 1.0 means lightning is as tall as the simheight

  lightningTexCoord.x *= scaleMult * aspectRatios[0] / lightningTexAspect;
  lightningTexCoord.y *= -scaleMult;

  lightningTexCoord.x += 0.5;                                                                                               // center lightning bolt

  if (lightningTexCoord.x < 0.01 || lightningTexCoord.x > 1.01 || lightningTexCoord.y < 0.01 || lightningTexCoord.y > 1.01) // prevent edge effect when mipmapping
    return vec3(0);

  float pixVal = texture(lightningTex, lightningTexCoord).r;

  const float branchShowFactor = 2.5;       // 1.5
  const float leaderBrightness = 50000.;    // 200.0
  const float mainBoltBrightness = 100000.; // 100000.

  float brightnessThreshold = 1. - lightningTime * branchShowFactor;
  brightnessThreshold += lightningTexCoord.y * branchShowFactor; // grow from the top to the bottem

  brightnessThreshold = clamp(brightnessThreshold, 0., 1.);

  if (lightningTime > 1.0) { // main bolt
    brightnessThreshold = 0.95;
    currentLightningIntensity *= mainBoltBrightness;
  } else {
    currentLightningIntensity = leaderBrightness;
  }

  pixVal -= brightnessThreshold;

  pixVal = max(pixVal, 0.0);

  pixVal *= currentLightningIntensity;

  const vec3 lightningCol = vec3(0.70, 0.57, 1.0); // 0.584, 0.576, 1.0

  vec3 outputColor = max(pixVal * lightningCol, vec3(0));

  return outputColor;
}


float saturate(float x) { return min(1.0, max(0.0, x)); }
vec3 saturate(vec3 x) { return min(vec3(1., 1., 1.), max(vec3(0., 0., 0.), x)); }


vec3 bump3y(vec3 x, vec3 yoffset)
{
  vec3 y = vec3(1., 1., 1.) - x * x;
  y = saturate(y - yoffset);
  return y;
}
vec3 spectral_zucconi(float w)
{
  // w: [400, 700] wavelenght(nm)
  // x: [0,   1]
  float x = saturate((w - 400.0) / 300.0);
  const vec3 cs = vec3(3.54541723, 2.86670055, 2.29421995);
  const vec3 xs = vec3(0.69548916, 0.49416934, 0.28269708);
  const vec3 ys = vec3(0.02320775, 0.15936245, 0.53520021);
  return bump3y(cs * (x - xs), ys);
}


vec4 computeAirColor()
{
  shadowLight = minShadowLight;

  // fragmentColor = vec4(vec3(light),1); return; // View light texture for debugging

  float cloudwater = max(water[CLOUD], 0.0);
  float precip = max(water[PRECIPITATION], 0.0);

  // Precompute smooth phase weights so cloud/precip shaft tinting and particles share one continuous blend
  float airTempK = potentialToRealT(base[TEMPERATURE]);
  float TwC = KtoC(wetBulbTempK(airTempK, water[TOTAL]));
  float pSum = precipPhase.r + precipPhase.g + precipPhase.b + precipPhase.a;
  float phaseBlend = smoothstep(0.0001, 0.0025, pSum);
  float fbRain = smoothstep(-0.3, 2.0, TwC);
  float fbSnow = 1.0 - fbRain;
  float invP = (pSum > 1e-6) ? (1.0 / pSum) : 0.0;
  float wRain = mix(fbRain, precipPhase[PHASE_RAIN] * invP, phaseBlend);
  float wSnow = mix(fbSnow, precipPhase[PHASE_SNOW] * invP, phaseBlend);
  float wPellet = mix(0.0, precipPhase[PHASE_PELLET] * invP, phaseBlend);
  float wHail = mix(0.0, precipPhase[PHASE_HAIL] * invP, phaseBlend);

  // Volumetric cloud self-shading: fluffy bright wisps/edges, cooler denser depth in thick storm cores
  float cloudShade = 1.0 / (cloudwater * 0.14 + 1.0);
  vec3 cloudCol = mix(vec3(0.46, 0.50, 0.57), vec3(0.97, 0.98, 1.0), cloudShade);

  float cloudDensity = cloudwater * 11.5;
  // Subtle translucent precipitation curtain (cool slate-blue for rain/hail, pale silver for snow; never stark white cone)
  float precipDensity = precip * 0.42;
  float totalDensity = cloudDensity + precipDensity;

  vec3 precipShaftCol = mix(vec3(0.54, 0.63, 0.74), vec3(0.76, 0.81, 0.88), clamp(wSnow, 0.0, 1.0));
  float precipWeight = totalDensity > 1e-5 ? (precipDensity / totalDensity) : 0.0;
  vec3 baseAirCol = mix(cloudCol, precipShaftCol, precipWeight);

  float cloudOpacity = clamp(1.0 - (1.0 / (1.0 + totalDensity)), 0.0, 1.0);

  float opacity;
  vec3 color;

  if (water[SMOKE] > 0.0) {
    const vec3 smokeThinCol = vec3(0.8, 0.51, 0.26);
    const vec3 smokeThickCol = vec3(0., 0., 0.);

    float smokeOpacity = clamp(1. - (1. / (water[SMOKE] + 1.)), 0.0, 1.0);
    float fireIntensity = clamp((smokeOpacity - 0.8) * 25., 0.0, 1.0);

    vec3 fireCol = fireIntensity > 0.0 ? (hsv2rgb(vec3(fireIntensity * 0.008, 0.98, 5.0)) * 1.0) : vec3(0.0); // 1.0, 0.7, 0.0

    vec3 smokeOrFireCol = mix(mix(smokeThinCol, smokeThickCol, smokeOpacity), fireCol, fireIntensity);

    shadowLight += fireIntensity * 2.5;                                                                             // 1.5

    opacity = 1. - (1. - smokeOpacity) * (1. - cloudOpacity);                                                       // alpha blending
    color = opacity > 0.0 ? ((smokeOrFireCol * smokeOpacity / opacity) + (baseAirCol * cloudOpacity * (1. - smokeOpacity) / opacity)) : vec3(0.0); // color blending
  } else {
    opacity = cloudOpacity;
    color = cloudOpacity > 0.0 ? baseAirCol : vec3(0.0);
  }

  // Physically driven multi-phase precipitation visuals (Rain, Freezing Rain, Dry/Wet Snow, Mix, Graupel, Sleet, Hail)
  if (precip > 0.008) {
    float lightMod = smoothstep(0.010, 0.080, precip);
    float modHeavy = smoothstep(0.055, 0.32, precip);
    float heavyInt = smoothstep(0.20, 0.95, precip);

    // Smooth edge fade prevents any hard boundary seam and suppresses residual clear-sky noise speckles
    // inCloudVeil blends dense merged cloud interiors seamlessly while precipitation emerges cleanly below
    float precipEdgeFade = smoothstep(0.008, 0.055, precip);
    float inCloudVeil = 1.0 - smoothstep(0.18, 0.90, cloudwater) * 0.78;
    float particleVis = precipEdgeFade * inCloudVeil;

    // Normalized wide-view LOD blend: closeW reaches 0 at full zoom-out (no sub-pixel dust), closeW + wideBlend == 1.0
    float wideBlend = smoothstep(0.55, 1.65, cellPx);
    float closeW = 1.0 - wideBlend;
    float fineW = 1.0 - smoothstep(0.30, 0.78, wideBlend);

    // 1. Rain & Supercooled Freezing Rain (also renders liquid component of Rain-Snow Mix simultaneously!)
    if (wRain > 0.04) {
      float rainEff = precip * wRain;
      float rModHeavy = smoothstep(0.035, 0.28, rainEff);
      float rHeavy = smoothstep(0.18, 0.85, rainEff);
      float windTilt = clamp(base[VX] * 13.0, -1.45, 1.45);
      vec2 fallDir = normalize(vec2(windTilt, -1.0));
      vec2 acrossDir = vec2(-fallDir.y, fallDir.x);

      float rClose = 0.0;
      if (closeW > 0.01) {
        float r0 = evalRainLayer(fragCoord, fallDir, acrossDir, 2.85, 0.095, mix(0.28, 0.84, rModHeavy), rModHeavy, 1.1);
        float r1 = evalRainLayer(fragCoord + vec2(17.3, 9.1), fallDir, acrossDir, 1.82, 0.125, mix(0.18, 0.80, rModHeavy), rModHeavy, 2.7);
        float r2 = (fineW > 0.01) ? evalRainLayer(fragCoord + vec2(31.7, 23.4), fallDir, acrossDir, 1.16, 0.160, mix(0.06, 0.78, rHeavy), rModHeavy, 4.3) * fineW : 0.0;
        rClose = (r0 * 0.50 + r1 * 0.38 + r2 * 0.28) * closeW;
      }
      float rWide = 0.0;
      if (wideBlend > 0.01) {
        float rw0 = evalRainLayer(fragCoord + vec2(5.1, 13.7), fallDir, acrossDir, 8.8, 0.055, mix(0.36, 0.88, rModHeavy), rModHeavy, 1.9);
        float rw1 = evalRainLayer(fragCoord + vec2(23.9, 41.3), fallDir, acrossDir, 5.4, 0.072, mix(0.24, 0.84, rModHeavy), rModHeavy, 3.5);
        rWide = (rw0 * 0.56 + rw1 * 0.44) * wideBlend;
      }

      float rainAmt = clamp((rClose + rWide) * (0.62 + 0.52 * lightMod + 0.34 * rHeavy) * smoothstep(0.04, 0.30, wRain) * particleVis, 0.0, 0.80);
      if (rainAmt > 0.002) {
        // Supercooled freezing rain (liquid falling in Tw < 0 C) has a subtle crisp icy-silver sheen
        float frzRainTint = smoothstep(0.2, -1.2, TwC) * smoothstep(0.35, 0.75, wRain);
        vec3 rainTint = mix(mix(vec3(0.76, 0.86, 0.98), vec3(0.92, 0.96, 1.0), 0.38 + 0.36 * rHeavy), vec3(0.84, 0.94, 1.0), frzRainTint * 0.55);
        float newOp = 1.0 - (1.0 - opacity) * (1.0 - rainAmt);
        color = (color * opacity * (1.0 - rainAmt) + rainTint * rainAmt) / max(newOp, 1e-4);
        opacity = newOp;
      }
    }

    // 2. Dry Snow & Heavy Clumped Wet Snow (smoothly adapts to wet fraction without abrupt switching)
    if (wSnow > 0.04) {
      float snowEff = precip * wSnow;
      float sModHeavy = smoothstep(0.035, 0.28, snowEff);
      float sHeavy = smoothstep(0.16, 0.85, snowEff);
      float groundCalm = (wall[VERT_DISTANCE] == 1) ? (1.0 - smoothstep(0.0, 0.55, fract(fragCoord.y))) : 0.0;
      // Gently fade falling flakes only as they touch down into the settled surface flakes
      float groundSettle = (wall[VERT_DISTANCE] == 1) ? smoothstep(0.0, 0.12, fract(fragCoord.y)) : 1.0;
      // Wet snow fraction: higher when liquid meltwater coexists with snow or TwC approaches 0..2 C
      float wetFactor = clamp((wRain / max(wRain + wSnow, 1e-4)) * 1.45 + smoothstep(-0.2, 1.6, TwC) * 0.30, 0.0, 1.0);
      float fallMult = mix(1.0, 1.48, wetFactor);
      float radMult = mix(1.0, 1.24, wetFactor);
      float flutterScale = mix(1.0, 0.58, wetFactor);

      float sClose = 0.0;
      if (closeW > 0.01) {
        float s0 = evalSnowLayer(fragCoord, base[VX], 3.35, 0.022 * fallMult, mix(0.24, 0.80, sModHeavy), 0.165 * radMult, 3.1, groundCalm, flutterScale);
        float s1 = evalSnowLayer(fragCoord + vec2(19.7, 11.3), base[VX], 2.08, 0.029 * fallMult, mix(0.16, 0.78, sModHeavy), 0.118 * radMult, 5.7, groundCalm, flutterScale);
        float s2 = (fineW > 0.01) ? evalSnowLayer(fragCoord + vec2(41.2, 27.9), base[VX], 1.32, 0.036 * fallMult, mix(0.08, 0.76, sHeavy), 0.075 * radMult, 8.9, groundCalm, flutterScale) * fineW : 0.0;
        sClose = (s0 * 0.46 + s1 * 0.35 + s2 * 0.24) * closeW;
      }
      float sWide = 0.0;
      if (wideBlend > 0.01) {
        float sw0 = evalSnowLayer(fragCoord + vec2(9.3, 17.1), base[VX], 9.2, 0.015 * fallMult, mix(0.28, 0.82, sModHeavy), 0.54 * radMult, 4.3, groundCalm, flutterScale);
        float sw1 = evalSnowLayer(fragCoord + vec2(33.7, 21.5), base[VX], 5.6, 0.019 * fallMult, mix(0.18, 0.76, sModHeavy), 0.36 * radMult, 7.9, groundCalm, flutterScale);
        sWide = (sw0 * 0.54 + sw1 * 0.42) * wideBlend;
      }

      float snowAmt = clamp((sClose + sWide) * (0.52 + 0.48 * lightMod + 0.32 * sHeavy) * smoothstep(0.04, 0.28, wSnow) * particleVis * groundSettle, 0.0, 0.78);
      if (snowAmt > 0.002) {
        // Dry snow is soft cool white; wet snow is slightly denser glistening silver-white
        vec3 snowTint = mix(vec3(0.92, 0.95, 0.99), vec3(0.84, 0.89, 0.96), wetFactor * 0.45);
        float newOp = 1.0 - (1.0 - opacity) * (1.0 - snowAmt);
        color = (color * opacity * (1.0 - snowAmt) + snowTint * snowAmt) / max(newOp, 1e-4);
        opacity = newOp;
      }
    }

    // 3. Graupel (opaque soft snow pellets) smoothly blended with Sleet / Ice Pellets (no hard boolean seam in merged clouds)
    if (wPellet > 0.04) {
      float pelEff = precip * wPellet;
      float pModHeavy = smoothstep(0.03, 0.26, pelEff);
      float sleetBlend = smoothstep(0.32, 0.08, wSnow / max(wPellet, 1e-4)) * smoothstep(0.09, 0.015, cloudwater);
      float graupelW = 1.0 - sleetBlend;
      float pelGain = (0.58 + 0.54 * lightMod) * smoothstep(0.04, 0.25, wPellet) * particleVis;

      if (graupelW > 0.02) {
        vec2 gFallDir = normalize(vec2(clamp(base[VX] * 8.5, -1.25, 1.25), -1.0));
        vec2 gAcrossDir = vec2(-gFallDir.y, gFallDir.x);
        float gClose = 0.0;
        if (closeW > 0.01) {
          float g0 = evalPelletLayer(fragCoord + vec2(7.3, 13.9), gFallDir, gAcrossDir, 2.75, 0.055, mix(0.24, 0.82, pModHeavy), false, 6.1);
          float g1 = evalPelletLayer(fragCoord + vec2(29.1, 4.7), gFallDir, gAcrossDir, 1.85, 0.072, mix(0.14, 0.76, pModHeavy), false, 11.3);
          gClose = (g0 * 0.56 + g1 * 0.42) * closeW;
        }
        float gWide = (wideBlend > 0.01) ? (evalPelletLayer(fragCoord + vec2(15.7, 29.3), gFallDir, gAcrossDir, 8.2, 0.036, mix(0.30, 0.86, pModHeavy), false, 8.7) * 0.85 * wideBlend) : 0.0;
        float gAmt = clamp((gClose + gWide) * pelGain * graupelW, 0.0, 0.84);
        if (gAmt > 0.002) {
          vec3 gTint = vec3(0.95, 0.97, 1.0);
          float newOp = 1.0 - (1.0 - opacity) * (1.0 - gAmt);
          color = (color * opacity * (1.0 - gAmt) + gTint * gAmt) / max(newOp, 1e-4);
          opacity = newOp;
        }
      }

      if (sleetBlend > 0.02) {
        vec2 sFallDir = normalize(vec2(clamp(base[VX] * 10.5, -1.25, 1.25), -1.0));
        vec2 sAcrossDir = vec2(-sFallDir.y, sFallDir.x);
        float sClose = 0.0;
        if (closeW > 0.01) {
          float sl0 = evalPelletLayer(fragCoord + vec2(7.3, 13.9), sFallDir, sAcrossDir, 2.45, 0.085, mix(0.24, 0.82, pModHeavy), true, 6.1);
          float sl1 = evalPelletLayer(fragCoord + vec2(29.1, 4.7), sFallDir, sAcrossDir, 1.65, 0.115, mix(0.14, 0.76, pModHeavy), true, 11.3);
          sClose = (sl0 * 0.56 + sl1 * 0.42) * closeW;
        }
        float sWide = (wideBlend > 0.01) ? (evalPelletLayer(fragCoord + vec2(15.7, 29.3), sFallDir, sAcrossDir, 7.4, 0.052, mix(0.30, 0.86, pModHeavy), true, 8.7) * 0.85 * wideBlend) : 0.0;
        float slAmt = clamp((sClose + sWide) * pelGain * sleetBlend, 0.0, 0.84);
        if (slAmt > 0.002) {
          vec3 slTint = vec3(0.83, 0.92, 1.0);
          float newOp = 1.0 - (1.0 - opacity) * (1.0 - slAmt);
          color = (color * opacity * (1.0 - slAmt) + slTint * slAmt) / max(newOp, 1e-4);
          opacity = newOp;
        }
      }
    }

    // 4. True Convective Hail (steep, fast, varied irregular faceted stones with subtle motion streaks)
    if (wHail > 0.025) {
      float hailEff = precip * wHail;
      float hModHeavy = smoothstep(0.025, 0.30, hailEff);
      float hHeavy = smoothstep(0.14, 0.80, hailEff);
      // Heavy hail has high inertia -> less horizontal tilt than rain
      float hWindTilt = clamp(base[VX] * 6.5, -0.85, 0.85);
      vec2 hFallDir = normalize(vec2(hWindTilt, -1.0));
      vec2 hAcrossDir = vec2(-hFallDir.y, hFallDir.x);

      float hClose = 0.0;
      if (closeW > 0.01) {
        float h0 = evalHailLayer(fragCoord + vec2(11.9, 5.3), hFallDir, hAcrossDir, 3.60, 0.125, mix(0.22, 0.78, hModHeavy), hHeavy, 14.3);
        float h1 = evalHailLayer(fragCoord + vec2(27.4, 19.8), hFallDir, hAcrossDir, 2.35, 0.155, mix(0.14, 0.72, hHeavy), hHeavy, 21.7);
        hClose = (h0 * 0.62 + h1 * 0.46) * closeW;
      }
      float hWide = 0.0;
      if (wideBlend > 0.01) {
        float hw0 = evalHailLayer(fragCoord + vec2(19.3, 37.1), hFallDir, hAcrossDir, 9.8, 0.075, mix(0.30, 0.84, hModHeavy), hHeavy, 17.9);
        float hw1 = evalHailLayer(fragCoord + vec2(43.1, 11.7), hFallDir, hAcrossDir, 6.2, 0.095, mix(0.20, 0.78, hHeavy), hHeavy, 25.3);
        hWide = (hw0 * 0.60 + hw1 * 0.44) * wideBlend;
      }

      float hailAmt = clamp((hClose + hWide) * (0.68 + 0.50 * lightMod + 0.30 * hHeavy) * smoothstep(0.025, 0.20, wHail) * particleVis, 0.0, 0.88);
      if (hailAmt > 0.002) {
        vec3 hailTint = vec3(0.92, 0.96, 1.0);
        float newOp = 1.0 - (1.0 - opacity) * (1.0 - hailAmt);
        color = (color * opacity * (1.0 - hailAmt) + hailTint * hailAmt) / max(newOp, 1e-4);
        opacity = newOp;
      }
    }
  }

  vec4 lightningData = texture(lightningDataTex, vec2(0.5));
  float lightningIntensityParam = lightningData[INTENSITY];
  if (lightningIntensityParam > 0.0) {
    float lightningStartIterNum = lightningData[START_ITERNUM];
    float lightningTime = calcLightningTime(lightningStartIterNum);
    if (lightningTime >= 0.0 && lightningTime < 25.0) {
      vec2 lightningPos = lightningData.xy;
      float currentLightningIntensity = lightningIntensityOverTime(lightningTime, lightningPos, lightningIntensityParam);

      if (lightningIntensityParam > 1.0) { // CG
        emittedLight += displayLightning(lightningPos, lightningTime, currentLightningIntensity);
        emittedLight /= 1. + cloudDensity * 100.0;
      }

#define lightningOnLightBrightness 0.004 // 0.002

      vec2 dist = vec2(lightningPos.x - texCoord.x, max((abs(lightningPos.y / 2. - texCoord.y) - 0.1), 0.));
      dist.x *= aspectRatios[0];
      float lightningOnLight = lightningOnLightBrightness / (dot(dist, dist) + 0.03);
      lightningOnLight *= currentLightningIntensity;
      onLight += vec3(lightningOnLight);
    }
  }

  return vec4(color, opacity);
}

vec4 getAirColor(vec2 fragCoordIn)
{
  vec2 bndFragCoord = vec2(fragCoordIn.x, clamp(fragCoordIn.y, 0., resolution.y)); // bound y within range
  bilerpWallVisBoth(baseTex, waterTex, wallTex, bndFragCoord, base, water);
  wall = texture(wallTex, bndFragCoord * texelSize);                               // texCoord
  precipPhase = (water[PRECIPITATION] > 0.002) ? bilerpWallVis(precipPhaseTex, wallTex, bndFragCoord) : vec4(0.0);
  lightIntensity = texture(lightTex, bndFragCoord * texelSize)[0] / standardSunBrightness;
  return computeAirColor();
}

float rand(float n) { return fract(sin(n) * 43758.5453123); }

void main()
{
  cellPx = max(fwidth(fragCoord.y), 1e-4); // uniform control-flow pixel footprint for anti-aliased rain/snow

  if (texCoord.y > 1.0) { // above simulation area: completely transparent
    fragmentColor = vec4(0.0);
    drawCursor(cursor, view);
    return;
  }

  bool nightTime = abs(sunAngle) > 85.0 * deg2rad; // false = day time
  shadowLight = minShadowLight;

  if (texCoord.y < 0.) {                           // < texelSize.y below simulation area
    vec2 bndFragCoord = vec2(fragCoord.x, 0.0);
    vec2 surfUv0 = vec2(texCoord.x, texelSize.y * 0.5);
    vec2 airUv0 = vec2(texCoord.x, texelSize.y * 1.5);
    wall = texture(wallTex, surfUv0);
    ivec4 wallL0 = texture(wallTex, surfUv0 - vec2(texelSize.x, 0.0));
    ivec4 wallR0 = texture(wallTex, surfUv0 + vec2(texelSize.x, 0.0));
    water = bilerpWallVis(waterTex, wallTex, bndFragCoord);
    vec4 surfState0 = (wall[VERT_DISTANCE] >= -1) ? texture(precipPhaseTex, surfUv0) : vec4(0.0);
    float airRain0 = 0.0;
    if (wall[VERT_DISTANCE] == 0) {
      vec4 phaseAbove0 = texture(precipPhaseTex, airUv0);
      float pSum0 = phaseAbove0.r + phaseAbove0.g + phaseAbove0.b + phaseAbove0.a;
      float prc0 = texture(waterTex, airUv0)[PRECIPITATION];
      float fbRain0 = smoothstep(CtoK(-0.4), CtoK(1.8), potentialToRealT(texture(baseTex, airUv0)[TEMPERATURE], airUv0.y));
      float rFrac0 = (pSum0 > 1e-6) ? (phaseAbove0[PHASE_RAIN] / pSum0) : fbRain0;
      airRain0 = prc0 * mix(fbRain0, rFrac0, smoothstep(0.0001, 0.0025, pSum0));
    }

    float slopeGrad0 = float(wallR0[VERT_DISTANCE] - wallL0[VERT_DISTANCE]) * 0.5;
    float slopeSteep0 = clamp(abs(slopeGrad0) * 0.52, 0.0, 1.0);
    float snowC0 = max(texture(waterTex, surfUv0)[SNOW], 0.0);
    float snowL0 = (wallL0[VERT_DISTANCE] == 0) ? max(texture(waterTex, surfUv0 - vec2(texelSize.x, 0.0))[SNOW], 0.0) : snowC0;
    float snowR0 = (wallR0[VERT_DISTANCE] == 0) ? max(texture(waterTex, surfUv0 + vec2(texelSize.x, 0.0))[SNOW], 0.0) : snowC0;
    float fx0 = fract(fragCoord.x);
    float surfSnow0 = (fx0 < 0.5) ? mix(snowL0, snowC0, fx0 + 0.5) : mix(snowC0, snowR0, fx0 - 0.5);

    float depth = float(-wall[VERT_DISTANCE]) - fragCoord.y; // -1.0?

    color = getWallColorEx(depth, max(1.0 + depth, 0.0), slopeSteep0, clamp(slopeGrad0, -1.0, 1.0), airRain0, surfState0, float(wall[VEGETATION]), surfSnow0);

    lightIntensity = texture(lightTex, vec2(texCoord.x, texelSize.y))[0] / standardSunBrightness; // sample lowest part of sim area
    lightIntensity *= pow(0.5, -fragCoord.y);                                                     // 0.5 should be same as in lightingshader deeper is darker

  } else {
    vec2 bndFragCoord = vec2(fragCoord.x, clamp(fragCoord.y, 0., resolution.y)); // bound y within range
    bilerpWallVisBoth(baseTex, waterTex, wallTex, bndFragCoord, base, water);
    wall = texture(wallTex, bndFragCoord * texelSize);                           // texCoord
    lightIntensity = texture(lightTex, bndFragCoord * texelSize)[0] / standardSunBrightness;

    float realTemp = potentialToRealT(base[TEMPERATURE]);

    // fragmentColor = vec4(vec3(light),1); return; // View light texture for debugging

    if (wall[DISTANCE] == 0) { // is wall
                               // color = getWallColor(texCoord);

      ivec4 wallXmY0 = texture(wallTex, texCoordXmY0);
      ivec4 wallXpY0 = texture(wallTex, texCoordXpY0);
      vec4 surfState = (wall[VERT_DISTANCE] >= -1) ? texture(precipPhaseTex, bndFragCoord * texelSize) : vec4(0.0);

      switch (wall[TYPE]) {
        // case WALLTYPE_INERT:
        //   color = vec3(0, 0, 0);
        //   break;

      case WALLTYPE_RUNWAY:

        if (wall[VERT_DISTANCE] == 0) {
          vec2 modTexCoord = mod(texCoord * resolution, 1.0);
          float surfDepthR = clamp(1.0 - modTexCoord.y, 0.0, 1.0);

          color = vec3(0.1);
          color *= texture(noiseTex, vec2(texCoord.x * resolution.x, texCoord.y * resolution.y) * 0.2).rgb; // add noise texture

          // Runway snow/slush, wet sheen, freezing-rain glaze ice, and scattered hail
          float runwaySnow = smoothstep(0.20, fullWhiteSnowHeight, water[SNOW]) * (1.0 - smoothstep(0.0, 0.45, surfDepthR));
          vec3 rSnowCol = mix(vec3(0.93, 0.96, 1.0), vec3(0.76, 0.82, 0.89), clamp(surfState[SURF_SLUSH], 0.0, 1.0) * 0.72);
          color = mix(color, rSnowCol, runwaySnow * 0.85);
          float glazeR = smoothstep(0.08, 1.8, surfState[SURF_GLAZE]) * (1.0 - smoothstep(0.0, 0.28, surfDepthR)) * (1.0 - runwaySnow * 0.7);
          if (glazeR > 0.01) {
            color = mix(color, vec3(0.45, 0.62, 0.78), glazeR * 0.35);
            onLight += vec3(0.84, 0.93, 1.0) * glazeR * (0.14 + 0.36 * lightIntensity);
          }
          if (runwaySnow < 0.7) {
            vec4 phaseAboveR = texture(precipPhaseTex, texCoordX0Yp);
            float pSumR = phaseAboveR.r + phaseAboveR.g + phaseAboveR.b + phaseAboveR.a;
            float fbRainR = smoothstep(CtoK(-0.4), CtoK(1.8), potentialToRealT(texture(baseTex, texCoordX0Yp)[TEMPERATURE], texCoordX0Yp.y));
            float rFracR = (pSumR > 1e-6) ? (phaseAboveR[PHASE_RAIN] / pSumR) : fbRainR;
            float airRainR = texture(waterTex, texCoordX0Yp)[PRECIPITATION] * mix(fbRainR, rFracR, smoothstep(0.0001, 0.0025, pSumR));
            float wetR = clamp(smoothstep(18.0, 48.0, water[SOIL_MOISTURE]) * 0.50 + smoothstep(0.004, 0.12, airRainR) * 0.70 + surfState[SURF_RUNOFF] * 0.75, 0.0, 1.0) * (1.0 - runwaySnow);
            color *= mix(1.0, 0.64, wetR * (1.0 - smoothstep(0.0, 0.55, surfDepthR)));
            onLight += vec3(0.76, 0.87, 1.0) * wetR * (1.0 - smoothstep(0.0, 0.34, surfDepthR)) * (0.06 + 0.18 * lightIntensity);
          }

          if (length(modTexCoord - vec2(0.7, 0.97)) < 0.03) {                                               // side lights
            onLight += vec3(1., 0.8, 0.3) * 300.0;
          }

          if (abs(mod(-iterNum - floor(texCoord.x * resolution.x), 150.0)) < 1.0 && length(modTexCoord - vec2(0.2, 0.98)) < 0.02) {
            onLight += vec3(0., 1.0, 0.) * 5000.0;
          }

          break;
        }

      case WALLTYPE_URBAN:
      case WALLTYPE_INDUSTRIAL:
      case WALLTYPE_FIRE:
      case WALLTYPE_LAND:

        // horizontally interpolate depth value
        float interpDepth = mix(mix(float(-wallXmY0[VERT_DISTANCE]), float(-wall[VERT_DISTANCE]), clamp(fract(fragCoord.x) + 0.5, 0.5, 1.)), float(-wallXpY0[VERT_DISTANCE]), clamp(fract(fragCoord.x) - 0.5, 0., 0.5));
        float depth = interpDepth - fract(fragCoord.y); // - 1.0 ?
        float surfDepth = max(1.0 + depth, 0.0);
        float slopeGrad = float(wallXpY0[VERT_DISTANCE] - wallXmY0[VERT_DISTANCE]) * 0.5;
        float slopeSteep = clamp(abs(slopeGrad) * 0.52, 0.0, 1.0);
        float airRainAbove = 0.0;
        float surfSnowW = max(water[SNOW], 0.0);
        if (wall[VERT_DISTANCE] == 0) {
          vec4 phaseAbove = texture(precipPhaseTex, texCoordX0Yp);
          float pSumA = phaseAbove.r + phaseAbove.g + phaseAbove.b + phaseAbove.a;
          float fbRainA = smoothstep(CtoK(-0.4), CtoK(1.8), potentialToRealT(texture(baseTex, texCoordX0Yp)[TEMPERATURE], texCoordX0Yp.y));
          float rFracA = (pSumA > 1e-6) ? (phaseAbove[PHASE_RAIN] / pSumA) : fbRainA;
          airRainAbove = texture(waterTex, texCoordX0Yp)[PRECIPITATION] * mix(fbRainA, rFracA, smoothstep(0.0001, 0.0025, pSumA));

          // Interpolate surface snow across diagonal slope neighbors so wall snow skin never steps abruptly
          vec2 lUv = texCoordXmY0;
          if (wallXmY0[VERT_DISTANCE] != 0) {
            if (texture(wallTex, texCoordXmY0 + vec2(0.0, texelSize.y))[VERT_DISTANCE] == 0)
              lUv = texCoordXmY0 + vec2(0.0, texelSize.y);
            else if (texture(wallTex, texCoordXmY0 - vec2(0.0, texelSize.y))[VERT_DISTANCE] == 0)
              lUv = texCoordXmY0 - vec2(0.0, texelSize.y);
          }
          vec2 rUv = texCoordXpY0;
          if (wallXpY0[VERT_DISTANCE] != 0) {
            if (texture(wallTex, texCoordXpY0 + vec2(0.0, texelSize.y))[VERT_DISTANCE] == 0)
              rUv = texCoordXpY0 + vec2(0.0, texelSize.y);
            else if (texture(wallTex, texCoordXpY0 - vec2(0.0, texelSize.y))[VERT_DISTANCE] == 0)
              rUv = texCoordXpY0 - vec2(0.0, texelSize.y);
          }
          float snC = max(texture(waterTex, bndFragCoord * texelSize)[SNOW], 0.0);
          float snL = (texture(wallTex, lUv)[VERT_DISTANCE] == 0) ? max(texture(waterTex, lUv)[SNOW], 0.0) : snC;
          float snR = (texture(wallTex, rUv)[VERT_DISTANCE] == 0) ? max(texture(waterTex, rUv)[SNOW], 0.0) : snC;
          float fxW = fract(fragCoord.x);
          surfSnowW = (fxW < 0.5) ? mix(snL, snC, fxW + 0.5) : mix(snC, snR, fxW - 0.5);
        }

        color = getWallColorEx(depth, surfDepth, slopeSteep, clamp(slopeGrad, -1.0, 1.0), airRainAbove, surfState, float(wall[VEGETATION]), surfSnowW);

        break;
      case WALLTYPE_WATER:

        // Precomputed values (tweak to taste)
        // Frequencies
        const int numWaveComp = 5;
        const float freqs[numWaveComp] = float[numWaveComp](2.3, 3.7, 5.1, 7.6, 21.7);
        // Amplitudes
        const float amps[numWaveComp] = float[numWaveComp](0.05, 0.03, 0.02, 0.015, 0.004);
        // Speeds
        const float speeds[numWaveComp] = float[numWaveComp](0.006, 0.011, 0.018, 0.025, 0.05);
        // Phases (in radians)
        const float phases[numWaveComp] = float[numWaveComp](1.2, 3.9, 0.7, 5.1, 3.1);

        // Sum up the components
        float waveSignalL = 0.0;
        float waveSignalR = 0.0;

        for (int i = 0; i < numWaveComp; i++) {
          waveSignalL += sin(fragCoord.x * freqs[i] + iterNum * speeds[i] + phases[i]) * amps[i];
          waveSignalR += sin(fragCoord.x * freqs[i] - iterNum * speeds[i] + phases[i]) * amps[i];
        }

        vec4 baseX0Yp = texture(baseTex, texCoordX0Yp);
        float windSpeed = baseX0Yp[VX] * 10.;

        // combine based on wind direction
        float waterLevel = 0.8 + waveSignalL * max(-windSpeed, 0.) + waveSignalR * max(windSpeed, 0.);

        if (wall[VERT_DISTANCE] == 0 && fract(fragCoord.y) > waterLevel) { // air
          vec4 airColor = getAirColor(fragCoord + vec2(0., 0.5));

          opacity = airColor.a;
          color = airColor.rgb;
        } else {
          color = vec3(0, 0.5, 1.0); // water
        }

        // draw 45° slopes under water
        ivec4 wallX0YmW = texture(wallTex, texCoordX0Ym);
        float localX = fract(fragCoord.x);
        float localY = fract(fragCoord.y);

        if (wallXmY0[DISTANCE] == 0 && wallXmY0[TYPE] != WALLTYPE_WATER && (fragCoord.y < 1. || wallX0YmW[TYPE] != WALLTYPE_WATER)) { // wall to the left and below
          if (localX + localY < 1.0) {
            opacity = 1.0;
            water = texture(waterTex, texCoord);
            color = getWallColor(float(-wall[VERT_DISTANCE]) - localY);
            shadowLight = minShadowLight;
          }
        }
        if (wallXpY0[DISTANCE] == 0 && wallXpY0[TYPE] != WALLTYPE_WATER && (fragCoord.y < 1. || wallX0YmW[TYPE] != WALLTYPE_WATER)) { // wall to the right and below
          if (localY - localX < 0.0) {
            opacity = 1.0;
            water = texture(waterTex, texCoord);
            color = getWallColor(float(-wall[VERT_DISTANCE]) - localY);
            shadowLight = minShadowLight;
          }
        }

        break;
      }
    } else { // air

      // Sample advected hydrometeor phase field only where precipitation is present (zero cost in clear sky)
      precipPhase = (water[PRECIPITATION] > 0.002) ? bilerpWallVis(precipPhaseTex, wallTex, bndFragCoord) : vec4(0.0);

      vec4 airColor = computeAirColor();

      opacity = airColor.a;
      color = airColor.rgb;

      float pSumRb = precipPhase.r + precipPhase.g + precipPhase.b + precipPhase.a;
      float fbRainRb = map_rangeC(KtoC(realTemp), 0.0, 5.0, 0.0, 1.0);
      float rFracRb = (pSumRb > 1e-6) ? clamp(precipPhase[PHASE_RAIN] / pSumRb, 0.0, 1.0) : fbRainRb;
      float liquidRainFactor = mix(fbRainRb, rFracRb, smoothstep(0.0001, 0.0025, pSumRb));
      if (water[PRECIPITATION] > 0.0 && liquidRainFactor > 0.15 && lightIntensity > 0.0) {
        vec2 rainbowCenter = vec2(0.0, -1.5 + abs(sunAngle) * 0.60);

        float centerDist = length(onScreenUV - rainbowCenter) * 1.3;

        const float cameraHeight = 1.0;

        float angle = atan(centerDist / cameraHeight) * rad2deg;

        float waveLength = map_range(angle, 40.0, 42.0, 400., 700.);

        vec3 rainbowCol = spectral_zucconi(waveLength) * min(pow(lightIntensity, 2.0) * 1.9, 1.0) * min(water[PRECIPITATION] * 3.0, 1.0) * liquidRainFactor * 0.7;

        emittedLight += rainbowCol;
        opacity = max(opacity - length(rainbowCol), 0.); // remove some white rain to prevent overbrightening and increase color saturation
      }

      if (wall[VERT_DISTANCE] >= 0 && wall[VERT_DISTANCE] < 10) { // near surface
        float localX = fract(fragCoord.x);
        float localY = fract(fragCoord.y);
        ivec4 wallX0Ym = texture(wallTex, texCoordX0Ym);

#define texAspect 2560. / 4096. // height / width of tree texture
#define maxTreeHeight 40.       // height in meters when vegetation max = 127
#define maxBuildingHeight 400.  // height in meters upto wich the urban texture reaches


      if (wallX0Ym[TYPE] == WALLTYPE_URBAN) {

        float heightAboveGround = localY + float(wall[VERT_DISTANCE] - 1);

        float urbanTexHeightNorm = maxBuildingHeight / cellHeight; // example: 200 / 40 = 5

        float urbanTexCoordX = mod(fragCoord.x, resolution.x) * texAspect / urbanTexHeightNorm;
        float urbanTexCoordY = heightAboveGround / urbanTexHeightNorm;

        // urbanTexCoordY += map_rangeC(float(wallX0Ym[VEGETATION]), 127., 50., 0., 1.0); // building height

        urbanTexCoordY = 1.0 - urbanTexCoordY;

        vec4 texCol = surfaceTexture(URBAN, vec2(urbanTexCoordX, urbanTexCoordY));
        if (texCol.a > 0.5) { // if not transparent

          if (nightTime) {
            shadowLight = 1.0;                 // city lights
            texCol.rgb *= vec3(1.0, 0.8, 0.5); // yellowish windows
          } else {                             // day time
            texCol.rgb *= vec3(0.8, 0.9, 1.0); // Blueish windows

            if (length(texCol.rgb) < 0.1)
              texCol.rgb = texture(noiseTex, fragCoord * 0.3).rgb * 0.3;
          }
          color = texCol.rgb;
          opacity = texCol.a;
        }
      } else if (wallX0Ym[TYPE] == WALLTYPE_INDUSTRIAL) {

        float heightAboveGround = localY + float(wall[VERT_DISTANCE] - 1);

        float urbanTexHeightNorm = maxBuildingHeight / cellHeight; // example: 200 / 40 = 5

        float urbanTexCoordX = mod(fragCoord.x, resolution.x) * texAspect / urbanTexHeightNorm;
        float urbanTexCoordY = heightAboveGround / urbanTexHeightNorm;

        // urbanTexCoordY += map_rangeC(float(wallX0Ym[VEGETATION]), 127., 50., 0., 1.0); // building height

        urbanTexCoordY = 1.0 - urbanTexCoordY;

        vec4 texCol = surfaceTexture(INDUS, vec2(urbanTexCoordX, urbanTexCoordY));
        if (texCol.a > 0.5) { // if not transparent

          if (nightTime) {
            shadowLight = 1.0;                 // city lights
            texCol.rgb *= vec3(1.0, 0.8, 0.5); // yellowish windows
          } else {                             // day time
            texCol.rgb *= vec3(0.8, 0.9, 1.0); // Blueish windows

            if (length(texCol.rgb) < 0.1)
              texCol.rgb = texture(noiseTex, fragCoord * 0.3).rgb * 0.3;
          }
          color = texCol.rgb;
          opacity = texCol.a;
        }
      }


      if (wall[VERT_DISTANCE] == 1) {                                                 // 1 above surface
        ivec4 wallXmY0 = texture(wallTex, texCoordXmY0);
        ivec4 wallXpY0 = texture(wallTex, texCoordXpY0);
        bool leftSlope = (wallXmY0[DISTANCE] == 0 && wall[TYPE] != WALLTYPE_WATER);
        bool rightSlope = (wallXpY0[DISTANCE] == 0 && wall[TYPE] != WALLTYPE_WATER);
        float airPrecipCell = max(water[PRECIPITATION], 0.0);
        vec4 surfStateBelow = texture(precipPhaseTex, texCoordX0Ym); // [GLAZE, SLUSH, HAIL, RUNOFF]

        // Real hydrometeor fractions falling onto this surface cell (smoothly blended, no hard cliff)
        float pSumG = precipPhase.r + precipPhase.g + precipPhase.b + precipPhase.a;
        float twG = KtoC(wetBulbTempK(realTemp, water[TOTAL]));
        float fbRainG = smoothstep(-0.3, 2.0, twG);
        float phaseBlendG = smoothstep(0.0001, 0.0025, pSumG);
        float invPG = (pSumG > 1e-6) ? (1.0 / pSumG) : 0.0;
        float rainShareG = mix(fbRainG, precipPhase[PHASE_RAIN] * invPG, phaseBlendG);
        float snowShareG = mix(1.0 - fbRainG, precipPhase[PHASE_SNOW] * invPG, phaseBlendG);
        float pelletShareG = mix(0.0, precipPhase[PHASE_PELLET] * invPG, phaseBlendG);
        float hailShareG = mix(0.0, precipPhase[PHASE_HAIL] * invPG, phaseBlendG);
        float airRainCell = airPrecipCell * rainShareG;
        // Strictly restrict ground bounce to real convective hail (never trigger on snow or soft graupel!)
        float airHailCell = airPrecipCell * hailShareG;

        // Exact surface height & outward normal inside this near-surface cell (respects 45° slopes)
        float surfY = 0.0;
        vec2 surfN = vec2(0.0, 1.0);
        float dSnowSurf = localY;
        if (leftSlope && !rightSlope) {
          surfY = 1.0 - localX;
          surfN = vec2(0.7071, 0.7071);
          dSnowSurf = (localX + localY - 1.0) * 0.7071;
        } else if (rightSlope && !leftSlope) {
          surfY = localX;
          surfN = vec2(-0.7071, 0.7071);
          dSnowSurf = (localY - localX) * 0.7071;
        } else if (leftSlope && rightSlope) {
          surfY = max(1.0 - localX, localX);
          surfN = vec2(0.0, 1.0);
          dSnowSurf = min((localX + localY - 1.0) * 0.7071, (localY - localX) * 0.7071);
        } else {
          // Soft concave drift fillet where a flat cell meets an adjacent diagonal slope wall
          ivec4 wallXmYm = texture(wallTex, texCoordXmY0 - vec2(0.0, texelSize.y));
          ivec4 wallXpYm = texture(wallTex, texCoordXpY0 - vec2(0.0, texelSize.y));
          if (texture(wallTex, texCoordXmY0 - vec2(texelSize.x, 0.0))[DISTANCE] == 0 && wallXmY0[DISTANCE] > 0 && wallXmYm[DISTANCE] == 0) {
            dSnowSurf = min(dSnowSurf, (localX + localY) * 0.7071);
          }
          if (texture(wallTex, texCoordXpY0 + vec2(texelSize.x, 0.0))[DISTANCE] == 0 && wallXpY0[DISTANCE] > 0 && wallXpYm[DISTANCE] == 0) {
            dSnowSurf = min(dSnowSurf, (1.0 - localX + localY) * 0.7071);
          }
        }

        float treeTexHeightNorm = maxTreeHeight / cellHeight;                         // example: 40 / 120 = 0.333

        float treeTexCoordY = localY / treeTexHeightNorm;                             // full height trees

        treeTexCoordY += map_rangeC(float(wallX0Ym[VEGETATION]), 127., 50., 0., 1.0); // apply trees height depending on vegetation

        float treeTexCoordX = fragCoord.x * texAspect / treeTexHeightNorm;            // static scaled trees

        float heightAboveGround = localY / treeTexHeightNorm;

        treeTexCoordX -= base.x * heightAboveGround * 1.00; // 2.5  trees waving with the wind effect

        treeTexCoordX *= 0.72;                              // Trees only go up to 72% of the texture height
        treeTexCoordY *= 0.72;                              // Trees only go up to 72% of the texture height
        treeTexCoordY = 1. - treeTexCoordY;                 // texture is upside down

        vec4 texCol = vec4(0.0);
        float surfaceSnow = 0.0;
        if (wallX0Ym[TYPE] == WALLTYPE_LAND || wallX0Ym[TYPE] == WALLTYPE_URBAN || wallX0Ym[TYPE] == WALLTYPE_INDUSTRIAL || wallX0Ym[TYPE] == WALLTYPE_RUNWAY) { // land/surface below
          vec4 surfaceWater = texture(waterTex, texCoordX0Ym);                     // snow on land below
          float snowC = max(surfaceWater[SNOW], 0.0);

          // Sample true surface wall cells at x-1 and x+1 (follows 45° terrain steps cleanly)
          vec2 leftWallUv = leftSlope ? texCoordXmY0 : (texCoordXmY0 - vec2(0.0, texelSize.y));
          if (!leftSlope && texture(wallTex, leftWallUv)[DISTANCE] != 0) {
            leftWallUv = texCoordXmY0 - vec2(0.0, texelSize.y * 2.0);
          }
          vec2 rightWallUv = rightSlope ? texCoordXpY0 : (texCoordXpY0 - vec2(0.0, texelSize.y));
          if (!rightSlope && texture(wallTex, rightWallUv)[DISTANCE] != 0) {
            rightWallUv = texCoordXpY0 - vec2(0.0, texelSize.y * 2.0);
          }
          bool leftIsWall = (texture(wallTex, leftWallUv)[DISTANCE] == 0);
          bool rightIsWall = (texture(wallTex, rightWallUv)[DISTANCE] == 0);
          float snowL = leftIsWall ? max(texture(waterTex, leftWallUv)[SNOW], 0.0) : snowC;
          float snowR = rightIsWall ? max(texture(waterTex, rightWallUv)[SNOW], 0.0) : snowC;
          float snowInterp = (localX < 0.5) ? mix(snowL, snowC, localX + 0.5) : mix(snowC, snowR, localX - 0.5);

          float slushC = clamp(surfStateBelow[SURF_SLUSH], 0.0, 1.0);
          float slushL = leftIsWall ? clamp(texture(precipPhaseTex, leftWallUv)[SURF_SLUSH], 0.0, 1.0) : slushC;
          float slushR = rightIsWall ? clamp(texture(precipPhaseTex, rightWallUv)[SURF_SLUSH], 0.0, 1.0) : slushC;
          float slushAmt = (localX < 0.5) ? mix(slushL, slushC, localX + 0.5) : mix(slushC, slushR, localX - 0.5);
          surfaceSnow = snowInterp;

          // Continuous perpendicular SDF snow cushion (gently feathered, albedo matched to wall snow skin)
          float driftNoise = mix(0.86, 1.16, texture(noiseTex, vec2(fragCoord.x * 0.08, 0.25)).r);
          float slushCompact = mix(1.0, 0.72, slushAmt);
          float snowDepthNorm = clamp(snowInterp / fullWhiteSnowHeight, 0.0, 1.5);
          float effSnowH = clamp(pow(snowDepthNorm, 0.85) * 0.18, 0.0, 0.26) * driftNoise * slushCompact;

          if (wallX0Ym[TYPE] == WALLTYPE_LAND || wallX0Ym[TYPE] == WALLTYPE_URBAN) {
            vec4 treeColor = surfaceTexture(FOREST, vec2(treeTexCoordX, treeTexCoordY));
            vec4 vegetationCol = mix(treeColor, vec4(dryGrassCol, 1.), max(0.5 - surfaceWater[SOIL_MOISTURE] * (0.5 / fullGreenSoilMoisture), 0.) * treeColor.a); // green to brown
            texCol = mix(vegetationCol, surfaceTexture(SNOW_FOREST, vec2(treeTexCoordX, treeTexCoordY)), min(snowC / fullWhiteSnowHeight, 1.0));
            if (texCol.a <= 0.5)
              texCol = vec4(0.0);
          }

          if (effSnowH > 0.008 && dSnowSurf >= 0.0 && dSnowSurf < effSnowH + cellPx * 1.5) {
            float feather = max(cellPx * 1.1, 0.04);
            float snowEdge = 1.0 - smoothstep(max(effSnowH - feather, 0.0), effSnowH + feather, dSnowSurf);
            snowEdge *= smoothstep(0.015, 0.14, snowDepthNorm);
            vec3 drySnowCol = mix(vec3(0.74, 0.79, 0.86), vec3(0.86, 0.90, 0.96), smoothstep(0.0, max(effSnowH, 0.02), dSnowSurf));
            vec3 wetSlushCol = mix(vec3(0.56, 0.62, 0.70), vec3(0.70, 0.76, 0.84), smoothstep(0.0, max(effSnowH, 0.02), dSnowSurf));
            vec3 snowBlanketCol = mix(drySnowCol, wetSlushCol, slushAmt * 0.75);
            // Subtle granular flake breakup on the snow blanket itself
            float blanketGrain = random2d(floor(vec2(fragCoord.x * 3.8, dSnowSurf * 10.5)));
            snowBlanketCol = mix(snowBlanketCol * 0.94, vec3(0.95, 0.98, 1.0), smoothstep(0.45, 0.88, blanketGrain) * (1.0 - slushAmt * 0.55));
            // Avoid double-premultiplication dark fringe where texCol.a == 0
            texCol.rgb = (texCol.a > 0.001) ? mix(texCol.rgb, snowBlanketCol, snowEdge) : snowBlanketCol;
            texCol.a = max(texCol.a, snowEdge);
          }

          // Individual settled snowflakes perched flake-by-flake on top of the surface / snow blanket
          float airSnowCell = airPrecipCell * snowShareG;
          float flakeCover = max(smoothstep(0.012, 0.35, snowDepthNorm), smoothstep(0.008, 0.08, airSnowCell) * 0.85);
          if (flakeCover > 0.04 && dSnowSurf >= 0.0 && dSnowSurf < effSnowH + 0.42 + cellPx * 1.4) {
            float fScale = mix(3.8, 1.9, smoothstep(0.45, 1.45, cellPx));
            float baseSurfH = (effSnowH > 0.008) ? effSnowH : 0.0;
            for (int fl = 0; fl < 2; fl++) {
              float shiftX = (fl == 0) ? 0.0 : 0.52;
              float fgx = (fragCoord.x + shiftX) * fScale;
              float fcid = floor(fgx);
              float ffx = fract(fgx);
              float fh1 = random2d(vec2(fcid * 1.73 + float(fl) * 7.1, 3.37));
              float fh2 = random2d(vec2(fcid * 2.91 + float(fl) * 4.3, 8.19));
              if (fh1 < mix(0.24, 0.92, flakeCover)) {
                float fCenterX = mix(0.32, 0.68, fh2);
                float fRad = clamp(mix(0.095, 0.145, fh1), 0.08, 0.18);
                float fCenterY = baseSurfH + fRad * (0.45 + 0.55 * fh2) * 0.55;
                vec2 df = vec2((ffx - fCenterX) / fScale, dSnowSurf - fCenterY);
                float rWorld = fRad / fScale;
                float aaF = max(cellPx * 0.55, 0.012);
                float dF = length(df);
                float flakeMask = 1.0 - smoothstep(max(rWorld - aaF, 0.0), rWorld + aaF, dF);
                flakeMask *= smoothstep(0.0, 0.12, min(ffx, 1.0 - ffx));
                if (flakeMask > 0.02) {
                  float topLit = smoothstep(-rWorld, rWorld, df.y);
                  vec3 restFlakeCol = mix(vec3(0.84, 0.89, 0.96), vec3(0.97, 0.99, 1.0), topLit);
                  restFlakeCol = mix(restFlakeCol, vec3(0.76, 0.82, 0.90), slushAmt * 0.45);
                  float fa = flakeMask * clamp(flakeCover * 0.95, 0.0, 0.96);
                  texCol.rgb = (texCol.a > 0.001) ? mix(texCol.rgb, restFlakeCol, fa) : restFlakeCol;
                  texCol.a = max(texCol.a, fa);
                }
              }
            }
          }

          // Individual faceted hailstones perched stone-by-stone on top of the terrain / snow surface
          float hailC = clamp(surfStateBelow[SURF_HAIL], 0.0, 3.0);
          float hailL = leftIsWall ? clamp(texture(precipPhaseTex, leftWallUv)[SURF_HAIL], 0.0, 3.0) : hailC;
          float hailR = rightIsWall ? clamp(texture(precipPhaseTex, rightWallUv)[SURF_HAIL], 0.0, 3.0) : hailC;
          float hailInterp = (localX < 0.5) ? mix(hailL, hailC, localX + 0.5) : mix(hailC, hailR, localX - 0.5);
          if (hailInterp > 0.04 && dSnowSurf >= 0.0 && dSnowSurf < effSnowH + 0.52 + cellPx * 1.6) {
            float hsScale = mix(2.7, 1.35, smoothstep(0.45, 1.45, cellPx));
            float hBaseY = (effSnowH > 0.008) ? effSnowH * 0.85 : 0.0;
            float hCover = smoothstep(0.04, 1.2, hailInterp);
            for (int hl = 0; hl < 2; hl++) {
              float hShift = (hl == 0) ? 0.0 : 0.47;
              float hgx = (fragCoord.x + hShift) * hsScale;
              float hcid = floor(hgx);
              float hfx = fract(hgx);
              float hh1 = random2d(vec2(hcid * 2.13 + float(hl) * 5.7, 6.17));
              float hh2 = random2d(vec2(hcid * 3.47 + float(hl) * 8.9, 1.93));
              float hh3 = random2d(vec2(hcid * 4.81 + float(hl) * 3.1, 4.53));
              if (hh1 < mix(0.22, 0.86, hCover)) {
                float hCenterX = mix(0.32, 0.68, hh2);
                float hRadX = mix(0.115, 0.175, hh3);
                float hRadY = hRadX * mix(0.74, 0.96, hh1);
                float hCenterY = hBaseY + (hRadY / hsScale) * 0.78;
                vec2 dh = vec2((hfx - hCenterX) / hsScale, dSnowSurf - hCenterY);
                float rxW = hRadX / hsScale;
                float ryW = hRadY / hsScale;
                // Slightly irregular faceted stone silhouette
                float ang = atan(dh.y, dh.x);
                float facet = 1.0 + 0.13 * sin(ang * 3.0 + hh2 * 6.283) + 0.07 * cos(ang * 5.0 + hh3 * 6.283);
                float normD = length(vec2(dh.x / max(rxW, 1e-4), dh.y / max(ryW, 1e-4))) / facet;
                float aaH = clamp(cellPx * hsScale * 1.15, 0.08, 0.32);
                float stoneEdge = smoothstep(0.0, 0.10, min(hfx, 1.0 - hfx));
                // Subtle contact shadow right beneath each resting hailstone
                float shadowMask = (1.0 - smoothstep(0.55, 1.25, length(vec2(dh.x / max(rxW * 1.15, 1e-4), (dSnowSurf - hBaseY) / max(ryW * 0.55, 1e-4))))) * stoneEdge * 0.42;
                if (shadowMask > 0.02 && texCol.a < 0.98) {
                  vec3 shCol = vec3(0.08, 0.11, 0.16);
                  texCol.rgb = (texCol.a > 0.001) ? mix(texCol.rgb, shCol, shadowMask * 0.65) : shCol;
                  texCol.a = max(texCol.a, shadowMask * 0.65);
                }
                float stoneMask = (1.0 - smoothstep(1.0 - aaH, 1.0 + aaH, normD)) * stoneEdge;
                if (stoneMask > 0.02) {
                  float lit = smoothstep(-ryW, ryW, dh.y * 0.85 - dh.x * 0.35);
                  vec3 iceBase = vec3(0.76, 0.84, 0.94);
                  vec3 iceTop = vec3(0.98, 0.995, 1.0);
                  vec3 stoneCol = mix(iceBase, iceTop, lit);
                  float sa = stoneMask * mix(0.86, 1.0, hCover);
                  texCol.rgb = (texCol.a > 0.001) ? mix(texCol.rgb, stoneCol, sa) : stoneCol;
                  texCol.a = max(texCol.a, sa);
                }
              }
            }
          }
        } else if (wallX0Ym[TYPE] == WALLTYPE_FIRE) {
          texCol = surfaceTexture(FIRE_FOREST, vec2(treeTexCoordX, treeTexCoordY));
          if (texCol.a <= 0.5)
            texCol = vec4(0.0);
        }
        if (texCol.a > 0.08) { // smooth anti-aliased blending for trees & ground snow blanket
          float a = texCol.a;
          float newOp = 1.0 - (1.0 - opacity) * (1.0 - a);
          color = (color * opacity * (1.0 - a) + texCol.rgb * a) / max(newOp, 1e-4);
          opacity = newOp;

          if (a > 0.5) {
            shadowLight = minShadowLight;        // make sure trees are dark at night
            if (wallX0Ym[TYPE] == WALLTYPE_FIRE) // fire below
              shadowLight = 1.0;
          }
        }

        // Slope-responsive rain splashes strictly above ground (NEVER run during predominantly snowy precip)
        float splashSnowAtten = 1.0 - smoothstep(1.0, 4.5, surfaceSnow) * (1.0 - clamp(surfStateBelow[SURF_SLUSH], 0.0, 1.0));
        float splashPhaseGate = 1.0 - smoothstep(0.20, 0.35, snowShareG);
        if (airRainCell > 0.012 && snowShareG < 0.35 && wallX0Ym[TYPE] != WALLTYPE_WATER && splashSnowAtten * splashPhaseGate > 0.02) {
          float splash = evalGroundRainSplash(localX, localY, surfY, surfN, leftSlope, rightSlope, airRainCell, splashSnowAtten * splashPhaseGate);
          if (splash > 0.005) {
            float splashAlpha = clamp(splash * 0.72, 0.0, 0.82);
            vec3 splashTint = vec3(0.88, 0.94, 1.0);
            float newOp = 1.0 - (1.0 - opacity) * (1.0 - splashAlpha);
            color = (color * opacity * (1.0 - splashAlpha) + splashTint * splashAlpha) / max(newOp, 1e-4);
            opacity = newOp;
          }
        }

        // Crisp bouncing hailstones strictly for real convective hail (never triggered by snow or soft graupel)
        if ((airHailCell > 0.006 || (surfStateBelow[SURF_HAIL] > 0.25 && hailShareG > 0.15)) && wallX0Ym[TYPE] != WALLTYPE_WATER) {
          float hailActivity = max(airHailCell, smoothstep(0.25, 2.0, surfStateBelow[SURF_HAIL]) * airHailCell * 0.75);
          if (hailActivity > 0.006) {
            float hBounce = evalGroundHailBounce(localX, localY, surfY, surfN, leftSlope, rightSlope, hailActivity, max(hailShareG, 0.45));
            if (hBounce > 0.005) {
              float bounceAlpha = clamp(hBounce * 0.90, 0.0, 0.94);
              vec3 bounceCol = vec3(0.96, 0.985, 1.0);
              float newOp = 1.0 - (1.0 - opacity) * (1.0 - bounceAlpha);
              color = (color * opacity * (1.0 - bounceAlpha) + bounceCol * bounceAlpha) / max(newOp, 1e-4);
              opacity = newOp;
            }
          }
        }

        // draw 45° slopes (overwrites anything below the diagonal surface boundary cleanly, reading true slope wall cell)
        if (leftSlope) { // wall to the left (slopes downhill to the right)
          if (localX + localY < 1.0) {
            opacity = 1.0;
            water = texture(waterTex, texCoordXmY0);
            vec4 slopeSurfState = texture(precipPhaseTex, texCoordXmY0);
            float slopeSurfDepth = (1.0 - localX - localY) * 0.7071;
            color = getWallColorEx(slopeSurfDepth - 1.0, slopeSurfDepth, 0.55, 0.7071, airRainCell, slopeSurfState, float(wallXmY0[VEGETATION]), max(water[SNOW], 0.0));
            shadowLight = minShadowLight; // fire should not light ground
          }
        }
        if (rightSlope) { // wall to the right (slopes downhill to the left)
          if (localY - localX < 0.0) {
            opacity = 1.0;
            water = texture(waterTex, texCoordXpY0);
            vec4 slopeSurfState = texture(precipPhaseTex, texCoordXpY0);
            float slopeSurfDepth = (localX - localY) * 0.7071;
            color = getWallColorEx(slopeSurfDepth - 1.0, slopeSurfDepth, 0.55, -0.7071, airRainCell, slopeSurfState, float(wallXpY0[VEGETATION]), max(water[SNOW], 0.0));
            shadowLight = minShadowLight; // fire should not light ground
          }
        }
      } else if (wall[VERT_DISTANCE] == 2) {
        // C1-continuous convex corner snow cap joining adjacent 45° slope and flat plateau (prevents clipped flat shelves!)
        ivec4 wallXmY0 = texture(wallTex, texCoordXmY0);
        ivec4 wallXpY0 = texture(wallTex, texCoordXpY0);
        vec2 leftDiagUv = texCoordXmY0 - vec2(0.0, texelSize.y);
        vec2 rightDiagUv = texCoordXpY0 - vec2(0.0, texelSize.y);
        ivec4 wallXmYm = texture(wallTex, leftDiagUv);
        ivec4 wallXpYm = texture(wallTex, rightDiagUv);
        bool capLeft = (wallXmYm[DISTANCE] == 0 && wallXmYm[TYPE] != WALLTYPE_WATER && wallXmY0[DISTANCE] > 0 && wallX0Ym[DISTANCE] > 0);
        bool capRight = (wallXpYm[DISTANCE] == 0 && wallXpYm[TYPE] != WALLTYPE_WATER && wallXpY0[DISTANCE] > 0 && wallX0Ym[DISTANCE] > 0);
        if (capLeft || capRight) {
          float dCorner = 10.0;
          float snowCorner = 0.0;
          float slushCorner = 0.0;
          if (capRight) {
            float dR = (localX + localY <= 1.0) ? ((localY + 1.0 - localX) * 0.7071) : length(vec2(1.0 - localX, localY));
            if (dR < dCorner) {
              dCorner = dR;
              snowCorner = max(texture(waterTex, rightDiagUv)[SNOW], 0.0);
              slushCorner = clamp(texture(precipPhaseTex, rightDiagUv)[SURF_SLUSH], 0.0, 1.0);
            }
          }
          if (capLeft) {
            float dL = (localY <= localX) ? ((localY + localX) * 0.7071) : length(vec2(localX, localY));
            if (dL < dCorner) {
              dCorner = dL;
              snowCorner = max(texture(waterTex, leftDiagUv)[SNOW], 0.0);
              slushCorner = clamp(texture(precipPhaseTex, leftDiagUv)[SURF_SLUSH], 0.0, 1.0);
            }
          }
          float driftNoise = mix(0.86, 1.16, texture(noiseTex, vec2(fragCoord.x * 0.08, 0.25)).r);
          float slushCompact = mix(1.0, 0.72, slushCorner);
          float snowCornerNorm = clamp(snowCorner / fullWhiteSnowHeight, 0.0, 1.5);
          float effSnowH = clamp(pow(snowCornerNorm, 0.85) * 0.18, 0.0, 0.26) * driftNoise * slushCompact;
          if (effSnowH > 0.008 && dCorner < effSnowH + cellPx * 1.5) {
            float feather = max(cellPx * 1.1, 0.04);
            float snowEdge = (1.0 - smoothstep(max(effSnowH - feather, 0.0), effSnowH + feather, dCorner)) * smoothstep(0.015, 0.14, snowCornerNorm);
            if (snowEdge > 0.02) {
              vec3 drySnowCol = mix(vec3(0.74, 0.79, 0.86), vec3(0.86, 0.90, 0.96), smoothstep(0.0, max(effSnowH, 0.02), dCorner));
              vec3 wetSlushCol = mix(vec3(0.56, 0.62, 0.70), vec3(0.70, 0.76, 0.84), smoothstep(0.0, max(effSnowH, 0.02), dCorner));
              vec3 snowBlanketCol = mix(drySnowCol, wetSlushCol, slushCorner * 0.75);
              float newOp = 1.0 - (1.0 - opacity) * (1.0 - snowEdge);
              color = (color * opacity * (1.0 - snowEdge) + snowBlanketCol * snowEdge) / max(newOp, 1e-4);
              opacity = newOp;
            }
          }
        }
      }
    }
    float arrow = vectorField(base.xy, displayVectorField);

    if (arrow > 0.5) {
      fragmentColor = vec4(vec3(1., 1., 0.), 1.);
      return; // exit shader
    }

      // color.rg += vec2(arrow);
      // color.b -= arrow;
      // opacity += arrow;
      // lightIntensity += arrow;
    }
  }


  float scatering = clamp(map_range(abs(sunAngle), 75. * deg2rad, 90. * deg2rad, 0., 1.), 0., 1.); // how red the sunlight is

  vec3 finalLight = sunColor(scatering) * lightIntensity;


  if (fract(cursor.w) > 0.5) {                                               // enable flashlight
    vec2 vecFromMouse = cursor.xy - texCoord;
    vecFromMouse.x *= texelSize.y / texelSize.x;                             // aspect ratio correction to make it a circle
                                                                             // shadowLight += max(1. / (1.+length(vecFromMouse)*5.0),0.0); // point light
    shadowLight += max(cos(min(length(vecFromMouse) * 5.0, 2.)) * 1.0, 0.0); // smooth flashlight
  }

  vec3 ambientLight = texture(ambientLightTex, texCoord).rgb;

  onLight += ambientLight * 0.22 * pow(1. - clamp(-texCoord.y * 15., 0., 1.), 2.5);


  finalLight += vec3(shadowLight) + onLight;

  opacity += length(emittedLight);
  opacity = clamp(opacity, 0.0, 1.0);
  fragmentColor = vec4(max(color * finalLight, 0.) + emittedLight, opacity);

  drawCursor(cursor, view); // over everything else
}
