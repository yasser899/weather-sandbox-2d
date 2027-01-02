#version 300 es
precision highp float;

in vec2 position_out;
in vec2 mass_out;
in float density_out;
in vec2 v_velDir;
in float v_speedNorm;
in float v_seed;
in float v_shapeSeed;
in vec3 v_lightCol;
in float v_fogAmt;
in vec3 v_fogCol;
in float v_twC;
in float v_visFade;

uniform float iterNum;

out vec4 fragmentColor;

#define WATER 0
#define ICE 1

void main()
{
  if (!(mass_out[WATER] >= 0.0) || !(v_visFade >= 0.01) || any(isnan(v_lightCol)) || any(isinf(v_lightCol)))
    discard;

  vec2 uv = gl_PointCoord * 2.0 - 1.0; // (+y is downward toward ground)
  float totalMass = max(mass_out[WATER] + mass_out[ICE], 0.0);
  float iceFrac = mass_out[ICE] / max(totalMass, 1e-5);
  // Lighter, airier overall opacity so dense precipitation looks silky and atmospheric instead of opaque chalk dots
  float baseAlpha = clamp(0.14 + totalMass * 0.16, 0.11, 0.56) * v_visFade;
  float fogSoften = 1.0 - v_fogAmt * 0.42;

  if (density_out >= 1.05) {
    // 1. Convective Hail (1.05..1.95) & Bouncing/Rolling Hail (>= 2.0)
    vec2 velDir = normalize(v_velDir);
    vec2 acrossDir = vec2(-velDir.y, velDir.x);
    float along = dot(uv, velDir);
    float across = abs(dot(uv, acrossDir));

    float rotPhase = position_out.y * mix(-9.0, 9.0, v_seed) + position_out.x * 4.0 + v_shapeSeed * 6.28318;
    float r = length(uv);
    float ang = atan(uv.y, uv.x) + rotPhase;
    float lump = 1.0 + 0.13 * cos(3.0 * ang + v_seed * 9.4)
                     + 0.08 * cos(5.0 * ang + v_shapeSeed * 15.7)
                     + 0.04 * cos(2.0 * ang + v_seed * 4.1);
    float stoneR = (density_out >= 2.0) ? 0.78 : mix(0.64, 0.52, v_speedNorm * 0.55);
    float effR = r / (lump * stoneR);

    float stoneAlpha = (1.0 - smoothstep(0.55, 1.0, effR)) * clamp(baseAlpha * 1.48, 0.28, 0.80) * fogSoften;

    float trailAlpha = 0.0;
    if (density_out < 2.0 && v_speedNorm > 0.25 && along < 0.0 && along > -0.94) {
      float tT = clamp(-along / 0.94, 0.0, 1.0);
      float tW = mix(0.24, 0.06, tT);
      trailAlpha = (1.0 - smoothstep(0.0, tW, across)) * pow(max(1.0 - tT, 1e-6), 2.1) * v_speedNorm * 0.20 * baseAlpha * fogSoften;
    }

    float alpha = max(stoneAlpha, trailAlpha);
    if (alpha < 0.012)
      discard;

    float core = 1.0 - smoothstep(0.0, 0.52, effR);
    float glint = 1.0 - smoothstep(0.0, 0.30, length(uv - vec2(-0.17, -0.19) * stoneR));
    float rimShade = smoothstep(0.42, 0.95, effR);
    vec3 shellCol = mix(vec3(0.70, 0.81, 0.93), vec3(0.48, 0.61, 0.76), rimShade * 0.55);
    vec3 stoneCol = mix(shellCol, vec3(0.95, 0.98, 1.0), clamp(core * 0.72 + glint * 0.55, 0.0, 1.0));
    vec3 trailCol = vec3(0.74, 0.83, 0.92);
    vec3 litCol = mix(trailCol, stoneCol, smoothstep(0.05, 0.35, stoneAlpha)) * v_lightCol;
    vec3 finalCol = mix(litCol, v_fogCol, v_fogAmt * 0.58);
    fragmentColor = vec4(finalCol, alpha);
  } else if (iceFrac >= 0.65 && density_out >= 0.78) {
    // 2. Hard Translucent Sleet / Ice Pellet
    vec2 velDir = normalize(v_velDir);
    vec2 acrossDir = vec2(-velDir.y, velDir.x);
    float along = dot(uv, velDir);
    float across = dot(uv, acrossDir);
    float stretch = mix(0.90, 0.65, v_speedNorm);
    float r = length(vec2(across * 1.28, along * stretch));
    if (r > 0.78)
      discard;
    float alpha = (1.0 - smoothstep(0.32, 0.78, r)) * clamp(baseAlpha * 1.18, 0.20, 0.62) * fogSoften;
    float glint = 1.0 - smoothstep(0.0, 0.28, length(uv - vec2(-0.14, -0.18)));
    vec3 litCol = mix(vec3(0.68, 0.82, 0.94), vec3(0.96, 0.99, 1.0), glint * 0.65) * v_lightCol;
    vec3 sleetCol = mix(litCol, v_fogCol, v_fogAmt * 0.62);
    fragmentColor = vec4(sleetCol, alpha);
  } else if (iceFrac >= 0.78 && density_out >= 0.48) {
    // 3. Soft Opaque Rimed Graupel
    float r = length(uv);
    float ang = atan(uv.y, uv.x) + v_seed * 6.28318 + position_out.y * 5.0;
    float bump = 1.0 + 0.10 * cos(5.0 * ang + v_shapeSeed * 11.0) + 0.05 * cos(3.0 * ang);
    float effR = r / bump;
    if (effR > 0.86)
      discard;
    float alpha = (1.0 - smoothstep(0.20, 0.86, effR)) * clamp(baseAlpha * 1.15, 0.20, 0.60) * fogSoften;
    float shade = 1.0 - smoothstep(0.0, 0.70, effR);
    vec3 litCol = mix(vec3(0.80, 0.86, 0.92), vec3(0.96, 0.98, 1.0), shade) * v_lightCol;
    vec3 graupelCol = mix(litCol, v_fogCol, v_fogAmt * 0.64);
    fragmentColor = vec4(graupelCol, alpha);
  } else if (iceFrac >= 0.14) {
    // 4. Dry Snow vs Wet Snow — authentic airy crystalline flakes (delicate 6-fold dendrites when cold/dry, fuller soft clumps when wet)
    float r = length(uv);
    if (r > 0.98)
      discard;

    float wetAmt = clamp((1.0 - iceFrac) * 1.38, 0.0, 1.0);
    float rot = v_seed * 6.28318 + position_out.y * mix(-7.5, 7.5, v_shapeSeed) + position_out.x * 2.2;
    float ang = atan(uv.y, uv.x) + rot;

    // Subtle natural dendritic star modulation for dry flakes (softens smoothly to rounded wet clumps as wetAmt rises)
    float dendrite = 0.0;
    if (v_shapeSeed < 0.45) {
      dendrite = 0.14 * cos(6.0 * ang) + 0.05 * cos(3.0 * ang + v_seed * 6.28);
    } else if (v_shapeSeed < 0.76) {
      dendrite = 0.10 * cos(3.0 * ang + v_seed * 6.28) + 0.06 * cos(6.0 * ang + 0.5);
    } else {
      dendrite = 0.11 * cos(2.0 * ang + v_seed * 3.14) + 0.05 * cos(4.0 * ang + v_shapeSeed * 6.28);
    }
    float petal = 1.0 + dendrite * mix(1.0, 0.35, wetAmt);
    float effR = r / petal;

    float softEdge = 1.0 - smoothstep(mix(0.06, 0.14, wetAmt), 0.88, effR);
    softEdge = pow(clamp(softEdge, 1e-6, 1.0), mix(1.70, 1.40, wetAmt));
    float crystalCore = 0.28 * (1.0 - smoothstep(0.0, 0.36, r));
    float alpha = clamp(softEdge * 0.80 + crystalCore, 0.0, 1.0) * clamp(baseAlpha * mix(1.02, 1.20, wetAmt), 0.14, mix(0.52, 0.60, wetAmt)) * fogSoften;
    if (alpha < 0.01)
      discard;

    vec3 dryCol = mix(vec3(0.84, 0.90, 0.97), vec3(0.985, 0.992, 1.0), clamp(1.0 - r * 0.80, 0.0, 1.0));
    vec3 wetCol = mix(vec3(0.70, 0.80, 0.91), vec3(0.92, 0.96, 1.0), clamp(1.0 - r * 0.72, 0.0, 1.0));
    vec3 litCol = mix(dryCol, wetCol, wetAmt * 0.65) * v_lightCol;
    vec3 snowCol = mix(litCol, v_fogCol, v_fogAmt * 0.65);
    fragmentColor = vec4(snowCol, alpha);
  } else {
    // 5. Rain & Supercooled Freezing Rain — silky, translucent, fine wind-slanted streaks
    vec2 velDir = normalize(v_velDir);
    vec2 acrossDir = vec2(-velDir.y, velDir.x);
    float along = dot(uv, velDir);
    float across = abs(dot(uv, acrossDir));

    float depthLayer = mix(0.56, 1.0, v_shapeSeed);
    float tailLen = mix(0.48, 1.50, v_speedNorm);
    float headPos = mix(0.24, 0.70, v_speedNorm);
    float relAlong = along - headPos;

    if (relAlong > 0.20 || relAlong < -tailLen)
      discard;

    // Fine delicate water bead and tapered translucent tail
    float headW = mix(0.095, 0.058, v_speedNorm);
    float beadD = length(vec2(across / max(headW, 0.022), relAlong / 0.145));
    float beadMask = 1.0 - smoothstep(0.25, 1.00, beadD);

    float tTail = clamp(-relAlong / max(tailLen, 0.05), 0.0, 1.0);
    float streakHalfW = mix(headW * 0.72, 0.014, pow(max(tTail, 1e-6), 0.70));
    float streakMask = (relAlong <= 0.02)
      ? (1.0 - smoothstep(streakHalfW * 0.12, streakHalfW * 1.48, across)) * pow(max(1.0 - tTail, 1e-6), 1.35) * mix(0.62, 1.0, v_speedNorm)
      : 0.0;

    float dropMask = max(beadMask, streakMask);
    float alpha = dropMask * clamp(baseAlpha * depthLayer * mix(0.84, 1.18, v_speedNorm), 0.10, 0.48) * fogSoften;
    if (alpha < 0.01)
      discard;

    float isFreezingRain = smoothstep(0.15, -0.8, v_twC);
    float headHighlight = smoothstep(-0.24, 0.12, relAlong) * (1.0 - smoothstep(0.0, headW * 0.90, across));
    float specEdge = pow(clamp(1.0 - across / max(headW, 0.024), 1e-6, 1.0), 2.4) * 0.28;
    vec3 rainBase = vec3(0.58, 0.73, 0.90);
    vec3 rainEdge = vec3(0.92, 0.96, 1.0);
    vec3 frzBase = vec3(0.70, 0.87, 0.99);
    vec3 frzEdge = vec3(0.96, 0.99, 1.0);
    vec3 normCol = mix(rainBase, rainEdge, clamp(headHighlight * 0.76 + specEdge + 0.12, 0.0, 1.0));
    vec3 frzCol = mix(frzBase, frzEdge, clamp(headHighlight * 0.82 + specEdge + 0.16, 0.0, 1.0));
    vec3 litCol = mix(normCol, frzCol, isFreezingRain) * v_lightCol;
    vec3 rainCol = mix(litCol, v_fogCol, v_fogAmt * 0.65);
    fragmentColor = vec4(rainCol, alpha);
  }
}