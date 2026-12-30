#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 fragCoord;
in vec2 texCoord;     // this
in vec2 texCoordXpY0; // right
in vec2 texCoordX0Yp; // up

uniform sampler2D baseTex;
uniform isampler2D wallTex;

uniform float dragMultiplier;

uniform float wind;

uniform vec2 texelSize;
// uniform vec2 resolution;

uniform vec4 initial_Tv[126];

float getInitialT(int y) { return initial_Tv[y / 4][y % 4]; }

layout(location = 0) out vec4 base;
layout(location = 2) out ivec4 wall;

float dryLapse; // NOT USED needs to be declared for common.glsl
vec2 resolution;
#include "common.glsl"

void main()
{
  vec2 uvC = wrapSimUv(texCoord);
  vec2 uvR = wrapSimUv(texCoordXpY0);
  vec2 uvU = wrapSimUv(texCoordX0Yp);

  base = sanitizeVec4(texture(baseTex, uvC), vec4(0.0, 0.0, 0.0, 288.0));
  vec4 baseXpY0 = sanitizeVec4(texture(baseTex, uvR), base);
  vec4 baseX0Yp = sanitizeVec4(texture(baseTex, uvU), base);

  wall = texture(wallTex, uvC);
  ivec4 wallX0Yp = texture(wallTex, uvU);
  ivec4 wallXpY0 = texture(wallTex, uvR);


  // set boundaries: no flow in or out of terrain wall cells (horizontal domain edges wrap seamlessly)
  if (wall[DISTANCE] == 0) // is wall
  {
    base[VX] = 0.0;        // velocities in wall are 0
    base[VY] = 0.0;        // this will make a wall not let any pressure trough and
                           // thereby reflect any pressure waves back
  } else {

    if (wallXpY0[DISTANCE] == 0) {
      base[VX] = 0.0;                                  // Since X velocity is defined at the right of the cell, it has to be done in the cell to the left of the wall
    } else {
      base[VX] += base[PRESSURE] - baseXpY0[PRESSURE]; // The velocity through the cell changes proportionally to the pressure gradient across the cell. It's basically just newtons 2nd law.
      base[VX] *= 1. - dragMultiplier * 0.0002;        // linear drag
    }

    if (wallX0Yp[DISTANCE] == 0) {
      base[VY] = 0.0;
    } else {
      base[VY] += base[PRESSURE] - baseX0Yp[PRESSURE];
      base[VY] *= 1. - dragMultiplier * 0.0002;
    }

    base[VX] += wind * 0.000001;
    base.xy = clamp(sanitizeVec2(base.xy, vec2(0.0)), vec2(-MAX_VEL), vec2(MAX_VEL));
    base[PRESSURE] = clamp(sanitizeFloat(base[PRESSURE], 0.0), -MAX_PRESSURE, MAX_PRESSURE);
  }
}