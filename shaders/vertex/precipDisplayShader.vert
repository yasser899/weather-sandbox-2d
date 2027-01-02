#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

layout(location = 0) in vec2 dropPosition;
layout(location = 1) in vec2 mass; //[0] water   [1] ice
layout(location = 2) in float density;

out vec2 position_out;
out vec2 mass_out;
out float density_out;
out vec2 v_velDir;    // normalized screen-space velocity direction (+y downward toward ground)
out float v_speedNorm; // normalized physical speed (drives droplet elongation & hail trail!)
out float v_seed;
out float v_shapeSeed;
out vec3 v_lightCol;  // full RGB atmospheric lighting (sun color, cloud shadow, smoke, ambient)
out float v_fogAmt;   // local mist/fog/cloud-edge blend factor (0=clear air, 1=heavy mist)
out vec3 v_fogCol;    // local atmospheric mist/cloud-base color for seamless blending
out float v_twC;
out float v_visFade;  // smooth emergence below clouds + gentle evaporation fade

uniform sampler2D baseTex;
uniform sampler2D waterTex;
uniform isampler2D wallTex;
uniform sampler2D lightTex;

uniform vec2 texelSize;
uniform vec2 resolution;
uniform vec2 aspectRatios; // sim   canvas
uniform vec3 view;         // Xpos  Ypos    Zoom
uniform float dryLapse;
uniform float iterNum;
uniform float minShadowLight;
uniform float sunAngle;
uniform float dpr;
uniform float fallSpeed;
uniform float wrapX; // 1.0 when horizontal wrapping is active, 0.0 otherwise

const float _deg2rad = 0.01745329252;

vec3 _hsv2rgb(vec3 c)
{
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

vec3 _sunColor(float scattering)
{
  float val = 1.0 - scattering;
  return _hsv2rgb(vec3(0.015 + val * 0.15, min(2.0 - val * 2.0, 1.0), 1.0));
}

// Minimal Stull (2011) wet-bulb helper for supercooled freezing-rain & wet-snow distinction
float calcTwC(float T_K, float W)
{
  float safeTK = clamp((isnan(T_K) || isinf(T_K)) ? 273.15 : T_K, 150.0, 355.0);
  float safeW = max((isnan(W) || isinf(W)) ? 0.0 : W, 0.0);
  float T = safeTK - 273.15;
  float sat = pow(safeTK / 250.0, 17.0);
  float RH = clamp((safeW / max(sat, 1e-6)) * 100.0, 5.0, 100.0);
  float TwStull = T * atan(0.151977 * sqrt(RH + 8.313659))
                + atan(T + RH)
                - atan(RH - 1.676331)
                + 0.00391838 * pow(RH, 1.5) * atan(0.023101 * RH)
                - 4.686035;
  float coldApprox = T - (1.0 - RH * 0.01) * 1.1;
  return min(mix(coldApprox, TwStull, smoothstep(-24.0, -12.0, T)), T);
}

void main()
{
  // Hardware-clip inactive or invalid/NaN droplets immediately before rasterization
  if (!(mass[0] >= 0.0) || isnan(mass[1]) || isinf(mass[1]) || isnan(density) || isinf(density) ||
      isnan(dropPosition.x) || isnan(dropPosition.y) || isinf(dropPosition.x) || isinf(dropPosition.y)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  // Horizontal world wrap instance (-2, 0, +2 in clip space when wrapX is on; single instance 0 when off)
  float wrapShift = (wrapX > 0.5) ? float(gl_InstanceID - 1) * 2.0 : 0.0;
  if (wrapX <= 0.5 && gl_InstanceID != 0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  float wrappedClipX = fract((dropPosition.x + 1.0) * 0.5) * 2.0 - 1.0;
  vec2 outpos = vec2(wrappedClipX, dropPosition.y);
  outpos.x += wrapShift;
  outpos.x += view.x;
  outpos.y += view.y * aspectRatios[0];
  outpos *= view[2]; // zoom
  outpos.y *= aspectRatios[1] / aspectRatios[0];

  // Cull offscreen particles immediately before texture fetches
  if (abs(outpos.x) > 1.12 || abs(outpos.y) > 1.12) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  vec2 simUv = vec2(fract(dropPosition.x * 0.5 + 0.5), clamp(dropPosition.y * 0.5 + 0.5, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  ivec4 wallSample = texture(wallTex, simUv);
  ivec4 wallAbove = texture(wallTex, vec2(simUv.x, min(simUv.y + texelSize.y, 1.0 - texelSize.y * 0.5)));
  // Hide droplets buried beneath terrain or already absorbed inside the accumulated snowpack (zero gap, zero clipping through snow!)
  if (dropPosition.y < -1.0 || dropPosition.y > 1.0 || (wallSample[1] == 0 && wallAbove[1] == 0)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  if (wallSample[1] != 0 && wallSample[2] >= 1 && wallSample[2] <= 4) {
    vec2 underUv = vec2(simUv.x, max(simUv.y - float(wallSample[2]) * texelSize.y, texelSize.y * 0.5));
    ivec4 underWall = texture(wallTex, underUv);
    if (underWall[1] == 0 && underWall[2] == 0 && underWall[0] != 2) {
      vec4 underWater = texture(waterTex, underUv);
      float sCm = max((isnan(underWater.w) || isinf(underWater.w)) ? 0.0 : underWater.w, 0.0);
      float localX = fract(simUv.x * resolution.x);
      float localY = fract(simUv.y * resolution.y);
      vec2 row1Uv = vec2(underUv.x, min(underUv.y + texelSize.y, 1.0 - texelSize.y * 0.5));
      bool ls = (texture(wallTex, vec2(fract(row1Uv.x - texelSize.x), row1Uv.y))[1] == 0);
      bool rs = (texture(wallTex, vec2(fract(row1Uv.x + texelSize.x), row1Uv.y))[1] == 0);
      float bareSurfY = (ls && rs) ? max(1.0 - localX, localX) : (ls ? (1.0 - localX) : (rs ? localX : 0.0));
      float approxSlush = (underWater.y > 150.0 && underWater.y < 400.0) ? smoothstep(-0.2, 1.2, underWater.y - 273.15) * 0.40 : 0.0;
      float linCells = (sCm / 13.5) * mix(1.0, 0.64, approxSlush);
      float snowTop = (sCm > 0.0) ? (linCells / (1.0 + linCells * 0.24)) : 0.0;
      float yAboveBare = (float(wallSample[2] - 1) + localY) - bareSurfY;
      if (yAboveBare < snowTop - 0.06) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 1.0;
        return;
      }
    }
  }

  vec4 waterSample = texture(waterTex, simUv);
  // Sample cloud density slightly below the droplet too so particles do NOT float visibly across cloud tops or dense cloud faces.
  // IMPORTANT: In ground/wall cells (wall[1] == 0), waterTex.y stores GROUND_TEMP (~288 K), NOT cloud water!
  vec2 uvBelow1 = vec2(simUv.x, max(simUv.y - texelSize.y * 2.0, texelSize.y * 0.5));
  vec2 uvBelow2 = vec2(simUv.x, max(simUv.y - texelSize.y * 5.0, texelSize.y * 0.5));
  vec2 uvAbove1 = vec2(simUv.x, min(simUv.y + texelSize.y * 2.5, 1.0 - texelSize.y * 0.5));
  float localCloud = (wallSample[1] != 0) ? max(waterSample.y, 0.0) : 0.0;
  float cB1 = (texture(wallTex, uvBelow1)[1] != 0) ? max(texture(waterTex, uvBelow1).y, 0.0) : 0.0;
  float cB2 = (texture(wallTex, uvBelow2)[1] != 0) ? max(texture(waterTex, uvBelow2).y, 0.0) : 0.0;
  float cloudBelow = max(cB1, cB2 * 0.85);
  float cloudAbove = (texture(wallTex, uvAbove1)[1] != 0) ? max(texture(waterTex, uvAbove1).y, 0.0) : 0.0;

  // Smooth physical cloud occlusion: completely hidden inside opaque clouds, softly emerging strictly beneath cloud base
  float selfCloudFade = 1.0 - smoothstep(0.035, 0.28, localCloud);
  float belowCloudFade = 1.0 - smoothstep(0.08, 0.42, cloudBelow);
  float cloudVis = selfCloudFade * belowCloudFade;
  // Cull fully occluded in-cloud particles immediately before vertex math / rasterization (saves mobile GPU fillrate!)
  if (cloudVis < 0.015) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  gl_Position = vec4(outpos, 0.0, 1.0);

  // Persistent bit-exact per-particle identity seeds (identical hash to precipitationShader.vert, safe on mobile GPUs)
  uint vidU = uint(gl_VertexID);
  vidU = (vidU ^ 61u) ^ (vidU >> 16u);
  vidU *= 9u;
  vidU = vidU ^ (vidU >> 4u);
  vidU *= 0x27d4eb2du;
  vidU = vidU ^ (vidU >> 15u);
  float idSeed = float(vidU & 0x00FFFFFFu) / 16777216.0;
  uint vidU2 = uint(gl_VertexID) * 1664525u + 1013904223u;
  vidU2 = (vidU2 ^ (vidU2 >> 13u)) * 1274126177u;
  vidU2 = vidU2 ^ (vidU2 >> 16u);
  float driftSeed = float(vidU2 & 0x00FFFFFFu) / 16777216.0;

  vec4 baseSample = texture(baseTex, simUv);
  float totalMass = max(mass[0] + mass[1], 0.0);
  float iceFrac = mass[1] / max(totalMass, 1e-5);
  float realTempK = baseSample.w - simUv.y * dryLapse;
  float twC = calcTwC(realTempK, waterSample.x);

  bool isHail = (density >= 1.05);
  bool isBouncing = (density >= 2.0);
  float curPhysDens = isHail ? 0.917 : clamp(density, 0.10, 1.0);
  float curRad = pow(max(totalMass, 0.01) / curPhysDens, 1.0 / 3.0);

  // Mirror the EXACT physical velocity from precipitationShader.vert so shape & tilt reflect real motion!
  float termMult = 1.0;
  if (isBouncing) {
    termMult = 0.0;
  } else if (isHail) {
    termMult = clamp(1.65 * sqrt(curRad * curPhysDens) * mix(0.90, 1.14, idSeed), 1.55, 3.65);
  } else if (iceFrac < 0.12) {
    termMult = clamp(1.04 * pow(max(totalMass * 4.2, 0.30), 0.28) * mix(0.84, 1.18, idSeed), 0.85, 1.85);
  } else if (density >= 0.82 && iceFrac >= 0.65) {
    termMult = clamp(1.12 * pow(max(totalMass * 3.5, 0.40), 0.22) * mix(0.92, 1.08, idSeed), 0.94, 1.55);
  } else if (density >= 0.48 && iceFrac >= 0.78) {
    termMult = clamp(mix(0.62, 1.02, (density - 0.48) / 0.24) * pow(max(totalMass * 3.5, 0.45), 0.18) * mix(0.90, 1.12, idSeed), 0.58, 1.20);
  } else {
    float wetWeight = clamp(1.0 - iceFrac, 0.0, 1.0);
    float massDragScale = pow(clamp(totalMass * 2.6, 0.18, 2.4), 0.22);
    float snowBase = mix(0.22, 0.44, clamp((density - 0.10) / 0.38, 0.0, 1.0)) * massDragScale;
    termMult = clamp(mix(snowBase, 0.76, wetWeight) * mix(0.74, 1.26, driftSeed), 0.16, 0.92);
  }

  float windCoupling = isHail ? clamp(0.80 - 0.08 * totalMass, 0.44, 0.78)
                     : (iceFrac >= 0.12 ? mix(1.0, 0.90, curPhysDens)
                     : clamp(1.0 - 0.06 * totalMass, 0.82, 1.0));

  float effFall = max(fallSpeed, 0.00015);
  vec2 physStep = vec2(baseSample.x * windCoupling, baseSample.y) / max(resolution, vec2(1.0)) * 2.0;
  physStep.y -= effFall * termMult;

  // Screen-space velocity direction (+y downward toward ground matches gl_PointCoord)
  vec2 velScreen = vec2(physStep.x * aspectRatios[0], -physStep.y);
  float rawSpeed = length(physStep) / max(effFall, 1e-5);
  float speedNorm = isBouncing ? 0.0 : clamp((rawSpeed - 0.22) / 2.2, 0.0, 1.0);
  vec2 velDir = (length(velScreen) > 1e-6 && !isBouncing) ? normalize(velScreen) : vec2(0.0, 1.0);

  // Softer, finer, lighter natural depth-layered sizing in simulation cells * zoom * DPR
  float size = 2.6;
  float depthVar = mix(0.68, 1.16, driftSeed);
  if (isHail) {
    float diamScale = pow(clamp(totalMass, 0.08, 5.5), 1.0 / 3.0);
    size = clamp(2.4 + diamScale * 3.5, 2.2, 8.2) * mix(0.84, 1.14, idSeed);
  } else if (iceFrac >= 0.65 && density >= 0.78) {
    // Hard translucent Sleet / Ice Pellet
    size = mix(2.0, 3.6, clamp(totalMass * 1.9, 0.0, 1.0)) * mix(0.82, 1.14, idSeed);
  } else if (iceFrac >= 0.78 && density >= 0.48) {
    // Soft opaque rimed Graupel pellet
    size = mix(2.2, 4.0, clamp(totalMass * 1.9, 0.0, 1.0)) * mix(0.78, 1.18, driftSeed);
  } else if (iceFrac >= 0.15) {
    // Delicate airy dry snow vs slightly larger heavier wet snow
    float wetBoost = mix(1.0, 1.18, clamp(1.0 - iceFrac, 0.0, 1.0));
    size = mix(1.9, 3.9, clamp(totalMass * 2.1, 0.0, 1.0)) * wetBoost * depthVar;
  } else {
    // Sleek, fine, translucent wind-aligned rain streaks
    float speedStretch = mix(0.95, 1.85, speedNorm);
    size = mix(4.6, 9.8, clamp(totalMass * 2.2, 0.0, 1.0)) * speedStretch * mix(0.76, 1.20, idSeed);
  }

  float effDpr = max(dpr, 1.0);
  float zoomScale = max(view[2], 0.90);
  float minPx = isHail ? 1.8 : (iceFrac >= 0.15 ? 1.3 : 2.6);
  float maxPx = isHail ? 8.6 : (iceFrac >= 0.15 ? 6.2 : 15.5);
  gl_PointSize = clamp(zoomScale * size * effDpr / max(aspectRatios[0] * 0.22, 1.0), minPx * effDpr, maxPx * effDpr);

  // Subtle fade for evaporating droplets & gentle emergence just under cloud base
  float evapFade = smoothstep(0.032, 0.105, totalMass);
  float baseExitFade = 1.0 - smoothstep(0.05, 0.40, cloudAbove) * smoothstep(0.01, 0.08, localCloud) * 0.45;
  // Slightly soften depth-far particles so foreground/background layers feel genuinely atmospheric
  float depthFade = mix(0.58, 1.0, driftSeed);
  v_visFade = clamp(cloudVis * evapFade * baseExitFade * depthFade, 0.0, 1.0);

  // Full scene-matched atmospheric lighting (real sunAngle color, real cloud shadow, real smoke & ambient)
  float sunLightRaw = max(texture(lightTex, simUv).r, 0.0);
  float sunFactor = clamp(sunLightRaw / 1250.0, 0.0, 1.6);
  float scattering = clamp((abs(sunAngle) - 75.0 * _deg2rad) / (15.0 * _deg2rad), 0.0, 1.0);
  vec3 directSunCol = _sunColor(scattering) * sunFactor;

  // Ambient sky-scatter floor follows actual day/night cycle (bright cool overcast in day, very dim at night)
  float dayAmt = smoothstep(100.0 * _deg2rad, 80.0 * _deg2rad, abs(sunAngle));
  vec3 skyAmbient = mix(vec3(0.03, 0.045, 0.08), vec3(0.30, 0.36, 0.44), dayAmt) * (0.65 + 0.35 * clamp(minShadowLight * 20.0, 0.0, 1.0));
  // Subtle smoke darkening if falling through polluted/fire air
  float smokeDark = 1.0 / (1.0 + max(waterSample.w, 0.0) * 0.45);
  v_lightCol = clamp((skyAmbient + directSunCol * 0.72) * smokeDark, vec3(0.02), vec3(1.28));

  // Local fog / mist / cloud-base haze blending (high RH or nearby cloud mist blends particles smoothly into the atmosphere)
  float satW = max(pow(clamp(realTempK, 150.0, 355.0) / 250.0, 17.0), 1e-4);
  float rh = clamp(max(waterSample.x, 0.0) / satW, 0.0, 1.2);
  float mistFromCloud = smoothstep(0.015, 0.24, max(localCloud, cloudAbove * 0.55));
  float mistFromRH = smoothstep(0.86, 1.02, rh) * 0.32;
  float mistFromPrecip = smoothstep(0.05, 0.50, max(waterSample.z, 0.0)) * 0.22;
  v_fogAmt = clamp(max(mistFromCloud * 0.78, mistFromRH + mistFromPrecip), 0.0, 0.85);
  // Fog color adopts the actual local shadow & sun color (dark slate under storm clouds, pale silver in sunlit mist)
  vec3 mistTint = mix(vec3(0.56, 0.63, 0.72), vec3(0.86, 0.90, 0.95), clamp(sunFactor * 0.85, 0.0, 1.0));
  v_fogCol = mistTint * v_lightCol * 1.15;

  position_out = dropPosition;
  mass_out = mass;
  density_out = density;
  v_velDir = velDir;
  v_speedNorm = speedNorm;
  v_seed = idSeed;
  v_shapeSeed = driftSeed;
  v_twC = twC;
}