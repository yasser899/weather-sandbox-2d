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

vec4 base = vec4(0.0, 0.0, 0.0, 288.0), water = vec4(0.0), precipPhase = vec4(0.0);
ivec4 wall = ivec4(0);
float lightIntensity = 0.0;
float cellPx = 0.05;

vec3 color = vec3(0.0);
float opacity = 1.0;

vec3 emittedLight = vec3(0.); // pure light, like lightning

float shadowLight = 0.0;

vec3 onLight = vec3(0.0); // extra light that lights up objects, just like sunlight and shadowlight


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


// Physically authentic snowpack cross-section shading: luminous white powder crust, cool icy-blue subsurface scattering, basal compaction & wet slush
vec3 evalSnowPackColor(float snowCm, float slushAmt, float distFromTop, float relHeight, float slopeLit, float microGrain)
{
  float compactAmt = smoothstep(10.0, 60.0, snowCm);
  float topCrust = exp(-max(distFromTop, 0.0) * 5.2);
  float baseAO = smoothstep(0.0, 0.14, relHeight); // subtle natural contact shadow right where snow meets soil

  vec3 dryTop = vec3(0.99, 0.996, 1.0);
  vec3 drySub = vec3(0.84, 0.90, 0.97); // crisp winter sky-blue subsurface scatter (true snow albedo ~0.88)
  vec3 dryBase = vec3(0.68, 0.78, 0.90);
  vec3 compactBody = vec3(0.76, 0.84, 0.93);

  vec3 slushTop = vec3(0.76, 0.82, 0.89);
  vec3 slushBase = vec3(0.46, 0.54, 0.65);

  vec3 dryBody = mix(dryBase, drySub, smoothstep(0.0, 0.55, relHeight));
  dryBody = mix(dryBody, compactBody, compactAmt * 0.42);
  vec3 dryCol = mix(dryBody, dryTop, clamp(topCrust * 0.85 + smoothstep(0.70, 1.0, relHeight) * 0.30, 0.0, 1.0));
  vec3 wetCol = mix(slushBase, slushTop, clamp(topCrust * 0.72 + relHeight * 0.32, 0.0, 1.0));

  vec3 col = mix(dryCol, wetCol, clamp(slushAmt * 0.85, 0.0, 1.0));
  // Directional sunlight response on snowdrift slopes
  col *= mix(0.88, 1.07, clamp(slopeLit, 0.0, 1.0));
  col *= mix(0.90, 1.0, baseAO);
  // Delicate crystalline micro-texture and sunlit powder sparkle on dry snow crust
  float sunSparkleGate = smoothstep(0.28, 0.82, lightIntensity);
  float sparkle = smoothstep(0.89, 0.992, microGrain) * topCrust * (1.0 - slushAmt) * sunSparkleGate * 0.22;
  return col * mix(0.95, 1.04, microGrain) + vec3(sparkle);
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

  // Authentic terrain beneath snow: keep dirt/grass/rock real; only subtle damp soil rim & hairline contact frost at the very top edge
  float snowH = snowHeightInCells(surfSnowVal, surfSlush);
  float snowMask = 0.0;
  if (surfSnowVal > 0.002 && surfDepth < 0.45) {
    // Damp darkened soil directly beneath snowpack & melting slush
    float dampBand = (1.0 - smoothstep(0.0, 0.38, surfDepth)) * smoothstep(0.01, 0.60, surfSnowVal) * mix(0.28, 0.62, surfSlush);
    col *= mix(1.0, 0.64, dampBand);

    // Hairline physical contact interface at top 0.10 cells so snowpack seats seamlessly into rough grass/soil (no floating seam)
    float contactBand = 1.0 - smoothstep(0.0, max(cellPx * 0.9, 0.09), surfDepth);
    float flakeGrain = texture(noiseTex, vec2(fragCoord.x * 1.95, surfDepth * 2.4 + 0.17)).r;
    float thinCov = clamp(snowH / max(cellPx * 1.15, 0.022), 0.0, 1.0);
    float crystalDust = smoothstep(clamp(1.0 - thinCov * 1.18, 0.0, 0.92), clamp(1.0 - thinCov * 0.28, 0.06, 1.0), flakeGrain);
    snowMask = clamp(contactBand * mix(crystalDust * thinCov, 1.0, smoothstep(0.04, 0.16, snowH)), 0.0, 0.92);
    if (snowMask > 0.01) {
      vec3 frostCol = evalSnowPackColor(surfSnowVal, surfSlush, snowH, 0.08, 0.55, flakeGrain);
      col = mix(col, frostCol, snowMask);
    }
  }

  // Distinct scattered hailstones nestled directly into the terrain surface (wet ground gaps + crisp contact shadows)
  if (surfHail > 0.025 && surfDepth < 0.78) {
    float hailAmt = smoothstep(0.04, 1.85, surfHail);
    float hailBand = 1.0 - smoothstep(0.0, mix(0.12, 0.70, hailAmt), surfDepth);
    // Dampened ground beneath melting hailstones
    col *= mix(1.0, 0.66, hailAmt * hailBand * 0.62);

    float stoneLayer = 0.0;
    float stoneShade = 0.5;
    float stoneShadow = 0.0;
    float hBaseScale = mix(2.35, 1.35, smoothstep(0.40, 1.45, cellPx));
    for (int l = 0; l < 2; l++) {
      float sc = (l == 0) ? hBaseScale : (hBaseScale * 1.42);
      vec2 hg = vec2(fragCoord.x * sc + float(l) * 13.7, surfDepth * sc * 1.10 + float(l) * 7.3);
      vec2 hcid = floor(hg);
      vec2 hf = fract(hg) - 0.5;
      float hh1 = random2d(hcid * 1.37 + vec2(3.7, 8.9 + float(l) * 5.1));
      float hh2 = random2d(hcid * 2.13 + vec2(11.3, 2.1 + float(l) * 9.7));
      if (hh1 < mix(0.03, 0.82, hailAmt)) {
        vec2 off = vec2(hh2 - 0.5, hh1 - 0.5) * 0.26;
        vec2 sRel = hf - off;
        float stoneR = mix(0.17, 0.30, hh2) * mix(0.55, 1.12, hailAmt);
        float ang = atan(sRel.y, sRel.x) + hh1 * 6.28318;
        float lump = 1.0 + 0.14 * cos(3.0 * ang + hh2 * 6.28) + 0.08 * cos(5.0 * ang + hh1 * 6.28);
        float effR = length(sRel) / lump;
        float aa = clamp(cellPx * 0.16, 0.04, 0.12);
        float sh = (1.0 - smoothstep(stoneR * 0.42, stoneR + aa * 1.6, length(sRel + vec2(0.0, stoneR * 0.48)))) * hailBand;
        float st = (1.0 - smoothstep(stoneR * 0.38, stoneR + aa, effR)) * hailBand;
        if (st > stoneLayer) {
          stoneLayer = st;
          stoneShade = clamp(0.48 + sRel.y * 2.6 - sRel.x * 0.9, 0.0, 1.0);
        }
        stoneShadow = max(stoneShadow, sh);
      }
    }
    col *= mix(1.0, 0.56, stoneShadow * 0.65 * (1.0 - stoneLayer * 0.70));
    if (stoneLayer > 0.02) {
      vec3 iceCol = mix(vec3(0.68, 0.80, 0.94), vec3(0.98, 0.995, 1.0), stoneShade);
      col = mix(col, iceCol, stoneLayer * 0.96);
      onLight += vec3(0.86, 0.94, 1.0) * stoneLayer * (0.08 + 0.22 * lightIntensity);
    }
  }

  // Clear glassy freezing-rain glaze ice sheen (distinct from opaque white snow!)
  if (surfGlaze > 0.05 && surfDepth < 0.42 && snowMask < 0.85) {
    float glazeAmt = smoothstep(0.05, 1.3, surfGlaze) * (1.0 - smoothstep(0.0, 0.38, surfDepth)) * (1.0 - snowMask * 0.65);
    col = mix(col, col * 0.78 + vec3(0.20, 0.32, 0.44), glazeAmt * 0.52);
    float glazeGlint = pow(max(cos(sunAngle), 0.22), 1.15) * lightIntensity;
    onLight += vec3(0.82, 0.93, 1.0) * glazeAmt * (0.14 + 0.34 * glazeGlint);
  }

  // Wet-surface darkening, reflective basin puddles with expanding raindrop ripples, and animated downhill runoff streams
  if (surfDepth < 0.96 && snowMask < 0.88) {
    float wetness = clamp(smoothstep(10.0, 40.0, water[SOIL_MOISTURE]) * 0.72 + smoothstep(0.003, 0.075, airRainAbove) * 0.86 + surfRunoff * 1.0, 0.0, 1.0);
    wetness *= (1.0 - snowMask);
    if (wetness > 0.01) {
      float surfaceSkin = 1.0 - smoothstep(0.0, 0.90, surfDepth);
      col *= mix(1.0, 0.44, wetness * surfaceSkin);

      float topSheen = 1.0 - smoothstep(0.0, 0.52, surfDepth);
      float bareFactor = mix(1.36, 0.78, min(wallVeg / 60.0, 1.0));
      float sunGlint = pow(max(cos(sunAngle), 0.20), 1.25) * lightIntensity;
      float wetReflect = wetness * topSheen * bareFactor * (0.12 + 0.34 * sunGlint);
      onLight += vec3(0.70, 0.85, 1.0) * wetReflect;

      // Real standing puddles pooled in flatter terrain basins where SURF_RUNOFF collected
      float flatFactor = 1.0 - smoothstep(0.14, 0.54, slopeSteep);
      float puddleSupply = smoothstep(0.025, 0.28, surfRunoff) * 1.15 + smoothstep(20.0, 50.0, water[SOIL_MOISTURE]) * 0.55;
      float puddleMaskRaw = clamp(puddleSupply, 0.0, 1.0) * flatFactor * (1.0 - smoothstep(0.0, 0.70, surfDepth));
      if (puddleMaskRaw > 0.02) {
        float basinNoise = texture(noiseTex, vec2(fragCoord.x * 0.036, 0.19)).r;
        float puddleField = basinNoise + puddleMaskRaw * 0.68;
        float soakedRim = smoothstep(0.10, 0.30, puddleField) * (1.0 - smoothstep(0.30, 0.60, puddleField)) * puddleMaskRaw;
        col *= mix(1.0, 0.56, soakedRim * 0.88);
        float puddleMask = smoothstep(0.18, 0.52, puddleField) * puddleMaskRaw;
        if (puddleMask > 0.01) {
          float waterDepthGrad = smoothstep(0.0, 0.46, surfDepth);
          vec3 puddleDeep = mix(vec3(0.08, 0.20, 0.36), vec3(0.22, 0.44, 0.66), clamp(lightIntensity, 0.0, 1.0));
          vec3 puddleSky = mix(vec3(0.24, 0.44, 0.68), vec3(0.60, 0.80, 0.98), clamp(lightIntensity, 0.0, 1.0));
          vec3 puddleCol = mix(puddleSky, puddleDeep, waterDepthGrad * 0.55);
          float ripple = 0.0;
          if (airRainAbove > 0.003) {
            float rt = mod(iterNum, 4096.0) * 0.24;
            float r1 = sin(fragCoord.x * 11.5 - rt + basinNoise * 16.0) * sin(fragCoord.x * 6.2 + rt * 0.91);
            float r2 = sin(fragCoord.x * 18.0 + rt * 1.15 + basinNoise * 9.0);
            ripple = smoothstep(0.28, 0.90, r1 * 0.72 + r2 * 0.28) * smoothstep(0.003, 0.065, airRainAbove);
          }
          float slowShimmer = sin(fragCoord.x * 4.5 + mod(iterNum, 4096.0) * 0.04) * 0.04 + 0.04;
          col = mix(col, puddleCol, puddleMask * 0.92);
          onLight += vec3(0.80, 0.92, 1.0) * puddleMask * (0.18 + 0.34 * lightIntensity + ripple * 0.44 + slowShimmer);
        }
      }

      // Animated downhill water runoff streams/sheets cascading along actively wet slopes
      float slopeAbs = abs(slopeDir);
      if (slopeAbs > 0.10 && surfRunoff > 0.02 && surfDepth < 0.58) {
        float tFlow = mod(iterNum, 4096.0);
        float downhill = fragCoord.x * sign(slopeDir);
        float flowNoise = texture(noiseTex, vec2(fragCoord.x * 0.085, 0.61)).r;
        float speedScale = mix(0.24, 0.48, smoothstep(0.10, 0.70, slopeAbs));
        float w1 = sin(downhill * 9.0 - tFlow * speedScale + flowNoise * 6.28318);
        float w2 = sin(downhill * 19.0 - tFlow * (speedScale * 1.62) + 1.9);
        float w3 = sin(downhill * 31.0 - tFlow * (speedScale * 2.1) + flowNoise * 12.0);
        float streamBody = smoothstep(0.12, 0.82, w1 * 0.55 + w2 * 0.30 + w3 * 0.15);
        float foamCrest = smoothstep(0.72, 0.96, w1 * 0.50 + w2 * 0.50) * smoothstep(0.22, 0.72, slopeAbs);
        float skinBand = 1.0 - smoothstep(0.0, 0.54, surfDepth);
        float runoffAmt = smoothstep(0.02, 0.19, surfRunoff) * smoothstep(0.10, 0.58, slopeAbs);
        float runoff = streamBody * skinBand * runoffAmt;
        vec3 streamCol = mix(vec3(0.26, 0.48, 0.72), vec3(0.86, 0.95, 1.0), foamCrest * 0.72);
        col = mix(col, streamCol, runoff * 0.74);
        onLight += vec3(0.80, 0.92, 1.0) * (runoff * (0.16 + 0.30 * lightIntensity) + foamCrest * skinBand * runoffAmt * 0.28);
      }
    }
  }

  return col;
}

vec3 getWallColor(float depth)
{
  return getWallColorEx(depth, max(1.0 + depth, 0.0), 0.0, 0.0, 0.0, vec4(0.0), float(wall[VEGETATION]), water[SNOW]);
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

// Subtle slope-responsive raindrop micro-splashes strictly above wet ground during active rainfall
float evalGroundRainSplash(float localX, float localY, float surfY, vec2 surfN, bool leftSlope, bool rightSlope, float precip, float rainPhase)
{
  float hAbove = localY - surfY;
  float zoomScale = clamp(max(1.0, cellPx * 1.35), 1.0, 1.8);
  if (hAbove <= 0.0 || hAbove > 0.50 * zoomScale)
    return 0.0;

  float intensity = smoothstep(0.008, 0.22, precip) * rainPhase;
  if (intensity <= 0.01)
    return 0.0;

  float splashScale = 1.60;
  float gx = fragCoord.x * splashScale;
  float cid = floor(gx);
  float fx = fract(gx);

  float h1 = random2d(vec2(cid * 1.31, 4.71));
  float h2 = random2d(vec2(cid * 2.77, 9.13));
  float h3 = random2d(vec2(cid * 3.89, 1.97));
  if (h1 > mix(0.18, 0.78, intensity))
    return 0.0;

  float t = fract(mod(iterNum, 4096.0) * mix(0.044, 0.092, h2) + h3 * 7.13 + h1 * 3.71);
  if (t > 0.62)
    return 0.0;
  float tn = t / 0.62;

  float originX = mix(0.36, 0.64, h2);
  float xOff = (fx - originX) / splashScale;
  float hitSurfY = evalSlopeSurfY(localX - xOff, leftSlope, rightSlope);
  vec2 pLocal = vec2(xOff, localY - hitSurfY);
  vec2 surfT = vec2(surfN.y, -surfN.x);

  float maxHalfX = (min(originX, 1.0 - originX) - 0.10) / splashScale;
  float splash = 0.0;

  if (tn < 0.48) {
    float ct = tn / 0.48;
    float crownR = min(mix(0.018, 0.095 * zoomScale, ct), max(maxHalfX * 0.85, 0.03));
    float ringDist = abs(abs(dot(pLocal, surfT)) - crownR) + abs(dot(pLocal, surfN) - 0.028 * zoomScale * sin(ct * PI)) * 1.6;
    float ringW = clamp(max(0.020, cellPx * 0.90), 0.020, maxHalfX * 0.34);
    splash += (1.0 - smoothstep(ringW * 0.25, ringW * 1.45, ringDist)) * (1.0 - ct) * 0.62;
  }

  float dropR = clamp(max(0.020, cellPx * 0.85), 0.020, maxHalfX * 0.26);
  float arcFade = smoothstep(0.0, 0.14, tn) * (1.0 - smoothstep(0.50, 1.0, tn));
  for (int k = 0; k < 2; k++) {
    float sgn = (k == 0) ? -1.0 : 1.0;
    float spread = min(mix(0.055, 0.125, (k == 0) ? h2 : h3) * zoomScale, max(maxHalfX * 0.80, 0.03));
    float launch = min(mix(0.22, 0.38, (k == 0) ? h3 : h1) * zoomScale, 0.44 * zoomScale);
    vec2 dropOff = (surfN * launch + surfT * sgn * spread) * tn - vec2(0.0, 0.42 * zoomScale * tn * tn);
    if (dot(dropOff, surfN) > 0.0) {
      float d = length(pLocal - dropOff);
      splash += (1.0 - smoothstep(dropR * 0.3, dropR * 1.45, d)) * arcFade * 0.68;
    }
  }

  float fxEdge = smoothstep(0.0, 0.10, min(fx, 1.0 - fx));
  float topFade = 1.0 - smoothstep(0.36 * zoomScale, 0.50 * zoomScale, hAbove);
  return clamp(splash, 0.0, 1.0) * intensity * fxEdge * topFade;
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

  return max((1. / (0.05 + pow(max(T * 2.0, 1e-6), 3.))) - 0.005, 0.) * pow(max(intensity, 1e-6), 2.0); // fading out curve (NaN-safe on mobile GPUs)
}

vec3 displayLightning(vec2 pos, float lightningTime, float currentLightningIntensity)
{
  vec2 lightningTexCoord = texCoord;

  float lDx = fract(texCoord.x) - fract(pos.x);
  if (lDx > 0.5)
    lDx -= 1.0;
  else if (lDx < -0.5)
    lDx += 1.0;
  lightningTexCoord.x = lDx;

  float safePosY = max(pos.y, 0.05);
  lightningTexCoord.y -= safePosY;

  float scaleMult = 1. / safePosY; // 1.0 means lightning is as tall as the simheight

  lightningTexCoord.x *= scaleMult * aspectRatios[0] / lightningTexAspect;
  lightningTexCoord.y *= -scaleMult;

  lightningTexCoord.x += 0.5;                                                                                               // center lightning bolt

  if (lightningTexCoord.x < 0.01 || lightningTexCoord.x > 0.99 || lightningTexCoord.y < 0.01 || lightningTexCoord.y > 0.99) // prevent edge effect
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
    currentLightningIntensity = min(max(currentLightningIntensity, 0.0) * mainBoltBrightness, 40000.0);
  } else {
    currentLightningIntensity = leaderBrightness;
  }

  pixVal -= brightnessThreshold;

  pixVal = max(pixVal, 0.0);

  pixVal = min(pixVal * currentLightningIntensity, 40.0);

  const vec3 lightningCol = vec3(0.70, 0.57, 1.0); // 0.584, 0.576, 1.0

  vec3 outputColor = clamp(pixVal * lightningCol, vec3(0.0), vec3(40.0));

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

  float cloudwater = clamp(sanitizeFloat(water[CLOUD], 0.0), 0.0, MAX_CLOUD_WATER);
  float precip = clamp(sanitizeFloat(water[PRECIPITATION], 0.0), 0.0, MAX_PRECIP_FIELD);
  float smokeW = clamp(sanitizeFloat(water[SMOKE], 0.0), 0.0, MAX_SMOKE_VAL);

  // Precompute smooth phase weights so cloud/precip shaft tinting and particles share one continuous blend
  float airTempK = clamp(potentialToRealT(sanitizeFloat(base[TEMPERATURE], 288.0)), MIN_AIR_REAL_T, MAX_AIR_REAL_T);
  float TwC = KtoC(wetBulbTempK(airTempK, clamp(sanitizeFloat(water[TOTAL], 0.0), 0.0, MAX_TOTAL_WATER)));
  vec4 safePhase = max(sanitizeVec4(precipPhase, vec4(0.0)), vec4(0.0));
  float pSum = safePhase.r + safePhase.g + safePhase.b + safePhase.a;
  float phaseBlend = smoothstep(0.0001, 0.0025, pSum);
  float fbRain = smoothstep(-0.3, 2.0, TwC);
  float fbSnow = 1.0 - fbRain;
  float invP = (pSum > 1e-6) ? (1.0 / pSum) : 0.0;
  float wRain = mix(fbRain, safePhase[PHASE_RAIN] * invP, phaseBlend);
  float wSnow = mix(fbSnow, safePhase[PHASE_SNOW] * invP, phaseBlend);
  float wPellet = mix(0.0, safePhase[PHASE_PELLET] * invP, phaseBlend);
  float wHail = mix(0.0, safePhase[PHASE_HAIL] * invP, phaseBlend);

  // Original luminous cloud shading & density curve (seamless merging, no dark artificial borders)
  vec3 cloudCol = vec3(1.0 / (cloudwater * 0.005 + 1.0)); // 0.10 white to black
  float cloudDensity = max(cloudwater * 13.6, 0.0);

  // Subtle translucent precipitation curtain (cool slate-blue for rain/hail, pale silver for snow; never stark white cone)
  float precipDensity = precip * 0.42;
  float totalDensity = cloudDensity + precipDensity;

  vec3 precipShaftCol = mix(vec3(0.54, 0.63, 0.74), vec3(0.76, 0.81, 0.88), clamp(wSnow, 0.0, 1.0));
  float precipWeight = totalDensity > 1e-5 ? (precipDensity / totalDensity) : 0.0;
  vec3 baseAirCol = mix(cloudCol, precipShaftCol, precipWeight);

  float cloudOpacity = clamp(1.0 - (1.0 / (1.0 + totalDensity)), 0.0, 1.0);

  float opacity = 0.0;
  vec3 color = vec3(0.0);

  if (smokeW > 0.0) {
    const vec3 smokeThinCol = vec3(0.8, 0.51, 0.26);
    const vec3 smokeThickCol = vec3(0., 0., 0.);

    float smokeOpacity = clamp(1. - (1. / (smokeW + 1.)), 0.0, 1.0);
    float fireIntensity = (smokeW > 4.0) ? clamp((smokeOpacity - 0.8) * 25., 0.0, 1.0) : 0.0;

    vec3 fireCol = fireIntensity > 0.0 ? (hsv2rgb(vec3(fireIntensity * 0.008, 0.98, 5.0)) * 1.0) : vec3(0.0); // 1.0, 0.7, 0.0

    vec3 smokeOrFireCol = mix(mix(smokeThinCol, smokeThickCol, smokeOpacity), fireCol, fireIntensity);

    shadowLight += fireIntensity * 2.5;                                                                             // 1.5

    opacity = 1. - (1. - smokeOpacity) * (1. - cloudOpacity);                                                       // alpha blending
    color = opacity > 0.0 ? ((smokeOrFireCol * smokeOpacity / opacity) + (baseAirCol * cloudOpacity * (1. - smokeOpacity) / opacity)) : vec3(0.0); // color blending
  } else {
    opacity = cloudOpacity;
    color = cloudOpacity > 0.0 ? baseAirCol : vec3(0.0);
  }

  // Subtle continuous atmospheric precipitation veil beneath actively precipitating clouds
  // (All individual raindrops, snowflakes, sleet, graupel, and hailstones are rendered by the real GPU particle simulation)
  if (precip > 0.006) {
    float shaftFade = smoothstep(0.006, 0.075, precip) * (1.0 - smoothstep(0.18, 0.95, cloudwater) * 0.55);
    float windShear = clamp(base[VX] * 8.5, -1.2, 1.2);
    float streakCoord = (fragCoord.x - fragCoord.y * windShear) * 0.085;
    float sLo = texture(noiseTex, vec2(streakCoord, 0.31)).r;
    float sHi = texture(noiseTex, vec2(streakCoord * 2.4 + 0.37, 0.77)).r;
    float veilTex = mix(0.65, 1.22, sLo * 0.65 + sHi * 0.35);

    vec3 rainVeil = vec3(0.52, 0.63, 0.76);
    vec3 snowVeil = vec3(0.78, 0.84, 0.92);
    vec3 hailVeil = vec3(0.58, 0.68, 0.80);
    vec3 veilCol = rainVeil * wRain + snowVeil * wSnow + mix(rainVeil, snowVeil, 0.55) * wPellet + hailVeil * wHail;
    float vSum = max(wRain + wSnow + wPellet + wHail, 1e-4);
    veilCol /= vSum;

    float veilAmt = clamp(smoothstep(0.008, 0.38, precip) * 0.26 * veilTex * shaftFade, 0.0, 0.34);
    if (veilAmt > 0.002) {
      float newOp = 1.0 - (1.0 - opacity) * (1.0 - veilAmt);
      color = (color * opacity * (1.0 - veilAmt) + veilCol * veilAmt) / max(newOp, 1e-4);
      opacity = newOp;
    }
  }

  vec4 lightningData = texture(lightningDataTex, vec2(0.5));
  float lightningIntensityParam = sanitizeFloat(lightningData[INTENSITY], 0.0);
  if (lightningIntensityParam > 0.0) {
    float lightningStartIterNum = lightningData[START_ITERNUM];
    float lightningTime = calcLightningTime(lightningStartIterNum);
    if (lightningTime >= 0.0 && lightningTime < 25.0) {
      vec2 lightningPos = lightningData.xy;
      float currentLightningIntensity = lightningIntensityOverTime(lightningTime, lightningPos, lightningIntensityParam);

      if (lightningIntensityParam > 1.0) { // CG
        emittedLight += min(displayLightning(lightningPos, lightningTime, currentLightningIntensity), vec3(40.0));
        emittedLight /= 1. + cloudDensity * 100.0;
      }

#define lightningOnLightBrightness 0.004 // 0.002

      vec2 dist = vec2(absHorizontalDist(lightningPos.x, texCoord.x), max((abs(lightningPos.y / 2. - texCoord.y) - 0.1), 0.));
      dist.x *= aspectRatios[0];
      float lightningOnLight = lightningOnLightBrightness / (dot(dist, dist) + 0.03);
      lightningOnLight *= currentLightningIntensity;
      onLight += vec3(clamp(sanitizeFloat(lightningOnLight, 0.0), 0.0, 2.5));
    }
  }

  return vec4(color, opacity);
}

vec4 getAirColor(vec2 fragCoordIn)
{
  vec2 bndFragCoord = vec2(fragCoordIn.x, clamp(fragCoordIn.y, 0., resolution.y)); // bound y within range
  vec2 bndUv = wrapSimUv(bndFragCoord * texelSize);
  bilerpWallVisBoth(baseTex, waterTex, wallTex, bndFragCoord, base, water);
  wall = texture(wallTex, bndUv);
  precipPhase = (water[PRECIPITATION] > 0.002) ? bilerpWallVis(precipPhaseTex, wallTex, bndFragCoord) : vec4(0.0);
  lightIntensity = clamp(sanitizeFloat(texture(lightTex, bndUv)[0], 0.0) / standardSunBrightness, 0.0, 4.0);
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
  onLight = vec3(0.0);

  if (texCoord.y < 0.) {                           // < texelSize.y below simulation area
    vec2 bndFragCoord = vec2(fragCoord.x, 0.0);
    vec2 surfUv0 = vec2(fract(texCoord.x), texelSize.y * 0.5);
    vec2 surfUv0L = vec2(fract(texCoord.x - texelSize.x), texelSize.y * 0.5);
    vec2 surfUv0R = vec2(fract(texCoord.x + texelSize.x), texelSize.y * 0.5);
    vec2 airUv0 = vec2(fract(texCoord.x), texelSize.y * 1.5);
    wall = texture(wallTex, surfUv0);
    ivec4 wallL0 = texture(wallTex, surfUv0L);
    ivec4 wallR0 = texture(wallTex, surfUv0R);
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
    float snowL0 = (wallL0[VERT_DISTANCE] == 0) ? max(texture(waterTex, surfUv0L)[SNOW], 0.0) : snowC0;
    float snowR0 = (wallR0[VERT_DISTANCE] == 0) ? max(texture(waterTex, surfUv0R)[SNOW], 0.0) : snowC0;
    float fx0 = fract(fragCoord.x);
    float surfSnow0 = (fx0 < 0.5) ? mix(snowL0, snowC0, fx0 + 0.5) : mix(snowC0, snowR0, fx0 - 0.5);

    float depth = float(-wall[VERT_DISTANCE]) - fragCoord.y; // -1.0?

    color = getWallColorEx(depth, max(1.0 + depth, 0.0), slopeSteep0, clamp(slopeGrad0, -1.0, 1.0), airRain0, surfState0, float(wall[VEGETATION]), surfSnow0);

    lightIntensity = clamp(sanitizeFloat(texture(lightTex, vec2(fract(texCoord.x), texelSize.y))[0], 0.0) / standardSunBrightness, 0.0, 4.0); // sample lowest part of sim area
    lightIntensity *= pow(0.5, -fragCoord.y);                                                     // 0.5 should be same as in lightingshader deeper is darker

  } else {
    vec2 bndFragCoord = vec2(fragCoord.x, clamp(fragCoord.y, 0., resolution.y)); // bound y within range
    vec2 bndUv = wrapSimUv(bndFragCoord * texelSize);
    bilerpWallVisBoth(baseTex, waterTex, wallTex, bndFragCoord, base, water);
    wall = texture(wallTex, bndUv);
    lightIntensity = clamp(sanitizeFloat(texture(lightTex, bndUv)[0], 0.0) / standardSunBrightness, 0.0, 4.0);

    float realTemp = clamp(potentialToRealT(sanitizeFloat(base[TEMPERATURE], 288.0)), MIN_AIR_REAL_T, MAX_AIR_REAL_T);

    // fragmentColor = vec4(vec3(light),1); return; // View light texture for debugging

    if (wall[DISTANCE] == 0) { // is wall
                               // color = getWallColor(texCoord);

      ivec4 wallXmY0 = texture(wallTex, wrapSimUv(texCoordXmY0));
      ivec4 wallXpY0 = texture(wallTex, wrapSimUv(texCoordXpY0));
      vec4 surfState = (wall[VERT_DISTANCE] >= -1) ? texture(precipPhaseTex, bndUv) : vec4(0.0);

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

          // Runway hairline contact frost (real rising snowpack renders directly above on the runway surface)
          float runwaySnow = clamp(snowHeightInCells(water[SNOW], surfState[SURF_SLUSH]) * 4.5, 0.0, 1.0) * (1.0 - smoothstep(0.0, 0.14, surfDepthR));
          vec3 rSnowCol = mix(vec3(0.93, 0.96, 1.0), vec3(0.76, 0.82, 0.89), clamp(surfState[SURF_SLUSH], 0.0, 1.0) * 0.72);
          color = mix(color, rSnowCol, runwaySnow * 0.85);
          float glazeR = smoothstep(0.08, 1.8, surfState[SURF_GLAZE]) * (1.0 - smoothstep(0.0, 0.28, surfDepthR)) * (1.0 - runwaySnow * 0.7);
          if (glazeR > 0.01) {
            color = mix(color, vec3(0.45, 0.62, 0.78), glazeR * 0.35);
            onLight += vec3(0.84, 0.93, 1.0) * glazeR * (0.14 + 0.36 * lightIntensity);
          }
          if (runwaySnow < 0.7) {
            vec2 uvUpR = wrapSimUv(texCoordX0Yp);
            vec4 phaseAboveR = texture(precipPhaseTex, uvUpR);
            float pSumR = phaseAboveR.r + phaseAboveR.g + phaseAboveR.b + phaseAboveR.a;
            float fbRainR = smoothstep(CtoK(-0.4), CtoK(1.8), potentialToRealT(texture(baseTex, uvUpR)[TEMPERATURE], uvUpR.y));
            float rFracR = (pSumR > 1e-6) ? (phaseAboveR[PHASE_RAIN] / pSumR) : fbRainR;
            float airRainR = texture(waterTex, uvUpR)[PRECIPITATION] * mix(fbRainR, rFracR, smoothstep(0.0001, 0.0025, pSumR));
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
          vec2 uvUpA = wrapSimUv(texCoordX0Yp);
          vec4 phaseAbove = texture(precipPhaseTex, uvUpA);
          float pSumA = phaseAbove.r + phaseAbove.g + phaseAbove.b + phaseAbove.a;
          float fbRainA = smoothstep(CtoK(-0.4), CtoK(1.8), potentialToRealT(texture(baseTex, uvUpA)[TEMPERATURE], uvUpA.y));
          float rFracA = (pSumA > 1e-6) ? (phaseAbove[PHASE_RAIN] / pSumA) : fbRainA;
          airRainAbove = texture(waterTex, uvUpA)[PRECIPITATION] * mix(fbRainA, rFracA, smoothstep(0.0001, 0.0025, pSumA));

          // Interpolate surface snow across diagonal slope neighbors so wall snow skin never steps abruptly
          vec2 lUv = wrapSimUv(texCoordXmY0);
          if (wallXmY0[VERT_DISTANCE] != 0) {
            if (texture(wallTex, wrapSimUv(texCoordXmY0 + vec2(0.0, texelSize.y)))[VERT_DISTANCE] == 0)
              lUv = wrapSimUv(texCoordXmY0 + vec2(0.0, texelSize.y));
            else if (texture(wallTex, wrapSimUv(texCoordXmY0 - vec2(0.0, texelSize.y)))[VERT_DISTANCE] == 0)
              lUv = wrapSimUv(texCoordXmY0 - vec2(0.0, texelSize.y));
          }
          vec2 rUv = wrapSimUv(texCoordXpY0);
          if (wallXpY0[VERT_DISTANCE] != 0) {
            if (texture(wallTex, wrapSimUv(texCoordXpY0 + vec2(0.0, texelSize.y)))[VERT_DISTANCE] == 0)
              rUv = wrapSimUv(texCoordXpY0 + vec2(0.0, texelSize.y));
            else if (texture(wallTex, wrapSimUv(texCoordXpY0 - vec2(0.0, texelSize.y)))[VERT_DISTANCE] == 0)
              rUv = wrapSimUv(texCoordXpY0 - vec2(0.0, texelSize.y));
          }
          float snC = max(texture(waterTex, bndUv)[SNOW], 0.0);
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

        vec4 baseX0Yp = texture(baseTex, wrapSimUv(texCoordX0Yp));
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
        ivec4 wallX0YmW = texture(wallTex, wrapSimUv(texCoordX0Ym));
        float localX = fract(fragCoord.x);
        float localY = fract(fragCoord.y);

        if (wallXmY0[DISTANCE] == 0 && wallXmY0[TYPE] != WALLTYPE_WATER && (fragCoord.y < 1. || wallX0YmW[TYPE] != WALLTYPE_WATER)) { // wall to the left and below
          if (localX + localY < 1.0) {
            opacity = 1.0;
            water = texture(waterTex, bndUv);
            color = getWallColor(float(-wall[VERT_DISTANCE]) - localY);
            shadowLight = minShadowLight;
          }
        }
        if (wallXpY0[DISTANCE] == 0 && wallXpY0[TYPE] != WALLTYPE_WATER && (fragCoord.y < 1. || wallX0YmW[TYPE] != WALLTYPE_WATER)) { // wall to the right and below
          if (localY - localX < 0.0) {
            opacity = 1.0;
            water = texture(waterTex, bndUv);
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

        vec3 rainbowCol = spectral_zucconi(waveLength) * min(pow(max(lightIntensity, 1e-6), 2.0) * 1.9, 1.0) * min(water[PRECIPITATION] * 3.0, 1.0) * liquidRainFactor * 0.7;

        emittedLight += rainbowCol;
        opacity = max(opacity - length(rainbowCol), 0.); // remove some white rain to prevent overbrightening and increase color saturation
      }

      if (wall[VERT_DISTANCE] >= 0 && wall[VERT_DISTANCE] < 10) { // near surface
        float localX = fract(fragCoord.x);
        float localY = fract(fragCoord.y);
        ivec4 wallX0Ym = texture(wallTex, wrapSimUv(texCoordX0Ym));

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
        ivec4 wallXmY0 = texture(wallTex, wrapSimUv(texCoordXmY0));
        ivec4 wallXpY0 = texture(wallTex, wrapSimUv(texCoordXpY0));
        bool leftSlope = (wallXmY0[DISTANCE] == 0 && wall[TYPE] != WALLTYPE_WATER);
        bool rightSlope = (wallXpY0[DISTANCE] == 0 && wall[TYPE] != WALLTYPE_WATER);
        float airPrecipCell = max(water[PRECIPITATION], 0.0);
        vec4 surfStateBelow = texture(precipPhaseTex, wrapSimUv(texCoordX0Ym)); // [GLAZE, SLUSH, HAIL, RUNOFF]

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
          ivec4 wallXmYm = texture(wallTex, wrapSimUv(texCoordXmY0 - vec2(0.0, texelSize.y)));
          ivec4 wallXpYm = texture(wallTex, wrapSimUv(texCoordXpY0 - vec2(0.0, texelSize.y)));
          if (texture(wallTex, wrapSimUv(texCoordXmY0 - vec2(texelSize.x, 0.0)))[DISTANCE] == 0 && wallXmY0[DISTANCE] > 0 && wallXmYm[DISTANCE] == 0) {
            dSnowSurf = min(dSnowSurf, (localX + localY) * 0.7071);
          }
          if (texture(wallTex, wrapSimUv(texCoordXpY0 + vec2(texelSize.x, 0.0)))[DISTANCE] == 0 && wallXpY0[DISTANCE] > 0 && wallXpYm[DISTANCE] == 0) {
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
          vec4 surfaceWater = texture(waterTex, wrapSimUv(texCoordX0Ym));          // snow on land below
          float snowC = max(surfaceWater[SNOW], 0.0);
          surfaceSnow = snowC;

          if (wallX0Ym[TYPE] == WALLTYPE_LAND || wallX0Ym[TYPE] == WALLTYPE_URBAN) {
            vec4 treeColor = surfaceTexture(FOREST, vec2(treeTexCoordX, treeTexCoordY));
            vec4 vegetationCol = mix(treeColor, vec4(dryGrassCol, 1.), max(0.5 - surfaceWater[SOIL_MOISTURE] * (0.5 / fullGreenSoilMoisture), 0.) * treeColor.a); // green to brown
            texCol = mix(vegetationCol, surfaceTexture(SNOW_FOREST, vec2(treeTexCoordX, treeTexCoordY)), min(snowC / fullWhiteSnowHeight, 1.0));
            if (texCol.a <= 0.5)
              texCol = vec4(0.0);
          }
        } else if (wallX0Ym[TYPE] == WALLTYPE_FIRE) {
          texCol = surfaceTexture(FIRE_FOREST, vec2(treeTexCoordX, treeTexCoordY));
          if (texCol.a <= 0.5)
            texCol = vec4(0.0);
        }
        if (texCol.a > 0.08) { // smooth anti-aliased blending for trees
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

        // Subtle slope-responsive rain splashes & hail impact flecks strictly above ground
        float splashSnowAtten = 1.0 - smoothstep(1.0, 4.5, surfaceSnow) * (1.0 - clamp(surfStateBelow[SURF_SLUSH], 0.0, 1.0));
        float splashPhaseGate = 1.0 - smoothstep(0.20, 0.35, snowShareG);
        if (airRainCell > 0.010 && snowShareG < 0.35 && wallX0Ym[TYPE] != WALLTYPE_WATER && splashSnowAtten * splashPhaseGate > 0.02) {
          float splash = evalGroundRainSplash(localX, localY, surfY, surfN, leftSlope, rightSlope, airRainCell, splashSnowAtten * splashPhaseGate);
          if (splash > 0.005) {
            float splashAlpha = clamp(splash * 0.72, 0.0, 0.80);
            vec3 splashTint = mix(vec3(0.70, 0.80, 0.92), vec3(0.92, 0.97, 1.0), clamp(lightIntensity, 0.0, 1.0));
            float newOp = 1.0 - (1.0 - opacity) * (1.0 - splashAlpha);
            color = (color * opacity * (1.0 - splashAlpha) + splashTint * splashAlpha) / max(newOp, 1e-4);
            opacity = newOp;
          }
        }
        if (airHailCell > 0.008 && wallX0Ym[TYPE] != WALLTYPE_WATER) {
          float hBounce = evalGroundRainSplash(localX, localY, surfY, surfN, leftSlope, rightSlope, airHailCell * 1.65, 1.0);
          if (hBounce > 0.008) {
            float hAlpha = clamp(hBounce * 0.78, 0.0, 0.84);
            vec3 hTint = mix(vec3(0.76, 0.86, 0.96), vec3(0.98, 0.995, 1.0), clamp(lightIntensity, 0.0, 1.0));
            float newOp = 1.0 - (1.0 - opacity) * (1.0 - hAlpha);
            color = (color * opacity * (1.0 - hAlpha) + hTint * hAlpha) / max(newOp, 1e-4);
            opacity = newOp;
          }
        }

        // draw 45° slopes (overwrites anything below the diagonal surface boundary cleanly, reading true slope wall cell)
        if (leftSlope) { // wall to the left (slopes downhill to the right)
          if (localX + localY < 1.0) {
            opacity = 1.0;
            water = texture(waterTex, wrapSimUv(texCoordXmY0));
            vec4 slopeSurfState = texture(precipPhaseTex, wrapSimUv(texCoordXmY0));
            float slopeSurfDepth = (1.0 - localX - localY) * 0.7071;
            color = getWallColorEx(slopeSurfDepth - 1.0, slopeSurfDepth, 0.55, 0.7071, airRainCell, slopeSurfState, float(wallXmY0[VEGETATION]), max(water[SNOW], 0.0));
            shadowLight = minShadowLight; // fire should not light ground
          }
        }
        if (rightSlope) { // wall to the right (slopes downhill to the left)
          if (localY - localX < 0.0) {
            opacity = 1.0;
            water = texture(waterTex, wrapSimUv(texCoordXpY0));
            vec4 slopeSurfState = texture(precipPhaseTex, wrapSimUv(texCoordXpY0));
            float slopeSurfDepth = (localX - localY) * 0.7071;
            color = getWallColorEx(slopeSurfDepth - 1.0, slopeSurfDepth, 0.55, -0.7071, airRainCell, slopeSurfState, float(wallXpY0[VEGETATION]), max(water[SNOW], 0.0));
            shadowLight = minShadowLight; // fire should not light ground
          }
        }
      }

      // Unified multi-cell physical snowpack renderer (grows seamlessly from 1st snowflake up to 3.4+ cells tall across flat ground, 45° slopes, valleys & crests)
      if (wall[VERT_DISTANCE] >= 1 && wall[VERT_DISTANCE] <= 4) {
        vec2 underSurfUv = wrapSimUv(vec2(texCoord.x, texCoord.y - float(wall[VERT_DISTANCE]) * texelSize.y));
        ivec4 underWall = texture(wallTex, underSurfUv);
        if (underWall[DISTANCE] == 0 && underWall[VERT_DISTANCE] == 0 && underWall[TYPE] != WALLTYPE_WATER && underWall[TYPE] != WALLTYPE_FIRE) {
          float snowC = max(sanitizeFloat(texture(waterTex, underSurfUv)[SNOW], 0.0), 0.0);
          float slushC = clamp(sanitizeFloat(texture(precipPhaseTex, underSurfUv)[SURF_SLUSH], 0.0), 0.0, 1.0);

          float snowL = snowC;
          float slushL = slushC;
          float dyL = 0.0;
          bool hasL = false;
          for (int dy = -1; dy <= 1; dy++) {
            vec2 lUv = wrapSimUv(vec2(underSurfUv.x - texelSize.x, underSurfUv.y + float(dy) * texelSize.y));
            ivec4 lW = texture(wallTex, lUv);
            if (lW[VERT_DISTANCE] == 0 && lW[TYPE] != WALLTYPE_WATER && lW[TYPE] != WALLTYPE_FIRE) {
              snowL = max(sanitizeFloat(texture(waterTex, lUv)[SNOW], snowC), 0.0);
              slushL = clamp(sanitizeFloat(texture(precipPhaseTex, lUv)[SURF_SLUSH], slushC), 0.0, 1.0);
              vec2 lUp = wrapSimUv(lUv + vec2(0.0, texelSize.y));
              bool lRamp = (texture(wallTex, wrapSimUv(lUp - vec2(texelSize.x, 0.0)))[DISTANCE] == 0 ||
                            texture(wallTex, wrapSimUv(lUp + vec2(texelSize.x, 0.0)))[DISTANCE] == 0);
              dyL = float(dy) + (lRamp ? 0.5 : 0.0);
              hasL = true;
              break;
            }
          }
          float snowR = snowC;
          float slushR = slushC;
          float dyR = 0.0;
          bool hasR = false;
          for (int dy = -1; dy <= 1; dy++) {
            vec2 rUv = wrapSimUv(vec2(underSurfUv.x + texelSize.x, underSurfUv.y + float(dy) * texelSize.y));
            ivec4 rW = texture(wallTex, rUv);
            if (rW[VERT_DISTANCE] == 0 && rW[TYPE] != WALLTYPE_WATER && rW[TYPE] != WALLTYPE_FIRE) {
              snowR = max(sanitizeFloat(texture(waterTex, rUv)[SNOW], snowC), 0.0);
              slushR = clamp(sanitizeFloat(texture(precipPhaseTex, rUv)[SURF_SLUSH], slushC), 0.0, 1.0);
              vec2 rUp = wrapSimUv(rUv + vec2(0.0, texelSize.y));
              bool rRamp = (texture(wallTex, wrapSimUv(rUp - vec2(texelSize.x, 0.0)))[DISTANCE] == 0 ||
                            texture(wallTex, wrapSimUv(rUp + vec2(texelSize.x, 0.0)))[DISTANCE] == 0);
              dyR = float(dy) + (rRamp ? 0.5 : 0.0);
              hasR = true;
              break;
            }
          }

          if (snowC > 0.002 || snowL > 0.002 || snowR > 0.002) {
            vec2 row1Uv = wrapSimUv(underSurfUv + vec2(0.0, texelSize.y));
            bool ls = (texture(wallTex, wrapSimUv(row1Uv - vec2(texelSize.x, 0.0)))[DISTANCE] == 0);
            bool rs = (texture(wallTex, wrapSimUv(row1Uv + vec2(texelSize.x, 0.0)))[DISTANCE] == 0);
            float bareSurfY = 0.0;
            float bareCenterY = (ls || rs) ? 0.5 : 0.0;
            if (ls && !rs) {
              bareSurfY = 1.0 - localX;
            } else if (rs && !ls) {
              bareSurfY = localX;
            } else if (ls && rs) {
              bareSurfY = max(1.0 - localX, localX);
            }

            float yRel = float(wall[VERT_DISTANCE] - 1) + localY;
            float yAboveBare = yRel - bareSurfY;
            if (yAboveBare >= 0.0) {
              float hL = snowHeightInCells(snowL, slushL);
              float hC = snowHeightInCells(snowC, slushC);
              float hR = snowHeightInCells(snowR, slushR);

              float snowInterp = (localX < 0.5) ? mix(snowL, snowC, localX + 0.5) : mix(snowC, snowR, localX - 0.5);
              float slushInterp = (localX < 0.5) ? mix(slushL, slushC, localX + 0.5) : mix(slushC, slushR, localX - 0.5);
              float snowH_raw = snowHeightInCells(snowInterp, slushInterp);

              // Smooth world-space top surface draped over terrain (eliminates 45° step kinks while preserving exact per-flake mounds!)
              float topC = bareCenterY + hC;
              float topL = hasL ? (dyL + hL) : topC;
              float topR = hasR ? (dyR + hR) : topC;
              // Quadratic B-spline through (L, C, R): C1-continuous across every column boundary!
              float t = localX;
              float wL = 0.5 * (1.0 - t) * (1.0 - t);
              float wC = 0.5 + t - t * t;
              float wR = 0.5 * t * t;
              float smoothTopWorld = wL * topL + wC * topC + wR * topR;
              float smoothHAboveBare = max(smoothTopWorld - bareSurfY, 0.0);
              // Blend seamlessly from exact bare-hugging dusting (1st flakes) to C1-smooth draped snowpack (>= 0.12 cells)
              float snowH = mix(snowH_raw, smoothHAboveBare, smoothstep(0.03, 0.20, max(snowH_raw, smoothHAboveBare)));

              float microRelief = (texture(noiseTex, vec2(fragCoord.x * 0.34, 0.37)).r - 0.5) * 0.022 * smoothstep(0.0, 0.12, snowH);
              float effTop = max(snowH + microRelief, 0.0);
              float aa = max(cellPx * 0.88, 0.014);

              if (effTop > 0.0005 && yAboveBare <= effTop + aa * 1.45) {
                float snowMask = 0.0;
                if (snowH >= aa * 1.25) {
                  // Solid physically rising snowpack cross-section (zero fade-in threshold or timer!)
                  snowMask = 1.0 - smoothstep(max(effTop - aa, 0.0), effTop + aa, yAboveBare);
                } else {
                  // First individual landed snowflakes: crisp micro-crystals resting directly on the terrain surface
                  float thinBand = 1.0 - smoothstep(0.0, max(effTop + aa, cellPx * 1.15), yAboveBare);
                  float flakeCov = clamp(snowH / max(aa * 1.25, 0.018), 0.0, 1.0);
                  float crystalNoise = texture(noiseTex, vec2(fragCoord.x * 2.15, yAboveBare * 3.2 + 0.23)).r;
                  float microSpecks = smoothstep(clamp(1.0 - flakeCov * 1.24, 0.0, 0.94), clamp(1.0 - flakeCov * 0.24, 0.05, 1.0), crystalNoise);
                  snowMask = clamp(thinBand * mix(microSpecks * (0.40 + 0.60 * flakeCov), 1.0, flakeCov * flakeCov), 0.0, 1.0);
                }

                if (snowMask > 0.01) {
                  // Exact analytic derivative of C1-smooth snow surface for realistic drift lighting
                  float dTopDx = (t - 1.0) * topL + (1.0 - 2.0 * t) * topC + t * topR;
                  vec2 snowN = normalize(vec2(-dTopDx, 1.0));
                  vec2 sunDir2D = normalize(vec2(sin(sunAngle), max(cos(sunAngle), 0.16)));
                  float slopeLit = clamp(dot(snowN, sunDir2D) * 0.52 + 0.48, 0.0, 1.0);

                  float distFromTop = max(effTop - yAboveBare, 0.0);
                  float relH = clamp(yAboveBare / max(effTop, 0.02), 0.0, 1.0);
                  float microGrain = texture(noiseTex, vec2(fragCoord.x * 0.52, yAboveBare * 0.85)).r;
                  vec3 snowCol = evalSnowPackColor(snowInterp, slushInterp, distFromTop, relH, slopeLit, microGrain);

                  float newOp = 1.0 - (1.0 - opacity) * (1.0 - snowMask);
                  color = (color * opacity * (1.0 - snowMask) + snowCol * snowMask) / max(newOp, 1e-4);
                  opacity = newOp;
                  if (snowMask > 0.5) {
                    shadowLight = minShadowLight;
                  }
                  if (slushInterp > 0.14 && distFromTop < 0.22) {
                    onLight += vec3(0.76, 0.86, 0.98) * snowMask * slushInterp * (1.0 - smoothstep(0.0, 0.22, distFromTop)) * (0.04 + 0.14 * lightIntensity);
                  }
                }
              }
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


  if (fract(cursor.w) > 0.5) {                                               // enable flashlight (wrapped seamlessly across u = 0 / 1)
    vec2 vecFromMouse = vec2(absHorizontalDist(cursor.x, texCoord.x), cursor.y - texCoord.y);
    vecFromMouse.x *= texelSize.y / texelSize.x;                             // aspect ratio correction to make it a circle
                                                                             // shadowLight += max(1. / (1.+length(vecFromMouse)*5.0),0.0); // point light
    shadowLight += max(cos(min(length(vecFromMouse) * 5.0, 2.)) * 1.0, 0.0); // smooth flashlight
  }

  vec3 ambientLight = texture(ambientLightTex, vec2(fract(texCoord.x), clamp(texCoord.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5))).rgb;
  if (any(isnan(ambientLight)) || any(isinf(ambientLight))) {
    ambientLight = vec3(0.0);
  }
  ambientLight = clamp(ambientLight, vec3(0.0), vec3(2.0));

  onLight += ambientLight * 0.22 * pow(max(1. - clamp(-texCoord.y * 15., 0., 1.), 1e-6), 2.5);


  finalLight += vec3(shadowLight) + onLight;

  opacity += length(emittedLight);
  opacity = clamp(sanitizeFloat(opacity, 0.0), 0.0, 1.0);
  vec3 outRgb = max(color * finalLight, vec3(0.0)) + emittedLight;
  if (any(isnan(outRgb)) || any(isinf(outRgb))) {
    outRgb = vec3(0.0);
  }
  outRgb = clamp(outRgb, vec3(0.0), vec3(64.0)); // prevents RGBA16F hdrFBO overflow on mobile GPUs
  fragmentColor = vec4(outRgb, opacity);

  drawCursor(cursor, view); // over everything else
}
