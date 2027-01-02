#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 fragCoord;
in vec2 texCoord;

in vec2 texCoordX0Yp; // up
in vec2 texCoordX0Ym; // down
in vec2 texCoordXmY0; // left
in vec2 texCoordXpY0; // right

uniform sampler2D baseTex;
uniform sampler2D waterTex;
uniform isampler2D wallTex;
uniform sampler2D lightTex;

uniform vec2 resolution;
uniform vec2 texelSize;

uniform float sunAngle;

uniform float sunIntensity;

uniform float IR_rate;

uniform float greenhouseGases;
uniform float waterGreenHouseEffect;

layout(location = 0) out vec4 light;
layout(location = 1) out vec4 reflectedLight;

uniform float dryLapse;

#include "common.glsl"

void main()
{
  light = vec4(0.0);
  reflectedLight = vec4(0.0);

  vec2 uvC = wrapSimUv(texCoord);
  vec2 uvU = wrapSimUv(texCoordX0Yp);
  vec2 uvD = wrapSimUv(texCoordX0Ym);

  if (fragCoord.y >= resolution.y - 1.)
    light = vec4(clamp(sanitizeFloat(sunIntensity, 0.0), 0.0, 4000.0), 0, 0, 0); // at top: full sun, no IR
  else {

    float cellHeightCompensation = 300. / resolution.y; // 300 cells = 1.0     100 cells = 3.0

    // sunlight calculation (wrapped seamlessly across horizontal boundary u = 0 / 1)

    vec2 sunRay = vec2(sin(sunAngle) * texelSize.x, cos(sunAngle) * texelSize.y);
    float sunlight = clamp(sanitizeFloat(texture(lightTex, wrapSimUv(uvC + sunRay))[SUNLIGHT], 0.0), 0.0, 4000.0);
    // float sunlight = bilerp(lightTex, fragCoord + vec2(sin(sunAngle) ,

    float rawPotT = sanitizeFloat(texture(baseTex, uvC)[TEMPERATURE], 288.0);
    float realTemp = clamp(potentialToRealT(rawPotT), MIN_AIR_REAL_T, MAX_AIR_REAL_T);
    vec4 water = sanitizeVec4(texture(waterTex, uvC), vec4(0.0));
    ivec4 wall = texture(wallTex, uvC);

    float scatering = clamp(map_range(abs(sunAngle), 75. * deg2rad, 90. * deg2rad, 0., 1.), 0., 1.); // how red the sunlight is
    vec3 sunlightColor = sunColor(scatering);

    if (wall[DISTANCE] != 0) {                                                                          // is not wall
      float cloudW = clamp(water[CLOUD], 0.0, MAX_CLOUD_WATER);
      float precipW = clamp(water[PRECIPITATION], 0.0, MAX_PRECIP_FIELD);
      float totalW = clamp(water[TOTAL], 0.0, MAX_TOTAL_WATER);
      float smokeW = clamp(water[SMOKE], 0.0, MAX_SMOKE_VAL);

      reflectedLight.rgb += sunlightColor * sunlight * (1. - uvC.y) * 2.0 / standardSunBrightness; // scatering in air

      float net_heating = 0.0;

      if (fragCoord.y < resolution.y - 2.) {                                                                                   // prevent shadow bug above simulation area
        float reflection = min(pow(max(cloudW * 0.0010 + precipW * 0.00020, 1e-6), 0.5) * cellHeightCompensation, 1.); // original cloud + precip optical reflection physics
        reflection += 0.0002;                                                                                                  // clear air scattering
        float absorbtion = min(smokeW * 0.020 * cellHeightCompensation, 1.);                                                   // 0.025 dust/smoke

        float lightReflected = sunlight * reflection;
        float lightAbsorbed = sunlight * absorbtion;

        sunlight = max(0., sunlight - lightReflected - lightAbsorbed);


        // vec3 finalLight = sunColor(scatering)

        reflectedLight.rgb = sunlightColor * lightReflected / standardSunBrightness; // sunlight reflected by clouds and precipitation


        net_heating += lightAbsorbed * lightHeatingConst; // dust/smoke being heated
      }

      // longwave / IR calculation
      float IR_down = clamp(sanitizeFloat(texture(lightTex, uvU)[IR_DOWN], 0.0), 0.0, 2500.0);
      float IR_up = 0.0;

      if (wall[VERT_DISTANCE] == 1) { // 1 above surface

        switch (wall[TYPE]) {
        case WALLTYPE_RUNWAY:
        case WALLTYPE_URBAN:
        case WALLTYPE_INDUSTRIAL:
          if (abs(sunAngle) > 85. * deg2rad)
            reflectedLight.rgb += vec3(1.00, 0.97, 0.57) * 0.03; // Urban area emits light
                                                                 // NOBREAK
        case WALLTYPE_LAND:
          IR_up = IR_emitted(realTemp);                          // Ir emmited upwards from surface. emissivity of surface = 1.0 for simplicity
          net_heating += (IR_down - IR_up) * lightHeatingConst;
          break;
        case WALLTYPE_WATER:
          float waterTemperature = clamp(sanitizeFloat(texture(baseTex, uvD)[TEMPERATURE], CtoK(20.0)), CtoK(0.0), CtoK(maxWaterTemp)); // sample water temperature below
          IR_up = IR_emitted(waterTemperature);                                 // emissivity = 1.0
          net_heating += (IR_down - IR_up) * lightHeatingConst;
          break;
        case WALLTYPE_FIRE:
          IR_up = IR_emitted(realTemp + 100.); // fire emits heat
          net_heating = 0.0;
          break;
        default:
          IR_up = IR_emitted(realTemp);
          break;
        }
      } else { // in air

        IR_up = clamp(sanitizeFloat(texture(lightTex, uvD)[IR_UP], 0.0), 0.0, 2500.0);

        if (texture(wallTex, uvU)[DISTANCE] == 0) // wall above
        {
          IR_down = IR_emitted(realTemp);                  // Ir emmited downwars from surface above
          net_heating += (IR_up - IR_down) * lightHeatingConst;
        } else {

          float emissivity = 0.0;                             // how opage it is too ir, the rest is let trough, no
                                                              // reflection
          emissivity = greenhouseGases;                       // greenhouse gasses
          emissivity += totalW * waterGreenHouseEffect;       // water vapor
          emissivity += cloudW * 5.0;                         // cloud water blocks all IR
                                                              // emissivity += water[SMOKE] * 0.0001;                // 0.0001 smoke Should be prettymuch transparent to IR

          emissivity *= cellHeightCompensation;               // compensate for the height of the cell

          emissivity = clamp(emissivity, 0.0, 1.0);           // limit to 1.0

          float absorbedDown = IR_down * emissivity;
          float absorbedUp = IR_up * emissivity;
          float emitted = IR_emitted(realTemp) * emissivity; // this amount is emitted both up and down

          net_heating += (absorbedDown + absorbedUp - emitted * 2.0) * lightHeatingConst;

          IR_down -= absorbedDown;
          IR_down += emitted;

          IR_up -= absorbedUp;
          IR_up += emitted;
        }
      }

      if (smokeW > 4.0) {
        float smokeOpacity = clamp(1. - (1. / (smokeW + 1.)), 0.0, 1.0);
        float fireIntensity = clamp((smokeOpacity - 0.8) * 25., 0.0, 1.0);
        vec3 fireCol = hsv2rgb(vec3(fireIntensity * 0.008, 0.98, 5.0)) * 1.0; // 1.0, 0.7, 0.0
        vec3 FinalFireCol = mix(vec3(0), fireCol, fireIntensity);

        reflectedLight.rgb += FinalFireCol * 0.1;
      }

      net_heating = clamp(sanitizeFloat(net_heating * IR_rate, 0.0), -0.08, 0.08);
      IR_down = clamp(sanitizeFloat(IR_down, 0.0), 0.0, 2500.0);
      IR_up = clamp(sanitizeFloat(IR_up, 0.0), 0.0, 2500.0);
      sunlight = clamp(sanitizeFloat(sunlight, 0.0), 0.0, 4000.0);

      light = vec4(sunlight, net_heating, IR_down, IR_up);
      // light = vec4(1, 0, 0, 0);
    } else {                                    // is wall
      if (wall[TYPE] == WALLTYPE_WATER)         // crystal-clear seawater
        light = vec4(sunlight * 0.94, 0, 0, 0); // gentle clear-water attenuation lets sunlight reach deep into the sea
      else {                                    // land

        const vec3 groundCol = vec3(0.60, 0.5, 0.4);

        vec3 lightReflected = vec3(sunlight) * groundCol;
        vec3 lightAbsorbed = vec3(sunlight) - lightReflected;

        light = vec4(0.0, 0, 0, 0); // all light absorbed by ground
        reflectedLight.rgb += lightReflected / standardSunBrightness;
      }
    }
  }
  if (any(isnan(reflectedLight.rgb)) || any(isinf(reflectedLight.rgb))) {
    reflectedLight.rgb = vec3(0.0);
  }
  reflectedLight.rgb = clamp(reflectedLight.rgb, vec3(0.0), vec3(2.0));
  reflectedLight.a = 1.0;
}