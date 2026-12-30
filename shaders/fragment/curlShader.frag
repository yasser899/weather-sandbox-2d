#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 texCoord; // this
in vec2 texCoordXpY0; // right
in vec2 texCoordX0Yp; // up

uniform sampler2D baseTex;
uniform vec2 texelSize;
out float curl;

void main()
{
  vec2 uvC = vec2(fract(texCoord.x), clamp(texCoord.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  vec2 uvR = vec2(fract(texCoordXpY0.x), uvC.y);
  vec2 uvU = vec2(uvC.x, clamp(texCoordX0Yp.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));

  vec4 cell = texture(baseTex, uvC);
  vec4 cellXpY0 = texture(baseTex, uvR);
  vec4 cellX0Yp = texture(baseTex, uvU);

  float c = cellX0Yp[0] - cell[0] - cellXpY0[1] + cell[1];
  curl = (isnan(c) || isinf(c)) ? 0.0 : clamp(c, -2.0, 2.0);
}

