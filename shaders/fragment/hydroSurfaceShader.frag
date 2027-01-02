#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;

in vec2 texCoord;

uniform sampler2D hydroTex;
uniform isampler2D wallTex;
uniform sampler2D waterTex;
uniform sampler2D baseTex;
uniform sampler2D precipDepositionTex;
uniform sampler2D precipPhaseTex;
uniform sampler2D lightTex;

uniform vec2 resolution;
uniform vec2 texelSize;
uniform float dryLapse;
uniform float sunAngle;
uniform float landEvaporation;
uniform float waterEvaporation;
uniform float iterNum;
uniform float terrainDirty;
uniform float resetHydro;

layout(location = 0) out vec4 hydroOut;

#include "common.glsl"

// Fast O(1) amortized surface elevation lookup with exact fallback after terrain brush edits
int findTopSurfaceY(int ix, int prevBed, int H, bool forceScan)
{
  if (!forceScan && prevBed >= 0 && prevBed < H) {
    int d0 = texelFetch(wallTex, ivec2(ix, prevBed), 0)[DISTANCE];
    int dUp = (prevBed + 1 < H) ? texelFetch(wallTex, ivec2(ix, prevBed + 1), 0)[DISTANCE] : 1;
    if (d0 == 0 && dUp != 0) {
      return prevBed;
    }
    // Check small +/- 4 local band first (covers small edits/erosion in O(1))
    int yMin = max(0, prevBed - 4);
    int yMax = min(H - 1, prevBed + 4);
    for (int y = yMax; y >= yMin; y--) {
      int dc = texelFetch(wallTex, ivec2(ix, y), 0)[DISTANCE];
      int du = (y + 1 < H) ? texelFetch(wallTex, ivec2(ix, y + 1), 0)[DISTANCE] : 1;
      if (dc == 0 && du != 0) {
        return y;
      }
    }
  }

  // Coarse stride-8 top-down scan, then exact 8-cell refinement (fast even at H = 500)
  int yTop = H - 1;
  int coarseHit = 0;
  for (int y = yTop; y >= 0; y -= 8) {
    if (texelFetch(wallTex, ivec2(ix, y), 0)[DISTANCE] == 0) {
      coarseHit = min(y + 8, yTop);
      break;
    }
  }
  for (int y = coarseHit; y >= 0; y--) {
    if (texelFetch(wallTex, ivec2(ix, y), 0)[DISTANCE] == 0) {
      return y;
    }
  }
  return 0;
}

void main()
{
  int W = max(int(resolution.x), 1);
  int H = max(int(resolution.y), 1);
  int ix = wrapIx(int(floor(texCoord.x * resolution.x)), W);
  int ixL = wrapIx(ix - 1, W);
  int ixR = wrapIx(ix + 1, W);

  vec4 prev = sanitizeVec4(texelFetch(hydroTex, ivec2(ix, 0), 0), vec4(0.0, 0.0, 0.0, -1.0));
  int prevBed = (resetHydro > 0.5 || prev[HYDRO_BED] < -0.5) ? -1 : int(floor(prev[HYDRO_BED] + 0.5));
  bool forceScan = (resetHydro > 0.5 || terrainDirty > 0.5 || prevBed < 0);

  int bedY = findTopSurfaceY(ix, prevBed, H, forceScan);
  int airY = min(bedY + 1, H - 1);

  if (resetHydro > 0.5) {
    hydroOut = vec4(0.0, 0.0, 0.0, float(bedY));
    return;
  }

  float h = sanitizeFloat(prev[HYDRO_DEPTH], 0.0);
  float u = clamp(sanitizeFloat(prev[HYDRO_VEL], 0.0), -MAX_HYDRO_VEL, MAX_HYDRO_VEL);
  float turb = clamp(sanitizeFloat(prev[HYDRO_TURB], 0.0), 0.0, 1.0);

  ivec4 surfWall = texelFetch(wallTex, ivec2(ix, bedY), 0);
  int wType = surfWall[TYPE];
  float vegF = clamp(float(surfWall[VEGETATION]) / 127.0, 0.0, 1.0);

  // Handle sudden terrain elevation change from Land / Lower Land / Sea brushes conservatively
  if (prevBed >= 0 && bedY != prevBed) {
    float dBed = float(bedY - prevBed);
    if (wType == WALLTYPE_WATER) {
      h = clamp(h - dBed * 0.5, -0.22, 4.0);
      u *= 0.5;
    } else if (dBed > 0.0) {
      // Terrain raised (e.g. mountain/dam built): displace excess submerged depth gently so mountains never carry trapped floodwater
      h = max(h - dBed * 0.85, 0.0);
      u *= 0.4;
    }
  }

  // Estimate local terrain slope & coastal adjacency from neighbor cached beds
  vec4 prevL = sanitizeVec4(texelFetch(hydroTex, ivec2(ixL, 0), 0), prev);
  vec4 prevR = sanitizeVec4(texelFetch(hydroTex, ivec2(ixR, 0), 0), prev);
  int bedL = (prevL[HYDRO_BED] >= 0.0) ? clamp(int(floor(prevL[HYDRO_BED] + 0.5)), 0, H - 1) : bedY;
  int bedR = (prevR[HYDRO_BED] >= 0.0) ? clamp(int(floor(prevR[HYDRO_BED] + 0.5)), 0, H - 1) : bedY;
  ivec4 wallL = texelFetch(wallTex, ivec2(ixL, bedL), 0);
  ivec4 wallR = texelFetch(wallTex, ivec2(ixR, bedR), 0);
  float localSlope = 0.5 * abs(float(bedR - bedL));
  bool isBeach = (wType != WALLTYPE_WATER) && (wallL[TYPE] == WALLTYPE_WATER || wallR[TYPE] == WALLTYPE_WATER);

  // Sample coupled weather, soil, snow, wind & precipitation state
  vec4 surfWater = sanitizeVec4(texelFetch(waterTex, ivec2(ix, bedY), 0), vec4(0.0));
  vec4 surfPhase = sanitizeVec4(texelFetch(precipPhaseTex, ivec2(ix, bedY), 0), vec4(0.0));
  vec4 dep = clamp(sanitizeVec4(texelFetch(precipDepositionTex, ivec2(ix, bedY), 0), vec4(0.0)), vec4(0.0), vec4(20.0));

  ivec4 airWall = texelFetch(wallTex, ivec2(ix, airY), 0);
  vec4 rawAirBase = sanitizeVec4(texelFetch(baseTex, ivec2(ix, airY), 0), vec4(0.0, 0.0, 0.0, 288.0));
  vec4 rawAirWater = sanitizeVec4(texelFetch(waterTex, ivec2(ix, airY), 0), vec4(0.0));
  bool validAir = (airY > bedY) && (airWall[DISTANCE] != 0) && (rawAirWater[TOTAL] < 500.0) && (rawAirBase[TEMPERATURE] < 500.0);
  vec4 airBase = validAir ? rawAirBase : vec4(0.0, 0.0, 0.0, 288.0);
  vec4 airWater = validAir ? rawAirWater : vec4(0.0);
  vec4 airLight = validAir ? sanitizeVec4(texelFetch(lightTex, ivec2(ix, airY), 0), vec4(0.0)) : vec4(0.0);

  float airUvY = (float(airY) + 0.5) * texelSize.y;
  float airRealT = clamp(potentialToRealT(airBase[TEMPERATURE], airUvY), MIN_AIR_REAL_T, MAX_AIR_REAL_T);
  float airC = KtoC(airRealT);
  float airWindX = clamp(airBase[VX], -MAX_VEL, MAX_VEL);
  float airVapor = clamp(airWater[TOTAL] - airWater[CLOUD], 0.0, MAX_TOTAL_WATER);
  float sunW = clamp(airLight[SUNLIGHT] * max(cos(sunAngle), 0.0), 0.0, 1500.0);

  float rainDep = max(dep[RAIN_DEPOSITION], 0.0);
  float snowDep = max(dep[SNOW_DEPOSITION], 0.0);
  float frzDep = max(dep[FREEZING_RAIN_DEPOSITION], 0.0);
  float soilMoist = clamp(surfWater[SOIL_MOISTURE], 0.0, 1000.0);
  float snowCm = clamp(surfWater[SNOW], 0.0, 4000.0);
  float groundK = (surfWater[GROUND_TEMP] > 150.0 && surfWater[GROUND_TEMP] < 400.0) ? surfWater[GROUND_TEMP] : airRealT;
  float groundC = KtoC(groundK);
  float surfC = mix(groundC, airC, 0.42);
  float slush = clamp(surfPhase[SURF_SLUSH], 0.0, 1.0);

  if (wType == WALLTYPE_WATER) {
    // --- OPEN WATER BODY (LAKES, RIVERS, SEAS, RESERVOIRS) ---
    // h tracks real dynamic water-level rise / storm surge above baseline HYDRO_SEA_BASE
    h = clamp(h, -0.22, 4.5);

    // Direct rainfall + warm snowmelt entering the water body raises level very slowly (~10x slower than v47)
    float rainIn = min((rainDep + frzDep + snowDep * 0.45) * 0.0010, 0.00014);
    h += rainIn;

    // Gentle physical evaporation & natural coastal/basin outflow equilibrium so storms raise lakes subtly then smoothly recede
    float vpd = max(maxWater(clamp(airBase[TEMPERATURE], CtoK(0.0), CtoK(40.0))) - airVapor, 0.0);
    float evapWater = vpd * max(waterEvaporation, 0.00005) * (0.35 + abs(airWindX) * 2.4 + sunW * 0.00045) * 0.0015;
    if (h > 0.0) {
      // Natural spillway / coastal drainage relaxes flood surge smoothly back toward sea/lake baseline
      float spillway = h * 0.00018 + min(h, 0.000012);
      h = max(h - spillway - evapWater, 0.0);
    } else if (h < 0.0) {
      // Gentle hydrostatic restoration when wind set-down depresses water level
      h = min(h * 0.996 + 0.00018, 0.0);
    }

    // Wind & rain drive realistic surface ripples and wave turbulence on open water
    float windRipple = smoothstep(0.015, 0.22, abs(airWindX)) * 0.36;
    float rainRipple = clamp(rainDep * 0.65 + airWater[PRECIPITATION] * 1.1, 0.0, 0.75);
    turb = clamp(max(turb * 0.96, max(windRipple, rainRipple)), 0.0, 1.0);

    hydroOut = vec4(clamp(h, -0.22, 1.8), u, turb, float(bedY));
    return;
  }

  // --- LAND / TERRAIN / URBAN / RUNWAY / MOUNTAIN / DESERT / BEACH ---
  h = max(h, 0.0);

  // 1. Incoming physical water: rainfall, warm freezing-rain, snowmelt, and subtle aerial drizzle
  float rainLiquid = rainDep;
  if (frzDep > 0.0 && surfC > 0.35) {
    rainLiquid += frzDep;
  }
  // Rain-on-warm-ground snow contact melt (consistent with boundaryShader sticking physics)
  if (snowDep > 0.0 && surfC > 0.35) {
    rainLiquid += snowDep * smoothstep(0.35, 2.0, surfC) * 0.70;
  }

  // Real liquid precipitation intensity directly above ground (strictly gated by validAir & actual liquid phase, never wall soil moisture or dry snow!)
  float airLiquidRain = 0.0;
  if (validAir && airWater[PRECIPITATION] > 0.001) {
    vec4 airPhase = clamp(sanitizeVec4(texelFetch(precipPhaseTex, ivec2(ix, airY), 0), vec4(0.0)), vec4(0.0), vec4(MAX_PRECIP_FIELD));
    float pSumAir = airPhase.r + airPhase.g + airPhase.b + airPhase.a;
    float fbRainAir = smoothstep(0.2, 2.6, airC);
    float rainFracAir = (pSumAir > 1e-5) ? clamp(airPhase[PHASE_RAIN] / pSumAir, 0.0, 1.0) : fbRainAir;
    airLiquidRain = clamp(airWater[PRECIPITATION], 0.0, MAX_PRECIP_FIELD) * mix(fbRainAir, rainFracAir, smoothstep(0.0002, 0.003, pSumAir));
  }

  // Very slow, patient, realistic accumulation (~10x slower than v47):
  // Depressions fill smoothly millimeter by millimeter even under fast-forward x10 or wide mountain catchments!
  float waterIn = min(rainLiquid * 0.0032 + airLiquidRain * 0.000045, 0.00030);

  // Physical snowmelt contribution into streams & basins (strictly tied to real snowpack & above-zero warmth)
  if (snowCm > 0.05 && (surfC > 0.20 || groundC > 0.45)) {
    float meltDrive = max(surfC, 0.0) * 0.65 + max(groundC, 0.0) * 0.35 + sunW * 0.0022;
    float snowMeltIn = min(snowCm * 0.0005, meltDrive * 0.000045 * (1.0 + slush * 0.65 + rainDep * 0.8));
    waterIn += snowMeltIn;
  }

  // 2. Environment-specific Soil Infiltration, Saturation, Percolation & Storm Drainage (scaled proportionally with waterIn)
  float soilSat = smoothstep(14.0, 82.0, soilMoist); // 0 = dry unsaturated, 1 = fully saturated
  bool isRock = (wType == WALLTYPE_LAND) && (localSlope > 0.48 || (float(bedY) > resolution.y * 0.26 && vegF < 0.16));
  bool isDesertSand = (wType == WALLTYPE_LAND) && !isRock && !isBeach && (vegF < 0.12 && soilMoist < 18.0);

  float infilCap = 0.000012;       // topsoil infiltration capacity (cells/iter)
  float deepDrainRate = 0.000015;  // proportional groundwater percolation / storm-drainage rate
  if (wType == WALLTYPE_RUNWAY) {
    // Impermeable asphalt road/runway: pools very gradually in low spots, gentle camber/edge drainage
    infilCap = 0.0000025;
    deepDrainRate = 0.000018;
  } else if (wType == WALLTYPE_URBAN || wType == WALLTYPE_INDUSTRIAL) {
    // Urban pavement + municipal storm sewer system: handles light/moderate rain, floods streets slowly under sustained cloudbursts
    infilCap = 0.000010;
    deepDrainRate = 0.000060;
  } else if (isRock) {
    // Mountain rock: very low absorption & percolation -> steady mountain streams & alpine pools
    infilCap = 0.0000020 * (1.0 - 0.65 * soilSat);
    deepDrainRate = 0.000005;
  } else if (isBeach) {
    // Coastal sandy beach: highly permeable sand drains swash & rain naturally so water never stacks up on beaches
    infilCap = 0.000036 * (1.0 - 0.40 * soilSat);
    deepDrainRate = 0.00018;
  } else if (isDesertSand) {
    // Desert sand/hardpan: absorbs light rain well, slowly forms flash floods during sustained heavy cloudbursts
    infilCap = 0.000018;
    deepDrainRate = 0.000024;
  } else {
    // Plains / soil / forest: absorbs light rain when dry, saturates gradually under heavy storms, then slowly percolates
    float rootBonus = mix(0.85, 1.35, vegF);
    infilCap = 0.000015 * rootBonus * (1.0 - 0.85 * soilSat);
    deepDrainRate = 0.000015 * rootBonus;
  }

  // Frozen ground severely limits infiltration & percolation
  if (groundC < -0.5) {
    infilCap *= 0.18;
    deepDrainRate *= 0.20;
  }

  // Apply incoming water first, then topsoil infiltration + gentle proportional subsurface drainage (exact non-negative mass balance)
  float totalAvail = h + waterIn;
  float infiltrated = min(totalAvail, infilCap * (0.25 + 0.75 * smoothstep(0.0, 0.04, totalAvail)) + totalAvail * deepDrainRate);
  h = max(totalAvail - infiltrated, 0.0);

  // 3. Gradual Physical Evaporation (water persists calmly after rain stops, drying slowly over time)
  if (h > 0.0) {
    float vpd = max(maxWater(airRealT) - airVapor, 0.0);
    float evapScale = max(landEvaporation, 0.00004);
    float evapLoss = vpd * evapScale * (0.28 + abs(airWindX) * 2.6 + sunW * 0.0006) * 0.0014;
    // Gentle drying for paper-thin residual damp film (<0.003) so dry land eventually clears cleanly
    float thinEvap = (h < 0.003 && rainDep <= 0.0) ? 0.0000018 : 0.0;
    h = max(h - evapLoss - thinEvap, 0.0);
  }

  // 4. Hard physical safety cap (prevents unrealistic world-wide runaway flooding)
  h = clamp(h, 0.0, MAX_HYDRO_DEPTH);

  // 5. Freezing viscosity damping when surface is sub-freezing
  if (surfC < -1.0 && h < 0.15) {
    u *= 0.88;
  }

  // 6. Raindrop impact & wind surface ripple energy
  float rainImpactTurb = clamp(rainDep * 0.85 + airWater[PRECIPITATION] * 0.9, 0.0, 0.90) * smoothstep(0.003, 0.03, h);
  float windTurb = smoothstep(0.025, 0.25, abs(airWindX)) * 0.32 * smoothstep(0.015, 0.12, h);
  turb = clamp(max(turb * 0.955, max(rainImpactTurb, windTurb)), 0.0, 1.0);
  if (h < 0.001) {
    u = 0.0;
    turb *= 0.80;
  }

  hydroOut = vec4(h, clamp(u, -MAX_HYDRO_VEL, MAX_HYDRO_VEL), turb, float(bedY));
}
