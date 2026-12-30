#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

uniform vec2 resolution;
uniform vec2 texelSize;

uniform float dryLapse;

uniform float simHeight;

uniform float seed;
uniform float heightMult;

uniform vec4 initial_Tv[126];

float getInitialT(int y) { return initial_Tv[y / 4][y % 4]; }

in vec2 texCoord;
in vec2 fragCoord;

#include "common.glsl"

layout(location = 0) out vec4 base;
layout(location = 1) out vec4 water;
layout(location = 2) out ivec4 wall;
layout(location = 3) out vec4 precipPhase;

float rand(float n) { return fract(sin(n) * 43758.5453123); }

float noisePeriodic(float u, float period, float phaseOffset)
{
  float p = fract(u) * period;
  float fl0 = floor(p);
  float fl1 = mod(fl0 + 1.0, period);
  float fc = fract(p);
  return mix(rand(fl0 + phaseOffset), rand(fl1 + phaseOffset), fc) - 0.5;
}

void main()
{
  base = vec4(0.0);
  water = vec4(0.0);
  precipPhase = vec4(0.0);

  // WALL SETUP (strictly periodic across u = 0 / 1 for seamless horizontal world wrapping)

  float height = 0.0;
  float height_m = 0.0;

  if (heightMult < 0.05) { // all sea

    height = 0.0;

  } else if (heightMult < 0.10) { // all land

    height = 0.005;

  } else { // generate periodic hills / mountains with zero cliff seam at u = 0 / 1
    for (float i = 2.0; i < 1000.0; i *= 1.5) { // add multiple frequencies of periodic noise together
      float freq = max(1.0, floor(resolution.x * 0.001 * i + 0.5));
      height += noisePeriodic(texCoord.x, freq, rand(seed + i) * 100.0) * 0.5 / i;
    }

    height *= heightMult;
    height_m = height * simHeight; // sim height
  }

  if (texCoord.y < texelSize.y || texCoord.y < height) {                                                      // set to wall
    wall[DISTANCE] = 0;                                                                                       // set to wall
    if (height < texelSize.y) {
      wall[TYPE] = WALLTYPE_WATER;                                                                            // set walltype to water
      base[TEMPERATURE] = CtoK(25.0);                                                                         // set water temperature to 25 C
      water[TOTAL] = 1002.0;                                                                                  // water wall sentinel
    } else {
      wall[TYPE] = WALLTYPE_LAND;                                                                             // set walltype to land
      base[TEMPERATURE] = 1000.0;                                                                             // neutral snow-melt sentinel (prevents +1000K spike in pressureShader)
      water[TOTAL] = 1001.0;                                                                                  // land wall sentinel (fixes uninitialized terrain stripes in SETUP_MODE)
      water[SOIL_MOISTURE] = 25.0;                                                                            // soil moisture in mm

      float vegFreq = max(1.0, floor(resolution.x * 0.01 + 0.5));
      wall[VEGETATION] = int(clamp(110.0 - fragCoord.y * 2. + noisePeriodic(texCoord.x, vegFreq, rand(seed) * 100.0) * 150., 0.0, 127.0)); // clamped periodic vegetation

      water[SNOW] = max(map_rangeC(height_m, 2000.0, 5000.0, 0.0, 100.0), 0.);                                // set snow
      float initAirT = potentialToRealT(getInitialT(int(texCoord.y * (1.0 / texelSize.y))));
      water[GROUND_TEMP] = (water[SNOW] > 0.5) ? min(initAirT, CtoK(-0.5)) : initAirT;                        // initial land ground temp (K)
    }
  } else {                                                                                                    // air, not wall
    wall[DISTANCE] = 127;                                                                                     // max valid signed int8 distance (255 wraps to -1 in RGBA8I)
    base[TEMPERATURE] = getInitialT(int(texCoord.y * (1.0 / texelSize.y)));                                   // set temperature

    float realTemp = potentialToRealT(base[TEMPERATURE]);

    // Restore original boundary-layer moisture (Td = T - 2 C below y=0.20, T - 20 C above) with subtle smooth edge
    float dryBlend = smoothstep(0.18, 0.22, texCoord.y);
    float dpDepression = mix(2.0, 20.0, dryBlend);
    water[TOTAL] = maxWater(max(realTemp - dpDepression, CtoK(-80.0)));

    water[CLOUD] = max(water[TOTAL] - maxWater(realTemp), 0.0); // calculate cloud water
  }
  wall[VERT_DISTANCE] = 100;                                    // preset height above ground to prevent water being deleted in boundaryshader
}