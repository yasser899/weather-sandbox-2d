#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 texCoord;
out vec4 fragmentColor;

uniform sampler2D u_sceneTex;
uniform sampler2D u_blurTex;

uniform vec2 u_viewportCss;
uniform int u_panelCount;

// Up to 12 simultaneous floating Liquid Glass surfaces (in painter/z-order)
// u_panelRects[i]  = (centerX, centerY, halfW, halfH) in CSS px, bottom-left origin
// u_panelParams[i] = (cornerRadiusCss, bezelWidthCss, frostAmount, refractionThicknessPx)
// u_panelStyle[i]  = (opacity, darkTintStrength, specularStrength, dispersionStrength)
uniform vec4 u_panelRects[12];
uniform vec4 u_panelParams[12];
uniform vec4 u_panelStyle[12];

uniform vec2 u_sunDir;
uniform vec4 u_pointer; // (cssX, cssY_bottomUp, active [0..1], pressGlow [0..1])
uniform float u_time;

float sdRoundedBox(vec2 p, vec2 b, float r)
{
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main()
{
  vec3 baseScene = texture(u_sceneTex, texCoord).rgb;

  if (u_panelCount <= 0) {
    fragmentColor = vec4(baseScene, 1.0);
    return;
  }

  vec2 p = texCoord * u_viewportCss;
  vec2 pxToUv = 1.0 / max(u_viewportCss, vec2(1.0));
  vec2 uvMin = vec2(0.001);
  vec2 uvMax = vec2(0.999);

  // Subtle top-left studio lighting gently influenced by live simulation sun direction
  vec2 keyXY = normalize(mix(vec2(-0.46, 0.88), u_sunDir, 0.28));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 I = vec3(0.0, 0.0, -1.0);
  vec3 L1 = normalize(vec3(keyXY, 0.78));
  vec3 L2 = normalize(vec3(-keyXY.x, -keyXY.y, 0.62));
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);

  vec3 col = baseScene;

  for (int i = 0; i < 12; i++) {
    if (i >= u_panelCount)
      break;

    vec4 rect = u_panelRects[i];
    vec4 params = u_panelParams[i];
    vec4 style = u_panelStyle[i];
    float alpha = style.x;
    if (alpha <= 0.005)
      continue;

    vec2 rel = p - rect.xy;
    if (abs(rel.x) > rect.z + 28.0 || abs(rel.y) > rect.w + 28.0)
      continue;

    float r = min(params.x, min(rect.z, rect.w));
    float d = sdRoundedBox(rel, rect.zw, r);

    // Subtle grounded elevation shadow outside the glass edge (fades smoothly to 0 before 28px scissor boundary)
    if (d > -1.0) {
      float dShadow = sdRoundedBox(rel - vec2(0.0, -6.0), rect.zw + vec2(0.5), r + 0.5);
      float ambientShadow = exp(-max(dShadow, 0.0) * 0.105) * 0.28;
      float contactShadow = exp(-max(d, 0.0) * 0.48) * 0.16;
      float outsideMask = smoothstep(-0.6, 0.6, d);
      float boxDist = max(abs(rel.x) - rect.z, abs(rel.y) - rect.w);
      float shadowFade = smoothstep(28.0, 10.0, boxDist);
      col *= 1.0 - (ambientShadow + contactShadow) * outsideMask * shadowFade * alpha;
    }

    if (d >= 1.0)
      continue;

    float cov = smoothstep(0.85, -0.65, d) * alpha;
    float edgeDist = max(-d, 0.0);

    // Exact smooth outward SDF normal along rounded-box perimeter
    float eps = 0.75;
    vec2 grad = normalize(vec2(
      sdRoundedBox(rel + vec2(eps, 0.0), rect.zw, r) - sdRoundedBox(rel - vec2(eps, 0.0), rect.zw, r),
      sdRoundedBox(rel + vec2(0.0, eps), rect.zw, r) - sdRoundedBox(rel - vec2(0.0, eps), rect.zw, r)
    ) + vec2(1e-5));

    // Precision-machined thin curved glass lip (crisp optical edge bending, calm flat crystal interior)
    float bezel = min(params.y, min(rect.z, rect.w) * 0.74);
    float u = clamp(edgeDist / max(bezel, 1.0), 0.0, 1.0);
    float t = 1.0 - u; // 1.0 at rim, 0.0 inside plateau
    float bevelSlope = pow(max(t, 1e-6), 2.3) * 1.15;

    // Whisper-subtle interior convex glass curvature (no bulbous fisheye distortion)
    vec2 domeGrad = rel / max(max(rect.z, rect.w), 1.0);
    float domeSlope = 0.038;

    vec2 slopeXY = grad * bevelSlope + domeGrad * domeSlope;
    vec3 N = normalize(vec3(slopeXY, 1.0));

    // Real Snell's Law refraction with refined spectral RGB chromatic dispersion
    float iorBase = 1.49;
    float dispAmt = 0.045 * style.w;
    vec3 refrR = refract(I, N, 1.0 / (iorBase - dispAmt));
    vec3 refrG = refract(I, N, 1.0 / iorBase);
    vec3 refrB = refract(I, N, 1.0 / (iorBase + dispAmt));

    float thicknessPx = params.w;
    vec2 offR = (refrR.xy / max(-refrR.z, 0.28)) * thicknessPx * pxToUv;
    vec2 offG = (refrG.xy / max(-refrG.z, 0.28)) * thicknessPx * pxToUv;
    vec2 offB = (refrB.xy / max(-refrB.z, 0.28)) * thicknessPx * pxToUv;

    vec3 sharpCol = vec3(
      texture(u_sceneTex, clamp(texCoord + offR, uvMin, uvMax)).r,
      texture(u_sceneTex, clamp(texCoord + offG, uvMin, uvMax)).g,
      texture(u_sceneTex, clamp(texCoord + offB, uvMin, uvMax)).b
    );

    vec3 blurCol = vec3(
      texture(u_blurTex, clamp(texCoord + offR * 0.65, uvMin, uvMax)).r,
      texture(u_blurTex, clamp(texCoord + offG * 0.65, uvMin, uvMax)).g,
      texture(u_blurTex, clamp(texCoord + offB * 0.65, uvMin, uvMax)).b
    );

    // Crystal-clear refractive curved bezel smoothly transitioning to silky frosted interior
    float rimClarity = smoothstep(0.12, 0.85, u);
    float effFrost = params.z * mix(0.14, 1.0, rimClarity);
    vec3 glassCol = mix(sharpCol, blurCol, effFrost);

    // Subtle natural vibrancy (refined iOS optical glass, never oversaturated)
    float luma = dot(glassCol, vec3(0.299, 0.587, 0.114));
    glassCol = mix(vec3(luma), glassCol, 1.18);

    // Neutral smoked-crystal adaptive contrast for crisp legibility over bright clouds AND dark night skies
    float bgLuma = dot(blurCol, vec3(0.299, 0.587, 0.114));
    float adaptiveDark = style.y * mix(0.30, 0.66, smoothstep(0.16, 0.78, bgLuma));
    glassCol = mix(glassCol, vec3(0.055, 0.075, 0.115), adaptiveDark * mix(0.42, 1.0, rimClarity));

    // Gentle frosted ice lift on pitch-dark skies so the glass silhouette remains crisp
    float darkLift = (1.0 - smoothstep(0.02, 0.34, bgLuma)) * 0.062;
    glassCol += vec3(0.76, 0.85, 0.96) * darkLift;

    // Subtle inner dark optical edge groove right behind the bright outer rim (real cut-crystal depth)
    float innerGroove = exp(-abs(edgeDist - 2.2) * 0.95) * 0.14;
    glassCol *= (1.0 - innerGroove);

    // Razor-thin architectural specular rim highlight + subtle living optical caustic shimmer
    float NoV = clamp(N.z, 0.0, 1.0);
    float fresnel = pow(max(1.0 - NoV, 1e-6), 3.0);

    float spec1 = pow(max(dot(N, H1), 1e-6), 68.0);
    float spec2 = pow(max(dot(N, H2), 1e-6), 50.0);

    float hairline = smoothstep(2.0, 0.0, edgeDist);
    float innerRim = smoothstep(4.2, 1.4, edgeDist) * smoothstep(0.0, 1.2, edgeDist);
    float keyAlign = max(dot(grad, keyXY), 0.0);
    float bounceAlign = max(dot(grad, -keyXY), 0.0);
    // Slow silky prism sheen traveling along the glass rim (gives genuine liquid feel)
    float causticWave = 0.5 + 0.5 * sin(atan(rel.y, rel.x) * 2.0 + u_time * 0.65 + (rect.x + rect.y) * 0.01);
    float causticSheen = innerRim * pow(max(causticWave, 1e-6), 3.0) * 0.24;
    vec3 prismTint = mix(vec3(0.76, 0.90, 1.0), vec3(0.95, 0.84, 1.0), causticWave);
    float directionalRim = hairline * (0.14 + 0.58 * pow(max(keyAlign, 1e-6), 1.55) + 0.26 * pow(max(bounceAlign, 1e-6), 2.0));

    vec3 rimTint = mix(vec3(0.84, 0.93, 1.0), vec3(1.0, 0.995, 0.975), keyAlign);
    vec3 specAccum = rimTint * (directionalRim + fresnel * 0.28 + spec1 * 0.38 + spec2 * 0.18) * style.z;
    specAccum += prismTint * causticSheen * style.z;

    // Whisper-subtle upper-surface ambient skylight gradient
    float topGrad = smoothstep(-rect.w * 0.25, rect.w, rel.y);
    specAccum += vec3(0.86, 0.94, 1.0) * (0.032 * topGrad) * style.z;

    // Silky fluid lens glow + gentle meniscus ring under pointer/touch
    if (u_pointer.z > 0.01) {
      float pDist = length(p - u_pointer.xy);
      float pGlow = exp(-pDist * 0.013) * u_pointer.z * (1.0 + 0.68 * u_pointer.w);
      float pRing = exp(-abs(pDist - (24.0 + u_pointer.w * 28.0)) * 0.11) * u_pointer.w * 0.18;
      specAccum += vec3(0.88, 0.95, 1.0) * (pGlow * (0.095 + 0.16 * hairline) + pRing) * style.z;
    }

    glassCol += specAccum;

    // Fine 1px refractive edge separation on bright clouds
    float brightSep = smoothstep(1.5, 0.0, edgeDist) * smoothstep(0.55, 0.95, bgLuma) * 0.14;
    glassCol *= (1.0 - brightSep);

    col = mix(col, clamp(glassCol, 0.0, 1.0), cov);
  }

  fragmentColor = vec4(col, 1.0);
}
