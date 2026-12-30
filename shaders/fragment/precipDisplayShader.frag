#version 300 es
precision highp float;

in vec2 position_out;
in vec2 mass_out;
in float density_out;
in vec2 v_velDir;
in float v_speedNorm;
in float v_seed;
in float v_shapeSeed;
in float v_light;
in float v_twC;
in float v_visFade;

uniform float iterNum;

out vec4 fragmentColor;

#define WATER 0
#define ICE 1

void main()
{
  if (!(mass_out[WATER] >= 0.0) || !(v_visFade >= 0.01) || isnan(v_light) || isinf(v_light))
    discard;

  vec2 uv = gl_PointCoord * 2.0 - 1.0; // (+y is downward toward ground)
  float totalMass = max(mass_out[WATER] + mass_out[ICE], 0.0);
  float iceFrac = mass_out[ICE] / max(totalMass, 1e-5);
  float baseAlpha = clamp(0.24 + totalMass * 0.24, 0.20, 0.88) * v_visFade;

  if (density_out >= 1.05) {
    // 1. Convective Hail (1.05..1.95) & Bouncing/Rolling Hail (>= 2.0)
    // Solid irregular faceted glacial ice stone — never morphs or distorts across bounce/fall
    vec2 velDir = normalize(v_velDir);
    vec2 acrossDir = vec2(-velDir.y, velDir.x);
    float along = dot(uv, velDir);
    float across = abs(dot(uv, acrossDir));

    // Slight smooth rotation tied to real fall distance (never jittery mod jumps!)
    float rotPhase = position_out.y * mix(-9.0, 9.0, v_seed) + position_out.x * 4.0 + v_shapeSeed * 6.28318;
    float r = length(uv);
    float ang = atan(uv.y, uv.x) + rotPhase;
    float lump = 1.0 + 0.14 * cos(3.0 * ang + v_seed * 9.4)
                     + 0.09 * cos(5.0 * ang + v_shapeSeed * 15.7)
                     + 0.05 * cos(2.0 * ang + v_seed * 4.1);
    float stoneR = (density_out >= 2.0) ? 0.82 : mix(0.68, 0.56, v_speedNorm * 0.6);
    float effR = r / (lump * stoneR);

    float stoneAlpha = (1.0 - smoothstep(0.68, 1.0, effR)) * clamp(baseAlpha * 1.40, 0.58, 0.96);

    // Subtle translucent speed streak behind fast falling hailstones only (never on bouncing stones)
    float trailAlpha = 0.0;
    if (density_out < 2.0 && v_speedNorm > 0.25 && along < 0.0 && along > -0.96) {
      float tT = clamp(-along / 0.96, 0.0, 1.0);
      float tW = mix(0.28, 0.08, tT);
      trailAlpha = (1.0 - smoothstep(0.0, tW, across)) * pow(max(1.0 - tT, 1e-6), 1.9) * v_speedNorm * 0.24 * baseAlpha;
    }

    float alpha = max(stoneAlpha, trailAlpha);
    if (alpha < 0.015)
      discard;

    // Concentric glacial hail structure: dense milky-white core, blue-ice translucent shell, crisp specular glint
    float core = 1.0 - smoothstep(0.0, 0.56, effR);
    float glint = 1.0 - smoothstep(0.0, 0.34, length(uv - vec2(-0.18, -0.20) * stoneR));
    float rimShade = smoothstep(0.45, 0.95, effR);
    vec3 shellCol = mix(vec3(0.74, 0.85, 0.96), vec3(0.54, 0.68, 0.84), rimShade * 0.50);
    vec3 stoneCol = mix(shellCol, vec3(0.96, 0.985, 1.0), clamp(core * 0.78 + glint * 0.58, 0.0, 1.0));
    vec3 trailCol = vec3(0.80, 0.89, 0.97);
    vec3 finalCol = mix(trailCol, stoneCol, smoothstep(0.05, 0.35, stoneAlpha)) * v_light;
    fragmentColor = vec4(finalCol, alpha);
  } else if (iceFrac >= 0.65 && density_out >= 0.78) {
    // 2. Hard Translucent Sleet / Ice Pellet (crisp glassy bullet aligned to actual velocity)
    vec2 velDir = normalize(v_velDir);
    vec2 acrossDir = vec2(-velDir.y, velDir.x);
    float along = dot(uv, velDir);
    float across = dot(uv, acrossDir);
    float stretch = mix(0.92, 0.68, v_speedNorm);
    float r = length(vec2(across * 1.24, along * stretch));
    if (r > 0.78)
      discard;
    float alpha = (1.0 - smoothstep(0.42, 0.78, r)) * clamp(baseAlpha * 1.22, 0.36, 0.90);
    float glint = 1.0 - smoothstep(0.0, 0.30, length(uv - vec2(-0.14, -0.18)));
    vec3 sleetCol = mix(vec3(0.70, 0.86, 0.98), vec3(0.98, 1.0, 1.0), glint * 0.72) * v_light;
    fragmentColor = vec4(sleetCol, alpha);
  } else if (iceFrac >= 0.78 && density_out >= 0.48) {
    // 3. Soft Opaque Rimed Graupel (rounded dimpled white pellet — distinct from snow & hail)
    float r = length(uv);
    float ang = atan(uv.y, uv.x) + v_seed * 6.28318 + position_out.y * 5.0;
    float bump = 1.0 + 0.11 * cos(5.0 * ang + v_shapeSeed * 11.0) + 0.06 * cos(3.0 * ang);
    float effR = r / bump;
    if (effR > 0.84)
      discard;
    float alpha = (1.0 - smoothstep(0.30, 0.84, effR)) * clamp(baseAlpha * 1.25, 0.38, 0.92);
    float shade = 1.0 - smoothstep(0.0, 0.72, effR);
    vec3 graupelCol = mix(vec3(0.84, 0.89, 0.95), vec3(0.98, 0.99, 1.0), shade) * v_light;
    fragmentColor = vec4(graupelCol, alpha);
  } else if (iceFrac >= 0.14) {
    // 4. Dry Snow vs Wet Snow — soft individually varied snowflakes (NO hard stars or glowing dust!)
    // Smooth optical transition into heavier, denser, slightly wetter coalesced flakes as liquid fraction rises
    float r = length(uv);
    if (r > 0.98)
      discard;

    float wetAmt = clamp((1.0 - iceFrac) * 1.38, 0.0, 1.0);
    // Smooth, slow natural tumble driven strictly by actual fall distance (never jittery!)
    float rot = v_seed * 6.28318 + position_out.y * mix(-7.5, 7.5, v_shapeSeed) + position_out.x * 2.0;
    float ang = atan(uv.y, uv.x) + rot;

    // 3 natural soft flake families selected persistently by v_shapeSeed:
    // soft powdery rounded flake, subtle rounded hexagonal crystal, asymmetric cluster
    float softLobe = 0.0;
    if (v_shapeSeed < 0.42) {
      // Soft rounded powdery tuft
      softLobe = 0.09 * cos(3.0 * ang + v_seed * 6.28) + 0.05 * cos(5.0 * ang);
    } else if (v_shapeSeed < 0.72) {
      // Subtle rounded hexagonal crystal (never a hard cartoon star)
      softLobe = 0.09 * cos(6.0 * ang) + 0.04 * cos(3.0 * ang + v_seed * 6.28);
    } else {
      // Delicate asymmetric flake cluster
      softLobe = 0.11 * cos(2.0 * ang + v_seed * 3.14) + 0.06 * cos(4.0 * ang + v_shapeSeed * 6.28);
    }
    // Melting wet snow clumps rounder & slightly denser
    float petal = 1.0 + softLobe * mix(1.0, 0.40, wetAmt);
    float effR = r / petal;

    // Clean, airy edge falloff so dense snow stays distinct rather than smearing into gray fog
    float softEdge = 1.0 - smoothstep(mix(0.22, 0.30, wetAmt), 0.78, effR);
    softEdge = pow(clamp(softEdge, 1e-6, 1.0), mix(1.25, 1.05, wetAmt));
    float innerCore = 0.36 * (1.0 - smoothstep(0.0, 0.40, r));
    float alpha = clamp(softEdge * 0.85 + innerCore, 0.0, 1.0) * clamp(baseAlpha * mix(1.08, 1.24, wetAmt), 0.24, mix(0.78, 0.86, wetAmt));
    if (alpha < 0.015)
      discard;

    vec3 dryCol = mix(vec3(0.90, 0.94, 0.985), vec3(1.0, 1.0, 1.0), clamp(1.0 - r * 0.85, 0.0, 1.0));
    vec3 wetCol = mix(vec3(0.76, 0.85, 0.94), vec3(0.95, 0.98, 1.0), clamp(1.0 - r * 0.72, 0.0, 1.0));
    vec3 snowCol = mix(dryCol, wetCol, wetAmt * 0.68) * max(v_light, 0.72);
    fragmentColor = vec4(snowCol, alpha);
  } else {
    // 5. Rain & Supercooled Freezing Rain — realistic velocity-elongated water droplet shaft!
    // Slow drizzle drops stay shorter & softer; fast heavy rain stretches into sleek wind-slanted silver-blue streaks
    vec2 velDir = normalize(v_velDir);
    vec2 acrossDir = vec2(-velDir.y, velDir.x);
    float along = dot(uv, velDir);
    float across = abs(dot(uv, acrossDir));

    float depthLayer = mix(0.68, 1.08, v_shapeSeed);
    float tailLen = mix(0.46, 1.44, v_speedNorm);
    float headPos = mix(0.22, 0.68, v_speedNorm);
    float relAlong = along - headPos;

    if (relAlong > 0.22 || relAlong < -tailLen)
      discard;

    // Leading rounded droplet bead (subtle refractive water meniscus, crisp lower glint)
    float headW = mix(0.135, 0.088, v_speedNorm);
    float beadD = length(vec2(across / max(headW, 0.028), relAlong / 0.165));
    float beadMask = 1.0 - smoothstep(0.35, 1.00, beadD);

    // Sleek tapered velocity motion streak trailing smoothly behind the droplet head
    float tTail = clamp(-relAlong / max(tailLen, 0.05), 0.0, 1.0);
    float streakHalfW = mix(headW * 0.76, 0.020, pow(max(tTail, 1e-6), 0.72));
    float streakMask = (relAlong <= 0.03)
      ? (1.0 - smoothstep(streakHalfW * 0.18, streakHalfW * 1.42, across)) * pow(max(1.0 - tTail, 1e-6), 1.15) * mix(0.68, 1.0, v_speedNorm)
      : 0.0;

    float dropMask = max(beadMask, streakMask);
    float alpha = dropMask * clamp(baseAlpha * depthLayer * mix(0.92, 1.28, v_speedNorm), 0.24, 0.86);
    if (alpha < 0.015)
      discard;

    // Translucent water tones: cool sky-blue body with bright refractive tip highlight
    float isFreezingRain = smoothstep(0.15, -0.8, v_twC);
    float headHighlight = smoothstep(-0.28, 0.12, relAlong) * (1.0 - smoothstep(0.0, headW * 0.90, across));
    float specEdge = pow(clamp(1.0 - across / max(headW, 0.03), 1e-6, 1.0), 2.2) * 0.35;
    vec3 rainBase = vec3(0.62, 0.78, 0.95);
    vec3 rainEdge = vec3(0.95, 0.985, 1.0);
    vec3 frzBase = vec3(0.74, 0.90, 1.0);
    vec3 frzEdge = vec3(0.98, 1.0, 1.0);
    vec3 normCol = mix(rainBase, rainEdge, clamp(headHighlight * 0.82 + specEdge + 0.16, 0.0, 1.0));
    vec3 frzCol = mix(frzBase, frzEdge, clamp(headHighlight * 0.86 + specEdge + 0.20, 0.0, 1.0));
    vec3 rainCol = mix(normCol, frzCol, isFreezingRain) * max(v_light, 0.68);
    fragmentColor = vec4(rainCol, alpha);
  }
}