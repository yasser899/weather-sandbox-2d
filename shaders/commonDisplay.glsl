#define PI 3.1415926535897932384626433832795
#define rad2deg 57.2958
#define deg2rad 0.0174533

const float GAMMA = 2.0;
const vec3 ONE_OVER_GAMMA = vec3(1. / GAMMA);

const vec3 tempColorPalette[] = vec3[](vec3(1., 0.7, 1.), vec3(1., 0.5, 1.), vec3(1., 0.3, 1.), vec3(0.8, 0., 0.8), vec3(0.65, 0., 0.6), vec3(0.5, 0., 0.5), vec3(0.35, 0., 0.6), vec3(0., 0., 0.7), vec3(0., 0., 1.), vec3(0., 0.30, 1.), vec3(0., 0.44, 1.), vec3(0., 0.62, 1.0), vec3(0., 0.80, 1.0), vec3(0., 1., 1.), vec3(0., 0.50, 0.), vec3(0., 0.61, 0.0), vec3(0., 0.72, 0.), vec3(0., 0.85, 0.),
                                       vec3(0., 1., 0.), vec3(0.5, 1., 0.), vec3(0.80, 1., 0.), vec3(1., 1., 0.), vec3(1., 0.8, 0.), vec3(1., 0.6, 0.), vec3(1., 0.4, 0.), vec3(1., 0., 0.), vec3(0.85, 0., 0.), vec3(0.72, 0., 0.), vec3(0.61, 0., 0.), vec3(0.52, 0., 0.));


// functions for display shaders
void drawCursor(vec4 cursor, vec3 view)            // OFF: cursor.w < 1       Normal round: cursor.w 1 to 2         WHOLE WIDTH: cursor.w >= 2
{
  if (cursor.w >= 1.) {                            // draw cursor enabled
    float distFromMouseF;
    if (cursor.w >= 2.) {                          // whole width brush
      distFromMouseF = abs(cursor.y - texCoord.y); // whole width bar
    } else {
      float rawDx = abs(fract(cursor.x) - fract(texCoord.x));
      float wrapDx = min(rawDx, 1.0 - rawDx);
      vec2 vecFromMouse = vec2(wrapDx * (texelSize.y / texelSize.x), cursor.y - texCoord.y);
      distFromMouseF = length(vecFromMouse);
    }

    // float distance

    float ringThickness = max(0.000005 * resolution.x / view[2], 0.0025 / view[2]);
    if (abs(distFromMouseF - cursor[2] * texelSize.y) < ringThickness) { // draw brush
      fragmentColor = vec4(0.85, 0.9, 1.0, 1.0);                         // crisp light ring
    }
  }
}

// Derived from etale_cohomology on shadertoy: https://www.shadertoy.com/view/4tXyDn
float m_stretch(float point, float stretch) { return (sign(point) * stretch - point) * (sign(abs(point) - stretch) + 1.); }

float sdf_arrow(vec2 uv, float len, float angle, float head_height, float stem_width)
{
  uv = vec2(cos(angle) * uv.x + sin(angle) * uv.y, -sin(angle) * uv.x + cos(angle) * uv.y);

  len -= head_height; // Make sure the norm INCLUDES the arrow head
  uv.x -= len;        // Place the arrow's origin at the stem's base!

  uv.y = abs(uv.y);
  float head = max(dot(uv, vec2(1., 1.)) - head_height, -uv.x);

  uv.x = m_stretch(2. * uv.x + len, len);
  uv.y = m_stretch(2. * uv.y, stem_width);
  float stem = length(uv);

  return min(head, stem); // Join head and stem!
}

/*
void drawDirLines(vec2 vel)
{
  vec2 localcoord = vec2(-1.0, 0.0);
  float centerDist = length(localcoord); // distance from center of cell
  float velMag = length(vel);

  float relAngle = acos(dot(vel, localcoord) / (velMag * centerDist)); // angle between velocity and line from center of cell to this pixel

  float velMagSqrt = sqrt(velMag);

  float sizeMult = 3.952 / velMagSqrt;

  if (mod(relAngle, 0.50) < 0.01)
    fragmentColor = vec4(vec3(0), 1.);
}
*/

void drawIsoBars(float press)
{
  if (abs(mod(press, 0.001)) < 0.0001)
    fragmentColor = vec4(vec3(0), 1.);
}

float vectorField(vec2 vel, float intensity)
{
  if (intensity <= 0.0)
    return 0.0;

#define sizeMult 2.00

  float velMag = length(vel);

  velMag = min(velMag, 0.10);            // limit to prevent arrows becoming to large

  vec2 limvel = normalize(vel) * velMag; // velocity vector with limited magnitude

  vec2 localcoord = mod(fragCoord, 1.0) - vec2(0.5);

  localcoord += limvel * 2.0; // keep the arrow centered

  localcoord /= sqrt(velMag) * sizeMult;

  const float size = 1.0;

  float velAngle = atan(vel.y, vel.x);

  float arrow = sdf_arrow(localcoord, size, velAngle, 0.2 * size, 0.1 * size);
  return smoothstep(0.1, 0.0, arrow) * intensity;
}

void drawVectorField(vec2 vel, float intensity)
{
  if (intensity <= 0.0)
    return;
  float arrow = vectorField(vel, intensity);
  fragmentColor.xyz -= vec3(arrow);
  fragmentColor.w += arrow; // make it not transparent
}


// prevents sampling from wall cell unless nearest is wall cell
// fixes visual quirks such as fog near walls
vec4 bilerpWallVis(sampler2D tex, isampler2D wallTex, vec2 pos)
{
  // return texture(tex, pos / resolution); // direct sample for debugging

  vec2 st = pos - vec2(0.5); // calc pixel coordinats

  vec2 ipos = vec2(floor(st));
  vec2 fpos = fract(st);

  vec2 uvA = vec2(fract((ipos.x + 0.5) * texelSize.x), clamp((ipos.y + 0.5) * texelSize.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  vec2 uvB = vec2(fract((ipos.x + 1.5) * texelSize.x), uvA.y);
  vec2 uvC = vec2(uvA.x, clamp((ipos.y + 1.5) * texelSize.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  vec2 uvD = vec2(uvB.x, uvC.y);

  vec4 a = texture(tex, uvA);
  vec4 b = texture(tex, uvB);
  vec4 c = texture(tex, uvC);
  vec4 d = texture(tex, uvD);

  ivec4 wa = texture(wallTex, uvA);
  ivec4 wb = texture(wallTex, uvB);
  ivec4 wc = texture(wallTex, uvC);
  ivec4 wd = texture(wallTex, uvD);

  float mixAB = fpos.x;
  float mixCD = fpos.x;
  float mixAB_CD = fpos.y;

  bool isWall = false;

  // find nearest cell and check if it's wall
  if (mixAB_CD < 0.5) {
    if (mixAB < 0.5) { // A
      if (wa[1] == 0) {
        mixAB_CD = 0.;
        mixAB = 0.;
        isWall = true;
      }
    } else { // B
      if (wb[1] == 0) {
        mixAB_CD = 0.;
        mixAB = 1.;
        isWall = true;
      }
    }
  } else {
    if (mixCD < 0.5) { // C
      if (wc[1] == 0) {
        mixAB_CD = 1.;
        mixCD = 0.;
        isWall = true;
      }
    } else { // D
      if (wd[1] == 0) {
        mixAB_CD = 1.;
        mixCD = 1.;
        isWall = true;
      }
    }
  }

  if (!isWall) { // prevent mixing from wall
    if (wa[1] == 0)
      mixAB = 1.;
    else if (wb[1] == 0)
      mixAB = 0.;

    if (wc[1] == 0)
      mixCD = 1.;
    else if (wd[1] == 0)
      mixCD = 0.;

    if (wa[1] == 0 && wb[1] == 0)
      mixAB_CD = 1.;
    else if (wc[1] == 0 && wd[1] == 0)
      mixAB_CD = 0.;
  }

  vec4 resVis = mix(mix(a, b, mixAB), mix(c, d, mixCD), mixAB_CD);
  if (any(isnan(resVis)) || any(isinf(resVis))) {
    resVis = vec4(0.0);
  }
  return resVis;
}

// Combined wall-aware bilinear filter for two textures sharing the same 4 wallTex lookups
void bilerpWallVisBoth(sampler2D tex1, sampler2D tex2, isampler2D wallTex, vec2 pos, out vec4 out1, out vec4 out2)
{
  vec2 st = pos - vec2(0.5);
  vec2 ipos = floor(st);
  vec2 fpos = fract(st);

  vec2 uvA = vec2(fract((ipos.x + 0.5) * texelSize.x), clamp((ipos.y + 0.5) * texelSize.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  vec2 uvB = vec2(fract((ipos.x + 1.5) * texelSize.x), uvA.y);
  vec2 uvC = vec2(uvA.x, clamp((ipos.y + 1.5) * texelSize.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
  vec2 uvD = vec2(uvB.x, uvC.y);

  ivec4 wa = texture(wallTex, uvA);
  ivec4 wb = texture(wallTex, uvB);
  ivec4 wc = texture(wallTex, uvC);
  ivec4 wd = texture(wallTex, uvD);

  float mixAB = fpos.x;
  float mixCD = fpos.x;
  float mixAB_CD = fpos.y;

  bool isWall = false;

  if (mixAB_CD < 0.5) {
    if (mixAB < 0.5) {
      if (wa[1] == 0) {
        mixAB_CD = 0.;
        mixAB = 0.;
        isWall = true;
      }
    } else {
      if (wb[1] == 0) {
        mixAB_CD = 0.;
        mixAB = 1.;
        isWall = true;
      }
    }
  } else {
    if (mixCD < 0.5) {
      if (wc[1] == 0) {
        mixAB_CD = 1.;
        mixCD = 0.;
        isWall = true;
      }
    } else {
      if (wd[1] == 0) {
        mixAB_CD = 1.;
        mixCD = 1.;
        isWall = true;
      }
    }
  }

  if (!isWall) {
    if (wa[1] == 0)
      mixAB = 1.;
    else if (wb[1] == 0)
      mixAB = 0.;

    if (wc[1] == 0)
      mixCD = 1.;
    else if (wd[1] == 0)
      mixCD = 0.;

    if (wa[1] == 0 && wb[1] == 0)
      mixAB_CD = 1.;
    else if (wc[1] == 0 && wd[1] == 0)
      mixAB_CD = 0.;
  }

  vec4 a1 = texture(tex1, uvA);
  vec4 b1 = texture(tex1, uvB);
  vec4 c1 = texture(tex1, uvC);
  vec4 d1 = texture(tex1, uvD);
  out1 = mix(mix(a1, b1, mixAB), mix(c1, d1, mixCD), mixAB_CD);
  if (any(isnan(out1)) || any(isinf(out1))) {
    out1 = vec4(0.0, 0.0, 0.0, 288.0);
  }

  vec4 a2 = texture(tex2, uvA);
  vec4 b2 = texture(tex2, uvB);
  vec4 c2 = texture(tex2, uvC);
  vec4 d2 = texture(tex2, uvD);
  out2 = mix(mix(a2, b2, mixAB), mix(c2, d2, mixCD), mixAB_CD);
  if (any(isnan(out2)) || any(isinf(out2))) {
    out2 = vec4(0.0);
  }
}

// Strictly air-only bilinear filter for baseTex, waterTex, and lightTex.
// NEVER snaps onto wall cells (distance == 0), preventing wall sentinels (e.g. GROUND_TEMP ~ 288K stored in water[CLOUD]
// or darkened wall lightTex) from creating floating grey/white/teal rectangular boxes on rounded hill crests!
void bilerpAirOnlyBoth(sampler2D baseT, sampler2D waterT, sampler2D lightT, isampler2D wallT, vec2 pos,
                       out vec4 outBase, out vec4 outWater, out float outLit)
{
  vec2 st = pos - vec2(0.5);
  vec2 ipos = floor(st);
  vec2 fpos = fract(st);

  for (int lift = 0; lift < 5; lift++) {
    float iy0 = ipos.y + float(lift);
    vec2 uvA = vec2(fract((ipos.x + 0.5) * texelSize.x), clamp((iy0 + 0.5) * texelSize.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
    vec2 uvB = vec2(fract((ipos.x + 1.5) * texelSize.x), uvA.y);
    vec2 uvC = vec2(uvA.x, clamp((iy0 + 1.5) * texelSize.y, texelSize.y * 0.5, 1.0 - texelSize.y * 0.5));
    vec2 uvD = vec2(uvB.x, uvC.y);

    float wA = (texture(wallT, uvA)[1] != 0) ? ((1.0 - fpos.x) * (1.0 - fpos.y)) : 0.0;
    float wB = (texture(wallT, uvB)[1] != 0) ? (fpos.x * (1.0 - fpos.y)) : 0.0;
    float wC = (texture(wallT, uvC)[1] != 0) ? ((1.0 - fpos.x) * fpos.y) : 0.0;
    float wD = (texture(wallT, uvD)[1] != 0) ? (fpos.x * fpos.y) : 0.0;
    // Small epsilon weight on valid air corners when bilinear weight is near zero along an axis
    if (texture(wallT, uvA)[1] != 0) wA = max(wA, 1e-4);
    if (texture(wallT, uvB)[1] != 0) wB = max(wB, 1e-4);
    if (texture(wallT, uvC)[1] != 0) wC = max(wC, 1e-4);
    if (texture(wallT, uvD)[1] != 0) wD = max(wD, 1e-4);

    float wSum = wA + wB + wC + wD;
    if (wSum > 0.0) {
      float inv = 1.0 / wSum;
      vec4 bSum = vec4(0.0);
      vec4 wtSum = vec4(0.0);
      float lSum = 0.0;
      if (wA > 0.0) { bSum += texture(baseT, uvA) * wA; wtSum += texture(waterT, uvA) * wA; lSum += texture(lightT, uvA)[0] * wA; }
      if (wB > 0.0) { bSum += texture(baseT, uvB) * wB; wtSum += texture(waterT, uvB) * wB; lSum += texture(lightT, uvB)[0] * wB; }
      if (wC > 0.0) { bSum += texture(baseT, uvC) * wC; wtSum += texture(waterT, uvC) * wC; lSum += texture(lightT, uvC)[0] * wC; }
      if (wD > 0.0) { bSum += texture(baseT, uvD) * wD; wtSum += texture(waterT, uvD) * wD; lSum += texture(lightT, uvD)[0] * wD; }
      outBase = bSum * inv;
      outWater = wtSum * inv;
      outLit = lSum * inv;
      if (any(isnan(outBase)) || any(isinf(outBase)) || outBase[3] > 500.0 || outBase[3] < 100.0) {
        outBase = vec4(0.0, 0.0, 0.0, 288.0);
      }
      if (any(isnan(outWater)) || any(isinf(outWater)) || outWater[0] > 500.0) {
        outWater = vec4(0.0);
      }
      if (isnan(outLit) || isinf(outLit)) {
        outLit = 0.0;
      }
      return;
    }
  }
  outBase = vec4(0.0, 0.0, 0.0, 288.0);
  outWater = vec4(0.0);
  outLit = 0.0;
}

