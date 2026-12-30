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
out float v_light;
out float v_twC;
out float v_visFade;  // smooth emergence below clouds + gentle surface approach fade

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
uniform float dpr;
uniform float fallSpeed;
uniform float wrapX; // 1.0 when horizontal wrapping is active, 0.0 otherwise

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
  // Never render droplets inside or underneath terrain walls (handles signed int8 safely)
  if (dropPosition.y < -1.0 || dropPosition.y > 1.0 || wallSample[1] == 0) {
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
  vec4 waterSample = texture(waterTex, simUv);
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
    float snowBase = mix(0.24, 0.46, clamp((density - 0.10) / 0.38, 0.0, 1.0));
    termMult = mix(snowBase, 0.74, wetWeight) * mix(0.76, 1.24, driftSeed);
  }

  float windCoupling = isHail ? clamp(0.80 - 0.08 * totalMass, 0.44, 0.78)
                     : (iceFrac >= 0.12 ? mix(1.0, 0.92, curPhysDens)
                     : clamp(1.0 - 0.06 * totalMass, 0.82, 1.0));

  float effFall = max(fallSpeed, 0.00015);
  vec2 physStep = vec2(baseSample.x * windCoupling, baseSample.y) / max(resolution, vec2(1.0)) * 2.0;
  physStep.y -= effFall * termMult;

  // Screen-space velocity direction (+y downward toward ground matches gl_PointCoord)
  // For bouncing hailstones, orient along motion arc without weird stretching
  vec2 velScreen = vec2(physStep.x * aspectRatios[0], -physStep.y);
  float rawSpeed = length(physStep) / max(effFall, 1e-5);
  float speedNorm = isBouncing ? 0.0 : clamp((rawSpeed - 0.22) / 2.2, 0.0, 1.0);
  vec2 velDir = (length(velScreen) > 1e-6 && !isBouncing) ? normalize(velScreen) : vec2(0.0, 1.0);

  // Subtle natural depth-layered size scaling in physical simulation cells * zoom * DPR
  float size = 3.8;
  float depthVar = mix(0.76, 1.28, driftSeed);
  if (isHail) {
    // True diameter ~ mass^(1/3) so small pea hail & big golf-ball hail look clearly distinct
    float diamScale = pow(clamp(totalMass, 0.08, 5.5), 1.0 / 3.0);
    size = clamp(3.3 + diamScale * 4.9, 3.0, 11.4) * mix(0.86, 1.16, idSeed);
  } else if (iceFrac >= 0.65 && density >= 0.78) {
    // Hard translucent Sleet / Ice Pellet
    size = mix(2.7, 4.8, clamp(totalMass * 1.9, 0.0, 1.0)) * mix(0.84, 1.16, idSeed);
  } else if (iceFrac >= 0.78 && density >= 0.48) {
    // Soft opaque rimed Graupel pellet
    size = mix(3.1, 5.5, clamp(totalMass * 1.9, 0.0, 1.0)) * mix(0.80, 1.22, driftSeed);
  } else if (iceFrac >= 0.15) {
    // Dry delicate snow vs slightly larger heavier clumped Wet Snow with natural foreground/background depth
    float wetBoost = mix(1.0, 1.22, clamp(1.0 - iceFrac, 0.0, 1.0));
    size = mix(2.6, 5.6, clamp(totalMass * 2.1, 0.0, 1.0)) * wetBoost * depthVar;
  } else {
    // Rain & Freezing Rain: sleek longer wind-aligned streaks proportional to actual falling speed
    float speedStretch = mix(0.95, 1.92, speedNorm);
    size = mix(6.2, 13.0, clamp(totalMass * 2.2, 0.0, 1.0)) * speedStretch * mix(0.80, 1.25, idSeed);
  }

  float effDpr = max(dpr, 1.0);
  // Keep particles legible even when zoomed out on mobile without turning into giant blobs
  float zoomScale = max(view[2], 0.95);
  float minPx = isHail ? 2.4 : (iceFrac >= 0.15 ? 1.8 : 3.4);
  float maxPx = isHail ? 12.0 : (iceFrac >= 0.15 ? 9.6 : 22.0);
  gl_PointSize = clamp(zoomScale * size * effDpr / max(aspectRatios[0] * 0.22, 1.0), minPx * effDpr, maxPx * effDpr);

  // Smooth fade when newly spawned deep inside opaque clouds so particles emerge naturally below cloud base
  float cloudVis = 1.0 - smoothstep(0.75, 2.40, waterSample.y) * 0.50;
  // Gentle fade for very low-mass evaporating droplets (prevents sudden pop-out!)
  float evapFade = smoothstep(0.032, 0.095, totalMass);
  v_visFade = clamp(cloudVis * evapFade, 0.0, 1.0);

  position_out = dropPosition;
  mass_out = mass;
  density_out = density;
  v_velDir = velDir;
  v_speedNorm = speedNorm;
  v_seed = idSeed;
  v_shapeSeed = driftSeed;
  v_twC = twC;

  // Lift diffuse sky-scatter floor so snow/ice/rain stay readable cool-white under heavy storm clouds
  float sunFactor = clamp(texture(lightTex, simUv).r / 1200.0, 0.0, 1.0);
  float dayAmbient = clamp(minShadowLight * 9.0, 0.36, 0.58);
  v_light = clamp(dayAmbient + sunFactor * 0.56, 0.38, 1.08);
}