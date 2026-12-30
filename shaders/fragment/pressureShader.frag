#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 texCoord;     // this
in vec2 texCoordXmY0; // left
in vec2 texCoordX0Ym; // down

uniform sampler2D baseTex;
uniform isampler2D wallTex;
uniform vec2 texelSize;

layout(location = 0) out vec4 base;
layout(location = 2) out ivec4 wall;

float safeF(float v, float fb) { return (isnan(v) || isinf(v)) ? fb : v; }

void main()
{
  vec2 uvC = vec2(fract(texCoord.x), clamp(texCoord.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  vec2 uvL = vec2(fract(texCoordXmY0.x), uvC.y);
  vec2 uvD = vec2(uvC.x, clamp(texCoordX0Ym.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));

  base = texture(baseTex, uvC);
  vec4 baseXmY0 = texture(baseTex, uvL);
  vec4 baseX0Ym = texture(baseTex, uvD);

  wall = texture(wallTex, uvC); // pass trough

  ivec2 wallX0Ym = texture(wallTex, uvD).xy;
  if (wall[1] != 0 && wallX0Ym[1] == 0 && wallX0Ym[0] == 1) { // air above land wall
    float meltSig = safeF(baseX0Ym[3], 1000.0);
    if (meltSig > 500.0) {
      base[3] -= clamp(meltSig - 1000.0, -25.0, 25.0); // Snow melting cools air (guards legacy 0.0 wall sentinels)
    }
  }

  float vxL = clamp(safeF(baseXmY0[0], 0.0), -0.45, 0.45);
  float vxC = clamp(safeF(base[0], 0.0), -0.45, 0.45);
  float vyD = clamp(safeF(baseX0Ym[1], 0.0), -0.45, 0.45);
  float vyC = clamp(safeF(base[1], 0.0), -0.45, 0.45);

  base[0] = vxC;
  base[1] = vyC;
  // pressure changes proportional to the net in or outflow, to or from the cell.
  base[2] = clamp(safeF(base[2], 0.0) + (vxL - vxC + vyD - vyC) * 0.45, -1.5, 1.5);
  if (isnan(base[3]) || isinf(base[3])) {
    base[3] = (wall[1] == 0) ? 1000.0 : 288.0;
  }
}
