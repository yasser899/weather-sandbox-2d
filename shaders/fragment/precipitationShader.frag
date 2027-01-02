#version 300 es
precision highp float;

in vec4 feedback;
in vec4 deposition;
in vec4 precipType;
flat in float v_isSprite;

layout(location = 0) out vec4 feedbackOut;
layout(location = 1) out vec4 depositionOut;
layout(location = 2) out vec4 precipTypeOut;

vec4 safeVec4(vec4 v)
{
  return vec4(
    (isnan(v.x) || isinf(v.x)) ? 0.0 : v.x,
    (isnan(v.y) || isinf(v.y)) ? 0.0 : v.y,
    (isnan(v.z) || isinf(v.z)) ? 0.0 : v.z,
    (isnan(v.w) || isinf(v.w)) ? 0.0 : v.w
  );
}

void main() // pass through to MRT additive accumulation buffers with exact per-particle impact deposition
{
  vec4 safeFb = safeVec4(feedback);
  vec4 safeDep = max(safeVec4(deposition), vec4(0.0));
  vec4 safeType = max(safeVec4(precipType), vec4(0.0));

  if (v_isSprite > 1.5) {
    // 3x3 pure impact sprite: exact mass-conserving linear sub-pixel X footprint (sums to 1.000 across 1-2 columns!)
    // Vertical span covers iy-1..iy+1 so 45-degree slope neighbors receive their exact sub-pixel share on their VERT_DISTANCE==0 cell.
    vec2 cellOff = (gl_PointCoord - 0.5) * 3.0;
    float depWx = max(1.0 - abs(cellOff.x), 0.0);
    if (depWx <= 0.0)
      discard;

    feedbackOut = vec4(0.0);
    precipTypeOut = vec4(0.0);
    depositionOut = clamp(safeDep * depWx, vec4(0.0), vec4(16.0));
  } else if (v_isSprite > 0.5) {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    vec2 cellOff = (gl_PointCoord - 0.5) * 12.0;
    float depWx = max(1.0 - abs(cellOff.x), 0.0);
    float depWy = (abs(cellOff.y) <= 1.55) ? 1.0 : 0.0;
    float depW = depWx * depWy;
    float hasDep = safeDep.x + safeDep.y + safeDep.z + safeDep.w;
    if (r2 >= 1.0 && (hasDep <= 0.0 || depW <= 0.0))
      discard;

    // Exact mass-conserving C1-smooth radial kernel for in-air cloud/phase feedback: mean == PI / 8
    float radialW = (r2 < 1.0) ? (smoothstep(1.0, 0.0, r2) * 2.54647909) : 0.0;

    feedbackOut = clamp(safeFb * radialW, vec4(0.0, -4.0, -4.0, 0.0), vec4(12.0, 4.0, 4.0, 8.0));
    precipTypeOut = clamp(safeType * radialW, vec4(0.0), vec4(12.0));
    depositionOut = clamp(safeDep * depW, vec4(0.0), vec4(16.0));
  } else {
    feedbackOut = safeFb;
    depositionOut = clamp(safeDep, vec4(0.0), vec4(16.0));
    precipTypeOut = clamp(safeType, vec4(0.0), vec4(12.0));
  }
}