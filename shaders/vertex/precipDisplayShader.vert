#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 dropPosition;
in vec2 mass; //[0] water   [1] ice
in float density;

out vec2 position_out;
out vec2 mass_out;
out float density_out;
out float v_windTilt;
out float v_seed;
out float v_light;
out float v_twC;

uniform sampler2D baseTex;
uniform sampler2D waterTex;
uniform isampler2D wallTex;
uniform sampler2D lightTex;

uniform vec2 texelSize;
uniform vec2 aspectRatios; // sim   canvas
uniform vec3 view;         // Xpos  Ypos    Zoom
uniform float dryLapse;
uniform float iterNum;
uniform float minShadowLight;
uniform float dpr;

// Minimal Stull (2011) wet-bulb helper for supercooled freezing-rain visual distinction
float calcTwC(float T_K, float W)
{
  float T = T_K - 273.15;
  float sat = pow(max(T_K, 150.0) / 250.0, 17.0);
  float RH = clamp((W / max(sat, 1e-6)) * 100.0, 5.0, 100.0);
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
  // Hardware-clip inactive droplets immediately before rasterization
  if (mass[0] < 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  vec2 simUv = dropPosition * 0.5 + 0.5;
  // Never render droplets inside or underneath terrain walls
  if (simUv.y < 0.0 || simUv.y > 1.0 || texture(wallTex, simUv)[1] == 0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  vec2 outpos = dropPosition;
  outpos.x += view.x;
  outpos.y += view.y * aspectRatios[0];
  outpos *= view[2]; // zoom
  outpos.y *= aspectRatios[1] / aspectRatios[0];

  gl_Position = vec4(outpos, 0.0, 1.0);

  float seed = fract(sin(float(gl_VertexID) * 12.9898 + 78.233) * 43758.5453);
  vec4 baseSample = texture(baseTex, simUv);
  vec4 waterSample = texture(waterTex, simUv);
  float totalMass = max(mass[0] + mass[1], 0.0);
  float iceFrac = mass[1] / max(totalMass, 1e-5);
  float realTempK = baseSample.w - simUv.y * dryLapse;
  float twC = calcTwC(realTempK, waterSample.x);

  float size = 4.5;
  if (density >= 1.05) {
    // Convective hail (1.05..1.95) & bouncing hail (>= 2.0): true physical diameter ~ mass^(1/3)
    float diamScale = pow(clamp(totalMass, 0.08, 6.0), 1.0 / 3.0);
    size = clamp(3.6 + diamScale * 4.4, 3.2, 12.5) * mix(0.84, 1.22, seed);
  } else if (iceFrac >= 0.65 && density >= 0.78) {
    // Hard translucent Sleet / Ice Pellet
    size = mix(2.6, 4.6, clamp(totalMass * 1.8, 0.0, 1.0)) * mix(0.84, 1.18, seed);
  } else if (iceFrac >= 0.78 && density >= 0.48) {
    // Soft opaque rimed Graupel pellet
    size = mix(3.4, 6.0, clamp(totalMass * 1.8, 0.0, 1.0)) * mix(0.80, 1.22, seed);
  } else if (iceFrac >= 0.15) {
    // Dry snow vs larger heavier clumped Wet Snow
    float wetBoost = mix(1.0, 1.22, clamp(1.0 - iceFrac, 0.0, 1.0));
    size = mix(3.4, 6.8, clamp(totalMass * 1.9, 0.0, 1.0)) * wetBoost * mix(0.75, 1.32, seed);
  } else {
    // Rain or supercooled Freezing Rain streak
    size = mix(4.2, 7.8, clamp(totalMass * 2.1, 0.0, 1.0)) * mix(0.82, 1.24, seed);
  }

  float effDpr = max(dpr, 1.0);
  gl_PointSize = clamp(view[2] * size * effDpr / aspectRatios[0], 1.5 * effDpr, 10.0 * effDpr);

  position_out = dropPosition;
  mass_out = mass;
  density_out = density;
  // Heavier hail tilts less in horizontal wind than rain
  float tiltGain = (density >= 1.05) ? 6.0 : 12.0;
  v_windTilt = clamp(baseSample.x * tiltGain, -1.5, 1.5);
  v_seed = seed;
  v_twC = twC;
  float sunFactor = clamp(texture(lightTex, simUv).r / 1250.0, 0.0, 1.0);
  float dayAmbient = clamp(minShadowLight * 7.5, 0.12, 0.34);
  v_light = clamp(dayAmbient + sunFactor * 0.68, 0.14, 1.02);
}