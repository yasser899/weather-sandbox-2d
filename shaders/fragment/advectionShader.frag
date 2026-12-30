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

uniform vec4 initial_Tv[126];
uniform vec4 realWorldSounding_Tv[126];
uniform vec4 realWorldSounding_Wv[126];
uniform vec4 realWorldSounding_Velv[126];

float getInitialT(int y) { return initial_Tv[y / 4][y % 4]; }
float getRealWorldSounding_T(int y) { return (realWorldSounding_Tv[y / 4][y % 4] + realWorldSounding_Tv[(y - 1) / 4][(y - 1) % 4]) / 2.; }
float getRealWorldSounding_W(int y) { return (realWorldSounding_Wv[y / 4][y % 4] + realWorldSounding_Wv[(y - 1) / 4][(y - 1) % 4]) / 2.; }
float getRealWorldSounding_Vel(int y) { return (realWorldSounding_Velv[y / 4][y % 4] + realWorldSounding_Velv[(y - 1) / 4][(y - 1) % 4]) / 2.; }

#include "common.glsl"

void main()
{
  wall = texture(wallTex, texCoord);

  texelSize = vec2(1.) / resolution;

  float actualTempChange = 0.0, realTemp;

  if (wall[DISTANCE] != 0) { // not wall

    vec4 cellX0Y0 = texture(baseTex, texCoord);
    vec4 cellXmY0 = texture(baseTex, texCoordXmY0);
    vec4 cellX0Ym = texture(baseTex, texCoordX0Ym);
    vec4 cellXpY0 = texture(baseTex, texCoordXpY0);
    vec4 cellX0Yp = texture(baseTex, texCoordX0Yp);

    vec4 cellXmYp = texture(baseTex, texCoordXmYp);
    vec4 cellXpYm = texture(baseTex, texCoordXpYm);

    // calculate velocities for different positions within cell
    vec2 velAtP = vec2((cellXmY0.x + cellX0Y0.x) / 2.,
                       (cellX0Ym.y + cellX0Y0.y) / 2.);                                        // center of cell
    vec2 velAtVx = vec2(cellX0Y0.x, (cellX0Ym.y + cellXpY0.y + cellX0Y0.y + cellXpYm.y) / 4.); // midle of right edge of cell
    vec2 velAtVy = vec2((cellXmY0.x + cellX0Yp.x + cellXmYp.x + cellX0Y0.x) / 4.,
                        cellX0Y0.y);                                                           // midle of top edge of cell

    // ADVECT AIR:

    base[VX] = bilerp(baseTex, fragCoord - velAtVx).x;
    base[VY] = bilerp(baseTex, fragCoord - velAtVy).y;

    // Combined wall-aware bilinear advection for pressure, temperature, water, precipitation, and precipPhase
    vec2 posP = fragCoord - velAtP;
    vec2 stP = posP - 0.5;
    vec2 iposP = floor(stP);
    vec2 fposP = fract(stP);

    vec2 uvA = (iposP + vec2(0.5, 0.5)) * texelSize;
    vec2 uvB = uvA + vec2(texelSize.x, 0.0);
    vec2 uvC = uvA + vec2(0.0, texelSize.y);
    vec2 uvD = uvA + texelSize;

    vec4 ba = texture(baseTex, uvA);
    vec4 bb = texture(baseTex, uvB);
    vec4 bc = texture(baseTex, uvC);
    vec4 bd = texture(baseTex, uvD);

    vec4 wta = texture(waterTex, uvA);
    vec4 wtb = texture(waterTex, uvB);
    vec4 wtc = texture(waterTex, uvC);
    vec4 wtd = texture(waterTex, uvD);

    float mixAB = fposP.x;
    float mixCD = fposP.x;
    float mixAB_CD = fposP.y;
    float mixAB_CD_precip = fposP.y + 0.05;

    // Manhattan distance >= 5 with |vel| <= 1 guarantees none of the 4 sampled neighbors (or +0.05 y) is a wall
    bool farFromWall = (wall[DISTANCE] >= 5 && abs(velAtP.x) <= 1.0 && abs(velAtP.y) <= 1.0);
    if (!farFromWall) {
      int waD = texture(wallTex, uvA)[DISTANCE];
      int wbD = texture(wallTex, uvB)[DISTANCE];
      int wcD = texture(wallTex, uvC)[DISTANCE];
      int wdD = texture(wallTex, uvD)[DISTANCE];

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
        vec4 ppa = texture(precipPhaseTex, uvA);
        vec4 ppb = texture(precipPhaseTex, uvB);
        vec4 ppc = texture(precipPhaseTex, uvC);
        vec4 ppd = texture(precipPhaseTex, uvD);
        precipPhase = max(mix(mix(ppa, ppb, mixAB), mix(ppc, ppd, mixCD), mixAB_CD_precip), vec4(0.0));
      } else {
        precipPhase = vec4(0.0);
      }
    } else if (farFromWall) {
      water[PRECIPITATION] = bilerp(waterTex, posP + vec2(0.0, 0.05))[PRECIPITATION];
      precipPhase = (water[PRECIPITATION] > 0.0 || maxPrecipNeighbor > 0.0) ? max(bilerp(precipPhaseTex, posP + vec2(0.0, 0.05)), vec4(0.0)) : vec4(0.0);
    } else {
      water[PRECIPITATION] = bilerpWall(waterTex, wallTex, posP + vec2(0.0, 0.05))[PRECIPITATION];
      precipPhase = (water[PRECIPITATION] > 0.0 || maxPrecipNeighbor > 0.0) ? max(bilerpWall(precipPhaseTex, wallTex, posP + vec2(0.0, 0.05)), vec4(0.0)) : vec4(0.0);
    }

    realTemp = potentialToRealT(base[TEMPERATURE]);


    //  float excessWater = max(water[TOTAL] - maxWater(realTemp), 0.0); // calculate the amount of extra water beyond 100% rel hum, including both vapor and cloud water
    float excessWater = water[TOTAL] - maxWater(realTemp);

    float overSaturation = excessWater - water[CLOUD]; // amount of water vapor that should condence, but hasn't yet

    float condensation;

    if (overSaturation < 0.) {                          // evaporation
      condensation = overSaturation * 0.20;             // evaporation is rapid
    } else {                                            // condensation
      condensation = overSaturation * condensationRate; // 0.002 0.25 amount of the oversaturated water vapor that slowly condences
    }
    condensation = max(condensation, -water[CLOUD]);    // Prevent cloudwater from going negative

    float dT = condensation * evapHeat * 1.0;           // how much that water phase change would change the temperature
    base[TEMPERATURE] += dT;
    realTemp += dT;
    water[CLOUD] += condensation;


    // Radiative cooling and heating effects

    if (texCoord.y > globalEffectsStartAlt && texCoord.y < globalEffectsEndAlt) {
      if (globalDrying > 0.0) {
        water[TOTAL] -= clamp(globalDrying, 0., max(water[TOTAL] - maxWater(max(realTemp - 20.0, CtoK(-80.))), 0.)); // only dry down to a dew point 20 C below the temperature
      }

      base[TEMPERATURE] += globalHeating;

      // apply real sounding (skip dynamic uniform array fetches when soundingForcing == 0)
      if (soundingForcing > 0.0) {
        int soundingArrayindex = int(texCoord.y * resolution.y);

        float Tdiff = base[TEMPERATURE] - getRealWorldSounding_T(soundingArrayindex);
        base[TEMPERATURE] -= Tdiff * 0.001 * soundingForcing;

        float Wdiff = water[TOTAL] - getRealWorldSounding_W(soundingArrayindex);
        water[TOTAL] -= Wdiff * 0.001 * soundingForcing;

        base.xy *= 1.0 - map_rangeC(soundingForcing, 0.1, 1.0, 0.0, 0.001); // drag to stabilize with high forcing

        float velDiff = base[VX] - getRealWorldSounding_Vel(soundingArrayindex);
        base[VX] -= velDiff * map_rangeC(soundingForcing, 0.9, 1.0, 0.0, 0.001);
      }
    }

    water[TOTAL] = max(water[TOTAL], 0.0); // prevent water from going negative

  } else {                                 // this is wall

    base = texture(baseTex, texCoord);     // pass trough
    water = texture(waterTex, texCoord);
    precipPhase = texture(precipPhaseTex, texCoord);

    if (wall[TYPE] == WALLTYPE_LAND) { // land
      base[TEMPERATURE] = 1000.0;      // Set snow melting feedback to 0
    }

    ivec4 wallX0Yp = texture(wallTex, texCoordX0Yp);

    // prevent negative numbers
    wall[VEGETATION] = max(wall[VEGETATION], 0);
    water[SOIL_MOISTURE] = max(water[SOIL_MOISTURE], 0.0);

    if (wallX0Yp[DISTANCE] != 0) { // cell above is not wall, surface layer

      vec4 baseX0Yp = texture(baseTex, texCoordX0Yp);
      vec4 waterX0Yp = texture(waterTex, texCoordX0Yp);

      float airC = KtoC(potentialToRealT(baseX0Yp[TEMPERATURE], texCoordX0Yp.y)); // air temperature above surface
      float groundC = (water[GROUND_TEMP] > 150.0 && water[GROUND_TEMP] < 400.0) ? KtoC(water[GROUND_TEMP]) : airC;

      // Gradual physically driven snow melting using both air temp, ground temp, and rain-on-snow
      float meltDrive = max(airC, 0.0) * 0.55 + max(groundC, 0.0) * 0.45;
      float rainOnSnow = (airC > 0.4) ? min(waterX0Yp[PRECIPITATION] * 0.75 * airC, 2.5) : 0.0;
      if (water[SNOW] > 0.0 && (meltDrive + rainOnSnow) > 0.02) {
        float urbanBoost = (wall[TYPE] == WALLTYPE_RUNWAY || wall[TYPE] == WALLTYPE_URBAN) ? 1.25 : 1.0;
        float melting = min((meltDrive + rainOnSnow) * snowMeltRate * urbanBoost, water[SNOW]);
        water[SNOW] -= melting;
        if (wall[TYPE] == WALLTYPE_LAND) {
          base[TEMPERATURE] += melting / snowMassToHeight * meltingHeat; // signal snow melting cooling to air in pressureShader
        }
        water[SOIL_MOISTURE] += melting;                                 // melting snow adds water to soil
        if (water[GROUND_TEMP] > 150.0 && water[GROUND_TEMP] < 400.0) {
          water[GROUND_TEMP] = max(water[GROUND_TEMP] - melting * 0.015, CtoK(-60.0));
        }
        precipPhase[SURF_SLUSH] = clamp(precipPhase[SURF_SLUSH] + melting * 0.90, 0.0, 1.0);
        precipPhase[SURF_RUNOFF] = clamp(precipPhase[SURF_RUNOFF] + melting * 0.55, 0.0, 1.0);
      }

      if (water[SOIL_MOISTURE] > 0.0 && airC > 0.0) { // water evaporating from ground
        float evaporation = max((maxWater(CtoK(airC)) - waterX0Yp[TOTAL]) * 0.00001, 0.);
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
      float dx = userInputValues.x - texCoord.x;
      if (wrapHorizontally) {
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
          float curGT = (water[GROUND_TEMP] > 150.0 && water[GROUND_TEMP] < 400.0) ? water[GROUND_TEMP] : potentialToRealT(getInitialT(int(texCoord.y * resolution.y)));
          water[GROUND_TEMP] = clamp(curGT + userInputValues[BRUSH_INTENSITY] * 0.65, CtoK(-60.0), CtoK(65.0));
        } else {
          base[3] += userInputValues[BRUSH_INTENSITY];
          if (wall[TYPE] == 2 && wall[DISTANCE] == 0)                          // water wall
            base[3] = clamp(base[TEMPERATURE], CtoK(0.0), CtoK(maxWaterTemp)); // limit water temperature range
        }
      } else if (userInputType == 2 && wall[DISTANCE] != 0) {                // water (air only so channel 1 never overwrites land GROUND_TEMP)
        float cloudWaterChange = userInputValues[BRUSH_INTENSITY] * weight;

        if (water[CLOUD] > 0.0) {                // add as liquid
          water[CLOUD] += cloudWaterChange;
          water[CLOUD] = max(water[CLOUD], 0.0); // prevent negative cloudwater
        }
        water[TOTAL] += cloudWaterChange;
        water[TOTAL] = max(water[TOTAL], 0.0);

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
        base.xy = clamp(base.xy, vec2(-0.45), vec2(0.45));
      } else if (userInputType == 5 && wall[DISTANCE] != 0) {                          // cloud & water vapor brush (exact thermodynamic invariant — zero cold sink)
        float amt = userInputValues[BRUSH_INTENSITY] * weight;
        if (amt > 0.0) {
          float sat = maxWater(realTemp);
          if (water[CLOUD] > 0.0) {
            // Original TOOL_WATER invariant: add equal mass to CLOUD & TOTAL so overSaturation stays unchanged (dT = 0)
            water[CLOUD] += amt;
            water[TOTAL] += amt;
          } else {
            // Humidify smoothly toward saturation first; never inject liquid cloud water into unsaturated air (prevents evaporative cold downdraft)
            float prevTotal = water[TOTAL];
            float vaporAdd = (prevTotal < sat) ? max(amt, (sat - prevTotal) * clamp(amt * 5.0, 0.0, 0.22)) : amt;
            water[TOTAL] = prevTotal + vaporAdd;
            water[CLOUD] = max(water[TOTAL] - sat, 0.0);
          }
          water[TOTAL] = max(water[TOTAL], 0.0);
          water[CLOUD] = max(water[CLOUD], 0.0);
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
          case 13:                                                                                                     // set fire
            if (wall[DISTANCE] == 0 && wall[TYPE] == WALLTYPE_LAND && texture(wallTex, texCoordX0Yp)[DISTANCE] != 0) { // if land wall and no wall above
              wall[TYPE] = WALLTYPE_FIRE;
              setWall = true;
            }
            break;
          case 14:                                               // set urban
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_RUNWAY || wall[TYPE] == WALLTYPE_INDUSTRIAL) &&
                texture(wallTex, texCoordX0Yp)[DISTANCE] != 0) { // if land wall and no wall above
              wall[TYPE] = WALLTYPE_URBAN;
            }
            break;
          case 15:                                               // set runway
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_INDUSTRIAL) &&
                texture(wallTex, texCoordX0Yp)[DISTANCE] != 0) { // if land wall and no wall above
              wall[TYPE] = WALLTYPE_RUNWAY;
            }
            break;
          case 16:                                               // set industrial
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_RUNWAY) &&
                texture(wallTex, texCoordX0Yp)[DISTANCE] != 0) { // if land wall and no wall above
              wall[TYPE] = WALLTYPE_INDUSTRIAL;
            }
            break;

          case 20:                                                                                                      // add soil moisture
            if (wall[DISTANCE] == 0 && wall[TYPE] != WALLTYPE_WATER && texture(wallTex, texCoordX0Yp)[DISTANCE] != 0) { // if land wall and no wall above
              water[SOIL_MOISTURE] += userInputValues[BRUSH_INTENSITY] * 10.0;
            }
            break;
          case 21:                                               // add snow
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_INDUSTRIAL || wall[TYPE] == WALLTYPE_RUNWAY) &&
                texture(wallTex, texCoordX0Yp)[DISTANCE] != 0) { // if land wall and no wall above
              water[SNOW] += userInputValues[BRUSH_INTENSITY] * 0.5;
            }
            break;
          case 22:                                               // add vegetation
            if (wall[DISTANCE] == 0 && (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_FIRE || wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_INDUSTRIAL) &&
                texture(wallTex, texCoordX0Yp)[DISTANCE] != 0) { // if land wall and no wall above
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
              water[GROUND_TEMP] = potentialToRealT(getInitialT(int(texCoord.y * resolution.y)));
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
              base[TEMPERATURE] = getInitialT(int(texCoord.y * resolution.y));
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
    vec2 vecFromPlane;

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
}