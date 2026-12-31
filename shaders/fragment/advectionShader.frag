#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 fragCoord;

in vec2 texCoord;
in vec2 texCoordXmY0; // left
in vec2 texCoordX0Ym; // down
in vec2 texCoordXpY0; // right
in vec2 texCoordX0Yp; // up

in vec2 texCoordXmYp; // left up
in vec2 texCoordXpYm; // right down

uniform sampler2D baseTex;
uniform sampler2D waterTex;
uniform isampler2D wallTex;
uniform sampler2D precipPhaseTex;

uniform vec4 userInputValues; // xpos    Ypos     intensity     Brush Size

#define BRUSH_INTENSITY 2
#define BRUSH_SIZE 3

uniform vec2 userInputMove;  // moveX  moveY
uniform int userInputType;   // 0 = nothing 	1 = temp ...

uniform vec4 airplaneValues; // xpos   Ypos   throttle   fire

uniform bool wrapHorizontally;

uniform float dryLapse;
uniform float evapHeat;
uniform float meltingHeat;
uniform float condensationRate;

uniform float globalEffectsStartAlt;
uniform float globalEffectsEndAlt;
uniform float globalDrying;
uniform float globalHeating;
uniform float soundingForcing;
uniform float waterTemperature;

layout(location = 0) out vec4 base;
layout(location = 1) out vec4 water;
layout(location = 2) out ivec4 wall;
layout(location = 3) out vec4 precipPhase;

uniform vec2 resolution;

vec2 texelSize;

uniform sampler2D soundingTex; // 504x1 RGBA32F: (initial_T, real_T, real_W, real_Vel)

float getInitialT(int y) { return texelFetch(soundingTex, ivec2(clamp(y, 0, 503), 0), 0).r; }
float getRealWorldSounding_T(int y) { int y0 = clamp(y, 0, 503); int ym = max(y0 - 1, 0); return 0.5 * (texelFetch(soundingTex, ivec2(y0, 0), 0).g + texelFetch(soundingTex, ivec2(ym, 0), 0).g); }
float getRealWorldSounding_W(int y) { int y0 = clamp(y, 0, 503); int ym = max(y0 - 1, 0); return 0.5 * (texelFetch(soundingTex, ivec2(y0, 0), 0).b + texelFetch(soundingTex, ivec2(ym, 0), 0).b); }
float getRealWorldSounding_Vel(int y) { int y0 = clamp(y, 0, 503); int ym = max(y0 - 1, 0); return 0.5 * (texelFetch(soundingTex, ivec2(y0, 0), 0).a + texelFetch(soundingTex, ivec2(ym, 0), 0).a); }

#include "common.glsl"

void main()
{
  texelSize = vec2(1.) / resolution;

  vec2 uvC = wrapSimUv(texCoord);
  vec2 uvL = wrapSimUv(texCoordXmY0);
  vec2 uvD = wrapSimUv(texCoordX0Ym);
  vec2 uvR = wrapSimUv(texCoordXpY0);
  vec2 uvU = wrapSimUv(texCoordX0Yp);
  vec2 uvLU = wrapSimUv(texCoordXmYp);
  vec2 uvRD = wrapSimUv(texCoordXpYm);

  int rowIdx = clamp(int(fragCoord.y), 0, int(resolution.y) - 1);
  float defaultPotT = getInitialT(rowIdx);

  wall = texture(wallTex, uvC);

  float actualTempChange = 0.0, realTemp = clamp(potentialToRealT(defaultPotT), MIN_AIR_REAL_T, MAX_AIR_REAL_T);

  if (wall[DISTANCE] != 0) { // not wall

    vec4 cellX0Y0 = sanitizeVec4(texture(baseTex, uvC), vec4(0.0, 0.0, 0.0, defaultPotT));
    vec4 cellXmY0 = sanitizeVec4(texture(baseTex, uvL), cellX0Y0);
    vec4 cellX0Ym = sanitizeVec4(texture(baseTex, uvD), cellX0Y0);
    vec4 cellXpY0 = sanitizeVec4(texture(baseTex, uvR), cellX0Y0);
    vec4 cellX0Yp = sanitizeVec4(texture(baseTex, uvU), cellX0Y0);

    vec4 cellXmYp = sanitizeVec4(texture(baseTex, uvLU), cellX0Y0);
    vec4 cellXpYm = sanitizeVec4(texture(baseTex, uvRD), cellX0Y0);

    // calculate velocities for different positions within cell (strictly CFL-clamped)
    vec2 velAtP = clamp(vec2((cellXmY0.x + cellX0Y0.x) * 0.5,
                             (cellX0Ym.y + cellX0Y0.y) * 0.5), vec2(-MAX_VEL), vec2(MAX_VEL));          // center of cell
    vec2 velAtVx = clamp(vec2(cellX0Y0.x, (cellX0Ym.y + cellXpY0.y + cellX0Y0.y + cellXpYm.y) * 0.25),
                         vec2(-MAX_VEL), vec2(MAX_VEL));                                                // middle of right edge of cell
    vec2 velAtVy = clamp(vec2((cellXmY0.x + cellX0Yp.x + cellXmYp.x + cellX0Y0.x) * 0.25,
                              cellX0Y0.y), vec2(-MAX_VEL), vec2(MAX_VEL));                              // middle of top edge of cell

    // ADVECT AIR:

    base[VX] = clamp(sanitizeFloat(bilerp(baseTex, fragCoord - velAtVx).x, cellX0Y0.x), -MAX_VEL, MAX_VEL);
    base[VY] = clamp(sanitizeFloat(bilerp(baseTex, fragCoord - velAtVy).y, cellX0Y0.y), -MAX_VEL, MAX_VEL);

    // Combined wall-aware bilinear advection for pressure, temperature, water, precipitation, and precipPhase
    vec2 posP = fragCoord - velAtP;
    vec2 stP = posP - 0.5;
    vec2 iposP = floor(stP);
    vec2 fposP = fract(stP);

    vec2 uvA = wrapSimUv((iposP + vec2(0.5, 0.5)) * texelSize);
    vec2 uvB = wrapSimUv((iposP + vec2(1.5, 0.5)) * texelSize);
    vec2 uvC2 = wrapSimUv((iposP + vec2(0.5, 1.5)) * texelSize);
    vec2 uvD2 = wrapSimUv((iposP + vec2(1.5, 1.5)) * texelSize);

    vec4 ba = sanitizeVec4(texture(baseTex, uvA), cellX0Y0);
    vec4 bb = sanitizeVec4(texture(baseTex, uvB), cellX0Y0);
    vec4 bc = sanitizeVec4(texture(baseTex, uvC2), cellX0Y0);
    vec4 bd = sanitizeVec4(texture(baseTex, uvD2), cellX0Y0);

    vec4 wta = sanitizeVec4(texture(waterTex, uvA), vec4(0.0));
    vec4 wtb = sanitizeVec4(texture(waterTex, uvB), vec4(0.0));
    vec4 wtc = sanitizeVec4(texture(waterTex, uvC2), vec4(0.0));
    vec4 wtd = sanitizeVec4(texture(waterTex, uvD2), vec4(0.0));

    float mixAB = fposP.x;
    float mixCD = fposP.x;
    float mixAB_CD = fposP.y;
    float mixAB_CD_precip = fposP.y + 0.05;

    // Manhattan distance >= 5 with |vel| <= 1 guarantees none of the 4 sampled neighbors (or +0.05 y) is a wall
    bool farFromWall = (wall[DISTANCE] >= 5 && abs(velAtP.x) <= 1.0 && abs(velAtP.y) <= 1.0);
    bool allFourWall = false;
    if (!farFromWall) {
      int waD = texture(wallTex, uvA)[DISTANCE];
      int wbD = texture(wallTex, uvB)[DISTANCE];
      int wcD = texture(wallTex, uvC2)[DISTANCE];
      int wdD = texture(wallTex, uvD2)[DISTANCE];

      if (waD == 0 && wbD == 0 && wcD == 0 && wdD == 0) {
        allFourWall = true;
      } else {
        if (waD == 0)
          mixAB = 1.;
        else if (wbD == 0)
          mixAB = 0.;

        if (wcD == 0)
          mixCD = 1.;
        else if (wdD == 0)
          mixCD = 0.;

        if (waD == 0 && wbD == 0) {
          mixAB_CD = 1.;
          mixAB_CD_precip = 1.;
        } else if (wcD == 0 && wdD == 0) {
          mixAB_CD = 0.;
          mixAB_CD_precip = 0.;
        }
      }
    }

    if (allFourWall) {
      // Never copy wall sentinels (TEMPERATURE=1000K, TOTAL=1001, SNOW->SMOKE) into air cells
      base[PRESSURE] = cellX0Y0[PRESSURE];
      base[TEMPERATURE] = cellX0Y0[TEMPERATURE];
      water = sanitizeVec4(texture(waterTex, uvC), vec4(0.0));
      precipPhase = max(sanitizeVec4(texture(precipPhaseTex, uvC), vec4(0.0)), vec4(0.0));
    } else {
      vec4 advBase = mix(mix(ba, bb, mixAB), mix(bc, bd, mixCD), mixAB_CD);
      base[PRESSURE] = advBase[PRESSURE];
      base[TEMPERATURE] = advBase[TEMPERATURE];

      vec4 advWaterAB = mix(wta, wtb, mixAB);
      vec4 advWaterCD = mix(wtc, wtd, mixCD);
      water.xyw = mix(advWaterAB, advWaterCD, mixAB_CD).xyw; // centered

      // precipitation visualization & phase field advected identically with flow and downward drift
      float maxPrecipNeighbor = max(max(wta[PRECIPITATION], wtb[PRECIPITATION]), max(wtc[PRECIPITATION], wtd[PRECIPITATION]));
      if (fposP.y < 0.95) {
        water[PRECIPITATION] = mix(advWaterAB[PRECIPITATION], advWaterCD[PRECIPITATION], mixAB_CD_precip);
        if (maxPrecipNeighbor > 0.0) {
          vec4 ppa = sanitizeVec4(texture(precipPhaseTex, uvA), vec4(0.0));
          vec4 ppb = sanitizeVec4(texture(precipPhaseTex, uvB), vec4(0.0));
          vec4 ppc = sanitizeVec4(texture(precipPhaseTex, uvC2), vec4(0.0));
          vec4 ppd = sanitizeVec4(texture(precipPhaseTex, uvD2), vec4(0.0));
          precipPhase = max(mix(mix(ppa, ppb, mixAB), mix(ppc, ppd, mixCD), mixAB_CD_precip), vec4(0.0));
        } else {
          precipPhase = vec4(0.0);
        }
      } else if (farFromWall) {
        water[PRECIPITATION] = sanitizeFloat(bilerp(waterTex, posP + vec2(0.0, 0.05))[PRECIPITATION], 0.0);
        precipPhase = (water[PRECIPITATION] > 0.0 || maxPrecipNeighbor > 0.0) ? max(sanitizeVec4(bilerp(precipPhaseTex, posP + vec2(0.0, 0.05)), vec4(0.0)), vec4(0.0)) : vec4(0.0);
      } else {
        water[PRECIPITATION] = sanitizeFloat(bilerpWall(waterTex, wallTex, posP + vec2(0.0, 0.05))[PRECIPITATION], 0.0);
        precipPhase = (water[PRECIPITATION] > 0.0 || maxPrecipNeighbor > 0.0) ? max(sanitizeVec4(bilerpWall(precipPhaseTex, wallTex, posP + vec2(0.0, 0.05)), vec4(0.0)), vec4(0.0)) : vec4(0.0);
      }
    }

    // Guard air cell against any corrupted sentinel values before thermodynamics
    if (base[TEMPERATURE] > 500.0 || base[TEMPERATURE] < 100.0) {
      base[TEMPERATURE] = (cellX0Y0[TEMPERATURE] > 100.0 && cellX0Y0[TEMPERATURE] < 500.0) ? cellX0Y0[TEMPERATURE] : defaultPotT;
    }
    if (water[TOTAL] > 500.0) {
      water = vec4(0.0);
    }
    water[TOTAL] = clamp(sanitizeFloat(water[TOTAL], 0.0), 0.0, MAX_TOTAL_WATER);
    water[CLOUD] = clamp(sanitizeFloat(water[CLOUD], 0.0), 0.0, min(water[TOTAL], MAX_CLOUD_WATER));
    water[PRECIPITATION] = clamp(sanitizeFloat(water[PRECIPITATION], 0.0), 0.0, MAX_PRECIP_FIELD);
    water[SMOKE] = clamp(sanitizeFloat(water[SMOKE], 0.0), 0.0, MAX_SMOKE_VAL);

    realTemp = clamp(potentialToRealT(base[TEMPERATURE]), MIN_AIR_REAL_T, MAX_AIR_REAL_T);


    //  float excessWater = max(water[TOTAL] - maxWater(realTemp), 0.0); // calculate the amount of extra water beyond 100% rel hum, including both vapor and cloud water
    float excessWater = water[TOTAL] - maxWater(realTemp);

    float overSaturation = excessWater - water[CLOUD]; // amount of water vapor that should condence, but hasn't yet

    float condensation = 0.0;

    if (overSaturation < 0.) {                          // evaporation
      condensation = overSaturation * 0.20;             // evaporation is rapid
    } else {                                            // condensation
      condensation = overSaturation * condensationRate; // 0.002 0.25 amount of the oversaturated water vapor that slowly condences
    }
    condensation = clamp(condensation, -min(water[CLOUD], 0.35), 0.35); // cap per-step phase change & prevent negative cloudwater

    float dT = clamp(condensation * evapHeat * 1.0, -1.2, 1.2); // bounded latent heat change per simulation step
    base[TEMPERATURE] += dT;
    realTemp = clamp(realTemp + dT, MIN_AIR_REAL_T, MAX_AIR_REAL_T);
    water[CLOUD] = clamp(water[CLOUD] + condensation, 0.0, min(water[TOTAL], MAX_CLOUD_WATER));


    // Radiative cooling and heating effects

    if (texCoord.y > globalEffectsStartAlt && texCoord.y < globalEffectsEndAlt) {
      if (globalDrying > 0.0) {
        water[TOTAL] -= clamp(globalDrying, 0., max(water[TOTAL] - maxWater(max(realTemp - 20.0, CtoK(-80.))), 0.)); // only dry down to a dew point 20 C below the temperature
      }

      base[TEMPERATURE] += globalHeating;

      // apply real sounding (skip dynamic uniform array fetches when soundingForcing == 0)
      if (soundingForcing > 0.0) {
        int soundingArrayindex = clamp(int(texCoord.y * resolution.y), 1, int(resolution.y) - 1);

        float Tdiff = base[TEMPERATURE] - getRealWorldSounding_T(soundingArrayindex);
        base[TEMPERATURE] -= Tdiff * 0.001 * soundingForcing;

        float Wdiff = water[TOTAL] - getRealWorldSounding_W(soundingArrayindex);
        water[TOTAL] -= Wdiff * 0.001 * soundingForcing;

        base.xy *= 1.0 - map_rangeC(soundingForcing, 0.1, 1.0, 0.0, 0.001); // drag to stabilize with high forcing

        float velDiff = base[VX] - getRealWorldSounding_Vel(soundingArrayindex);
        base[VX] -= velDiff * map_rangeC(soundingForcing, 0.9, 1.0, 0.0, 0.001);
      }
    }

    water[TOTAL] = clamp(water[TOTAL], 0.0, MAX_TOTAL_WATER); // prevent water from going negative or overflowing

  } else {                                 // this is wall

    base = sanitizeVec4(texture(baseTex, uvC), vec4(0.0, 0.0, 0.0, 1000.0)); // pass trough
    water = sanitizeVec4(texture(waterTex, uvC), vec4(1001.0, 288.0, 25.0, 0.0));
    precipPhase = sanitizeVec4(texture(precipPhaseTex, uvC), vec4(0.0));

    if (wall[TYPE] == WALLTYPE_LAND) { // land
      base[TEMPERATURE] = 1000.0;      // Set snow melting feedback to 0
    }

    ivec4 wallX0Yp = texture(wallTex, uvU);

    // prevent negative numbers
    wall[VEGETATION] = max(wall[VEGETATION], 0);
    water[SOIL_MOISTURE] = clamp(water[SOIL_MOISTURE], 0.0, 1000.0);
    water[SNOW] = clamp(water[SNOW], 0.0, 4000.0);

    if (wallX0Yp[DISTANCE] != 0) { // cell above is not wall, surface layer

      vec4 baseX0Yp = sanitizeVec4(texture(baseTex, uvU), vec4(0.0, 0.0, 0.0, defaultPotT));
      vec4 waterX0Yp = sanitizeVec4(texture(waterTex, uvU), vec4(0.0));

      float airC = KtoC(clamp(potentialToRealT(baseX0Yp[TEMPERATURE], uvU.y), MIN_AIR_REAL_T, MAX_AIR_REAL_T)); // air temperature above surface
      float groundC = (water[GROUND_TEMP] > 150.0 && water[GROUND_TEMP] < 400.0) ? KtoC(water[GROUND_TEMP]) : airC;

      // Gradual physically driven snow melting using both air temp, ground temp, and rain-on-snow
      float meltDrive = max(airC, 0.0) * 0.55 + max(groundC, 0.0) * 0.45;
      float rainOnSnow = (airC > 0.4) ? min(max(waterX0Yp[PRECIPITATION], 0.0) * 0.75 * airC, 2.5) : 0.0;
      if (water[SNOW] > 0.0 && (meltDrive + rainOnSnow) > 0.02) {
        float urbanBoost = (wall[TYPE] == WALLTYPE_RUNWAY || wall[TYPE] == WALLTYPE_URBAN) ? 1.25 : 1.0;
        float melting = min((meltDrive + rainOnSnow) * snowMeltRate * urbanBoost, water[SNOW]);
        water[SNOW] -= melting;
        if (wall[TYPE] == WALLTYPE_LAND) {
          base[TEMPERATURE] += melting / snowMassToHeight * meltingHeat; // signal snow melting cooling to air in pressureShader
        }
        water[SOIL_MOISTURE] = clamp(water[SOIL_MOISTURE] + melting, 0.0, 1000.0); // melting snow adds water to soil
        if (water[GROUND_TEMP] > 150.0 && water[GROUND_TEMP] < 400.0) {
          water[GROUND_TEMP] = max(water[GROUND_TEMP] - melting * 0.015, CtoK(-60.0));
        }
        precipPhase[SURF_SLUSH] = clamp(precipPhase[SURF_SLUSH] + melting * 0.90, 0.0, 1.0);
        precipPhase[SURF_RUNOFF] = clamp(precipPhase[SURF_RUNOFF] + melting * 0.55, 0.0, 1.0);
      }

      if (water[SOIL_MOISTURE] > 0.0 && airC > 0.0) { // water evaporating from ground
        float evaporation = clamp(max((maxWater(CtoK(airC)) - waterX0Yp[TOTAL]) * 0.00001, 0.), 0.0, 0.5);
        water[SOIL_MOISTURE] = max(water[SOIL_MOISTURE] - evaporation, 0.0);
      }
    }
  }

  // USER INPUT:
  if (userInputType > 0) {
    bool inBrush = false;           // if cell is in brush area
    float weight = 1.0;             // 1.0 at center, 0.0 at border
    float simAspect = texelSize.y / texelSize.x;

    if (userInputValues.x < -0.5) { // whole width brush
      if (abs(userInputValues.y - texCoord.y) < userInputValues[BRUSH_SIZE] * texelSize.y)
        inBrush = true;
    } else { // continuous capsule brush (prevPos -> curPos) for gap-free touch/mouse strokes
      float rawDx = fract(userInputValues.x) - fract(texCoord.x);
      float dx = rawDx;
      if (wrapHorizontally) {
        // Shortest wrapped horizontal distance: abs(dx) == min(abs(rawDx), 1.0 - abs(rawDx))
        if (dx > 0.5)
          dx -= 1.0;
        else if (dx < -0.5)
          dx += 1.0;
      }
      float dy = userInputValues.y - texCoord.y;

      vec2 curVec = vec2(dx * simAspect, dy);
      vec2 segVec = vec2(userInputMove.x * simAspect, userInputMove.y);
      float segLenSq = dot(segVec, segVec);
      float segT = 0.0;
      if (segLenSq > 1e-10 && segLenSq < 0.25) { // guard against wrap/teleport jumps
        segT = clamp(dot(curVec, segVec) / segLenSq, 0.0, 1.0);
      }

      float distFromMouse = length(curVec - segVec * segT);

      weight = smoothstep(userInputValues[BRUSH_SIZE] * texelSize.y, 0., distFromMouse);

      if (distFromMouse < userInputValues[BRUSH_SIZE] * texelSize.y) {
        inBrush = true;
      }
    }

    if (inBrush) {
      if (userInputType == 1) {                                              // temperature
        if (wall[DISTANCE] == 0 && wall[TYPE] != WALLTYPE_WATER) {
          float curGT = (water[GROUND_TEMP] > 150.0 && water[GROUND_TEMP] < 400.0) ? water[GROUND_TEMP] : potentialToRealT(getInitialT(rowIdx));
          water[GROUND_TEMP] = clamp(curGT + userInputValues[BRUSH_INTENSITY] * 0.65, CtoK(-60.0), CtoK(65.0));
        } else if (wall[TYPE] == WALLTYPE_WATER && wall[DISTANCE] == 0) {    // water wall
          base[TEMPERATURE] = clamp(base[TEMPERATURE] + userInputValues[BRUSH_INTENSITY], CtoK(0.0), CtoK(maxWaterTemp));
        } else {                                                             // air cell
          float newAirRealT = clamp(potentialToRealT(base[TEMPERATURE]) + userInputValues[BRUSH_INTENSITY], MIN_AIR_REAL_T, MAX_AIR_REAL_T);
          base[TEMPERATURE] = realToPotentialT(newAirRealT);
        }
      } else if (userInputType == 2 && wall[DISTANCE] != 0) {                // water / cloud brush (hard-clamped so 100% power never oversaturates or blows up)
        float cloudWaterChange = userInputValues[BRUSH_INTENSITY] * weight;
        if (cloudWaterChange > 0.0) {
          float sat = maxWater(realTemp);
          float maxTotalCell = min(sat + MAX_BRUSH_CLOUD, MAX_BRUSH_TOTAL);
          float allowedTotalAdd = max(maxTotalCell - water[TOTAL], 0.0);
          if (water[CLOUD] > 0.0) { // add as liquid in exact lockstep with TOTAL (zero evaporative cold-sink)
            float allowedCloudAdd = max(MAX_BRUSH_CLOUD - water[CLOUD], 0.0);
            float safeAdd = min(cloudWaterChange, min(allowedCloudAdd, allowedTotalAdd));
            water[CLOUD] += safeAdd;
            water[TOTAL] += safeAdd;
          } else {
            float safeAdd = min(cloudWaterChange, allowedTotalAdd);
            water[TOTAL] += safeAdd;
          }
          water[CLOUD] = clamp(water[CLOUD], 0.0, min(water[TOTAL], MAX_CLOUD_WATER));
          water[TOTAL] = clamp(water[TOTAL], 0.0, MAX_TOTAL_WATER);
        } else {
          if (water[CLOUD] > 0.0) {
            water[CLOUD] = max(water[CLOUD] + cloudWaterChange, 0.0);
          }
          water[TOTAL] = max(water[TOTAL] + cloudWaterChange, 0.0);
        }

      } else if (userInputType == 3 && wall[DISTANCE] != 0) { // smoke, only apply if not wall
        water[SMOKE] += userInputValues[BRUSH_INTENSITY];
        water[SMOKE] = min(max(water[SMOKE], 0.0), 2.0);

      } else if (userInputType == 4) {                                                 // drag/move air
        vec2 windMove = clamp(vec2(userInputMove.x * simAspect, userInputMove.y), vec2(-0.12), vec2(0.12));
        if (userInputValues.x < -0.5) {                                                // whole width brush
          base.x += windMove.x * 5.0 * weight * userInputValues[BRUSH_INTENSITY];      // only move horizontally
        } else {
          base.xy += windMove * 5.0 * weight * userInputValues[BRUSH_INTENSITY];
        }
        base.xy = clamp(base.xy, vec2(-MAX_VEL), vec2(MAX_VEL));
      } else if (userInputType == 5 && wall[DISTANCE] != 0) {                          // cloud & water vapor brush (hard-clamped + zero cold sink)
        float amt = userInputValues[BRUSH_INTENSITY] * weight;
        if (amt > 0.0) {
          float sat = maxWater(realTemp);
          float maxTotalCell = min(sat + MAX_BRUSH_CLOUD, MAX_BRUSH_TOTAL);
          float allowedTotalAdd = max(maxTotalCell - water[TOTAL], 0.0);
          if (water[CLOUD] > 0.0) {
            float allowedCloudAdd = max(MAX_BRUSH_CLOUD - water[CLOUD], 0.0);
            float safeAdd = min(amt, min(allowedCloudAdd, allowedTotalAdd));
            water[CLOUD] += safeAdd;
            water[TOTAL] += safeAdd;
          } else {
            float prevTotal = water[TOTAL];
            float rawAdd = (prevTotal < sat) ? max(amt, (sat - prevTotal) * clamp(amt * 5.0, 0.0, 0.22)) : amt;
            float safeAdd = min(rawAdd, allowedTotalAdd);
            water[TOTAL] = prevTotal + safeAdd;
            water[CLOUD] = clamp(max(water[TOTAL] - sat, 0.0), 0.0, MAX_BRUSH_CLOUD);
          }
          water[TOTAL] = clamp(water[TOTAL], 0.0, MAX_TOTAL_WATER);
          water[CLOUD] = clamp(water[CLOUD], 0.0, min(water[TOTAL], MAX_CLOUD_WATER));
        } else {
          // Inverted / Clear Clouds tool: smoothly disperse clouds & matching vapor without artificial temperature spikes
          float clearAmt = abs(amt) * 10.0;
          float cloudRemoved = min(water[CLOUD], clearAmt);
          water[CLOUD] -= cloudRemoved;
          water[TOTAL] = max(water[TOTAL] - max(cloudRemoved, clearAmt * 0.50), 0.0);
          water[PRECIPITATION] = max(water[PRECIPITATION] - clearAmt * 0.85, 0.0);
          precipPhase = max(precipPhase - vec4(clearAmt * 0.85), vec4(0.0));
        }
      } else if (userInputType >= 10) {               // wall
        if (userInputValues[BRUSH_INTENSITY] > 0.0) { // build wall if positive value else remove wall

          bool setWall = false;

          switch (userInputType) {       // set wall type
          case 10:
            wall[TYPE] = WALLTYPE_INERT; // inert wall
            setWall = true;
            break;
          case 11:
            wall[TYPE] = WALLTYPE_LAND; // land
            setWall = true;
            break;
          case 12:
            wall[TYPE] = WALLTYPE_WATER; // lake / sea
            setWall = true;
            break;
          case 13:                                                                                           // set fire
            if (wall[DISTANCE] == 0 && wall[TYPE] == WALLTYPE_LAND && texture(wallTex, uvU)[DISTANCE] != 0) { // if land wall and no wall above
              wall[TYPE] = WALLTYPE_FIRE;
              setWall = true;
            }
            break;
          case 14:                                               // set urban
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_RUNWAY || wall[TYPE] == WALLTYPE_INDUSTRIAL) &&
                texture(wallTex, uvU)[DISTANCE] != 0) { // if land wall and no wall above
              wall[TYPE] = WALLTYPE_URBAN;
            }
            break;
          case 15:                                               // set runway
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_INDUSTRIAL) &&
                texture(wallTex, uvU)[DISTANCE] != 0) { // if land wall and no wall above
              wall[TYPE] = WALLTYPE_RUNWAY;
            }
            break;
          case 16:                                               // set industrial
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_RUNWAY) &&
                texture(wallTex, uvU)[DISTANCE] != 0) { // if land wall and no wall above
              wall[TYPE] = WALLTYPE_INDUSTRIAL;
            }
            break;

          case 20:                                                                                            // add soil moisture
            if (wall[DISTANCE] == 0 && wall[TYPE] != WALLTYPE_WATER && texture(wallTex, uvU)[DISTANCE] != 0) { // if land wall and no wall above
              water[SOIL_MOISTURE] = clamp(water[SOIL_MOISTURE] + userInputValues[BRUSH_INTENSITY] * 10.0, 0.0, 1000.0);
            }
            break;
          case 21:                                               // add snow
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_INDUSTRIAL || wall[TYPE] == WALLTYPE_RUNWAY) &&
                texture(wallTex, uvU)[DISTANCE] != 0) { // if land wall and no wall above
              water[SNOW] = clamp(water[SNOW] + userInputValues[BRUSH_INTENSITY] * 0.5, 0.0, 4000.0);
            }
            break;
          case 22:                                               // add vegetation
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_FIRE || wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_INDUSTRIAL) &&
                texture(wallTex, uvU)[DISTANCE] != 0) { // if land wall and no wall above
              wall[VEGETATION] = min(wall[VEGETATION] + 1, 127); // add vegetation (clamp to signed int8 max)
            }
            break;
          }

          if (setWall) {
            wall[DISTANCE] = 0;         // set wall
            base[TEMPERATURE] = 1000.0; // indicate this is wall and no snow cooling
            precipPhase = vec4(0.0);

            if (wall[TYPE] == WALLTYPE_LAND) {
              water[SOIL_MOISTURE] = 25.0;
              water[GROUND_TEMP] = potentialToRealT(getInitialT(rowIdx));
            } else if (wall[TYPE] == WALLTYPE_WATER) { // water surface
              base[TEMPERATURE] = waterTemperature;
            }
          }
        } else {
          if (wall[DISTANCE] == 0) {           // remove wall only if it is a wall and not bottem layer

            if (userInputType == 13) {         // fire
              if (wall[TYPE] == WALLTYPE_FIRE) // extinguish fire
                wall[TYPE] = WALLTYPE_LAND;
            } else if (userInputType == 14) {
              if (wall[TYPE] == WALLTYPE_URBAN) // remove buildings
                wall[TYPE] = WALLTYPE_LAND;
            } else if (userInputType == 15) {
              if (wall[TYPE] == WALLTYPE_RUNWAY) // remove runway
                wall[TYPE] = WALLTYPE_LAND;
            } else if (userInputType == 16) {
              if (wall[TYPE] == WALLTYPE_INDUSTRIAL) // remove industry
                wall[TYPE] = WALLTYPE_LAND;
            } else if (userInputType == 20) {        // remove moisture
              water[SOIL_MOISTURE] = max(water[SOIL_MOISTURE] + userInputValues[BRUSH_INTENSITY] * 10.0, 0.0);
            } else if (userInputType == 21) {
              float rm = abs(userInputValues[BRUSH_INTENSITY]) * max(weight, 0.25) * 4.5;
              water[SNOW] = max(water[SNOW] - rm * 12.0, 0.0); // remove snow cleanly
              precipPhase = max(precipPhase - vec4(rm * 4.0, rm * 6.0, rm * 6.0, rm * 2.0), vec4(0.0));
            } else if (userInputType == 22) {
              wall[VEGETATION] = max(wall[VEGETATION] - 1, 0);       // remove vegetation
            } else if (texCoord.y > texelSize.y) {
              wall[DISTANCE] = 127;                                  // max valid signed int8 distance (255 wraps to -1 in RGBA8I)
              base[VX] = 0.0;                                        // reset all properties to prevent NaN bug
              base[VY] = 0.0;
              base[PRESSURE] = 0.0;
              base[TEMPERATURE] = defaultPotT;
              water[TOTAL] = 0.0;
              water[CLOUD] = 0.0;
              water[PRECIPITATION] = 0.0;
              water[SMOKE] = 0.0;
              precipPhase = vec4(0.0);
            }
          }
        }
      }
    }
  }

  if (wall[DISTANCE] == 0) { // is wall

    if (wall[TYPE] == WALLTYPE_WATER) {
      water[TOTAL] = 1002.;
    } else { // any type of land wall
      water[TOTAL] = 1001.;
    }

  }

  if (airplaneValues[3] < 0.0 || airplaneValues[3] > 0.9) {
    vec2 vecFromPlane = vec2(0.0);

    if (wrapHorizontally) {
      vecFromPlane = vec2(absHorizontalDist(airplaneValues.x, texCoord.x), airplaneValues.y - texCoord.y);
    } else {
      vecFromPlane = vec2(abs(airplaneValues.x - texCoord.x), airplaneValues.y - texCoord.y);
    }

    vecFromPlane.x *= texelSize.y / texelSize.x; // aspect ratio correction to make it a circle
    vecFromPlane *= resolution.y;                // convert to cell coordinates

    if (airplaneValues[3] < 0.0)
      vecFromPlane += vec2(0., -1.);            // dump water below plane

    float distFromPlane = length(vecFromPlane); // in cells

    float planeInfluence = max(1.0 - distFromPlane, 0.) * 0.03;

    if (airplaneValues[3] < 0.0) {
      water[PRECIPITATION] += planeInfluence * 100.0; // dump water
      precipPhase[PHASE_RAIN] += planeInfluence * 100.0;
    }

    if (airplaneValues[3] > 0.9) { // PLANE CRASH!
      if (distFromPlane < 1.5) {
        if (wall[DISTANCE] == 0) {
          if (wall[TYPE] == WALLTYPE_LAND && wall[VERT_DISTANCE] == 0) // if land surface, set ground on fire
            wall[TYPE] = WALLTYPE_FIRE;                                // start fire when plane hits the ground
        } else {                                                       // air, create FIRE BALL!
          base[PRESSURE] += 0.05;                                      // pressure wave
          base[TEMPERATURE] = CtoK(50.0);                              // heat
          water[TOTAL] += 1.;                                          // moisture
          water[SMOKE] += 10.;                                         // smoke
        }
      }
    }
  }

  // Final output sanitization so NaN/Inf/runaway values never propagate into subsequent passes
  if (wall[DISTANCE] != 0) {
    base.xy = clamp(sanitizeVec2(base.xy, vec2(0.0)), vec2(-MAX_VEL), vec2(MAX_VEL));
    base[PRESSURE] = clamp(sanitizeFloat(base[PRESSURE], 0.0), -MAX_PRESSURE, MAX_PRESSURE);
    float finalAirT = clamp(potentialToRealT(sanitizeFloat(base[TEMPERATURE], defaultPotT)), MIN_AIR_REAL_T, MAX_AIR_REAL_T);
    base[TEMPERATURE] = realToPotentialT(finalAirT);
    water[TOTAL] = clamp(sanitizeFloat(water[TOTAL], 0.0), 0.0, MAX_TOTAL_WATER);
    water[CLOUD] = clamp(sanitizeFloat(water[CLOUD], 0.0), 0.0, min(water[TOTAL], MAX_CLOUD_WATER));
    water[PRECIPITATION] = clamp(sanitizeFloat(water[PRECIPITATION], 0.0), 0.0, MAX_PRECIP_FIELD);
    water[SMOKE] = clamp(sanitizeFloat(water[SMOKE], 0.0), 0.0, MAX_SMOKE_VAL);
    precipPhase = clamp(sanitizeVec4(precipPhase, vec4(0.0)), vec4(0.0), vec4(MAX_PRECIP_FIELD));
  } else {
    base.xy = vec2(0.0);
    base[PRESSURE] = 0.0;
    water[SOIL_MOISTURE] = clamp(sanitizeFloat(water[SOIL_MOISTURE], 0.0), 0.0, 1000.0);
    water[SNOW] = clamp(sanitizeFloat(water[SNOW], 0.0), 0.0, 4000.0);
    precipPhase = clamp(sanitizeVec4(precipPhase, vec4(0.0)), vec4(0.0), vec4(10.0, 1.0, 10.0, 1.0));
  }
}