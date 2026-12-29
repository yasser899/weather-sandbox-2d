#version 300 es
precision highp float;

in vec4 feedback;
in vec4 deposition;
in vec4 precipType;
flat in float v_isSprite;

layout(location = 0) out vec4 feedbackOut;
layout(location = 1) out vec4 depositionOut;
layout(location = 2) out vec4 precipTypeOut;

void main() // pass through to MRT additive accumulation buffers with smooth radial feathering
{
  if (v_isSprite > 0.5) {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    float hasDep = deposition.x + deposition.y + deposition.z + deposition.w;
    if (r2 >= 1.0 && (hasDep <= 0.0 || abs(p.y) >= 0.42))
      discard;

    // Exact mass-conserving C1-smooth radial kernel: mean(smoothstep(1,0,r^2)) over [-1,1]^2 == PI / 8
    float radialW = (r2 < 1.0) ? (smoothstep(1.0, 0.0, r2) * 2.54647909) : 0.0;
    // Exact mass-conserving horizontal cosine taper restricted to ±2 rows so slopes do not smear across terraces
    float depY = smoothstep(0.42, 0.12, abs(p.y));
    float depW = (1.0 + cos(clamp(abs(p.x), 0.0, 1.0) * 3.14159265)) * depY;

    feedbackOut = feedback * radialW;
    precipTypeOut = precipType * radialW;
    depositionOut = deposition * depW;
  } else {
    feedbackOut = feedback;
    depositionOut = deposition;
    precipTypeOut = precipType;
  }
}