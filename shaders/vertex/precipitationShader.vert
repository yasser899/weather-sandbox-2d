#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

layout(location = 0) in vec2 dropPosition;
layout(location = 1) in vec2 mass; //[0] water   [1] ice
layout(location = 2) in float density;

// transform feedback varyings (exact 5-float save-compatible layout):
out vec2 position_out;
out vec2 mass_out;
out float density_out;

// via fragment shader to feedback framebuffers for feedback to fluid & renderer:
out vec4 feedback;   // [MASS, HEAT, VAPOR, lightningIntensity / inactiveBinCount]
out vec4 deposition; // [RAIN_DEPOSITION, SNOW_DEPOSITION, HAIL_DEPOSITION, FREEZING_RAIN_DEPOSITION]
out vec4 precipType; // [PHASE_RAIN, PHASE_SNOW, PHASE_PELLET, PHASE_HAIL]
flat out float v_isSprite; // 1.0 for 12x12 cloud feedback sprites, 0.0 for 1x1 count/lightning pixels

vec2 texCoord = vec2(0.0);
vec4 water = vec4(0.0);
vec4 base = vec4(0.0, 0.0, 0.0, 288.0);
float realTemp = 288.0;

uniform sampler2D baseTex;
uniform sampler2D waterTex;
uniform sampler2D lightningDataTex;
uniform isampler2D wallTex;
uniform sampler2D hydroTex;

uniform vec2 resolution;
uniform vec2 texelSize;
uniform float dryLapse;

uniform float iterNum;          // used as seed for random function
uniform float numDroplets;      // total number of droplets
uniform float inactiveDroplets; // used to maintain constant spawnrate
uniform int u_countInactive;    // 1 only on iterations when inactive count at (0,0) is read

uniform float evapHeat;
uniform float meltingHeat;

// precipitation settings:
uniform float aboveZeroThreshold; // 1.0
uniform float subZeroThreshold;   // 0.005
uniform float spawnChanceMult;
uniform float snowDensity;        // 0.2 - 0.5
uniform float fallSpeed;          // 0.0003
uniform float growthRate0C;       // 0.0001
uniform float growthRate_30C;     // 0.001
uniform float freezingRate;       // 0.01
uniform float meltingRate;        // 0.01
uniform float evapRate;           // 0.0008

#include "common.glsl"

vec2 newPos = vec2(0.0);
vec2 newMass = vec2(-2.0, 0.0);
float newDensity = 1.0;

bool isActive = true;
bool spawned = false;
bool lightningSpawned = false;

float wrapClipX(float x)
{
  return fract((sanitizeFloat(x, 0.0) + 1.0) * 0.5) * 2.0 - 1.0;
}

void disableDroplet()
{
  float safeX = clamp(sanitizeFloat(dropPosition.x, 0.0), -1.0, 1.0);
  float safeY = clamp(sanitizeFloat(dropPosition.y, 0.0), -1.0, 1.0);
  newMass[WATER] = -2. - safeX; // disable droplet by making water negative and save position as seed for respawning
  newMass[ICE] = safeY;         // save position as seed for random function when respawning later
}

// Compute outward local terrain normal from neighboring wall cells
vec2 estimateTerrainNormal(vec2 uv)
{
  int wL = texture(wallTex, wrapSimUv(uv - vec2(texelSize.x, 0.0)))[DISTANCE];
  int wR = texture(wallTex, wrapSimUv(uv + vec2(texelSize.x, 0.0)))[DISTANCE];
  int wD = texture(wallTex, wrapSimUv(uv - vec2(0.0, texelSize.y)))[DISTANCE];
  int wU = texture(wallTex, wrapSimUv(uv + vec2(0.0, texelSize.y)))[DISTANCE];
  float nx = float((wL == 0 ? 1 : 0) - (wR == 0 ? 1 : 0));
  float ny = float((wD == 0 ? 1 : 0) - (wU == 0 ? 1 : 0));
  vec2 n = vec2(nx, max(ny, 0.45));
  float len = length(n);
  return len > 0.01 ? (n / len) : vec2(0.0, 1.0);
}

void main()
{
  feedback = vec4(0.0);
  deposition = vec4(0.0);
  precipType = vec4(0.0);
  v_isSprite = 0.0;

  bool invalidDrop = (isnan(dropPosition.x) || isinf(dropPosition.x) ||
                      isnan(dropPosition.y) || isinf(dropPosition.y) ||
                      isnan(mass[WATER]) || isinf(mass[WATER]) ||
                      isnan(mass[ICE]) || isinf(mass[ICE]) ||
                      isnan(density) || isinf(density));

  newPos = invalidDrop ? vec2(0.0) : vec2(wrapClipX(dropPosition.x), clamp(dropPosition.y, -1.05, 1.05));
  newMass = invalidDrop ? vec2(-2.0, 0.0) : mass; // amount of water and ice carried
  newDensity = invalidDrop ? 1.0 : clamp(density, 0.0, 5.0);
                          // encodes hydrometeor density/regime:
                          //   0.10..0.36  dry snow
                          //   0.22..0.70  wet snow (with liquid water > 0)
                          //   0.38..0.78  rimed graupel
                          //   0.78..0.96  refrozen sleet / ice pellets
                          //   0.97..1.03  rain / supercooled freezing rain
                          //   1.08..1.95  true convective hail (glacial ice density 0.917)
                          //   2.05..4.95  bouncing / rolling hailstone or sleet pellet on terrain

  // Stable bit-exact per-particle variation seeds (matches precipDisplayShader.vert exactly, zero Adreno banding)
  uint _vid1 = uint(gl_VertexID);
  _vid1 = (_vid1 ^ 61u) ^ (_vid1 >> 16u);
  _vid1 *= 9u;
  _vid1 = _vid1 ^ (_vid1 >> 4u);
  _vid1 *= 0x27d4eb2du;
  _vid1 = _vid1 ^ (_vid1 >> 15u);
  float idSeed = float(_vid1 & 0x00FFFFFFu) / 16777216.0;
  uint _vid2 = uint(gl_VertexID) * 1664525u + 1013904223u;
  _vid2 = (_vid2 ^ (_vid2 >> 13u)) * 1274126177u;
  _vid2 = _vid2 ^ (_vid2 >> 16u);
  float driftSeed = float(_vid2 & 0x00FFFFFFu) / 16777216.0;

  if (invalidDrop || !(mass[WATER] >= 0.)) { // inactive or corrupted (NaN-safe)
    // Strictly uniform, collision-free integer-hashed map-wide sampling across [0, 1]^2 (mobile Adreno safe)
    uint vidU = uint(gl_VertexID);
    uint iterU = uint(max(iterNum, 0.0));
    uint hx = hash(vidU * 747796405u + iterU * 2891336453u + 1013904223u);
    uint hy = hash((vidU ^ (iterU * 1664525u)) * 277803737u + 2246822519u);
    texCoord = wrapSimUv(vec2(float(hx & 0x00FFFFFFu) / 16777216.0,
                              float(hy & 0x00FFFFFFu) / 16777216.0));

    // Sample water first so clear-sky and wall inactive droplets skip baseTex/wallTex fetches entirely
    water = texture(waterTex, texCoord);

#define initalMass 0.15
    float minThreshold = min(aboveZeroThreshold, subZeroThreshold);

    if (water[TOTAL] < 500.0 && water[CLOUD] > minThreshold) {
      ivec4 wallSpawn = texture(wallTex, texCoord);
      if (wallSpawn[DISTANCE] != 0) {
        base = texture(baseTex, texCoord);
        realTemp = potentialToRealT(base[TEMPERATURE]); // in Kelvin
        float TwK = wetBulbTempK(realTemp, water[TOTAL]);
        float TwC = KtoC(TwK);

        // Smooth nucleation threshold around 0 C wet-bulb; require genuinely developed clouds (never faint wisps)
        float coldTh = max(subZeroThreshold, 0.22);
        float warmTh = max(aboveZeroThreshold, 0.55);
        float threshold = mix(coldTh, warmTh, smoothstep(-2.0, 4.0, TwC));

        if (water[CLOUD] > threshold && base[TEMPERATURE] < 500.) {
          float effInactive = max(inactiveDroplets, max(numDroplets * 0.04, 80.0));
          float rawExcess = water[CLOUD] - threshold;
          // Convex onset ramp over first 0.25 above threshold suppresses marginal wisps; sublinear cap distributes across thick cloud bases
          float onsetRamp = smoothstep(0.0, 0.25, rawExcess);
          float cloudExcess = onsetRamp * pow(max(min(rawExcess, 2.5), 1e-6), 0.72);
          float spawnChance = (cloudExcess / effInactive) * resolution.x * resolution.y * spawnChanceMult * 1.25;
          spawnChance = min(spawnChance, 0.22);

          // Independent integer-hashed stochastic threshold per droplet
          uint hr = hash(hx ^ (hy * 3266489917u) ^ (iterU * 668265263u));
          float nrmRand = float(hr & 0x00FFFFFFu) / 16777216.0;

          if (spawnChance > nrmRand) {
            spawned = true;
            newPos = vec2((texCoord.x - 0.5) * 2., (texCoord.y - 0.5) * 2.);

            // Natural skewed size spectrum: more fine-to-medium hydrometeors, fewer heavy ones
            float sizeVar = mix(0.68, 1.48, idSeed * idSeed);
            float spawnMass = initalMass * sizeVar;

            if (TwC <= 0.0) { // freezing wet-bulb (includes 0 C and slightly above 0 C in subsaturated air)
              newMass[WATER] = 0.0;
              newMass[ICE] = spawnMass;
              feedback[HEAT] += newMass[ICE] * meltingHeat;
              newDensity = clamp(snowDensity * mix(0.76, 1.26, driftSeed), 0.10, 0.34);

              // Preserve lightning generation in deep convective ice clouds
              vec4 lightningData = texture(lightningDataTex, vec2(0.5));
              const float lightningCloudDensityThreshold = 2.5;
              const float lightningChanceMultiplier = 0.0033;
              float cloudPlusPrecipDensity = water[CLOUD] + water[PRECIPITATION];
              float lightningSpawnChance = max((cloudPlusPrecipDensity - lightningCloudDensityThreshold) * lightningChanceMultiplier, 0.);
              const float minIterationsSinceLastLightningBolt = 30.;

              if (lightningData[START_ITERNUM] < iterNum - minIterationsSinceLastLightningBolt &&
                  random2d(vec2(base[TEMPERATURE] * 0.2324, water[TOTAL] * 7.7)) < lightningSpawnChance) {
                lightningSpawned = true;
                isActive = false;
                gl_PointSize = 1.0;
                feedback.xy = texCoord;
                feedback[START_ITERNUM] = iterNum;
                feedback[INTENSITY] = clamp(cloudPlusPrecipDensity / 10.0 + (random2d(texCoord) - 0.5), 0.01, 4.0);
                gl_Position = vec4(vec2(-1. + texelSize.x * 3., -1. + texelSize.y), 0.0, 1.0);
              }
            } else if (TwC < 1.2 && idSeed < smoothstep(1.2, 0.0, TwC) * 0.65) {
              // Marginal near-freezing cloud: nucleate wet snow / mixed embryo
              float liquidFrac = clamp(TwC * 0.35, 0.12, 0.45);
              newMass[WATER] = spawnMass * liquidFrac;
              newMass[ICE] = spawnMass * (1.0 - liquidFrac);
              feedback[HEAT] += newMass[ICE] * meltingHeat;
              newDensity = clamp(snowDensity * 1.45 + liquidFrac * 0.28, 0.24, 0.52);
            } else {
              newMass[WATER] = spawnMass; // warm rain coalescence
              newMass[ICE] = 0.0;
              newDensity = 1.0;
            }
            feedback[VAPOR] -= spawnMass;
          }
        }
      }
    }

    if (spawned) {
      if (!lightningSpawned) {
        gl_PointSize = 1.0;
        gl_Position = vec4(newPos, 0.0, 1.0);
      }
    } else { // still inactive
      isActive = false;
      if (u_countInactive != 0) {
        gl_PointSize = 1.0;
        // Spread inactive count across 64 bins at (x=2..65, y=0) on channel .a (completely isolated from
        // sprite MASS feedback and lightning pixel (1,0)). Exact integers in RGBA16F up to 131,072 droplets!
        int bin = int(uint(gl_VertexID) & 63u);
        int binX = min(2 + bin, max(int(resolution.x) - 1, 2));
        feedback = vec4(0.0, 0.0, 0.0, 1.0);
        gl_Position = vec4(-1.0 + (float(binX) * 2.0 + 1.0) * texelSize.x, -1.0 + texelSize.y, 0.0, 1.0);
      } else {
        gl_PointSize = 1.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    }
  }

  if (isActive) {
    if (!spawned) {
      texCoord = wrapSimUv(newPos * 0.5 + 0.5);
      water = sanitizeVec4(texture(waterTex, texCoord), vec4(0.0));
      base = sanitizeVec4(texture(baseTex, texCoord), vec4(0.0, 0.0, 0.0, 288.0));
      base.xy = clamp(base.xy, vec2(-MAX_VEL), vec2(MAX_VEL));
      realTemp = clamp(potentialToRealT(base[TEMPERATURE]), MIN_AIR_REAL_T, MAX_AIR_REAL_T);
    }

    float totalMass = max(newMass[WATER] + newMass[ICE], 0.0);

    if (newDensity >= 2.0) {
      // --- BOUNCING / ROLLING HAILSTONE OR SLEET PELLET ON TERRAIN ---
      float bIdx = floor(newDensity);   // 2 = final hop/roll, 3 = 2nd hop, 4 = 1st high hop
      float bPhase = fract(newDensity); // counts down from ~0.95 to 0.02
      float hopRate = 0.048 / clamp(pow(max(totalMass, 0.12), 0.20), 0.65, 1.45);
      float nextPhase = bPhase - hopRate;

      vec2 surfN = estimateTerrainNormal(texCoord);
      vec2 surfT = vec2(surfN.y, -surfN.x); // tangent pointing downhill (+x if left-higher slope)
      float slopeSign = (abs(surfN.x) > 0.12) ? sign(surfN.x) : (idSeed > 0.5 ? 1.0 : -1.0);

      // Parabolic vertical hop arc scaled by bounce index & hail size
      float hopScale = (bIdx - 1.35) * mix(0.65, 1.45, clamp(totalMass * 0.7, 0.0, 1.0));
      float vyHop = (bPhase - 0.48) * 0.0028 * hopScale;
      float vxRoll = (slopeSign * 0.0011 * (0.45 + abs(surfN.x) * 1.4) + (base.x * 0.50 / resolution.x) * 2.0) * (0.7 + 0.6 * idSeed);

      vec2 candPos = newPos + vec2(vxRoll, vyHop);
      candPos.x = wrapClipX(candPos.x);
      vec2 candUv = wrapSimUv(candPos * 0.5 + 0.5);

      ivec4 candWall = texture(wallTex, candUv);
      bool hitAgain = (candPos.y < -1.0 || candWall[DISTANCE] == 0);

      if (hitAgain) {
        // Snap onto surface cell cleanly for deposition or subsequent bounce
        vec2 depPos = candPos;
        if (candWall[DISTANCE] == 0 && texture(wallTex, wrapSimUv(candUv + vec2(0.0, texelSize.y)))[DISTANCE] == 0) {
          depPos.y += texelSize.y * 2.0;
        }

        if (bIdx >= 3.0 && newMass[ICE] > 0.10 && candPos.y > -0.99 && candWall[TYPE] != WALLTYPE_WATER) {
          // Subsequent smaller bounce & partial visual fragmentation
          deposition[HAIL_DEPOSITION] = newMass[ICE] * 0.30;
          newMass[ICE] *= 0.70;
          // Lift safely just above wall surface so stone never clips underground
          newPos = vec2(wrapClipX(candPos.x), max(newPos.y, candPos.y + texelSize.y * 1.5));
          vec2 checkUv = wrapSimUv(newPos * 0.5 + 0.5);
          if (texture(wallTex, checkUv)[DISTANCE] == 0) {
            newPos.y += texelSize.y * 2.2;
          }
          newDensity = (bIdx - 1.0) + 0.90;
          float bounceMass = newMass[ICE] + newMass[WATER];
          feedback[MASS] = bounceMass * 0.5;
          precipType[PHASE_HAIL] = bounceMass * 0.5;
        } else {
          // Final settle onto ground (keep inside clip bounds so y=0 flat terrain receives deposition)
          newPos = vec2(wrapClipX(depPos.x), max(depPos.y, -1.0 + texelSize.y));
          deposition[HAIL_DEPOSITION] = newMass[ICE];
          deposition[RAIN_DEPOSITION] = newMass[WATER];
          disableDroplet();
        }
      } else if (nextPhase <= 0.03) {
        // Hop ended while still airborne (e.g. off a ledge): resume falling hail until actual surface contact
        newPos = candPos;
        newDensity = 1.15;
        feedback[MASS] = totalMass * 0.5;
        precipType[PHASE_HAIL] = totalMass * 0.5;
      } else {
        newPos = candPos;
        newDensity = bIdx + nextPhase;
        feedback[MASS] = totalMass * 0.5;
        precipType[PHASE_HAIL] = totalMass * 0.5;
      }
    } else if (totalMass < 0.035) {
      // Evaporation of tiny residual droplet
      feedback[HEAT] = -(totalMass * evapHeat);
      feedback[VAPOR] = totalMass;
      disableDroplet();
    } else {
      ivec4 wallHere = texture(wallTex, texCoord);
      bool hitWall = (newPos.y < -1.0 || wallHere[DISTANCE] == 0 || water[TOTAL] > 1000.0);
      bool hitSnowpack = false;
      vec2 hitSnowSurfUv = texCoord;

      // Physical collision against 45-degree slopes, rising accumulated snowpack, AND dynamic surface water bodies!
      float hydroColH = max(sanitizeFloat(texture(hydroTex, vec2(fract(texCoord.x), 0.5))[HYDRO_DEPTH], 0.0), 0.0);
      int maxCheckVert = max(4, int(ceil(hydroColH)) + 2);
      if (!hitWall && wallHere[VERT_DISTANCE] >= 1 && wallHere[VERT_DISTANCE] <= maxCheckVert) {
        vec2 underUv = wrapSimUv(vec2(texCoord.x, texCoord.y - float(wallHere[VERT_DISTANCE]) * texelSize.y));
        ivec4 underWall = texture(wallTex, underUv);
        if (underWall[DISTANCE] == 0 && underWall[VERT_DISTANCE] == 0) {
          float localX = fract(texCoord.x * resolution.x);
          float localY = fract(texCoord.y * resolution.y);
          float yAboveBare = float(wallHere[VERT_DISTANCE] - 1) + localY;
          if (underWall[TYPE] == WALLTYPE_WATER) {
            // Rising lake / sea surge collision
            float seaSurfaceAbove = max(hydroColH - (1.0 - HYDRO_SEA_BASE), 0.0);
            if (seaSurfaceAbove > 0.02 && yAboveBare <= seaSurfaceAbove) {
              hitSnowpack = true;
              hitSnowSurfUv = underUv;
            }
          } else {
            vec4 underWater = sanitizeVec4(texture(waterTex, underUv), vec4(0.0));
            vec2 row1Uv = wrapSimUv(underUv + vec2(0.0, texelSize.y));
            bool leftSlope = (texture(wallTex, wrapSimUv(row1Uv - vec2(texelSize.x, 0.0)))[DISTANCE] == 0);
            bool rightSlope = (texture(wallTex, wrapSimUv(row1Uv + vec2(texelSize.x, 0.0)))[DISTANCE] == 0);
            float bareSurfY = 0.0;
            if (leftSlope && !rightSlope)
              bareSurfY = 1.0 - localX;
            else if (rightSlope && !leftSlope)
              bareSurfY = localX;
            else if (leftSlope && rightSlope)
              bareSurfY = max(1.0 - localX, localX);

            float snowC = max(underWater[SNOW], 0.0);
            float snowTopCells = 0.0;
            if (snowC > 0.001 || wallHere[VERT_DISTANCE] <= 4) {
              float snowL = snowC;
              float snowR = snowC;
              for (int dy = -1; dy <= 1; dy++) {
                vec2 lUv = wrapSimUv(vec2(underUv.x - texelSize.x, underUv.y + float(dy) * texelSize.y));
                ivec4 lW = texture(wallTex, lUv);
                if (lW[VERT_DISTANCE] == 0 && lW[TYPE] != WALLTYPE_WATER) {
                  snowL = max(sanitizeFloat(texture(waterTex, lUv)[SNOW], snowC), 0.0);
                  break;
                }
              }
              for (int dy = -1; dy <= 1; dy++) {
                vec2 rUv = wrapSimUv(vec2(underUv.x + texelSize.x, underUv.y + float(dy) * texelSize.y));
                ivec4 rW = texture(wallTex, rUv);
                if (rW[VERT_DISTANCE] == 0 && rW[TYPE] != WALLTYPE_WATER) {
                  snowR = max(sanitizeFloat(texture(waterTex, rUv)[SNOW], snowC), 0.0);
                  break;
                }
              }
              float snowInterp = (localX < 0.5) ? mix(snowL, snowC, localX + 0.5) : mix(snowC, snowR, localX - 0.5);
              float approxSlush = (underWater[GROUND_TEMP] > 150.0 && underWater[GROUND_TEMP] < 400.0)
                ? smoothstep(-0.2, 1.2, KtoC(underWater[GROUND_TEMP])) * 0.40 : 0.0;
              snowTopCells = snowHeightInCells(snowInterp, approxSlush);
            }
            float yRelBare = yAboveBare - bareSurfY;
            if (yRelBare <= max(snowTopCells, hydroColH)) {
              hitSnowpack = true;
              hitSnowSurfUv = underUv;
            }
          }
        }
      }

      if (hitWall || hitSnowpack) {
        // Snap onto exact surface row (wall[VERT_DISTANCE] == 0) while preserving exact horizontal landing X!
        vec2 surfUv = hitSnowpack ? hitSnowSurfUv : vec2(fract(texCoord.x), max(texCoord.y, texelSize.y * 0.5));
        if (!hitSnowpack) {
          vec2 aboveOrig = vec2(surfUv.x, min(surfUv.y + texelSize.y, 0.995));
          if (texture(wallTex, aboveOrig)[DISTANCE] == 0) {
            float windDir = (abs(base.x) > 0.001) ? sign(base.x) : 0.0;
            vec2 backUv = vec2(fract(surfUv.x - windDir * texelSize.x), surfUv.y);
            if (texture(wallTex, backUv)[DISTANCE] == 0 && texture(wallTex, vec2(backUv.x, min(backUv.y + texelSize.y, 0.995)))[DISTANCE] != 0) {
              surfUv = backUv;
            } else {
              for (int lift = 0; lift < 8; lift++) {
                vec2 aboveUv = vec2(surfUv.x, min(surfUv.y + texelSize.y, 0.995));
                if (texture(wallTex, aboveUv)[DISTANCE] == 0) {
                  surfUv.y = aboveUv.y;
                } else {
                  break;
                }
              }
            }
          }
        }
        // Center Y squarely on the exact VERT_DISTANCE == 0 surface pixel row so 100% of mass deposits onto terrain
        float surfRowY = (floor(surfUv.y * resolution.y) + 0.5) * texelSize.y;
        newPos = vec2(wrapClipX(surfUv.x * 2.0 - 1.0), max(surfRowY * 2.0 - 1.0, -1.0 + texelSize.y));
        ivec4 surfWall = texture(wallTex, surfUv);
        vec4 surfWater = sanitizeVec4(texture(waterTex, surfUv), vec4(0.0));
        vec2 airAboveUv = vec2(surfUv.x, min(surfUv.y + texelSize.y, 0.995));
        vec4 airAboveBase = sanitizeVec4(texture(baseTex, airAboveUv), vec4(0.0, 0.0, 0.0, 288.0));
        vec4 airAboveWater = sanitizeVec4(texture(waterTex, airAboveUv), vec4(0.0));
        float airTempAbove = clamp(potentialToRealT(airAboveBase[TEMPERATURE], airAboveUv.y), MIN_AIR_REAL_T, MAX_AIR_REAL_T);
        float TwAboveC = KtoC(wetBulbTempK(airTempAbove, airAboveWater[TOTAL]));
        float groundTempK = (surfWall[TYPE] == WALLTYPE_WATER) ? clamp(sanitizeFloat(texture(baseTex, surfUv)[TEMPERATURE], CtoK(20.0)), CtoK(0.0), CtoK(maxWaterTemp))
                          : ((surfWater[GROUND_TEMP] > 150.0 && surfWater[GROUND_TEMP] < 400.0) ? surfWater[GROUND_TEMP] : airTempAbove);
        float groundC = KtoC(groundTempK);

        bool isHail = (newDensity >= 1.05 && newMass[ICE] > 0.04);
        float hitIceFrac = newMass[ICE] / max(newMass[WATER] + newMass[ICE], 1e-5);
        bool isSleet = (!isHail && newDensity >= 0.82 && hitIceFrac >= 0.65 && newMass[ICE] > 0.03);
        bool isPureLiquid = (newMass[ICE] <= 0.015);

        if (isHail) {
          // Hail impact: partial bounce & fragmentation on solid terrain, damped by deep soft snow
          if (surfWall[TYPE] != WALLTYPE_WATER && newPos.y > -0.99 && newMass[ICE] > 0.09) {
            deposition[HAIL_DEPOSITION] = newMass[ICE] * 0.42;
            deposition[RAIN_DEPOSITION] = newMass[WATER];
            newMass[ICE] *= 0.58;
            newMass[WATER] = 0.0;

            float snowLiftCells = snowHeightInCells(max(surfWater[SNOW], 0.0), 0.0);
            newPos.y = max(newPos.y, (surfUv.y + texelSize.y * (1.1 + snowLiftCells)) * 2.0 - 1.0);
            if (texture(wallTex, wrapSimUv(newPos * 0.5 + 0.5))[DISTANCE] == 0) {
              newPos.y += texelSize.y * 2.2;
            }
            bool hardSurf = (surfWall[TYPE] == WALLTYPE_RUNWAY || surfWall[TYPE] == WALLTYPE_URBAN || surfWall[TYPE] == WALLTYPE_INDUSTRIAL || surfWater[SNOW] < 3.5);
            float bounceTier = (hardSurf && newMass[ICE] > 0.55) ? 4.0 : (hardSurf ? 3.0 : 2.0);
            newDensity = bounceTier + 0.92;
            precipType[PHASE_HAIL] = newMass[ICE];
          } else {
            deposition[HAIL_DEPOSITION] = newMass[ICE];
            deposition[RAIN_DEPOSITION] = newMass[WATER];
            disableDroplet();
          }
        } else if (isSleet) {
          // Sleet / ice pellets: hard ice deposition + occasional tiny crisp micro-hop on hard ground
          deposition[HAIL_DEPOSITION] = newMass[ICE] * 0.65;
          deposition[SNOW_DEPOSITION] = newMass[ICE] * 0.35;
          deposition[RAIN_DEPOSITION] = newMass[WATER];
          if (surfWall[TYPE] != WALLTYPE_WATER && surfWater[SNOW] < 3.0 && newMass[ICE] > 0.07 && idSeed > 0.50 && newPos.y > -0.99) {
            newMass[ICE] *= 0.35;
            newMass[WATER] = 0.0;
            newPos.y = max(newPos.y, (surfUv.y + texelSize.y * 1.1) * 2.0 - 1.0);
            if (texture(wallTex, wrapSimUv(newPos * 0.5 + 0.5))[DISTANCE] == 0) {
              newPos.y += texelSize.y * 2.0;
            }
            newDensity = 2.55; // single tiny crisp micro-hop
          } else {
            disableDroplet();
          }
        } else if (isPureLiquid && surfWall[TYPE] != WALLTYPE_WATER && groundC <= 0.35) {
          // Freezing rain: supercooled liquid freezes on contact with sub-freezing terrain into glaze ice
          float glazeShare = smoothstep(0.35, -0.35, groundC);
          deposition[FREEZING_RAIN_DEPOSITION] = newMass[WATER] * glazeShare;
          deposition[RAIN_DEPOSITION] = newMass[WATER] * (1.0 - glazeShare);
          disableDroplet();
        } else {
          // Exact per-flake deposition: rain, dry snow, wet snow, or graupel directly onto landing spot
          deposition[RAIN_DEPOSITION] = newMass[WATER];
          deposition[SNOW_DEPOSITION] = newMass[ICE];
          disableDroplet();
        }
      } else {
        // --- ACTIVE IN-AIR HYDROMETEOR MICROPHYSICS ---
        float TC = KtoC(realTemp);
        float TwK = wetBulbTempK(realTemp, water[TOTAL]);
        float TwC = KtoC(TwK);
        float relativeHumidity = relativeHumd(realTemp, water[TOTAL]);

        bool isHail = (newDensity >= 1.05);
        float physDensity = isHail ? 0.917 : clamp(newDensity, 0.10, 1.0);
        float radius = pow(max(totalMass, 0.01) / physDensity, 1.0 / 3.0);
        float surfArea = radius * radius; // true 3D surface area scaling (small stones have higher A/m -> melt faster)
        // Blend growth area toward mass-based evapArea so low-density snow does not runaway-grow 2.92x faster than it sublimates
        float growthArea = mix(pow(max(totalMass, 0.01), 2.0 / 3.0), surfArea, 0.35);
        float maxMass = isHail ? 4.5 : (newDensity >= 0.48 ? 2.2 : 1.6);

        float cloudAvail = clamp(water[CLOUD], 0.0, MAX_CLOUD_WATER);
        float growthRate = max(map_range(realTemp, CtoK(0.0), CtoK(-30.0), growthRate0C, growthRate_30C), growthRate0C);
        float growth = cloudAvail * growthRate * growthArea * mix(0.80, 1.24, idSeed);
        growth += max(relativeHumidity - 1.0, 0.0) * max(-30.0 - TC, 0.0) * 0.0001;
        growth = clamp(growth, 0.0, max(maxMass - totalMass, 0.0));

        // 1. Supercooled Riming -> Graupel (requires convective updraft + abundant supercooled liquid water so normal winter clouds stay Snow)
        if (!isHail && newMass[ICE] > 0.01 && newDensity < 0.72 && TC < -1.2 && TC > -22.0 && cloudAvail > 0.55 && base[VY] > 0.018) {
          float rimeZone = smoothstep(-22.0, -12.0, TC) * smoothstep(-1.2, -4.0, TC);
          float rimeCloud = smoothstep(0.55, 1.65, cloudAvail);
          float rimeLift = smoothstep(0.018, 0.048, base[VY]);
          float rimeAdd = rimeZone * rimeCloud * rimeLift * cloudAvail * growthRate * growthArea * 1.10 * mix(0.75, 1.30, idSeed);
          rimeAdd = clamp(rimeAdd, 0.0, max(2.2 - totalMass - growth, 0.0));
          growth += rimeAdd;
          // Riming gradually compacts fluffy snow (0.20) into soft graupel (0.48..0.72) — never reaches sleet (>= 0.82)
          newDensity = min(newDensity + (rimeAdd / max(totalMass, 0.08)) * 0.75 + rimeLift * rimeZone * 0.006, 0.72);
        }

        // 2. True Convective Hail Formation & Growth
        float updraft = base[VY]; // raw cells/iter (0.025 ~= 3.5 m/s, 0.072 ~= 10 m/s)
        bool hasHailEmbryo = (isHail || (newMass[ICE] > 0.06 && (newDensity >= 0.42 || (updraft > 0.032 && cloudAvail > 0.35))));
        if (hasHailEmbryo && TC < -1.5 && TC > -35.0 && cloudAvail > 0.16 && updraft > 0.024) {
          float updraftStrength = smoothstep(0.024, 0.075, updraft);
          float scwZone = smoothstep(-35.0, -16.0, TC) * smoothstep(-1.5, -5.0, TC);
          float scwSupply = cloudAvail + min(max(water[PRECIPITATION], 0.0), 0.35) * 0.15;
          float hailAccretion = growthArea * scwSupply * updraftStrength * scwZone * 0.0065 * mix(0.65, 1.45, idSeed);
          hailAccretion = clamp(hailAccretion, 0.0, max(4.5 - totalMass - growth, 0.0));
          if (hailAccretion > 0.0) {
            growth += hailAccretion;
            if (!isHail) {
              newDensity = 1.12 + 0.06 * idSeed;
              isHail = true;
            } else {
              newDensity = min(newDensity + hailAccretion * 0.18, 1.92);
            }
          }
        }

        feedback[VAPOR] -= growth;

        // 3. Thermal Phase Evolution Along Path (Driven by Wet-Bulb Temperature TwC)
        if (TwC < 0.0) {
          if (newMass[ICE] > 0.004 || isHail) {
            newMass[ICE] += growth;
            feedback[HEAT] += growth * meltingHeat;

            if (newMass[WATER] > 0.0) {
              float refreeze = min((-TwC) * freezingRate * 0.28 * surfArea, newMass[WATER]);
              newMass[WATER] -= refreeze;
              newMass[ICE] += refreeze;
              feedback[HEAT] += refreeze * meltingHeat;

              if (!isHail && refreeze > 0.0002) {
                float refreezeWeight = clamp((refreeze / max(totalMass, 0.05)) * 2.5, 0.0, 1.0);
                newDensity = mix(newDensity, mix(0.84, 0.94, idSeed), refreezeWeight);
              }
            }
          } else {
            newMass[WATER] += growth;
            float nucRand = random2d(vec2(newPos.x * 19.3 + iterNum * 0.17, newPos.y * 23.7 + idSeed * 11.1));
            float nucProb = smoothstep(-3.4, -10.5, TwC) * 0.042 * mix(0.65, 1.35, idSeed);
            if (nucRand < nucProb) {
              float seedIce = newMass[WATER] * 0.22;
              newMass[WATER] -= seedIce;
              newMass[ICE] += seedIce;
              feedback[HEAT] += seedIce * meltingHeat;
              newDensity = mix(0.84, 0.94, idSeed);
            }
          }
        } else {
          newMass[WATER] += growth;

          if (newMass[ICE] > 0.0) {
            float densityShield = isHail ? 3.15 : mix(0.82, 1.85, clamp((physDensity - 0.15) / 0.78, 0.0, 1.0));
            float ventilation = 1.0 + 0.72 * sqrt(physDensity * radius);
            float melting = min(TwC * meltingRate * 0.14 * surfArea * ventilation / densityShield, newMass[ICE]);

            newMass[ICE] -= melting;
            newMass[WATER] += melting;
            feedback[HEAT] -= melting * meltingHeat;

            float newTotal = max(newMass[WATER] + newMass[ICE], 1e-4);
            float remIceFrac = newMass[ICE] / newTotal;

            if (!isHail) {
              float targetMeltDensity = mix(1.0, clamp(newDensity + 0.14, 0.34, 0.66), smoothstep(0.0, 0.72, remIceFrac));
              newDensity = mix(newDensity, targetMeltDensity, clamp((melting / newTotal) * 2.2, 0.0, 1.0));
              if (newMass[ICE] <= 0.002) {
                newMass[ICE] = 0.0;
                newDensity = 1.0;
              }
            } else {
              if (newMass[ICE] <= 0.006) {
                newMass[ICE] = 0.0;
                newDensity = 1.0;
                isHail = false;
              } else {
                newDensity = max(1.08, newDensity - (melting / newTotal) * 0.25);
              }
            }
          }
        }

        // 4. Evaporation & Sublimation Driven by Wet-Bulb Temperature
        float dropletTemp = (newMass[ICE] > 0.0) ? min(TwK, CtoK(0.0)) : TwK;
        float evapArea = pow(max(totalMass, 0.01), 2.0 / 3.0);
        float evapAndSubli = max((maxWater(dropletTemp) - water[TOTAL]) * evapArea * evapRate, 0.0);

        float evap = min(newMass[WATER], evapAndSubli);
        float subli = min(newMass[ICE], evapAndSubli - evap);

        newMass[WATER] -= evap;
        newMass[ICE] -= subli;

        feedback[VAPOR] += evap + subli;
        feedback[HEAT] -= evap * evapHeat + subli * (evapHeat + meltingHeat);

        // 5. Aerodynamic Fall Speed, Drag & Wind Inertia by Hydrometeor Type & Size
        totalMass = max(newMass[WATER] + newMass[ICE], 0.0);
        float iceFrac = newMass[ICE] / max(totalMass, 1e-5);
        float curPhysDens = isHail ? 0.917 : clamp(newDensity, 0.10, 1.0);
        float curRad = pow(max(totalMass, 0.01) / curPhysDens, 1.0 / 3.0);

        float termMult = 1.0;
        if (isHail) {
          termMult = clamp(1.65 * sqrt(curRad * curPhysDens) * mix(0.90, 1.14, idSeed), 1.55, 3.65);
        } else if (iceFrac < 0.12) {
          termMult = clamp(1.04 * pow(max(totalMass * 4.2, 0.30), 0.28) * mix(0.84, 1.18, idSeed), 0.85, 1.85);
        } else if (newDensity >= 0.82 && iceFrac >= 0.65) {
          termMult = clamp(1.12 * pow(max(totalMass * 3.5, 0.40), 0.22) * mix(0.92, 1.08, idSeed), 0.94, 1.55);
        } else if (newDensity >= 0.48 && iceFrac >= 0.78) {
          termMult = clamp(mix(0.62, 1.02, (newDensity - 0.48) / 0.24) * pow(max(totalMass * 3.5, 0.45), 0.18) * mix(0.90, 1.12, idSeed), 0.58, 1.20);
        } else {
          // Real aerodynamic drag for snowflakes: tiny powder crystals float & drift gently, heavy wet aggregates fall faster
          float wetWeight = clamp(1.0 - iceFrac, 0.0, 1.0);
          float massDragScale = pow(clamp(totalMass * 2.6, 0.18, 2.4), 0.22);
          float snowBase = mix(0.22, 0.44, clamp((newDensity - 0.10) / 0.38, 0.0, 1.0)) * massDragScale;
          termMult = clamp(mix(snowBase, 0.76, wetWeight) * mix(0.74, 1.26, driftSeed), 0.16, 0.92);
        }

        // Light snowflakes couple tightly to air currents; heavier wet snow & hail carry stronger inertia
        float windCoupling = isHail ? clamp(0.80 - 0.08 * totalMass, 0.44, 0.78)
                           : (iceFrac >= 0.12 ? mix(1.0, 0.90, curPhysDens)
                           : clamp(1.0 - 0.06 * totalMass, 0.82, 1.0));

        // Realistic aerodynamic vortex-shedding flutter for dry-to-damp falling snow crystals
        float snowGlideWeight = (!isHail && newDensity < 0.52)
          ? smoothstep(0.12, 0.55, iceFrac) * smoothstep(0.52, 0.22, newDensity)
          : 0.0;
        float localTurb = clamp(length(base.xy) * 3.8, 0.0, 1.0);
        float glideFreqA = mix(17.0, 32.0, driftSeed);
        float glideFreqB = mix(6.5, 13.5, idSeed);
        float altPhase = newPos.y * glideFreqA + newPos.x * 2.8 + driftSeed * 6.28318;
        float slowCurve = sin(newPos.y * glideFreqB + idSeed * 6.28318);
        float snowGlideX = snowGlideWeight * (sin(altPhase) * 0.62 + slowCurve * 0.38)
                         * mix(0.0026, 0.0054, localTurb) * mix(0.65, 1.30, idSeed);

        vec2 stepVec = vec2(base.x * windCoupling + snowGlideX, base.y) / resolution * 2.0;
        stepVec.y -= fallSpeed * termMult;

        vec2 candPos = newPos + stepVec;
        candPos.x = wrapClipX(candPos.x);

        // Sub-stepped anti-tunneling check so particles never tunnel beneath terrain
        vec2 midPos = mix(newPos, newPos + stepVec, 0.5);
        midPos.x = wrapClipX(midPos.x);
        if (texture(wallTex, wrapSimUv(midPos * 0.5 + 0.5))[DISTANCE] == 0) {
          newPos = midPos;
        } else {
          newPos = candPos;
        }

        feedback[MASS] = totalMass;

        // 6. Write exact mass-weighted hydrometeor species to precipType feedback MRT
        if (isHail) {
          precipType = vec4(0.0, 0.0, 0.0, totalMass);
        } else if (newDensity >= 0.82 && iceFrac >= 0.65) {
          precipType = vec4(newMass[WATER], 0.0, newMass[ICE], 0.0);
        } else if (newDensity >= 0.48 && iceFrac >= 0.78) {
          precipType = vec4(0.0, newMass[ICE] * 0.30, newMass[ICE] * 0.70, 0.0);
        } else if (iceFrac >= 0.12) {
          precipType = vec4(newMass[WATER], newMass[ICE], 0.0, 0.0);
        } else {
          precipType = vec4(totalMass, 0.0, 0.0, 0.0);
        }
      }
    }

    float hasDep = deposition[RAIN_DEPOSITION] + deposition[SNOW_DEPOSITION] + deposition[HAIL_DEPOSITION] + deposition[FREEZING_RAIN_DEPOSITION];
    float hasFb = abs(feedback[MASS]) + abs(feedback[HEAT]) + abs(feedback[VAPOR]) + precipType.r + precipType.g + precipType.b + precipType.a;

    if (hasDep > 0.0 && hasFb <= 0.0) {
      // Pure surface impact deposition: exact 3x3 point-localized sub-pixel footprint (ZERO 12-cell smearing!)
      v_isSprite = 2.0;
      gl_PointSize = 3.0;
      gl_Position = vec4(wrapClipX(newPos.x), clamp(newPos.y, -1.0, 1.0), 0.0, 1.0);
    } else {
#define pntSize 12.
      const float pntSurface = pntSize * pntSize;
      feedback[MASS] /= pntSurface;
      feedback[HEAT] /= pntSurface;
      feedback[VAPOR] /= pntSurface;
      precipType /= pntSurface;
      // Note: deposition is NOT divided by pntSize; fragment shader restricts deposition strictly to the exact 1-cell center!

      v_isSprite = 1.0;
      gl_PointSize = pntSize;
      gl_Position = vec4(wrapClipX(newPos.x), clamp(newPos.y, -1.0, 1.0), 0.0, 1.0);
    }
  }

  position_out = vec2(wrapClipX(newPos.x), clamp(sanitizeFloat(newPos.y, 0.0), -1.05, 1.05));
  mass_out = vec2(sanitizeFloat(newMass[WATER], -2.0), sanitizeFloat(newMass[ICE], 0.0));
  density_out = clamp(sanitizeFloat(newDensity, 1.0), 0.0, 5.0);
}