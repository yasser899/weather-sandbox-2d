#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 fragCoord;

in vec2 texCoord;     // this
in vec2 texCoordXmY0; // left
in vec2 texCoordX0Ym; // down
in vec2 texCoordXpY0; // right
in vec2 texCoordX0Yp; // up

uniform sampler2D baseTex;
uniform sampler2D waterTex;
uniform sampler2D vortForceTex;
uniform isampler2D wallTex;
uniform sampler2D lightTex;
uniform sampler2D precipFeedbackTex;
uniform sampler2D precipDepositionTex;
uniform sampler2D precipPhaseTex;
uniform sampler2D precipTypeFeedbackTex;

uniform float dryLapse;
uniform float evapHeat;
uniform vec2 resolution;
uniform vec2 texelSize;
uniform float vorticity;
uniform float waterEvaporation;
uniform float landEvaporation;
uniform float waterWeight;
uniform vec4 initial_Tv[126];
uniform bool allowCaves;

float getInitialT(int y) { return initial_Tv[y / 4][y % 4]; }

uniform float sunAngle;

uniform float iterNum; // used as seed for random function

uniform float dynamicWaterTemperature;

layout(location = 0) out vec4 base;
layout(location = 1) out vec4 water;
layout(location = 2) out ivec4 wall;
layout(location = 3) out vec4 precipPhase;

#include "common.glsl"

#define minimalFireVegetation 20

#define minimalFireIntensity 0.002

#define wallVerticalInfluence 1 // 2 How many cells above the wall surface effects like heating and evaporation are applied


// #define wallManhattanInfluence 2 // 2 How many cells from the nearest wall effects like smoothing and drag are applied
#define exchangeRate 0.015       // Rate of smoothing near surface

void exchangeWith(vec2 uv) // exchange temperature and water
{
  // base[TEMPERATURE] -= (base[TEMPERATURE] - texture(baseTex, uv)[TEMPERATURE]) * exchangeRate;
  // water[0] -= (water[0] - texture(waterTex, uv)[0]) * exchangeRate;

  float neighborVx = clamp(sanitizeFloat(texture(baseTex, wrapSimUv(uv))[VX], base[VX]), -MAX_VEL, MAX_VEL);
  base[VX] -= (base[VX] - neighborVx) * exchangeRate;
}


float calcEvaporation(float T, float W, float V, float M)                                             // temperature, total water, vegetation, soil moisture
{
  return clamp(max((maxWater(T) - W) * landEvaporation * (V / 127. + 0.1) * min(M + 1.0, 50.0) * 0.05, 0.), 0.0, 0.5); // landEvaporation should be adjusted to remove * 0.05 factor
}

float calcFireIntensity(int veg, float moist, float precip) { return max(float(veg) * 0.00025 - moist * 0.00020 - precip * 0.02, 0.); }

void main()
{
  vec2 uvC = wrapSimUv(texCoord);
  vec2 uvL = wrapSimUv(texCoordXmY0);
  vec2 uvR = wrapSimUv(texCoordXpY0);
  vec2 uvD = wrapSimUv(texCoordX0Ym);
  vec2 uvU = wrapSimUv(texCoordX0Yp);

  int rowIdx = clamp(int(fragCoord.y), 0, int(resolution.y) - 1);
  float defaultPotT = getInitialT(rowIdx);

  base = sanitizeVec4(texture(baseTex, uvC), vec4(0.0, 0.0, 0.0, defaultPotT));
  water = sanitizeVec4(texture(waterTex, uvC), vec4(0.0));
  precipPhase = vec4(0.0);

  wall = texture(wallTex, uvC);
  ivec4 wallXmY0 = texture(wallTex, uvL);
  ivec4 wallX0Ym = texture(wallTex, uvD);
  ivec4 wallXpY0 = texture(wallTex, uvR);
  ivec4 wallX0Yp = texture(wallTex, uvU);

  bool nextToWall = false;

  wall[VERT_DISTANCE] = clamp(wallX0Ym[VERT_DISTANCE] + 1, -127, 127); // height above ground (safe signed int8 range)

  if (wall[DISTANCE] != 0) {                         // is fluid, not wall
    wall[DISTANCE] = clamp(wall[DISTANCE], 0, 127);
    // Guard against any legacy/corrupted wall sentinel in air cells
    if (base[TEMPERATURE] > 500.0 || base[TEMPERATURE] < 100.0) {
      base[TEMPERATURE] = defaultPotT;
    }
    if (water[TOTAL] > 500.0) {
      water = vec4(0.0);
    }
    base.xy = clamp(base.xy, vec2(-MAX_VEL), vec2(MAX_VEL));
    base[PRESSURE] = clamp(base[PRESSURE], -MAX_PRESSURE, MAX_PRESSURE);
    water[TOTAL] = clamp(water[TOTAL], 0.0, MAX_TOTAL_WATER);
    water[CLOUD] = clamp(water[CLOUD], 0.0, min(water[TOTAL], MAX_CLOUD_WATER));
    water[PRECIPITATION] = clamp(water[PRECIPITATION], 0.0, MAX_PRECIP_FIELD);
    water[SMOKE] = clamp(water[SMOKE], 0.0, MAX_SMOKE_VAL);

    float realTemp = clamp(potentialToRealT(base[TEMPERATURE]), MIN_AIR_REAL_T, MAX_AIR_REAL_T);

    vec4 precipFeedback = sanitizeVec4(texture(precipFeedbackTex, uvC), vec4(0.0));
    precipFeedback[MASS] = clamp(precipFeedback[MASS], 0.0, 15.0);
    precipFeedback[HEAT] = clamp(precipFeedback[HEAT], -1.5, 1.5);
    precipFeedback[VAPOR] = clamp(precipFeedback[VAPOR], -2.0, 2.0);

    vec4 light = sanitizeVec4(texture(lightTex, uvC), vec4(0.0));
    light[SUNLIGHT] = clamp(light[SUNLIGHT], 0.0, 4000.0);
    light[NET_HEATING] = clamp(light[NET_HEATING], -0.08, 0.08);

    wall[TYPE] = wallX0Ym[TYPE];                     // copy wall type from wall below

    if (wall[TYPE] != WALLTYPE_WATER)
      base[TEMPERATURE] += light[NET_HEATING]; // IR heating/cooling effect

    base[TEMPERATURE] += precipFeedback[HEAT]; // rain cools air and riming heats air


    float precipCoalescence = max(-precipFeedback[VAPOR], 0.); // how much cloud water turns into rain

    water[CLOUD] = max(water[CLOUD] - precipCoalescence, 0.0);
    water[TOTAL] = max(water[TOTAL] - precipCoalescence, 0.0);

    float precipEvaporation = max(precipFeedback[VAPOR], 0.);

    water[TOTAL] += precipEvaporation; // evaporating rain adds water vapor to air


    //  0.004 for rain visualisation
    float prevPrecip = water[PRECIPITATION];
    float clearDecay = (precipFeedback[MASS] <= 0.0) ? 0.992 : 0.9965;
    float clearCut = (precipFeedback[MASS] <= 0.0) ? 0.00003 : 0.000008;
    water[PRECIPITATION] = clamp(max(prevPrecip * clearDecay - clearCut + precipFeedback[MASS] * 0.008, 0.0), 0.0, MAX_PRECIP_FIELD);
    // Advected, hysteresis-smoothed hydrometeor phase field (skip clear-sky fetches completely)
    if (prevPrecip > 0.0 || precipFeedback[MASS] > 0.0) {
      vec4 curPhase = clamp(sanitizeVec4(texture(precipPhaseTex, uvC), vec4(0.0)), vec4(0.0), vec4(MAX_PRECIP_FIELD));
      vec4 precipTypeFb = (precipFeedback[MASS] > 0.0) ? clamp(sanitizeVec4(texture(precipTypeFeedbackTex, uvC), vec4(0.0)), vec4(0.0), vec4(15.0)) : vec4(0.0);
      precipPhase = clamp(max(curPhase * clearDecay - (clearCut * 0.25) + precipTypeFb * 0.008, vec4(0.0)), vec4(0.0), vec4(MAX_PRECIP_FIELD));
      if (water[PRECIPITATION] <= 0.0 && precipFeedback[MASS] <= 0.0) {
        precipPhase = vec4(0.0);
      }
    }


    // rain removes smoke from air
    water[SMOKE] /= 1. + max(-precipFeedback[VAPOR] * 0.1, 0.0) + precipFeedback[MASS] * 0.000; // rain formation in clouds removes smoke
                                                                                                // quickly , falling rain slower
    water[SMOKE] -= precipFeedback[MASS] * 0.0001;                                              // linearly to remove last little bit


    water[SMOKE] -= max((water[SMOKE] - 4.0) * 0.01, 0.); // dissipate fire color to smoke

    water[SMOKE] = max(water[SMOKE], 0.0);                // snow and smoke can't go below 0

    if (water[SMOKE] > 4.0) {
      water[SMOKE] -= water[PRECIPITATION] * 0.02; // falling precipitation extinguishes flames
    }

    // GRAVITY
    // temperature is calculated for Vy location
    vec4 baseX0Yp = sanitizeVec4(texture(baseTex, uvU), base);
    float tempAbove = (wallX0Yp[DISTANCE] == 0 || baseX0Yp[TEMPERATURE] > 500.0 || baseX0Yp[TEMPERATURE] < 100.0) ? base[TEMPERATURE] : baseX0Yp[TEMPERATURE];

#define gravMult 0.0001 // 0.0001 0.0005

    // gravity for convection interpolated between this and above cell to fix wierd waves
    // Because vertical velocity is defined at the top of the cell while temperature is defined in it's center.
    if (fragCoord.y < resolution.y - 1.0) {
      float gravityForce = ((base[TEMPERATURE] + tempAbove) * 0.5 - (getInitialT(rowIdx) + getInitialT(min(rowIdx + 1, int(resolution.y) - 1))) * 0.5) * gravMult;

      gravityForce -= water[CLOUD] * gravMult * waterWeight;         // cloud water weight added to gravity force

      gravityForce -= precipFeedback[MASS] * gravMult * waterWeight; // precipitation weigth added to gravity force

      base[VY] += clamp(gravityForce, -0.025, 0.025);
    } else {
      base[VY] = 0.0; // rigid lid at top boundary prevents CLAMP_TO_EDGE buoyancy bias and stratospheric sinking/warming
    }

    // base.x += sin(texCoord.x * PI * 2.0 + iterNum * 0.000005) * (1. - texCoord.y) * 0.00015; // phantom force to simulate high and low pressure areas

    float snowCover = 0.;
    float soilMoisture = 0.;

    if (wallX0Ym[DISTANCE] == 0) { // below is wall
      nextToWall = true;
      wall[DISTANCE] = 1;          // dist to nearest wall = 1

      vec4 waterX0Ym = sanitizeVec4(texture(waterTex, uvD), vec4(0.0));
      snowCover = clamp(waterX0Ym[SNOW], 0.0, 4000.0);
      soilMoisture = clamp(waterX0Ym[SOIL_MOISTURE], 0.0, 1000.0);
      wall[VERT_DISTANCE] = 1; // directly above ground
    }

    if (wallXmY0[DISTANCE] == 0) {            // left is wall
      nextToWall = true;
      wall[DISTANCE] = 1;                     // dist to nearest wall = 1

      if (wallXmY0[TYPE] == WALLTYPE_WATER) { // if left is water, build a dyke
        wall[TYPE] = WALLTYPE_LAND;
        wall[DISTANCE] = 0;
      }

      if (wallXpY0[DISTANCE] == 0)            // left and right is wall, make this wall to fill narrow gaps
        wall[DISTANCE] = 0;
    } else if (wallXpY0[DISTANCE] == 0) {     // right is wall
      nextToWall = true;
      wall[DISTANCE] = 1;                     // dist to nearest wall = 1

      if (wallXpY0[TYPE] == WALLTYPE_WATER) { // if right is water, build a dyke
        wall[TYPE] = WALLTYPE_LAND;
        wall[DISTANCE] = 0;
      }
    }
    if (wallX0Yp[DISTANCE] == 0) {                                                  // above is wall
      nextToWall = true;
      if (texCoord.y < 0.99 && (!allowCaves || wallX0Yp[TYPE] == WALLTYPE_WATER)) { // Fill in land below
        wall[TYPE] = WALLTYPE_LAND;
        wall[DISTANCE] = 0;                                                         //  set this to wall
      } else {
        wall[DISTANCE] = 1;
      }
    }


    // if(abs(base.x) > 0.0040 && abs(base.y) > 0.0040){
    //  sample vorticity force
    vec2 vortForceX0Y0 = clamp(sanitizeVec2(texture(vortForceTex, uvC).xy, vec2(0.0)), vec2(-2.0), vec2(2.0));
    vec2 vortForceXmY0 = clamp(sanitizeVec2(texture(vortForceTex, uvL).xy, vec2(0.0)), vec2(-2.0), vec2(2.0));
    vec2 vortForceX0Ym = clamp(sanitizeVec2(texture(vortForceTex, uvD).xy, vec2(0.0)), vec2(-2.0), vec2(2.0));

    float velocityFactor = min(length(base.xy) * 0.1, 0.045); // capped to prevent exponential vorticity blowup

    // apply vorticity force
    base.xy += vec2(vortForceX0Y0.x + vortForceX0Ym.x, vortForceX0Y0.y + vortForceXmY0.y) * (vorticity + velocityFactor);
    //}

    if (nextToWall) {
      if (wall[TYPE] != WALLTYPE_WATER) { // any land
        float lightPower = 0.0;

        if (wallX0Ym[DISTANCE] == 0)
          lightPower += max(light[SUNLIGHT] * cos(sunAngle), 0.0); // Light power per horizontal surface area;

        if (wallXmY0[DISTANCE] == 0)
          lightPower += max(light[SUNLIGHT] * sin(sunAngle), 0.0); // Light power on right phasing vertical wall

        if (wallXpY0[DISTANCE] == 0)
          lightPower += max(light[SUNLIGHT] * sin(-sunAngle), 0.0); // Light power on left phasing vertical wall

        float albedoTotal = 1.0;

        if (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_FIRE) {
          float albedoSoil = map_rangeC(soilMoisture, 0., 20., ALBEDO_DRYSOIL, ALBEDO_WETSOIL);
          albedoSoil = map_rangeC(snowCover, 0.0, fullWhiteSnowHeight, albedoSoil, ALBEDO_SNOW);                         // add snow albedo
          float fullVegetationAlbedo = map_range(snowCover, 0., fullWhiteSnowHeight, ALBEDO_FOREST, ALBEDO_SNOW_FOREST); // the albedo of full tree height with snow taken into account
          albedoTotal = map_range(float(wallX0Ym[VEGETATION]), 0., 127., albedoSoil, fullVegetationAlbedo);
        } else if (wall[TYPE] == WALLTYPE_URBAN) {
          albedoTotal = ALBEDO_URBAN;
        } else if (wall[TYPE] == WALLTYPE_INDUSTRIAL) {
          albedoTotal = ALBEDO_INDUSTRIAL;
        } else if (wall[TYPE] == WALLTYPE_RUNWAY) {
          albedoTotal = ALBEDO_RUNWAY;
        }

        lightPower *= (1. - albedoTotal);
        lightPower *= lightHeatingConst;
        base[TEMPERATURE] += lightPower; // sun heating land
      }
    }

    if (!nextToWall) { // not next to wall

      // find nearest wall (strictly signed int8 safe [0..127] — prevents 127+1 wrapping to -128 -> 0 phantom mid-air wall!)
      int nearest = 126;
      if (wallX0Ym[DISTANCE] >= 0 && wallX0Ym[DISTANCE] < nearest) {
        nearest = wallX0Ym[DISTANCE];
      }
      if (wallX0Yp[DISTANCE] >= 0 && wallX0Yp[DISTANCE] < nearest) {
        nearest = wallX0Yp[DISTANCE];
      }
      if (wallXmY0[DISTANCE] >= 0 && wallXmY0[DISTANCE] < nearest) {
        nearest = wallXmY0[DISTANCE];
      }
      if (wallXpY0[DISTANCE] >= 0 && wallXpY0[DISTANCE] < nearest) {
        nearest = wallXpY0[DISTANCE];
      }

      wall[DISTANCE] = min(nearest + 1, 127); // add one to dist to wall, clamped to RGBA8I max
    }

#define surfaceWindSmootingDist 5

    if (wall[VERT_DISTANCE] <= surfaceWindSmootingDist) { // above surface

      if (wall[VERT_DISTANCE] == 1) {
        float surfaceDrag = 0.0015; // water or runway
        if (wall[TYPE] == WALLTYPE_URBAN)
          surfaceDrag = 0.040;
        else if (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_FIRE)
          surfaceDrag = map_rangeC(float(wall[VEGETATION]), 50., 127., 0.0015, 0.020);

        // base[VX] *= 1. - surfaceDrag;                        // surface drag
        base[VX] -= abs(base[VX]) * base[VX] * surfaceDrag * 50.; // quadratic surface drag
      }

      // Smoothing near surface

      if (/*wallX0Yp[VERT_DISTANCE] != 0 && */ wallX0Yp[VERT_DISTANCE] <= surfaceWindSmootingDist) { // above
        exchangeWith(uvU);
      }

      if (wallX0Ym[VERT_DISTANCE] > 0 /* && wallX0Ym[1] <= wallManhattanInfluence*/) { // below
        exchangeWith(uvD);
      }
      /*
            if (wallXmY0[1] != 0 && wallXmY0[1] <= wallManhattanInfluence) { // left
              exchangeWith(uvL);
            }

            if (wallXpY0[1] != 0 && wallXpY0[1] <= wallManhattanInfluence) { // right
              exchangeWith(uvR);
            }*/
    }

    if (wall[VERT_DISTANCE] <= 8) { // within height of buildings


      const float influenceDevider = float(wallVerticalInfluence); // devide by how many cells it's aplied to

      wall[VEGETATION] = wallX0Ym[VEGETATION];                     // vegetation is copied from below

      // base[PRESSURE] *= 0.995; // 0.999

      // base[PRESSURE]  += 0.001; // add air pressure at the suface. makes air rise everywhere and creates huge cells

      vec4 waterInSurface = sanitizeVec4(texture(waterTex, uvD), vec4(0.0));

      switch (wall[TYPE]) {
      case WALLTYPE_FIRE:
        if (wall[VERT_DISTANCE] == 1) { // forest fire & one above surface
          float fireIntensity = calcFireIntensity(wall[VEGETATION], waterInSurface[SOIL_MOISTURE], water[PRECIPITATION]);

          fireIntensity = clamp(fireIntensity, 0., 0.1);
          base[TEMPERATURE] += fireIntensity;   // heat
          water[SMOKE] += fireIntensity * 2.0;  // smoke
          water[TOTAL] += fireIntensity * 0.50; // extra water from burning trees, both from water in the wood and from burning of hydrogen and hydrocarbons
        }
        // nobreak!
      case WALLTYPE_INDUSTRIAL:
        if (wall[TYPE] == WALLTYPE_INDUSTRIAL) { // exclude WALLTYPE_FIRE
          int texFragX = int(fragCoord.x) % 80;

          if (wall[VERT_DISTANCE] == 5 && (texFragX == 18 || texFragX == 22)) { // cooling towers
            water[TOTAL] += 0.25;
            // base[TEMPERATURE] += 0.02;
            base.xy *= 0.5;
            base.y += 0.05;
          }

          else if (wall[VERT_DISTANCE] == 6 && texFragX == 29) { // smoke stack
            water[SMOKE] += 0.01;
            base[TEMPERATURE] += 0.02;
            base.xy *= 0.5;
          }
        }
        // nobreak!
      case WALLTYPE_URBAN:
        water[SMOKE] += 0.000002; // Urban produces smog
        // nobreak!
      case WALLTYPE_LAND:
        if (wall[VERT_DISTANCE] <= wallVerticalInfluence) {

          float evaporation = calcEvaporation(realTemp, water[TOTAL], float(wall[VEGETATION]), waterInSurface[SOIL_MOISTURE]) / influenceDevider;

          water[TOTAL] += evaporation;
          base[TEMPERATURE] -= evaporation * evapHeat * 0.5;                                // evaporative cooling (half the real value, to prevent boring non convective conditions)

          if (wall[VEGETATION] < 10 && waterInSurface[SOIL_MOISTURE] < 5.0) {               // Dry desert area
            water[SMOKE] = min(water[SMOKE] + (max(abs(base[VX]) - 0.12, 0.) * 0.15), 2.4); // Dust blowing up with wind
          }
        }
        break;
      case WALLTYPE_WATER:
        if (wall[VERT_DISTANCE] <= wallVerticalInfluence) {
          float LocalWaterTemperature = clamp(sanitizeFloat(texture(baseTex, uvD)[TEMPERATURE], CtoK(20.0)), CtoK(0.0), CtoK(maxWaterTemp)); // water temperature
          base[TEMPERATURE] += (LocalWaterTemperature - realTemp - 1.0) / influenceDevider * waterHeatExchangeRate;        // air heated or cooled by water

          water[TOTAL] += clamp(max((maxWater(LocalWaterTemperature) - water[TOTAL]) * waterEvaporation / influenceDevider, 0.), 0.0, 0.5); // water evaporating
        }
        break;
      }
    }

    if (wall[DISTANCE] == 0) {
      // Cell converted to land wall by dyke / narrow-gap fill: write clean wall sentinels
      base = vec4(0.0, 0.0, 0.0, 1000.0);
      water = vec4(1001.0, realTemp, 25.0, 0.0);
      precipPhase = vec4(0.0);
    } else {
      base.xy = clamp(sanitizeVec2(base.xy, vec2(0.0)), vec2(-MAX_VEL), vec2(MAX_VEL));
      base[PRESSURE] = clamp(sanitizeFloat(base[PRESSURE], 0.0), -MAX_PRESSURE, MAX_PRESSURE);
      float clampedRealT = clamp(potentialToRealT(sanitizeFloat(base[TEMPERATURE], defaultPotT)), MIN_AIR_REAL_T, MAX_AIR_REAL_T);
      base[TEMPERATURE] = realToPotentialT(clampedRealT);
      water[TOTAL] = clamp(sanitizeFloat(water[TOTAL], 0.0), 0.0, MAX_TOTAL_WATER);
      water[CLOUD] = clamp(sanitizeFloat(water[CLOUD], 0.0), 0.0, min(water[TOTAL], MAX_CLOUD_WATER));
      water[PRECIPITATION] = clamp(sanitizeFloat(water[PRECIPITATION], 0.0), 0.0, MAX_PRECIP_FIELD);
      water[SMOKE] = clamp(sanitizeFloat(water[SMOKE], 0.0), 0.0, MAX_SMOKE_VAL);
      precipPhase = clamp(sanitizeVec4(precipPhase, vec4(0.0)), vec4(0.0), vec4(MAX_PRECIP_FIELD));
    }
  } else {                                                                 // this is wall

    wall[VERT_DISTANCE] = clamp(wallX0Yp[VERT_DISTANCE] - 1, -127, 127); // height below ground (safe signed int8 range)

    if (wall[VERT_DISTANCE] < 0) {                                         // below surface
      vec4 waterAbove = sanitizeVec4(texture(waterTex, uvU), water);
      water.gba = waterAbove.gba;                                          // ground temp, soil moisture and snow copied from above
      precipPhase = sanitizeVec4(texture(precipPhaseTex, uvU), vec4(0.0)); // surface glaze/slush/hail/runoff copied for slope rendering
      wall[VEGETATION] = wallX0Yp[VEGETATION];                             // vegetation is copied from above

      if (wallX0Yp[DISTANCE] == 0) {                                       // if above is wall
        if (wallX0Yp[TYPE] != WALLTYPE_WATER) {                            // above is not water
          wall[TYPE] = wallX0Yp[TYPE];                                     // copy walltype from above
        } else if (wall[TYPE] == WALLTYPE_WATER) {                         // this is water
          base[TEMPERATURE] = clamp(sanitizeFloat(texture(baseTex, uvU)[TEMPERATURE], CtoK(20.0)), CtoK(0.0), CtoK(maxWaterTemp)); // copy water temperature from above
        }
      }

    } else if (wall[VERT_DISTANCE] == 0) { // at/in surface layer
      precipPhase = sanitizeVec4(texture(precipPhaseTex, uvC), vec4(0.0));

      vec4 waterX0Yp = sanitizeVec4(texture(waterTex, uvU), vec4(0.0));

      vec4 precipDeposition = clamp(sanitizeVec4(texture(precipDepositionTex, uvC), vec4(0.0)), vec4(0.0), vec4(20.0)); // [RAIN, SNOW, HAIL, FREEZING_RAIN]

      vec4 lightAboveSurface = sanitizeVec4(texture(lightTex, uvU), vec4(0.0)); // sample cell above surface
      lightAboveSurface[SUNLIGHT] = clamp(lightAboveSurface[SUNLIGHT], 0.0, 4000.0);
      lightAboveSurface[NET_HEATING] = clamp(lightAboveSurface[NET_HEATING], -0.08, 0.08);
      lightAboveSurface[IR_DOWN] = clamp(lightAboveSurface[IR_DOWN], 0.0, 2500.0);

      switch (wall[TYPE]) {
      case WALLTYPE_RUNWAY:
        wall[VEGETATION] = 0;
        // nobreak!
      case WALLTYPE_INDUSTRIAL:
        if (wall[TYPE] == WALLTYPE_INDUSTRIAL)
          wall[VEGETATION] = min(wall[VEGETATION], 15); // limit vegetation in industrial areas
        // nobreak!
      case WALLTYPE_URBAN:
        if (wall[TYPE] == WALLTYPE_URBAN)
          wall[VEGETATION] = min(wall[VEGETATION], 75); // limit vegetation in urban areas
        // nobreak!
      case WALLTYPE_FIRE:
        if (wall[TYPE] == WALLTYPE_FIRE) {            // extra check to make sure it's not urban
          float fireIntensity = calcFireIntensity(wall[VEGETATION], water[SOIL_MOISTURE], waterX0Yp[PRECIPITATION]);

          if (fireIntensity < minimalFireIntensity) { // fire goes out
            wall[TYPE] = WALLTYPE_LAND;               // turn off fire
          } else if (int(iterNum) % (int(10. / fireIntensity) + 1) == 0) {
            wall[VEGETATION] -= 1;                    // reduce vegetation
            if (wall[VEGETATION] < 10)
              wall[TYPE] = WALLTYPE_LAND;             // turn off fire
          }
        }
        // nobreak!
      case WALLTYPE_LAND: {
        vec4 baseAboveSurface = sanitizeVec4(texture(baseTex, uvU), vec4(0.0, 0.0, 0.0, defaultPotT));
        vec4 waterAboveSurface = sanitizeVec4(texture(waterTex, uvU), vec4(0.0));
        float realTempAboveSurface = clamp(potentialToRealT(baseAboveSurface[TEMPERATURE], uvU.y), MIN_AIR_REAL_T, MAX_AIR_REAL_T);

        // 1. Dynamic Ground Temperature (distinct from overlying air temperature, with thermal inertia)
        if (water[GROUND_TEMP] < 150.0 || water[GROUND_TEMP] > 400.0) {
          // Initialize cleanly on first frame or when loading legacy saves (which may store 0 or 1000 sentinel)
          water[GROUND_TEMP] = (water[SNOW] > 0.5) ? min(realTempAboveSurface, CtoK(-0.4)) : realTempAboveSurface;
        }

        float albedoSurf = ALBEDO_DRYSOIL;
        if (wall[TYPE] == WALLTYPE_LAND || wall[TYPE] == WALLTYPE_FIRE) {
          float albSoil = map_rangeC(water[SOIL_MOISTURE], 0.0, 20.0, ALBEDO_DRYSOIL, ALBEDO_WETSOIL);
          albSoil = map_rangeC(water[SNOW], 0.0, fullWhiteSnowHeight, albSoil, ALBEDO_SNOW);
          float albVeg = map_rangeC(water[SNOW], 0.0, fullWhiteSnowHeight, ALBEDO_FOREST, ALBEDO_SNOW_FOREST);
          albedoSurf = map_rangeC(float(wall[VEGETATION]), 0.0, 127.0, albSoil, albVeg);
        } else if (wall[TYPE] == WALLTYPE_URBAN) {
          albedoSurf = mix(ALBEDO_URBAN, ALBEDO_SNOW * 0.85, clamp(water[SNOW] / fullWhiteSnowHeight, 0.0, 1.0));
        } else if (wall[TYPE] == WALLTYPE_INDUSTRIAL) {
          albedoSurf = mix(ALBEDO_INDUSTRIAL, ALBEDO_SNOW * 0.85, clamp(water[SNOW] / fullWhiteSnowHeight, 0.0, 1.0));
        } else if (wall[TYPE] == WALLTYPE_RUNWAY) {
          albedoSurf = mix(ALBEDO_RUNWAY, ALBEDO_SNOW * 0.80, clamp(water[SNOW] / fullWhiteSnowHeight, 0.0, 1.0));
        }

        float sunPowerLand = max(lightAboveSurface[SUNLIGHT] * cos(sunAngle), 0.0) * (1.0 - albedoSurf);
        float irNetLand = lightAboveSurface[IR_DOWN] - IR_emitted(water[GROUND_TEMP]);
        float snowInsulation = 1.0 / (1.0 + water[SNOW] * 0.22);
        // Elevation-aware deep soil baseline: mountains stay naturally colder than warm lowlands
        float deepSoilBase = potentialToRealT(getInitialT(rowIdx), uvC.y);
        float urbanWarmBias = (wall[TYPE] == WALLTYPE_URBAN || wall[TYPE] == WALLTYPE_INDUSTRIAL || wall[TYPE] == WALLTYPE_RUNWAY) ? 0.6 : 0.0;
        float groundHeatDelta = ((sunPowerLand * 0.65 + irNetLand * 0.35) * lightHeatingConst
                              + (realTempAboveSurface - water[GROUND_TEMP]) * 0.0045 * snowInsulation) / 10.0
                              + (deepSoilBase + urbanWarmBias - water[GROUND_TEMP]) * 0.000012;
        if (wall[TYPE] == WALLTYPE_FIRE) {
          groundHeatDelta += 0.025;
        }
        water[GROUND_TEMP] = clamp(water[GROUND_TEMP] + groundHeatDelta, CtoK(-60.0), CtoK(65.0));

        // 2. Effective Surface Skin Temperature (distinct from both air temp and deeper ground temp)
        float sunSkinDelta = sunPowerLand * 0.0028;
        float irSkinDelta = clamp(irNetLand * 0.0035, -2.2, 1.4);
        float bareSkinK = mix(water[GROUND_TEMP], realTempAboveSurface, 0.38) + sunSkinDelta + irSkinDelta;
        float snowIceCover = clamp(water[SNOW] * 0.25 + precipPhase[SURF_GLAZE] * 0.65, 0.0, 1.0);
        float surfTempK = mix(bareSkinK, min(bareSkinK, CtoK(0.25)), snowIceCover);

        float groundC = KtoC(water[GROUND_TEMP]);
        float surfC = KtoC(surfTempK);

        // 3. Precipitation Deposition: Rain, Dry/Wet Snow, Freezing Rain Glaze, and Hail
        float rainDep = max(precipDeposition[RAIN_DEPOSITION], 0.0);
        float snowDep = max(precipDeposition[SNOW_DEPOSITION], 0.0);
        float hailDep = max(precipDeposition[HAIL_DEPOSITION], 0.0);
        float frzRainDep = max(precipDeposition[FREEZING_RAIN_DEPOSITION], 0.0);

        float totalLiquidAdd = rainDep * 0.35;
        float runoffPulse = rainDep * 0.55;

        // Temperature- and ground-aware snow sticking (tapers cleanly off above ~1.5 C surface temp)
        if (snowDep > 0.0) {
          float wetMixRatio = rainDep / max(rainDep + snowDep, 1e-4);
          float tempStick = smoothstep(1.5, -0.5, max(surfC, groundC * 0.88));
          float existingSnowBonus = smoothstep(0.5, 3.0, water[SNOW]) * smoothstep(1.3, -0.2, surfC) * 0.18;
          float stickEff = clamp(tempStick * (1.0 - 0.45 * wetMixRatio) + existingSnowBonus, 0.0, 1.0);
          if (wall[TYPE] == WALLTYPE_FIRE)
            stickEff = 0.0;

          float snowStick = snowDep * stickEff;
          float snowMeltedOnContact = snowDep - snowStick;

          water[SNOW] = clamp(water[SNOW] + snowStick * snowMassToHeight * 0.65, 0.0, 4000.0);
          totalLiquidAdd += snowMeltedOnContact * 0.25;
          runoffPulse += snowMeltedOnContact * 0.35;
          // Gentle contact cooling from falling/melting snow (avoids flash-freezing warm summer terrain)
          water[GROUND_TEMP] = max(water[GROUND_TEMP] - snowMeltedOnContact * 0.010 - snowStick * 0.003, CtoK(-60.0));

          // Wet snow or partial contact melt increases surface slush wetness
          float incomingWet = clamp(wetMixRatio * 0.85 + (1.0 - stickEff) * 0.65, 0.0, 1.0);
          if (water[SNOW] > 0.02) {
            precipPhase[SURF_SLUSH] = clamp(mix(precipPhase[SURF_SLUSH], incomingWet, clamp(snowDep * 0.35, 0.0, 0.30)), 0.0, 1.0);
          }
        }

        // Freezing rain glaze ice accumulation & gradual thaw
        if (frzRainDep > 0.0) {
          if (surfC <= 0.35 && wall[TYPE] != WALLTYPE_FIRE) {
            precipPhase[SURF_GLAZE] = clamp(precipPhase[SURF_GLAZE] + frzRainDep * 0.35, 0.0, 10.0);
            // Latent heat of freezing slightly warms the glaze substrate toward 0 C
            water[GROUND_TEMP] = min(water[GROUND_TEMP] + frzRainDep * 0.006, CtoK(0.0));
          } else {
            totalLiquidAdd += frzRainDep * 0.35;
            runoffPulse += frzRainDep * 0.55;
          }
        }
        if (precipPhase[SURF_GLAZE] > 0.0 && (surfC > 0.30 || groundC > 0.60)) {
          float glazeMelt = min(max(surfC, groundC) * 0.00035, precipPhase[SURF_GLAZE]);
          precipPhase[SURF_GLAZE] -= glazeMelt;
          totalLiquidAdd += glazeMelt * 0.25;
          runoffPulse += glazeMelt * 0.40;
        }

        // Hail / sleet ground accumulation & gradual melting
        if (hailDep > 0.0) {
          precipPhase[SURF_HAIL] = clamp(precipPhase[SURF_HAIL] + hailDep * 0.16, 0.0, 10.0);
          water[GROUND_TEMP] = max(water[GROUND_TEMP] - hailDep * 0.006, CtoK(-60.0));
        }
        if (precipPhase[SURF_HAIL] > 0.0 && (surfC > 0.15 || groundC > 0.15)) {
          float hailMelt = min(max(surfC, groundC) * 0.00045, precipPhase[SURF_HAIL]);
          precipPhase[SURF_HAIL] -= hailMelt;
          totalLiquidAdd += hailMelt * 0.30;
          runoffPulse += hailMelt * 0.50;
        }

        // Slush refreezing when cold, or draining when snow disappears
        if (water[SNOW] < 0.04) {
          precipPhase[SURF_SLUSH] *= 0.96;
        } else if (surfC < -0.5) {
          precipPhase[SURF_SLUSH] = max(precipPhase[SURF_SLUSH] - (-surfC) * 0.00025, 0.0);
        } else if (rainDep > 0.0) {
          precipPhase[SURF_SLUSH] = clamp(precipPhase[SURF_SLUSH] + rainDep * 0.20, 0.0, 1.0);
        }

        // Active rainwater / puddle / meltwater runoff film on terrain surface (persists naturally after rain, drains gradually)
        precipPhase[SURF_RUNOFF] = clamp(precipPhase[SURF_RUNOFF] * 0.9985 + runoffPulse, 0.0, 1.0);

        water[SOIL_MOISTURE] = clamp(water[SOIL_MOISTURE] + totalLiquidAdd, 0.0, 1000.0);

        float evaporation = calcEvaporation(realTempAboveSurface, waterAboveSurface[TOTAL], float(wall[VEGETATION]), water[SOIL_MOISTURE]) * 0.10;
        water[SOIL_MOISTURE] = max(water[SOIL_MOISTURE] - evaporation, 0.0);

        // Smooth lateral terrain coupling every 4 iterations:
        //  - Eliminates stepped column-to-column snow/hail spikes
        //  - Flows SURF_RUNOFF downhill into flat basins & depressions (real puddle formation!)
        //  - Slightly sloughs loose dry snow off steep slopes onto flatter ledges below
        if (int(iterNum) % 4 == 0) {
          const float snowSmoothingRate = 0.085;
          const float moistureSmoothingRate = 0.032;
          const float phaseSmoothingRate = 0.055;

          float numNeighbors = 0.0;
          float totalNeighborSnow = 0.0;
          float totalNeighborSoilMoisture = 0.0;
          float totalNeighborGroundT = 0.0;
          vec4 totalNeighborPhase = vec4(0.0);
          float myY = fragCoord.y;
          float runoffDelta = 0.0;
          float snowSloughDelta = 0.0;
          float drySnowFactor = 1.0 - clamp(precipPhase[SURF_SLUSH], 0.0, 1.0) * 0.65;

          for (int side = 0; side < 2; side++) {
            float nx = (side == 0) ? uvL.x : uvR.x;
            for (int dy = -1; dy <= 1; dy++) {
              vec2 nUv = vec2(fract(nx), clamp(uvC.y + float(dy) * texelSize.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
              ivec4 nWall = texture(wallTex, nUv);
              if (nWall[VERT_DISTANCE] == 0 && nWall[TYPE] != WALLTYPE_WATER) {
                vec4 nWater = sanitizeVec4(texture(waterTex, nUv), water);
                vec4 nPhase = sanitizeVec4(texture(precipPhaseTex, nUv), precipPhase);
                totalNeighborSnow += clamp(nWater[SNOW], 0.0, 4000.0);
                totalNeighborSoilMoisture += clamp(nWater[SOIL_MOISTURE], 0.0, 1000.0);
                totalNeighborGroundT += ((nWater[GROUND_TEMP] > 150.0 && nWater[GROUND_TEMP] < 400.0) ? nWater[GROUND_TEMP] : water[GROUND_TEMP]);
                totalNeighborPhase += nPhase;
                numNeighbors += 1.0;

                // True elevation-driven downhill runoff transfer (higher neighbor -> lower basin!)
                float nY = myY + float(dy);
                float headDiff = (nY + nPhase[SURF_RUNOFF] * 0.35) - (myY + precipPhase[SURF_RUNOFF] * 0.35);
                if (headDiff > 0.04) {
                  runoffDelta += min(nPhase[SURF_RUNOFF], headDiff * 0.045);
                } else if (headDiff < -0.04) {
                  runoffDelta -= min(precipPhase[SURF_RUNOFF], (-headDiff) * 0.045);
                }

                // Real gravity-driven angle-of-repose sloughing: loose snow slides off steep slopes into valleys & levels sharp drifts
                if (dy > 0 && nWater[SNOW] > 0.18) {
                  float excess = nWater[SNOW] - water[SNOW] * 0.45;
                  snowSloughDelta += max(excess, 0.0) * 0.022 * drySnowFactor;
                } else if (dy < 0 && water[SNOW] > 0.18) {
                  float excess = water[SNOW] - nWater[SNOW] * 0.45;
                  snowSloughDelta -= max(excess, 0.0) * 0.022 * drySnowFactor;
                } else if (dy == 0) {
                  snowSloughDelta += (nWater[SNOW] - water[SNOW]) * 0.012 * drySnowFactor;
                }
                break; // at most one surface cell per adjacent column
              }
            }
          }
          if (numNeighbors > 0.0) { // prevent divide by 0
            snowSloughDelta = clamp(snowSloughDelta, -water[SNOW] * 0.12, 0.65);
            water[SNOW] = clamp(max(water[SNOW] + (totalNeighborSnow / numNeighbors - water[SNOW]) * snowSmoothingRate + snowSloughDelta, 0.0), 0.0, 4000.0);
            water[SOIL_MOISTURE] = clamp(water[SOIL_MOISTURE] + (totalNeighborSoilMoisture / numNeighbors - water[SOIL_MOISTURE]) * moistureSmoothingRate, 0.0, 1000.0);
            water[GROUND_TEMP] = clamp(water[GROUND_TEMP] + (totalNeighborGroundT / numNeighbors - water[GROUND_TEMP]) * 0.025, CtoK(-60.0), CtoK(65.0));
            vec4 smoothedPhase = mix(precipPhase, totalNeighborPhase / numNeighbors, phaseSmoothingRate);
            // Preserve downhill runoff accumulation bias on top of gentle diffusion
            smoothedPhase[SURF_RUNOFF] = clamp(precipPhase[SURF_RUNOFF] * 0.96 + (totalNeighborPhase[SURF_RUNOFF] / numNeighbors) * 0.04 + runoffDelta * 0.45, 0.0, 1.0);
            precipPhase = smoothedPhase;
          }
        }

        if (int(iterNum) % 100 == 0) { // dynamic vegetation and fire spread

          // dynamic vegetation
          if (wall[TYPE] != WALLTYPE_RUNWAY) {
            int vegetationGrowthRate = int(water[SOIL_MOISTURE] * sqrt(max(lightAboveSurface[SUNLIGHT], 0.0)) * 0.01);

            if (vegetationGrowthRate > 0 && int(iterNum) % ((100 / vegetationGrowthRate) * 100) == 0) {      // growth interval
              if (int(map_rangeC(realTempAboveSurface, CtoK(0.0), CtoK(25.0), 0., 127.)) > wall[VEGETATION]) // limit vegetation growth at lower temperatures
                wall[VEGETATION] = min(wall[VEGETATION] + 1, 127);
            }
          }

          int subInterval = int(iterNum) / 100;

          if (subInterval % (int(water[SOIL_MOISTURE] * 0.1 + water[SNOW] * 0.5) + 10) == 0 && wall[VEGETATION] >= minimalFireVegetation &&
              (wallXmY0[TYPE] == WALLTYPE_FIRE || wallXpY0[TYPE] == WALLTYPE_FIRE || sanitizeFloat(texture(waterTex, uvU)[SMOKE], 0.0) > 4.5)) { // if left or right is on fire or fire is blowing over
            wall[TYPE] = WALLTYPE_FIRE;                                                                                               // spread fire
          }
        }
        precipPhase = clamp(sanitizeVec4(precipPhase, vec4(0.0)), vec4(0.0), vec4(10.0, 1.0, 10.0, 1.0));
        break;
      }
      case WALLTYPE_WATER:

        const float waterTempUpdateInterval = 20.0; // Update less often but with bigger value to reduce rounding error

        if (dynamicWaterTemperature >= 1.0 && mod(iterNum, waterTempUpdateInterval) < 0.5) {

          // average out temperature
          float numNeighbors = 0.;
          float totalNeighborTemp = 0.0;

          if (wallXmY0[TYPE] == WALLTYPE_WATER) { // left is water
            totalNeighborTemp += clamp(sanitizeFloat(texture(baseTex, uvL)[TEMPERATURE], CtoK(20.0)), CtoK(0.0), CtoK(maxWaterTemp));
            numNeighbors += 1.;
          }
          if (wallXpY0[TYPE] == WALLTYPE_WATER) { // right is water
            totalNeighborTemp += clamp(sanitizeFloat(texture(baseTex, uvR)[TEMPERATURE], CtoK(20.0)), CtoK(0.0), CtoK(maxWaterTemp));
            numNeighbors += 1.;
          }
          if (numNeighbors > 0.) { // prevent devide by 0
            float avgNeighborTemp = totalNeighborTemp / numNeighbors;
            base[TEMPERATURE] += (avgNeighborTemp - base[TEMPERATURE]) * 0.10;
          }
          if (base[TEMPERATURE] > 500.0) { // set water temperature for older savefiles
            base[TEMPERATURE] = CtoK(25.0);
          }

          float airTemperature = clamp(potentialToRealT(sanitizeFloat(texture(baseTex, uvU)[TEMPERATURE], defaultPotT), uvU.y), MIN_AIR_REAL_T, MAX_AIR_REAL_T);

          float netWaterHeating = 0.0;
          netWaterHeating += (airTemperature - base[TEMPERATURE]) * waterHeatExchangeRate; // water heated or cooled by the air above

          netWaterHeating -=
            max((maxWater(base[TEMPERATURE]) - waterX0Yp[TOTAL]) * waterEvaporation, 0.) * evapHeat * 0.5; // evaporative cooling (half the real value, to prevent boring non convective conditions)

          float lightPower = max(lightAboveSurface[SUNLIGHT] * cos(sunAngle), 0.0);                        // Light power per horizontal surface area;

          lightPower *= (1. - ALBEDO_WATER);
          lightPower *= lightHeatingConst;
          netWaterHeating += lightPower; // sun heating water


          netWaterHeating += lightAboveSurface[NET_HEATING]; // IR heating/cooling effect

          base[TEMPERATURE] += netWaterHeating / waterHeatCapacity * waterTempUpdateInterval;
        }

        base[TEMPERATURE] = clamp(sanitizeFloat(base[TEMPERATURE], CtoK(20.0)), CtoK(0.0), CtoK(maxWaterTemp)); // limit water temperature range

        wall[VEGETATION] = 20;
        water[SOIL_MOISTURE] = 100.0;
        water[SNOW] = 0.0;
        precipPhase = vec4(0.0);
        break;
      }
    }
  }
} // main