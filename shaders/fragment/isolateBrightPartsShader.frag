#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 texCoord;     // this
in vec2 texCoordXmY0; // left
in vec2 texCoordX0Ym; // down
in vec2 texCoordXpY0; // right
in vec2 texCoordX0Yp; // up

uniform sampler2D hdrTex;
out vec3 fragmentColor;

void main()
{
  vec3 outputCol = texture(hdrTex, texCoord).rgb;
  if (any(isnan(outputCol)) || any(isinf(outputCol))) {
    outputCol = vec3(0.0);
  }
  outputCol = clamp(outputCol, vec3(0.0), vec3(64.0));

  float peak = max(outputCol.r, max(outputCol.g, outputCol.b));
  const float threshold = 1.15;
  const float knee = 0.35;
  float soft = clamp(peak - threshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee + 1e-5);
  float contrib = max(soft, peak - threshold) / max(peak, 1e-5);
  outputCol = clamp(max(outputCol * contrib, vec3(0.0)) * 0.045, vec3(0.0), vec3(16.0));

  fragmentColor = outputCol;
}
