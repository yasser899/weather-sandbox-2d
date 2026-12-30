#version 300 es
precision highp float;
precision highp sampler2D;

// in vec2 texCoord;     // this
in vec2 texCoordXmY0; // left
in vec2 texCoordX0Ym; // down
in vec2 texCoordXpY0; // right
in vec2 texCoordX0Yp; // up

out vec4 fragmentColor;

uniform sampler2D bloomTexture;

vec4 safeSample(vec2 uv)
{
  vec4 c = texture(bloomTexture, uv);
  if (any(isnan(c)) || any(isinf(c))) {
    return vec4(0.0);
  }
  return clamp(c, vec4(0.0), vec4(32.0));
}

void main()
{
  vec4 sum = vec4(0.0);
  sum += safeSample(texCoordXmY0);
  sum += safeSample(texCoordX0Ym);
  sum += safeSample(texCoordXpY0);
  sum += safeSample(texCoordX0Yp);
  fragmentColor = clamp(sum * 0.25, vec4(0.0), vec4(32.0));
}