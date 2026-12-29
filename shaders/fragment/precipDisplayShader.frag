#version 300 es
precision highp float;

in vec2 position_out;
in vec2 mass_out;
in float density_out;
in float v_windTilt;
in float v_seed;
in float v_light;
in float v_twC;

uniform float iterNum;

out vec4 fragmentColor;

#define WATER 0
#define ICE 1

void main()
{
  if (mass_out[WATER] < 0.)
    discard;

  vec2 uv = gl_PointCoord * 2.0 - 1.0; // (+y is downward toward ground)
  float totalMass = max(mass_out[WATER] + mass_out[ICE], 0.0);
  float iceFrac = mass_out[ICE] / max(totalMass, 1e-5);
  float baseAlpha = clamp(0.22 + totalMass * 0.22, 0.18, 0.86);

  if (density_out >= 1.05) {
    // 1. Convective Hail (1.05..1.95) & Bouncing/Rolling Hail (>= 2.0): irregular lumpy faceted hailstone
    float r = length(uv);
    float spinRate = (density_out >= 2.0) ? mix(-0.18, 0.18, v_seed) : mix(-0.045, 0.045, v_seed);
    float ang = atan(uv.y, uv.x) + v_seed * 6.28318 + mod(iterNum, 4096.0) * spinRate;
    float lump = 1.0 + 0.14 * cos(3.0 * ang + v_seed * 9.4) + 0.09 * cos(5.0 * ang + v_seed * 17.2) + 0.05 * cos(2.0 * ang);
    float effR = r / lump;
    if (effR > 0.86)
      discard;

    float alpha = (1.0 - smoothstep(0.56, 0.86, effR)) * clamp(baseAlpha * 1.35, 0.50, 0.96);
    // Concentric layered glacial hail appearance: bright opaque core + translucent blue-ice shell + crisp highlight
    float core = 1.0 - smoothstep(0.0, 0.52, effR);
    float glint = 1.0 - smoothstep(0.0, 0.36, length(uv - vec2(-0.24, -0.24)));
    float rimShade = smoothstep(0.45, 0.84, effR);
    vec3 shellCol = mix(vec3(0.76, 0.87, 0.98), vec3(0.58, 0.72, 0.88), rimShade * 0.45);
    vec3 hailCol = mix(shellCol, vec3(0.97, 0.99, 1.0), clamp(core * 0.78 + glint * 0.60, 0.0, 1.0)) * v_light;
    fragmentColor = vec4(hailCol, alpha);
  } else if (iceFrac >= 0.65 && density_out >= 0.78) {
    // 2. Hard Translucent Sleet / Ice Pellet
    vec2 fallDir = normalize(vec2(v_windTilt, 1.0));
    vec2 acrossDir = vec2(-fallDir.y, fallDir.x);
    float along = dot(uv, fallDir);
    float across = dot(uv, acrossDir);
    float r = length(vec2(across * 1.18, along * 0.82));
    if (r > 0.78)
      discard;
    float alpha = (1.0 - smoothstep(0.40, 0.78, r)) * clamp(baseAlpha * 1.18, 0.32, 0.88);
    float glint = 1.0 - smoothstep(0.0, 0.32, length(uv - vec2(-0.18, -0.20)));
    vec3 sleetCol = mix(vec3(0.74, 0.89, 1.0), vec3(1.0), glint * 0.65) * v_light;
    fragmentColor = vec4(sleetCol, alpha);
  } else if (iceFrac >= 0.78 && density_out >= 0.48) {
    // 3. Soft Opaque Rimed Graupel (snow-like rounded white pellet)
    float r = length(uv);
    float ang = atan(uv.y, uv.x) + v_seed * 6.28318;
    float bump = 1.0 + 0.10 * cos(5.0 * ang + v_seed * 12.0) + 0.06 * cos(3.0 * ang);
    float effR = r / bump;
    if (effR > 0.88)
      discard;
    float alpha = (1.0 - smoothstep(0.32, 0.88, effR)) * clamp(baseAlpha * 1.22, 0.36, 0.92);
    vec3 graupelCol = mix(vec3(0.88, 0.92, 0.97), vec3(1.0), 1.0 - smoothstep(0.0, 0.65, effR)) * v_light;
    fragmentColor = vec4(graupelCol, alpha);
  } else if (iceFrac >= 0.15) {
    // 4. Dry Snow (lacy 6-lobed crystal) vs Wet Snow (denser glistening clumped flake)
    float r = length(uv);
    if (r > 1.0)
      discard;
    float wetAmt = clamp((1.0 - iceFrac) * 1.45, 0.0, 1.0);
    float ang = atan(uv.y, uv.x) + v_seed * 6.28318 + mod(iterNum, 4096.0) * mix(-0.025, 0.025, v_seed);
    float shapeVar = mix(0.22, 0.85, fract(v_seed * 7.31)) * mix(1.0, 0.45, wetAmt);
    float petal = 1.0 + shapeVar * (0.22 * cos(6.0 * ang) + 0.07 * cos(3.0 * ang + v_seed * 6.28318));
    float effR = r / petal;
    float alpha = (1.0 - smoothstep(mix(0.18, 0.30, wetAmt), 0.96, effR)) + mix(0.25, 0.38, wetAmt) * (1.0 - smoothstep(0.0, 0.50, r));
    alpha = clamp(alpha, 0.0, 1.0) * clamp(baseAlpha * 1.15, 0.24, 0.88);
    if (alpha < 0.02)
      discard;
    vec3 dryCol = vec3(0.96, 0.98, 1.0);
    vec3 wetCol = vec3(0.84, 0.92, 0.99);
    vec3 snowCol = mix(dryCol, wetCol, wetAmt * 0.65) * v_light;
    fragmentColor = vec4(snowCol, alpha);
  } else {
    // 5. Rain & Supercooled Freezing Rain (wind-slanted tapered streak; glassy icy tint when Tw < 0 C)
    vec2 fallDir = normalize(vec2(v_windTilt, 1.0));
    vec2 acrossDir = vec2(-fallDir.y, fallDir.x);
    float along = dot(uv, fallDir);
    float across = abs(dot(uv, acrossDir));

    if (along > 0.92 || along < -0.95)
      discard;
    float headT = clamp((along + 0.95) / 1.87, 0.0, 1.0);
    float halfW = mix(0.09, 0.24, pow(headT, 0.7));
    float latMask = 1.0 - smoothstep(halfW * 0.25, halfW * 1.55, across);
    float lenMask = smoothstep(-0.95, 0.45, along) * (1.0 - smoothstep(0.68, 0.92, along));
    float alpha = latMask * lenMask * clamp(baseAlpha * 1.05, 0.20, 0.76);
    if (alpha < 0.02)
      discard;
    float isFreezingRain = smoothstep(0.15, -0.8, v_twC);
    vec3 normRainCol = mix(vec3(0.72, 0.84, 0.98), vec3(0.95, 0.98, 1.0), headT * 0.6);
    vec3 frzRainCol = mix(vec3(0.78, 0.94, 1.0), vec3(0.98, 1.0, 1.0), headT * 0.72);
    vec3 rainCol = mix(normRainCol, frzRainCol, isFreezingRain) * v_light;
    fragmentColor = vec4(rainCol, alpha);
  }
}