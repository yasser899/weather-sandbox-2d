#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 texCoord; // this
in vec2 texCoordXmY0; // left
in vec2 texCoordX0Ym; // down
in vec2 texCoordXpY0; // right
in vec2 texCoordX0Yp; // up

uniform sampler2D curlTex;

uniform vec2 texelSize;

// outputs
layout(location=0) out vec2 vortForce;

void main()
{
  vec2 uvC = vec2(fract(texCoord.x), clamp(texCoord.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  vec2 uvL = vec2(fract(texCoordXmY0.x), uvC.y);
  vec2 uvR = vec2(fract(texCoordXpY0.x), uvC.y);
  vec2 uvD = vec2(uvC.x, clamp(texCoordX0Ym.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  vec2 uvU = vec2(uvC.x, clamp(texCoordX0Yp.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));

  // calculate vorticity
  float curl = texture(curlTex, uvC)[0];
  float curlXmY0 = texture(curlTex, uvL)[0];
  float curlX0Ym = texture(curlTex, uvD)[0];
  float curlXpY0 = texture(curlTex, uvR)[0];
  float curlX0Yp = texture(curlTex, uvU)[0];

  vec2 force = vec2(abs(curlX0Ym) - abs(curlX0Yp), abs(curlXpY0) - abs(curlXmY0));
  float magnitude = length(force) + 0.0001;

  force /= magnitude; // normalize vector
  force *= curl;

  if (any(isnan(force)) || any(isinf(force))) {
    force = vec2(0.0);
  }
  vortForce = clamp(force, vec2(-2.0), vec2(2.0));
}


