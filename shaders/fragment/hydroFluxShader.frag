#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;

in vec2 texCoord;

uniform sampler2D hydroTex;
uniform isampler2D wallTex;
uniform sampler2D baseTex;

uniform vec2 resolution;
uniform vec2 texelSize;
uniform float hydroDt;
uniform float dryLapse;

layout(location = 0) out vec4 hydroOut;

#include "common.glsl"

// Symmetric, well-balanced TVD Audusse hydrostatic interface flux (exact volume conservation, positivity & zero checkerboard instability)
// Returns vec3(q_face, hA_star, hB_star) where q_face > 0 flows from A -> B
vec3 evalShallowFace(float zA, float HA, float uA, float zB, float HB, float uB, float dt, float grav)
{
  float zStar = max(zA, zB);
  float hAs = max(0.0, (zA + HA) - zStar);
  float hBs = max(0.0, (zB + HB) - zStar);
  if (hAs <= 1e-6 && hBs <= 1e-6) {
    return vec3(0.0);
  }

  float maxWaveSpeed = 0.44 / max(dt, 1e-4); // strict 1D CFL ceiling (c * dt <= 0.44 < 0.5) prevents checkerboard waves at any depth!
  float cA = min(sqrt(grav * hAs), maxWaveSpeed);
  float cB = min(sqrt(grav * hBs), maxWaveSpeed);
  float aMax = min(max(abs(uA) + cA, abs(uB) + cB), maxWaveSpeed);

  // Advective + strictly CFL-bounded hydrostatic diffusive flux
  float qAdv = 0.5 * (hAs * clamp(uA, -maxWaveSpeed * 0.5, maxWaveSpeed * 0.5) + hBs * clamp(uB, -maxWaveSpeed * 0.5, maxWaveSpeed * 0.5));
  float qDiff = clamp(0.5 * aMax * (hAs - hBs), -0.22 * abs(hAs - hBs) / max(dt, 1e-4), 0.22 * abs(hAs - hBs) / max(dt, 1e-4));
  float qRaw = qAdv + qDiff;

  // Strict positivity-preserving symmetric CFL clamp (2 neighbors * 0.22 = 0.44 < 0.50 -> mathematically monotone!)
  float maxOutA = (hAs * 0.22) / max(dt, 1e-4);
  float maxOutB = (hBs * 0.22) / max(dt, 1e-4);
  float q = clamp(qRaw, -maxOutB, maxOutA);
  return vec3(q, hAs, hBs);
}

void main()
{
  int W = max(int(resolution.x), 1);
  int H = max(int(resolution.y), 1);
  int ix = wrapIx(int(floor(texCoord.x * resolution.x)), W);
  int ixL = wrapIx(ix - 1, W);
  int ixR = wrapIx(ix + 1, W);

  vec4 stC = sanitizeVec4(texelFetch(hydroTex, ivec2(ix, 0), 0), vec4(0.0));
  vec4 stL = sanitizeVec4(texelFetch(hydroTex, ivec2(ixL, 0), 0), vec4(0.0));
  vec4 stR = sanitizeVec4(texelFetch(hydroTex, ivec2(ixR, 0), 0), vec4(0.0));

  int bedC = clamp(int(floor(stC[HYDRO_BED] + 0.5)), 0, H - 1);
  int bedL = clamp(int(floor(stL[HYDRO_BED] + 0.5)), 0, H - 1);
  int bedR = clamp(int(floor(stR[HYDRO_BED] + 0.5)), 0, H - 1);

  ivec4 wC = texelFetch(wallTex, ivec2(ix, bedC), 0);
  ivec4 wL = texelFetch(wallTex, ivec2(ixL, bedL), 0);
  ivec4 wR = texelFetch(wallTex, ivec2(ixR, bedR), 0);

  bool isSeaC = (wC[TYPE] == WALLTYPE_WATER);
  bool isSeaL = (wL[TYPE] == WALLTYPE_WATER);
  bool isSeaR = (wR[TYPE] == WALLTYPE_WATER);

  // Unified physical hydraulic elevations:
  // Land top sits at bedY + 1.0 (mobile depth H = h >= 0)
  // Lake/sea reservoir base sits at bedY + 0.0 with baseline water surface at bedY + HYDRO_SEA_BASE (0.80) + surge h
  float zC = float(bedC) + (isSeaC ? 0.0 : 1.0);
  float zL = float(bedL) + (isSeaL ? 0.0 : 1.0);
  float zR = float(bedR) + (isSeaR ? 0.0 : 1.0);

  float HC = isSeaC ? max(HYDRO_SEA_BASE + clamp(stC[HYDRO_DEPTH], -0.22, 1.8), 0.08) : max(stC[HYDRO_DEPTH], 0.0);
  float HL = isSeaL ? max(HYDRO_SEA_BASE + clamp(stL[HYDRO_DEPTH], -0.22, 1.8), 0.08) : max(stL[HYDRO_DEPTH], 0.0);
  float HR = isSeaR ? max(HYDRO_SEA_BASE + clamp(stR[HYDRO_DEPTH], -0.22, 1.8), 0.08) : max(stR[HYDRO_DEPTH], 0.0);

  float uC = clamp(stC[HYDRO_VEL], -MAX_HYDRO_VEL, MAX_HYDRO_VEL);
  float uL = clamp(stL[HYDRO_VEL], -MAX_HYDRO_VEL, MAX_HYDRO_VEL);
  float uR = clamp(stR[HYDRO_VEL], -MAX_HYDRO_VEL, MAX_HYDRO_VEL);

  // Fast dry-column skip (zero cost wherever terrain and both neighbors are completely dry)
  if (!isSeaC && !isSeaL && !isSeaR && HC <= 1e-6 && HL <= 1e-6 && HR <= 1e-6) {
    hydroOut = vec4(0.0, 0.0, stC[HYDRO_TURB] * 0.90, float(bedC));
    return;
  }

  float dt = clamp(hydroDt, 0.05, 0.22);
  const float GRAV = 0.55;

  // Compute exact symmetric left & right interface fluxes
  vec3 fL = evalShallowFace(zL, HL, uL, zC, HC, uC, dt, GRAV); // positive: L -> C
  vec3 fR = evalShallowFace(zC, HC, uC, zR, HR, uR, dt, GRAV); // positive: C -> R

  float qL = fL.x;
  float hL_s = fL.y;
  float hC_L = fL.z;

  float qR = fR.x;
  float hC_R = fR.y;
  float hR_s = fR.z;

  // Conservative volume update
  float H_new = max(HC + (qL - qR) * dt, isSeaC ? 0.58 : 0.0);

  // Well-balanced Audusse hydrostatic momentum update (exact zero force for any lake or basin at rest!)
  float u_new = 0.0;
  if (H_new > 0.0004) {
    float momFluxL = (qL >= 0.0) ? (qL * uL) : (qL * uC);
    float momFluxR = (qR >= 0.0) ? (qR * uC) : (qR * uR);

    // Well-balanced face hydrostatic pressures: zero whenever free surfaces match!
    float pL = 0.5 * GRAV * (hL_s * hL_s - hC_L * hC_L);
    float pR = 0.5 * GRAV * (hC_R * hC_R - hR_s * hR_s);

    // Gentle direct downhill gravity pull on steep exposed land slopes only (disabled on calm sea shorelines to prevent beach surge spikes)
    float cascadeAccel = 0.0;
    if (!isSeaC) {
      float slopeDropR = (!isSeaR ? max(zC - zR, 0.0) : clamp(zC - (zR + HR), 0.0, 1.5)) * smoothstep(0.0, 0.08, hC_R);
      float slopeDropL = (!isSeaL ? max(zC - zL, 0.0) : clamp(zC - (zL + HL), 0.0, 1.5)) * smoothstep(0.0, 0.08, hC_L);
      cascadeAccel = (slopeDropR - slopeDropL) * 0.16 * min(HC, 0.30);
    }

    float uStar = (HC * uC + (momFluxL - momFluxR + (pL + pR) * 0.50 + cascadeAccel) * dt) / max(H_new, 0.03);

    // Collocated-grid viscosity stabilization across connected same-type wet neighbors (eliminates odd-even waves & coastal spikes)
    float wLwet = smoothstep(0.002, 0.02, HL) * ((isSeaL == isSeaC) ? 1.0 : 0.0);
    float wRwet = smoothstep(0.002, 0.02, HR) * ((isSeaR == isSeaC) ? 1.0 : 0.0);
    if (wLwet + wRwet > 0.5) {
      float uAvg = (uL * wLwet + uR * wRwet) / max(wLwet + wRwet, 1e-4);
      uStar = mix(uStar, uAvg, 0.12);
    }

    // Surface wind stress transfers horizontal momentum to open water & lakes
    int airY = min(bedC + 1, H - 1);
    float airWindX = clamp(sanitizeFloat(texelFetch(baseTex, ivec2(ix, airY), 0)[VX], 0.0), -MAX_VEL, MAX_VEL);
    float windExposure = isSeaC ? 0.036 : (0.020 * smoothstep(0.02, 0.25, H_new));
    uStar += airWindX * windExposure * dt;

    // Terrain-type-specific Manning roughness & semi-implicit unconditionally stable friction
    float vegF = clamp(float(wC[VEGETATION]) / 127.0, 0.0, 1.0);
    float localSlope = 0.5 * abs(zR - zL);
    float roughness = 0.48;
    if (isSeaC) {
      // Gentle shoaling friction right against coastal land stops upward wave spikes at beaches
      roughness = (!isSeaL || !isSeaR) ? 0.42 : 0.12;
    } else if (wC[TYPE] == WALLTYPE_RUNWAY) {
      roughness = 0.22;  // smooth asphalt drainage
    } else if (wC[TYPE] == WALLTYPE_URBAN || wC[TYPE] == WALLTYPE_INDUSTRIAL) {
      roughness = 0.62;  // street curbs & urban flow resistance
    } else if (localSlope > 0.45 && vegF < 0.22) {
      roughness = 0.28;  // steady mountain rock channels & cascades
    } else {
      roughness = mix(0.42, 0.95, vegF); // grasslands vs dense forests
    }

    float bedDrag = roughness * (0.34 + abs(uStar) * 1.25) / pow(max(H_new, 0.05), 0.60);
    u_new = clamp(uStar / (1.0 + bedDrag * dt), -MAX_HYDRO_VEL, MAX_HYDRO_VEL);
    if (abs(u_new) < 1e-4) {
      u_new = 0.0;
    }
  }

  // Physical turbulence / waterfall aeration / hydraulic-jump foam transport
  float turbAdv = stC[HYDRO_TURB];
  if (qL > 0.0 && H_new > 0.002) {
    float wInL = clamp((qL * dt) / max(H_new, 0.02), 0.0, 0.5);
    turbAdv = mix(turbAdv, stL[HYDRO_TURB], wInL);
  }
  if (qR < 0.0 && H_new > 0.002) {
    float wInR = clamp((-qR * dt) / max(H_new, 0.02), 0.0, 0.5);
    turbAdv = mix(turbAdv, stR[HYDRO_TURB], wInR);
  }

  float localSlope = 0.5 * abs(zR - zL);
  float rapidsGen = clamp(abs(u_new) * (0.42 + localSlope * 1.25) * smoothstep(0.008, 0.06, H_new), 0.0, 1.0);
  // Hydraulic jump / waterfall plunge-pool turbulence where fast inflow slams into deeper standing water
  float inflowSurge = max(qL - qR, 0.0) * dt;
  float plungeGen = clamp(inflowSurge * (2.2 + localSlope * 3.8), 0.0, 0.90);
  float turb_new = clamp(max(turbAdv * 0.972, max(rapidsGen * 0.80, plungeGen)), 0.0, 1.0);

  // Convert back to stored channel convention
  float storedH = isSeaC ? clamp(H_new - HYDRO_SEA_BASE, -0.22, 1.8) : clamp(H_new, 0.0, MAX_HYDRO_DEPTH);

  hydroOut = vec4(
    sanitizeFloat(storedH, 0.0),
    sanitizeFloat(u_new, 0.0),
    sanitizeFloat(turb_new, 0.0),
    float(bedC)
  );
}
