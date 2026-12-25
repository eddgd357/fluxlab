import type {
  BrushTool,
  PaletteId,
  ParticleBehavior,
  SimulationConfig,
  SimulationMode,
  TelemetryStats,
} from '@/core/types';
import { buildPaletteLutRgba } from '@/core/palettes';

export interface FluxEngineCallbacks {
  onTelemetry?: (stats: TelemetryStats) => void;
  onError?: (msg: string) => void;
}

const SHADER_HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const CODEC_GLSL = `
const float ENC_ZERO = 128.0 / 255.0;
const float ENC_HALF = 127.0 / 255.0;
const float INV_ENC_HALF = 255.0 / 127.0;

vec2 decodeVec2(vec2 raw, float scale, float encoded) {
  return mix(raw, (raw - ENC_ZERO) * INV_ENC_HALF * scale, encoded);
}

vec2 encodeVec2(vec2 val, float scale, float encoded) {
  return mix(val, clamp(val / scale * ENC_HALF + ENC_ZERO, 0.0, 1.0), encoded);
}

float decodeScalar(float raw, float scale, float encoded) {
  return mix(raw, (raw - ENC_ZERO) * INV_ENC_HALF * scale, encoded);
}

float encodeScalar(float val, float scale, float encoded) {
  return mix(val, clamp(val / scale * ENC_HALF + ENC_ZERO, 0.0, 1.0), encoded);
}

vec2 packUnorm16(float v) {
  float n = floor(clamp(v, 0.0, 1.0) * 65535.0 + 0.5);
  float hi = floor(n / 256.0);
  float lo = n - hi * 256.0;
  return vec2(hi, lo) / 255.0;
}

float unpackUnorm16(vec2 p) {
  float hi = floor(p.x * 255.0 + 0.5);
  float lo = floor(p.y * 255.0 + 0.5);
  return (hi * 256.0 + lo) / 65535.0;
}

vec2 packSnorm16(float v) {
  float n = floor(clamp(v, -1.0, 1.0) * 32767.0 + 32768.0 + 0.5);
  float hi = floor(n / 256.0);
  float lo = n - hi * 256.0;
  return vec2(hi, lo) / 255.0;
}

float unpackSnorm16(vec2 p) {
  float hi = floor(p.x * 255.0 + 0.5);
  float lo = floor(p.y * 255.0 + 0.5);
  return (hi * 256.0 + lo - 32768.0) / 32767.0;
}

vec2 decodeReaction(vec4 raw, float encoded) {
  if (encoded < 0.5) {
    return raw.rg;
  }
  return vec2(unpackUnorm16(raw.rg), unpackUnorm16(raw.ba));
}

vec4 encodeReaction(vec2 uvVal, float encoded) {
  if (encoded < 0.5) {
    return vec4(uvVal.x, uvVal.y, 0.0, 1.0);
  }
  return vec4(packUnorm16(uvVal.x), packUnorm16(uvVal.y));
}

vec2 decodeWave(vec4 raw, float encoded) {
  if (encoded < 0.5) {
    return raw.rg;
  }
  return vec2(unpackSnorm16(raw.rg), unpackSnorm16(raw.ba));
}

vec4 encodeWave(vec2 hVal, float encoded) {
  if (encoded < 0.5) {
    return vec4(hVal.x, hVal.y, 0.0, 1.0);
  }
  return vec4(packSnorm16(hVal.x), packSnorm16(hVal.y));
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
`;

const QUAD_VS = `
layout(location = 0) in vec2 aPosition;
out vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FLUID_SPLAT_VEL_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform vec2 uPoint;
uniform vec2 uDelta;
uniform float uRadius;
uniform float uAspect;
uniform int uBrushMode;
uniform float uEncoded;
uniform float uVelScale;

void main() {
  vec2 vel = decodeVec2(texture(uVelocity, vUv).xy, uVelScale, uEncoded);
  vec2 diff = vUv - uPoint;
  diff.x *= uAspect;
  float distSq = dot(diff, diff);
  float r2 = max(uRadius * uRadius, 1e-5);
  float g = exp(-distSq / r2);

  if (uBrushMode == 3) {
    vel *= (1.0 - g * 0.78);
  } else if (uBrushMode == 1) {
    float dist = length(diff);
    vec2 tangent = vec2(-diff.y, diff.x) / (dist + 0.02);
    float swirl = max(length(uDelta), 1.45);
    vel += (tangent * swirl + uDelta * 0.3) * g;
  } else if (uBrushMode == 2) {
    float dist = length(diff);
    vec2 radial = diff / (dist + 0.02);
    float push = max(length(uDelta), 1.65);
    vel += radial * push * g;
  } else {
    vel += uDelta * g;
  }

  float maxVel = mix(uVelScale * 3.0, uVelScale * 0.96, uEncoded);
  float speed = length(vel);
  if (speed > maxVel) {
    vel = vel * (maxVel / speed);
  }

  fragColor = vec4(encodeVec2(vel, uVelScale, uEncoded), 0.0, 1.0);
}
`;

const FLUID_SPLAT_DYE_FS = `
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uDye;
uniform vec2 uPoint;
uniform float uRadius;
uniform float uAspect;
uniform float uStrength;
uniform float uColorCoord;
uniform float uEnergy;
uniform int uBrushMode;
uniform float uEncoded;

void main() {
  vec4 cur = texture(uDye, vUv);
  vec2 diff = vUv - uPoint;
  diff.x *= uAspect;
  float distSq = dot(diff, diff);
  float r2 = max(uRadius * uRadius, 1e-5);
  float g = exp(-distSq / r2);

  if (uBrushMode == 3) {
    cur.rgb *= (1.0 - g * 0.88);
    fragColor = vec4(cur.rgb, 1.0);
    return;
  }

  float profile = g;
  if (uBrushMode == 1) {
    float dist = length(diff);
    profile = g * (0.55 + 0.75 * smoothstep(0.0, uRadius * 1.1, dist));
  }

  float addD = profile * uStrength;
  float nextR = cur.r + addD;
  float nextG = cur.g + addD * uColorCoord;
  float nextB = cur.b + addD * uEnergy;

  float capR = mix(3.4, 1.0, uEncoded);
  if (nextR > capR) {
    float scaleR = capR / nextR;
    nextG *= scaleR;
    nextR = capR;
  }
  float capB = mix(2.8, 1.0, uEncoded);
  nextB = min(nextB, capB);

  fragColor = vec4(nextR, nextG, nextB, 1.0);
}
`;

const FLUID_ATTRACTOR_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform vec2 uCenter;
uniform float uStrength;
uniform float uAspect;
uniform float uDt;
uniform float uEncoded;
uniform float uVelScale;

void main() {
  vec2 vel = decodeVec2(texture(uVelocity, vUv).xy, uVelScale, uEncoded);
  vec2 toCenter = uCenter - vUv;
  toCenter.x *= uAspect;
  float dist = length(toCenter);
  float falloff = exp(-dist * dist * 8.0);
  vec2 dir = toCenter / (dist + 0.04);
  vec2 tangent = vec2(-dir.y, dir.x);
  vel += (tangent * 0.85 + dir * 0.25) * uStrength * falloff * uDt;

  float maxVel = mix(uVelScale * 3.0, uVelScale * 0.96, uEncoded);
  float speed = length(vel);
  if (speed > maxVel) {
    vel *= maxVel / speed;
  }

  fragColor = vec4(encodeVec2(vel, uVelScale, uEncoded), 0.0, 1.0);
}
`;

const FLUID_CURL_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform vec2 uTexelSize;
uniform float uEncoded;
uniform float uVelScale;
uniform float uCurlScale;

void main() {
  float vL = decodeVec2(texture(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).xy, uVelScale, uEncoded).y;
  float vR = decodeVec2(texture(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).xy, uVelScale, uEncoded).y;
  float vT = decodeVec2(texture(uVelocity, vUv + vec2(0.0, uTexelSize.y)).xy, uVelScale, uEncoded).x;
  float vB = decodeVec2(texture(uVelocity, vUv - vec2(0.0, uTexelSize.y)).xy, uVelScale, uEncoded).x;
  float vorticity = 0.5 * (vR - vL - vT + vB);
  fragColor = vec4(encodeScalar(vorticity, uCurlScale, uEncoded), 0.0, 0.0, 1.0);
}
`;

const FLUID_VORTICITY_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uCurlTex;
uniform vec2 uTexelSize;
uniform float uCurlStrength;
uniform float uDt;
uniform float uEncoded;
uniform float uVelScale;
uniform float uCurlScale;

void main() {
  float L = decodeScalar(texture(uCurlTex, vUv - vec2(uTexelSize.x, 0.0)).x, uCurlScale, uEncoded);
  float R = decodeScalar(texture(uCurlTex, vUv + vec2(uTexelSize.x, 0.0)).x, uCurlScale, uEncoded);
  float T = decodeScalar(texture(uCurlTex, vUv + vec2(0.0, uTexelSize.y)).x, uCurlScale, uEncoded);
  float B = decodeScalar(texture(uCurlTex, vUv - vec2(0.0, uTexelSize.y)).x, uCurlScale, uEncoded);
  float C = decodeScalar(texture(uCurlTex, vUv).x, uCurlScale, uEncoded);

  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(L) - abs(R));
  force /= (length(force) + 1e-4);
  force *= uCurlStrength * C;

  vec2 vel = decodeVec2(texture(uVelocity, vUv).xy, uVelScale, uEncoded);
  vel += force * uDt * 0.085;

  float maxVel = mix(uVelScale * 3.0, uVelScale * 0.96, uEncoded);
  float speed = length(vel);
  if (speed > maxVel) {
    vel *= maxVel / speed;
  }

  fragColor = vec4(encodeVec2(vel, uVelScale, uEncoded), 0.0, 1.0);
}
`;

const FLUID_DIVERGENCE_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform vec2 uTexelSize;
uniform float uEncoded;
uniform float uVelScale;
uniform float uDivScale;

void main() {
  vec2 C = decodeVec2(texture(uVelocity, vUv).xy, uVelScale, uEncoded);
  vec2 uvL = vUv - vec2(uTexelSize.x, 0.0);
  vec2 uvR = vUv + vec2(uTexelSize.x, 0.0);
  vec2 uvT = vUv + vec2(0.0, uTexelSize.y);
  vec2 uvB = vUv - vec2(0.0, uTexelSize.y);

  float L = uvL.x < 0.0 ? -C.x : decodeVec2(texture(uVelocity, uvL).xy, uVelScale, uEncoded).x;
  float R = uvR.x > 1.0 ? -C.x : decodeVec2(texture(uVelocity, uvR).xy, uVelScale, uEncoded).x;
  float T = uvT.y > 1.0 ? -C.y : decodeVec2(texture(uVelocity, uvT).xy, uVelScale, uEncoded).y;
  float B = uvB.y < 0.0 ? -C.y : decodeVec2(texture(uVelocity, uvB).xy, uVelScale, uEncoded).y;

  float div = 0.5 * (R - L + T - B);
  fragColor = vec4(encodeScalar(div, uDivScale, uEncoded), 0.0, 0.0, 1.0);
}
`;

const FLUID_PRESSURE_DAMP_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPressure;
uniform float uDamp;
uniform float uEncoded;
uniform float uPressScale;

void main() {
  float p = decodeScalar(texture(uPressure, vUv).x, uPressScale, uEncoded) * uDamp;
  fragColor = vec4(encodeScalar(p, uPressScale, uEncoded), 0.0, 0.0, 1.0);
}
`;

const FLUID_PRESSURE_JACOBI_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform vec2 uTexelSize;
uniform float uEncoded;
uniform float uDivScale;
uniform float uPressScale;

void main() {
  float pL = decodeScalar(texture(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x, uPressScale, uEncoded);
  float pR = decodeScalar(texture(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x, uPressScale, uEncoded);
  float pT = decodeScalar(texture(uPressure, vUv + vec2(0.0, uTexelSize.y)).x, uPressScale, uEncoded);
  float pB = decodeScalar(texture(uPressure, vUv - vec2(0.0, uTexelSize.y)).x, uPressScale, uEncoded);
  float div = decodeScalar(texture(uDivergence, vUv).x, uDivScale, uEncoded);
  float p = (pL + pR + pB + pT - div) * 0.25;
  fragColor = vec4(encodeScalar(p, uPressScale, uEncoded), 0.0, 0.0, 1.0);
}
`;

const FLUID_GRADIENT_SUB_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uPressure;
uniform vec2 uTexelSize;
uniform float uEncoded;
uniform float uVelScale;
uniform float uPressScale;

void main() {
  float pL = decodeScalar(texture(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x, uPressScale, uEncoded);
  float pR = decodeScalar(texture(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x, uPressScale, uEncoded);
  float pT = decodeScalar(texture(uPressure, vUv + vec2(0.0, uTexelSize.y)).x, uPressScale, uEncoded);
  float pB = decodeScalar(texture(uPressure, vUv - vec2(0.0, uTexelSize.y)).x, uPressScale, uEncoded);
  vec2 vel = decodeVec2(texture(uVelocity, vUv).xy, uVelScale, uEncoded);
  vel -= 0.5 * vec2(pR - pL, pT - pB);
  fragColor = vec4(encodeVec2(vel, uVelScale, uEncoded), 0.0, 1.0);
}
`;

const FLUID_ADVECT_VEL_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform float uDt;
uniform float uAspect;
uniform float uDissipation;
uniform float uEncoded;
uniform float uVelScale;

void main() {
  vec2 vel = decodeVec2(texture(uVelocity, vUv).xy, uVelScale, uEncoded);
  vec2 prevUv = clamp(vUv - uDt * vec2(vel.x / uAspect, vel.y), vec2(0.001), vec2(0.999));
  vec2 advected = decodeVec2(texture(uVelocity, prevUv).xy, uVelScale, uEncoded);
  float decay = 1.0 / (1.0 + uDissipation * uDt);
  advected *= decay;
  fragColor = vec4(encodeVec2(advected, uVelScale, uEncoded), 0.0, 1.0);
}
`;

const FLUID_ADVECT_DYE_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uDye;
uniform float uDt;
uniform float uAspect;
uniform float uDissipation;
uniform float uEncoded;
uniform float uVelScale;

void main() {
  vec2 vel = decodeVec2(texture(uVelocity, vUv).xy, uVelScale, uEncoded);
  vec2 prevUv = clamp(vUv - uDt * vec2(vel.x / uAspect, vel.y), vec2(0.001), vec2(0.999));
  vec4 dye = texture(uDye, prevUv);
  float decay = 1.0 / (1.0 + uDissipation * uDt);
  fragColor = vec4(dye.rgb * decay, 1.0);
}
`;

const FLUID_BLOOM_PREFILTER_FS = `
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uDye;
uniform sampler2D uPalette;
uniform float uEncoded;

void main() {
  vec3 dye = texture(uDye, vUv).rgb;
  float density = dye.r * mix(1.0, 2.2, uEncoded);
  float hueCoord = clamp(dye.g / max(dye.r, 1e-4), 0.04, 0.99);
  float rampT = clamp(mix(hueCoord, smoothstep(0.0, 1.5, density), 0.34), 0.04, 0.99);
  vec3 pal = texture(uPalette, vec2(rampT, 0.5)).rgb;
  float coreBoost = smoothstep(0.18, 1.25, density) + dye.b * 0.45;
  vec3 bloomCol = pal * coreBoost * 1.15;
  float luma = dot(bloomCol, vec3(0.299, 0.587, 0.114));
  float mask = smoothstep(0.16, 0.85, luma);
  fragColor = vec4(bloomCol * mask, 1.0);
}
`;

const BLUR_FS = `
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform vec2 uTexelSize;
uniform vec2 uDirection;

void main() {
  vec2 off = uTexelSize * uDirection;
  vec3 sum = texture(uTexture, vUv).rgb * 0.227027027;
  sum += texture(uTexture, vUv + off * 1.3846153846).rgb * 0.3162162162;
  sum += texture(uTexture, vUv - off * 1.3846153846).rgb * 0.3162162162;
  sum += texture(uTexture, vUv + off * 3.2307692308).rgb * 0.0702702703;
  sum += texture(uTexture, vUv - off * 3.2307692308).rgb * 0.0702702703;
  fragColor = vec4(sum, 1.0);
}
`;

const FLUID_DISPLAY_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uDye;
uniform sampler2D uBloom;
uniform sampler2D uPalette;
uniform vec2 uTexelSize;
uniform float uBloomIntensity;
uniform float uEncoded;

void main() {
  vec3 dye = texture(uDye, vUv).rgb;
  float scale = mix(1.0, 2.2, uEncoded);
  float density = dye.r * scale;

  float dL = texture(uDye, vUv - vec2(uTexelSize.x, 0.0)).r * scale;
  float dR = texture(uDye, vUv + vec2(uTexelSize.x, 0.0)).r * scale;
  float dT = texture(uDye, vUv + vec2(0.0, uTexelSize.y)).r * scale;
  float dB = texture(uDye, vUv - vec2(0.0, uTexelSize.y)).r * scale;

  vec3 normal = normalize(vec3((dL - dR) * 1.85, (dB - dT) * 1.85, 1.0));
  vec3 lightDir = normalize(vec3(0.45, 0.65, 0.75));
  float sheen = pow(max(dot(normal, lightDir), 0.0), 10.0) * smoothstep(0.08, 0.85, density);

  float hueCoord = clamp(dye.g / max(dye.r, 1e-4), 0.04, 0.99);
  float rampT = clamp(mix(hueCoord, smoothstep(0.0, 1.55, density), 0.36), 0.04, 0.99);
  vec3 palColor = texture(uPalette, vec2(rampT, 0.5)).rgb;
  vec3 hotColor = texture(uPalette, vec2(min(rampT + 0.18, 0.99), 0.5)).rgb;

  vec3 bgBase = texture(uPalette, vec2(0.02, 0.5)).rgb * 0.22 + vec3(0.014, 0.018, 0.032);
  float fluidAlpha = 1.0 - exp(-density * 2.15);
  vec3 fluidColor = palColor * (0.45 + 0.95 * smoothstep(0.0, 1.15, density));
  fluidColor += hotColor * (sheen * 0.42 + dye.b * 0.35 * scale);

  vec3 bloom = texture(uBloom, vUv).rgb * uBloomIntensity;
  vec3 color = mix(bgBase, fluidColor, fluidAlpha) + bloom;

  vec2 centered = vUv - 0.5;
  float vignette = 1.0 - dot(centered, centered) * 0.22;
  color = acesToneMap(color * vignette * 1.08);
  color = pow(color, vec3(0.95));

  fragColor = vec4(color, 1.0);
}
`;

const REACTION_STEP_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uTexelSize;
uniform float uFeed;
uniform float uKill;
uniform float uDiffU;
uniform float uDiffV;
uniform float uDt;
uniform float uEncoded;

void main() {
  vec2 c = decodeReaction(texture(uState, vUv), uEncoded);

  vec2 n = decodeReaction(texture(uState, vUv + vec2(0.0, uTexelSize.y)), uEncoded);
  vec2 s = decodeReaction(texture(uState, vUv - vec2(0.0, uTexelSize.y)), uEncoded);
  vec2 e = decodeReaction(texture(uState, vUv + vec2(uTexelSize.x, 0.0)), uEncoded);
  vec2 w = decodeReaction(texture(uState, vUv - vec2(uTexelSize.x, 0.0)), uEncoded);

  vec2 ne = decodeReaction(texture(uState, vUv + vec2(uTexelSize.x, uTexelSize.y)), uEncoded);
  vec2 nw = decodeReaction(texture(uState, vUv + vec2(-uTexelSize.x, uTexelSize.y)), uEncoded);
  vec2 se = decodeReaction(texture(uState, vUv + vec2(uTexelSize.x, -uTexelSize.y)), uEncoded);
  vec2 sw = decodeReaction(texture(uState, vUv + vec2(-uTexelSize.x, -uTexelSize.y)), uEncoded);

  vec2 lap = 0.2 * (n + s + e + w) + 0.05 * (ne + nw + se + sw) - c;

  float u = c.x;
  float v = c.y;
  float uvv = u * v * v;

  float du = uDiffU * lap.x - uvv + uFeed * (1.0 - u);
  float dv = uDiffV * lap.y + uvv - (uFeed + uKill) * v;

  vec2 nextVal = clamp(vec2(u + du * uDt, v + dv * uDt), 0.0, 1.0);
  fragColor = encodeReaction(nextVal, uEncoded);
}
`;

const REACTION_BRUSH_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uPoint;
uniform float uRadius;
uniform float uAspect;
uniform int uBrushMode;
uniform float uSeedPhase;
uniform float uEncoded;

void main() {
  vec2 cur = decodeReaction(texture(uState, vUv), uEncoded);
  vec2 diff = vUv - uPoint;
  diff.x *= uAspect;
  float dist = length(diff);

  if (dist < uRadius * 1.8) {
    float normD = dist / max(uRadius, 1e-4);
    float angle = atan(diff.y, diff.x);
    float ripple = 0.5 + 0.5 * sin(angle * 5.0 + uSeedPhase + normD * 6.0);

    if (uBrushMode == 3) {
      float m = smoothstep(uRadius * 1.25, uRadius * 0.2, dist);
      cur = mix(cur, vec2(1.0, 0.0), m);
    } else if (uBrushMode == 2) {
      float ring = exp(-pow((normD - 0.95) * 3.5, 2.0));
      float hole = smoothstep(0.65, 0.1, normD);
      cur = mix(cur, vec2(1.0, 0.0), hole * 0.85);
      cur = mix(cur, vec2(0.32, 0.72), ring * 0.9);
    } else if (uBrushMode == 1) {
      float spiral = smoothstep(1.3, 0.1, normD) * (0.35 + 0.65 * ripple);
      cur = mix(cur, vec2(0.30, 0.76), spiral);
    } else {
      float soft = smoothstep(1.1, 0.15, normD);
      float textured = soft * (0.75 + 0.25 * ripple);
      cur.x = mix(cur.x, 0.28, textured);
      cur.y = max(cur.y, 0.74 * textured);
    }
  }

  fragColor = encodeReaction(clamp(cur, 0.0, 1.0), uEncoded);
}
`;

const REACTION_DISPLAY_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform sampler2D uPalette;
uniform vec2 uGridSize;
uniform float uEncoded;

vec2 sampleRD(vec2 uv) {
  if (uEncoded < 0.5) {
    return texture(uState, uv).rg;
  }
  vec2 fuv = uv * uGridSize - 0.5;
  vec2 fl = floor(fuv);
  vec2 fr = fuv - fl;
  vec2 stepUv = 1.0 / uGridSize;
  vec2 base = (fl + 0.5) * stepUv;
  vec2 s00 = decodeReaction(texture(uState, base), 1.0);
  vec2 s10 = decodeReaction(texture(uState, base + vec2(stepUv.x, 0.0)), 1.0);
  vec2 s01 = decodeReaction(texture(uState, base + vec2(0.0, stepUv.y)), 1.0);
  vec2 s11 = decodeReaction(texture(uState, base + stepUv), 1.0);
  return mix(mix(s00, s10, fr.x), mix(s01, s11, fr.x), fr.y);
}

void main() {
  vec2 stepUv = 1.0 / uGridSize;
  vec2 c = sampleRD(vUv);
  float vL = sampleRD(vUv - vec2(stepUv.x, 0.0)).y;
  float vR = sampleRD(vUv + vec2(stepUv.x, 0.0)).y;
  float vT = sampleRD(vUv + vec2(0.0, stepUv.y)).y;
  float vB = sampleRD(vUv - vec2(0.0, stepUv.y)).y;

  float u = c.x;
  float v = c.y;

  vec3 normal = normalize(vec3((vL - vR) * 6.5, (vB - vT) * 6.5, 1.0));
  vec3 keyLight = normalize(vec3(0.45, 0.60, 0.85));
  vec3 rimLight = normalize(vec3(-0.65, -0.35, 0.55));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);

  float diff = max(dot(normal, keyLight), 0.0);
  float rim = max(dot(normal, rimLight), 0.0);
  vec3 halfVec = normalize(keyLight + viewDir);
  float spec = pow(max(dot(normal, halfVec), 0.0), 30.0);

  float ridge = smoothstep(0.05, 0.42, v);
  float edgeGlow = smoothstep(0.06, 0.20, v) * (1.0 - smoothstep(0.24, 0.44, v));
  float paletteT = clamp(v * 2.45 + (1.0 - u) * 0.22 + edgeGlow * 0.16, 0.02, 0.99);

  vec3 baseCol = texture(uPalette, vec2(paletteT, 0.5)).rgb;
  vec3 specCol = texture(uPalette, vec2(min(paletteT + 0.24, 0.99), 0.5)).rgb;
  vec3 deepBg = texture(uPalette, vec2(0.02, 0.5)).rgb * 0.3 + vec3(0.018, 0.024, 0.042);

  float ao = mix(0.68, 1.08, smoothstep(0.15, 0.85, u));
  vec3 lit = baseCol * (0.42 + 0.78 * diff + 0.24 * rim) * ao;
  lit += (specCol * 0.55 + vec3(0.45)) * spec * (0.35 + 0.65 * ridge);
  lit += specCol * edgeGlow * 0.28;

  vec3 color = mix(deepBg, lit, smoothstep(0.02, 0.14, v + (1.0 - u) * 0.25));
  color = acesToneMap(color * 1.08);
  fragColor = vec4(color, 1.0);
}
`;

const WAVE_STEP_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uTexelSize;
uniform float uWaveSpeed;
uniform float uDamping;
uniform float uEncoded;

void main() {
  vec2 cur = decodeWave(texture(uState, vUv), uEncoded);
  float hC = cur.x;
  float hPrev = cur.y;

  float hL = decodeWave(texture(uState, vUv - vec2(uTexelSize.x, 0.0)), uEncoded).x;
  float hR = decodeWave(texture(uState, vUv + vec2(uTexelSize.x, 0.0)), uEncoded).x;
  float hT = decodeWave(texture(uState, vUv + vec2(0.0, uTexelSize.y)), uEncoded).x;
  float hB = decodeWave(texture(uState, vUv - vec2(0.0, uTexelSize.y)), uEncoded).x;

  float hTL = decodeWave(texture(uState, vUv + vec2(-uTexelSize.x, uTexelSize.y)), uEncoded).x;
  float hTR = decodeWave(texture(uState, vUv + vec2(uTexelSize.x, uTexelSize.y)), uEncoded).x;
  float hBL = decodeWave(texture(uState, vUv + vec2(-uTexelSize.x, -uTexelSize.y)), uEncoded).x;
  float hBR = decodeWave(texture(uState, vUv + vec2(uTexelSize.x, -uTexelSize.y)), uEncoded).x;

  float lap = 0.2 * (hL + hR + hT + hB) + 0.05 * (hTL + hTR + hBL + hBR) - hC;
  float c2 = clamp(uWaveSpeed, 0.02, 0.48);

  vec2 edgeDist = min(vUv, 1.0 - vUv);
  float edgeMargin = min(edgeDist.x, edgeDist.y);
  float edgeDamp = mix(0.96, 1.0, smoothstep(0.0, 0.035, edgeMargin));

  float hNext = (2.0 * hC - hPrev + 2.0 * c2 * lap) * uDamping * edgeDamp;
  hNext = clamp(hNext, -0.98, 0.98);

  fragColor = encodeWave(vec2(hNext, hC), uEncoded);
}
`;

const WAVE_BRUSH_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uPoint;
uniform float uRadius;
uniform float uAspect;
uniform float uAmplitude;
uniform int uBrushMode;
uniform float uEncoded;

void main() {
  vec2 cur = decodeWave(texture(uState, vUv), uEncoded);
  vec2 diff = vUv - uPoint;
  diff.x *= uAspect;
  float dist = length(diff);
  float r = max(uRadius, 0.006);

  if (dist < r * 3.0) {
    float g = exp(-dot(diff, diff) / (r * r));
    if (uBrushMode == 3) {
      cur *= (1.0 - g * 0.85);
    } else if (uBrushMode == 1) {
      float dipole = sin(atan(diff.y, diff.x) * 2.0) * smoothstep(0.0, r * 0.7, dist);
      cur.x = clamp(cur.x + dipole * g * uAmplitude * 1.4, -0.95, 0.95);
    } else if (uBrushMode == 2) {
      cur.x = clamp(cur.x - g * abs(uAmplitude) * 1.15, -0.95, 0.95);
    } else {
      cur.x = clamp(cur.x + g * uAmplitude, -0.95, 0.95);
    }
  }

  fragColor = encodeWave(cur, uEncoded);
}
`;

const WAVE_DISPLAY_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform sampler2D uPalette;
uniform vec2 uGridSize;
uniform float uCausticStrength;
uniform float uTime;
uniform float uEncoded;

float sampleH(vec2 uv) {
  if (uEncoded < 0.5) {
    return texture(uState, uv).r;
  }
  vec2 fuv = uv * uGridSize - 0.5;
  vec2 fl = floor(fuv);
  vec2 fr = fuv - fl;
  vec2 stepUv = 1.0 / uGridSize;
  vec2 base = (fl + 0.5) * stepUv;
  float h00 = decodeWave(texture(uState, base), 1.0).x;
  float h10 = decodeWave(texture(uState, base + vec2(stepUv.x, 0.0)), 1.0).x;
  float h01 = decodeWave(texture(uState, base + vec2(0.0, stepUv.y)), 1.0).x;
  float h11 = decodeWave(texture(uState, base + stepUv), 1.0).x;
  return mix(mix(h00, h10, fr.x), mix(h01, h11, fr.x), fr.y);
}

void main() {
  vec2 stepUv = 1.0 / uGridSize;
  float hC = sampleH(vUv);
  float hL = sampleH(vUv - vec2(stepUv.x, 0.0));
  float hR = sampleH(vUv + vec2(stepUv.x, 0.0));
  float hT = sampleH(vUv + vec2(0.0, stepUv.y));
  float hB = sampleH(vUv - vec2(0.0, stepUv.y));

  vec2 grad = vec2(hL - hR, hB - hT);
  vec3 normal = normalize(vec3(grad * 5.2, 1.0));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);

  float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.8);

  // Refracted pool-floor caustics from surface curvature & refracted coordinates
  float lap = (hL + hR + hT + hB - 4.0 * hC);
  vec2 refrUv = vUv + normal.xy * 0.075;
  float floorRipple =
    sin(refrUv.x * 26.0 + uTime * 0.8 + normal.y * 5.0) *
    cos(refrUv.y * 26.0 - uTime * 0.65 + normal.x * 5.0);
  float causticFocus = clamp(-lap * 16.0, 0.0, 2.5);
  float causticShimmer = pow(clamp(0.5 + 0.5 * floorRipple, 0.0, 1.0), 3.0) * (0.28 + length(grad) * 4.5);
  float caustic = (causticFocus * 0.72 + causticShimmer * 0.45) * uCausticStrength;

  vec3 light1 = normalize(vec3(0.42, 0.58, 0.72));
  vec3 light2 = normalize(vec3(-0.55, -0.40, 0.65));
  float diff1 = max(dot(normal, light1), 0.0);
  float spec1 = pow(max(dot(normal, normalize(light1 + viewDir)), 0.0), 46.0);
  float spec2 = pow(max(dot(normal, normalize(light2 + viewDir)), 0.0), 24.0);

  float depthT = clamp(0.28 + hC * 0.55 + fresnel * 0.32 + caustic * 0.22, 0.03, 0.99);
  vec3 deepCol = texture(uPalette, vec2(0.10, 0.5)).rgb;
  vec3 waterCol = texture(uPalette, vec2(depthT, 0.5)).rgb;
  vec3 crestCol = texture(uPalette, vec2(min(depthT + 0.25, 0.99), 0.5)).rgb;

  vec3 color = mix(deepCol * 0.55 + vec3(0.015, 0.025, 0.048), waterCol * (0.58 + 0.52 * diff1), 0.82);
  color += crestCol * (caustic * 0.85 + fresnel * 0.42);
  color += (crestCol * 0.45 + vec3(0.55)) * (spec1 * 1.15 + spec2 * 0.45) * (0.45 + 0.65 * uCausticStrength);

  color = acesToneMap(color * 1.05);
  fragColor = vec4(color, 1.0);
}
`;

const TRAIL_FADE_FS = `
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform float uDecay;

void main() {
  vec3 col = texture(uTexture, vUv).rgb * uDecay;
  col = max(col - vec3(0.0016), vec3(0.0));
  fragColor = vec4(col, 1.0);
}
`;

const PARTICLE_VS = `
layout(location = 0) in vec4 aParticle;

uniform float uPointSize;
uniform float uDpr;

out float vSpeed;
out float vSeed;

void main() {
  gl_Position = vec4(aParticle.xy, 0.0, 1.0);
  vSpeed = aParticle.z;
  vSeed = aParticle.w;
  gl_PointSize = clamp(uPointSize * (0.72 + vSpeed * 0.88) * uDpr, 1.25, 22.0);
}
`;

const PARTICLE_FS = `
in float vSpeed;
in float vSeed;
out vec4 fragColor;

uniform sampler2D uPalette;
uniform float uBrightness;

void main() {
  vec2 centered = gl_PointCoord * 2.0 - 1.0;
  float distSq = dot(centered, centered);
  if (distSq > 1.0) {
    discard;
  }
  float glow = exp(-distSq * 3.6);
  float core = exp(-distSq * 11.0);
  float rampT = clamp(0.14 + vSpeed * 0.68 + vSeed * 0.18, 0.06, 0.99);
  vec3 col = texture(uPalette, vec2(rampT, 0.5)).rgb;
  vec3 finalCol = (col * glow + mix(col, vec3(1.0), 0.35) * core * 0.55) * uBrightness;
  fragColor = vec4(finalCol, glow * 0.65);
}
`;

const PARTICLE_DISPLAY_FS = `
${CODEC_GLSL}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTrails;
uniform sampler2D uPalette;

void main() {
  vec3 trails = texture(uTrails, vUv).rgb;
  vec3 bg = texture(uPalette, vec2(0.02, 0.5)).rgb * 0.18 + vec3(0.010, 0.014, 0.024);
  vec3 color = acesToneMap(bg + trails * 1.15);
  fragColor = vec4(color, 1.0);
}
`;

interface ShaderProgram {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

interface FboTarget {
  texture: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
}

interface DoubleFbo {
  read: FboTarget;
  write: FboTarget;
  width: number;
  height: number;
  swap(): void;
}

const VEL_SCALE = 4.0;
const CURL_SCALE = 6.0;
const DIV_SCALE = 4.0;
const PRESS_SCALE = 8.0;
const ENC_ZERO_BYTE = 128 / 255;

const BOIDS_GRID_W = 32;
const BOIDS_GRID_H = 20;
const BOIDS_CELLS = BOIDS_GRID_W * BOIDS_GRID_H;

function createDefaultConfig(): SimulationConfig {
  return {
    version: 1,
    id: 'default-fluid',
    name: 'Solar Vortex',
    mode: 'fluid',
    palette: 'inferno',
    timeScale: 1.0,
    fluid: {
      simResolution: 256,
      velocityDissipation: 0.25,
      dyeDissipation: 0.45,
      curlStrength: 32,
      pressureIterations: 20,
      splatRadius: 0.028,
      splatForce: 6.5,
      bloomIntensity: 0.72,
      autoEmitters: true,
    },
    reaction: {
      feedRate: 0.037,
      killRate: 0.06,
      diffU: 1.0,
      diffV: 0.5,
      stepsPerFrame: 10,
      brushRadius: 0.032,
    },
    waves: {
      damping: 0.992,
      waveSpeed: 0.34,
      causticStrength: 0.85,
      autoRain: true,
      dropRadius: 0.024,
    },
    particles: {
      count: 65000,
      behavior: 'galaxy',
      gravity: 1.4,
      turbulence: 1.0,
      damping: 0.985,
      pointSize: 2.3,
      trailFade: 0.09,
    },
    attractors: [],
  };
}

function cloneConfig(config: SimulationConfig): SimulationConfig {
  return {
    ...config,
    fluid: { ...config.fluid },
    reaction: { ...config.reaction },
    waves: { ...config.waves },
    particles: { ...config.particles },
    attractors: config.attractors.map((a) => ({ ...a })),
  };
}

function isSimulationConfig(
  value: FluxEngineCallbacks | SimulationConfig | undefined,
): value is SimulationConfig {
  return Boolean(value && typeof value === 'object' && 'mode' in value && 'fluid' in value);
}

function brushToolToInt(tool: BrushTool): number {
  switch (tool) {
    case 'splat':
      return 0;
    case 'vortex':
      return 1;
    case 'repel':
      return 2;
    case 'erase':
      return 3;
  }
}

export class FluxWebGL2Engine {
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks?: FluxEngineCallbacks;
  private readonly gl: WebGL2RenderingContext | null;

  private config: SimulationConfig = createDefaultConfig();
  private brushTool: BrushTool = 'splat';
  private playing = true;
  private disposed = false;
  private contextLost = false;
  private rafId: number | null = null;

  // Float FBO support & encoding flag
  private useHalfFloat = false;
  private encodedFlag = 1.0;

  // Geometry & palette LUT
  private quadVao: WebGLVertexArrayObject | null = null;
  private quadVbo: WebGLBuffer | null = null;
  private paletteTex: WebGLTexture | null = null;
  private activePalette: PaletteId | null = null;
  private readonly boundTextures: Array<WebGLTexture | null> = [null, null, null, null];

  // Compiled shader programs
  private readonly programs = new Map<string, ShaderProgram>();

  // Fluid FBOs
  private fluidVelocity: DoubleFbo | null = null;
  private fluidDye: DoubleFbo | null = null;
  private fluidPressure: DoubleFbo | null = null;
  private fluidCurl: FboTarget | null = null;
  private fluidDivergence: FboTarget | null = null;
  private bloomA: FboTarget | null = null;
  private bloomB: FboTarget | null = null;
  private fluidSimW = 256;
  private fluidSimH = 256;

  // Reaction-Diffusion FBO
  private reactionFbo: DoubleFbo | null = null;
  private reactionW = 448;
  private reactionH = 320;

  // Wave Tank FBO
  private waveFbo: DoubleFbo | null = null;
  private waveW = 448;
  private waveH = 320;
  private rainCooldown = 0.25;

  // Particles GPU & CPU SoA buffers
  private trailFbo: DoubleFbo | null = null;
  private particleVao: WebGLVertexArrayObject | null = null;
  private particleVbo: WebGLBuffer | null = null;
  private particleCount = 0;
  private px = new Float32Array(0);
  private py = new Float32Array(0);
  private vx = new Float32Array(0);
  private vy = new Float32Array(0);
  private pSeed = new Float32Array(0);
  private particleVertexData = new Float32Array(0);
  private readonly boidsCount = new Float32Array(BOIDS_CELLS);
  private readonly boidsSumX = new Float32Array(BOIDS_CELLS);
  private readonly boidsSumY = new Float32Array(BOIDS_CELLS);
  private readonly boidsSumVx = new Float32Array(BOIDS_CELLS);
  private readonly boidsSumVy = new Float32Array(BOIDS_CELLS);

  // Lifecycle & timing
  private readonly seededModes = new Set<SimulationMode>();
  private simTime = 0;
  private colorPhase = 0.18;
  private lastFrameTs = 0;
  private smoothedFps = 60;
  private smoothedFrameMs = 16.6;
  private lastTelemetryTs = 0;
  private rngState = 0x9e3779b9;

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.callbacks?.onError?.('WebGL2 graphics context was lost. Attempting recovery...');
  };

  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.initializeGpuResources();
    this.seededModes.clear();
    this.seedMode(this.config.mode);
  };

  constructor(canvas: HTMLCanvasElement, callbacks?: FluxEngineCallbacks);
  constructor(
    canvas: HTMLCanvasElement,
    initialConfig: SimulationConfig,
    onTelemetry?: (stats: TelemetryStats) => void,
  );
  constructor(
    canvas: HTMLCanvasElement,
    callbacksOrConfig?: FluxEngineCallbacks | SimulationConfig,
    onTelemetry?: (stats: TelemetryStats) => void,
  ) {
    this.canvas = canvas;
    if (isSimulationConfig(callbacksOrConfig)) {
      this.config = cloneConfig(callbacksOrConfig);
      this.callbacks = onTelemetry ? { onTelemetry } : undefined;
    } else {
      this.callbacks = callbacksOrConfig;
    }

    const gl = canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      antialias: false,
      alpha: false,
      premultipliedAlpha: false,
    });
    this.gl = gl;

    if (!gl) {
      const msg = 'WebGL2 is unavailable in this browser or GPU environment.';
      if (this.callbacks?.onError) {
        this.callbacks.onError(msg);
        return;
      }
      throw new Error(msg);
    }

    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.resizeCanvasIfNeeded();
    if (!this.initializeGpuResources()) {
      return;
    }

    this.uploadPalette(this.config.palette);
    this.seedMode(this.config.mode);
    this.renderCurrentDisplay();

    this.lastFrameTs = performance.now();
    this.lastTelemetryTs = this.lastFrameTs;
    this.emitTelemetry();
    this.scheduleNextFrame();
  }

  public start(): void {
    if (this.disposed || !this.gl) return;
    if (this.rafId === null) {
      this.lastFrameTs = performance.now();
      this.scheduleNextFrame();
    }
  }

  public resize(): void {
    if (this.disposed || !this.gl || this.contextLost) return;
    if (this.resizeCanvasIfNeeded()) {
      this.renderCurrentDisplay();
      this.emitTelemetry();
    }
  }

  public setConfig(config: SimulationConfig): void {
    const prev = this.config;
    const modeChanged = prev.mode !== config.mode;
    const presetChanged = prev.id !== config.id;
    const paletteChanged = prev.palette !== config.palette;
    const fluidResChanged = prev.fluid.simResolution !== config.fluid.simResolution;
    const particleCountChanged = prev.particles.count !== config.particles.count;
    const particleBehaviorChanged = prev.particles.behavior !== config.particles.behavior;

    this.config = {
      ...config,
      fluid: { ...config.fluid },
      reaction: { ...config.reaction },
      waves: { ...config.waves },
      particles: { ...config.particles },
      attractors: config.attractors.map((a) => ({ ...a })),
    };

    if (!this.gl || this.disposed || this.contextLost) {
      return;
    }

    if (paletteChanged || this.activePalette !== config.palette) {
      this.uploadPalette(config.palette);
    }

    if (fluidResChanged) {
      this.allocateFluidFbos();
      if (config.mode === 'fluid') {
        this.seedMode('fluid');
      } else {
        this.seededModes.delete('fluid');
      }
    }

    if (particleCountChanged) {
      this.allocateParticles(config.particles.count);
      if (config.mode === 'particles') {
        this.seedMode('particles');
      } else {
        this.seededModes.delete('particles');
      }
    } else if (particleBehaviorChanged && config.mode === 'particles') {
      this.seedMode('particles');
    }

    if (presetChanged) {
      this.seedMode(config.mode);
    } else if (modeChanged && !this.seededModes.has(config.mode)) {
      this.seedMode(config.mode);
    }

    this.renderCurrentDisplay();
  }

  public setBrushTool(tool: BrushTool): void {
    this.brushTool = tool;
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  public resetSimulation(): void {
    if (!this.gl || this.disposed || this.contextLost) return;
    this.seedMode(this.config.mode);
    this.renderCurrentDisplay();
  }

  public reset(): void {
    this.resetSimulation();
  }

  public clearSimulation(): void {
    if (!this.gl || this.disposed || this.contextLost) return;
    switch (this.config.mode) {
      case 'fluid':
        this.clearFluidBuffers();
        break;
      case 'reaction':
        this.clearReactionBuffers();
        break;
      case 'waves':
        this.clearWaveBuffers();
        break;
      case 'particles':
        this.clearParticleBuffers();
        break;
    }
    this.renderCurrentDisplay();
  }

  public clear(): void {
    this.clearSimulation();
  }

  public triggerBurst(): void {
    if (!this.gl || this.disposed || this.contextLost) return;
    switch (this.config.mode) {
      case 'fluid':
        this.burstFluid();
        break;
      case 'reaction':
        this.burstReaction();
        break;
      case 'waves':
        this.burstWaves();
        break;
      case 'particles':
        this.burstParticles();
        break;
    }
    this.renderCurrentDisplay();
  }

  public pointerSplat(nx: number, ny: number, dx: number, dy: number): void {
    if (!this.gl || this.disposed || this.contextLost) return;

    const x = Math.min(1, Math.max(0, nx));
    const y = Math.min(1, Math.max(0, ny));
    const modeInt = brushToolToInt(this.brushTool);

    switch (this.config.mode) {
      case 'fluid': {
        const force = this.config.fluid.splatForce;
        const radius = this.config.fluid.splatRadius;
        let vxImpulse = dx * force * 24.0;
        let vyImpulse = dy * force * 24.0;
        if (Math.hypot(vxImpulse, vyImpulse) < 0.15 && modeInt === 0) {
          const angle = this.simTime * 3.1 + this.colorPhase * 6.28318;
          vxImpulse = Math.cos(angle) * force * 0.25;
          vyImpulse = Math.sin(angle) * force * 0.25;
        }
        const mag = Math.hypot(vxImpulse, vyImpulse);
        if (mag > 3.6) {
          vxImpulse = (vxImpulse / mag) * 3.6;
          vyImpulse = (vyImpulse / mag) * 3.6;
        }
        this.colorPhase = (this.colorPhase + 0.012 + Math.min(0.03, Math.hypot(dx, dy) * 0.4)) % 1.0;
        const colorCoord = 0.12 + 0.84 * (0.5 + 0.5 * Math.sin(this.colorPhase * Math.PI * 2));
        this.splatFluidVelocity(x, y, vxImpulse, vyImpulse, radius, modeInt);
        this.splatFluidDye(x, y, radius * 1.12, 0.72, colorCoord, 0.55, modeInt);
        break;
      }
      case 'reaction': {
        this.applyReactionBrush(x, y, this.config.reaction.brushRadius, modeInt);
        break;
      }
      case 'waves': {
        const speedBoost = Math.min(1.0, Math.hypot(dx, dy) * 18.0);
        const amp = 0.52 + speedBoost * 0.35;
        this.applyWaveBrush(x, y, this.config.waves.dropRadius, amp, modeInt);
        break;
      }
      case 'particles': {
        this.applyParticlePointer(x, y, dx, dy, modeInt);
        break;
      }
    }

    if (!this.playing) {
      this.renderCurrentDisplay();
    }
  }

  public renderToBlob(): Promise<Blob> {
    if (this.gl && !this.disposed && !this.contextLost) {
      this.resizeCanvasIfNeeded();
      this.renderCurrentDisplay();
      this.gl.finish();
    }

    return new Promise<Blob>((resolve, reject) => {
      try {
        this.canvas.toBlob((blob) => {
          if (blob) {
            resolve(blob);
            return;
          }
          try {
            const dataUrl = this.canvas.toDataURL('image/png');
            const body = dataUrl.split(',')[1] ?? '';
            const binary = atob(body);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
              bytes[i] = binary.charCodeAt(i);
            }
            resolve(new Blob([bytes], { type: 'image/png' }));
          } catch (fallbackErr) {
            reject(
              fallbackErr instanceof Error
                ? fallbackErr
                : new Error('Failed to export WebGL2 canvas to PNG blob.'),
            );
          }
        }, 'image/png');
      } catch (err) {
        reject(
          err instanceof Error
            ? err
            : new Error('Failed to capture WebGL2 canvas snapshot.'),
        );
      }
    });
  }

  public destroy(): void {
    this.dispose();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    const gl = this.gl;
    if (!gl) return;

    this.disposeFluidFbos();
    this.disposeDoubleFbo(this.reactionFbo);
    this.reactionFbo = null;
    this.disposeDoubleFbo(this.waveFbo);
    this.waveFbo = null;
    this.disposeDoubleFbo(this.trailFbo);
    this.trailFbo = null;

    for (const prog of this.programs.values()) {
      gl.deleteProgram(prog.program);
    }
    this.programs.clear();

    if (this.paletteTex) {
      gl.deleteTexture(this.paletteTex);
      this.paletteTex = null;
    }
    if (this.quadVbo) {
      gl.deleteBuffer(this.quadVbo);
      this.quadVbo = null;
    }
    if (this.quadVao) {
      gl.deleteVertexArray(this.quadVao);
      this.quadVao = null;
    }
    if (this.particleVbo) {
      gl.deleteBuffer(this.particleVbo);
      this.particleVbo = null;
    }
    if (this.particleVao) {
      gl.deleteVertexArray(this.particleVao);
      this.particleVao = null;
    }
  }

  // ---------------------------------------------------------------------------
  // WebGL2 Initialization, Capability Probing & Resource Helpers
  // ---------------------------------------------------------------------------

  private initializeGpuResources(): boolean {
    const gl = this.gl;
    if (!gl) return false;

    this.useHalfFloat = this.detectHalfFloatFboSupport(gl);
    this.encodedFlag = this.useHalfFloat ? 0.0 : 1.0;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    this.createQuadGeometry(gl);
    this.createPaletteTexture(gl);

    const compiledOk = this.compileAllPrograms();
    if (!compiledOk) {
      return false;
    }

    this.allocateFluidFbos();
    this.allocateReactionFbo();
    this.allocateWaveFbo();
    this.allocateTrailFbo();
    this.allocateParticles(this.config.particles.count);
    return true;
  }

  private detectHalfFloatFboSupport(gl: WebGL2RenderingContext): boolean {
    const extFloat = gl.getExtension('EXT_color_buffer_float');
    const extHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
    // Enable linear float extensions opportunistically for drivers that use them
    gl.getExtension('OES_texture_float_linear');
    gl.getExtension('OES_texture_half_float_linear');

    if (!extFloat && !extHalfFloat) {
      return false;
    }

    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl.deleteTexture(tex);
      if (fbo) gl.deleteFramebuffer(fbo);
      return false;
    }

    // Clear any stale GL error before probing RGBA16F renderability
    gl.getError();

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16F,
      4,
      4,
      0,
      gl.RGBA,
      gl.HALF_FLOAT,
      null,
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    const err = gl.getError();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);

    return err === gl.NO_ERROR && status === gl.FRAMEBUFFER_COMPLETE;
  }

  private createQuadGeometry(gl: WebGL2RenderingContext): void {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) return;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.quadVao = vao;
    this.quadVbo = vbo;
  }

  private createPaletteTexture(gl: WebGL2RenderingContext): void {
    const tex = gl.createTexture();
    if (!tex) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.paletteTex = tex;
  }

  private uploadPalette(paletteId: PaletteId): void {
    const gl = this.gl;
    if (!gl || !this.paletteTex) return;
    const rgba = buildPaletteLutRgba(paletteId);
    const width = Math.max(1, Math.floor(rgba.length / 4));
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    this.boundTextures[3] = this.paletteTex;
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      width,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rgba,
    );
    this.activePalette = paletteId;
  }

  private compileShader(type: number, body: string, label: string): WebGLShader | null {
    const gl = this.gl;
    if (!gl) return null;
    const shader = gl.createShader(type);
    if (!shader) return null;

    gl.shaderSource(shader, `${SHADER_HEADER}\n${body.trim()}\n`);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
      gl.deleteShader(shader);
      this.callbacks?.onError?.(`Shader compilation failed (${label}): ${log}`);
      return null;
    }
    return shader;
  }

  private compileProgram(key: string, vsBody: string, fsBody: string): boolean {
    const gl = this.gl;
    if (!gl) return false;
    const vs = this.compileShader(gl.VERTEX_SHADER, vsBody, `${key}:vs`);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsBody, `${key}:fs`);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return false;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return false;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'Unknown program link error';
      gl.deleteProgram(program);
      this.callbacks?.onError?.(`Shader link failed (${key}): ${log}`);
      return false;
    }

    this.programs.set(key, { program, uniforms: new Map() });
    return true;
  }

  private compileAllPrograms(): boolean {
    const defs: Array<[string, string, string]> = [
      ['fluidSplatVel', QUAD_VS, FLUID_SPLAT_VEL_FS],
      ['fluidSplatDye', QUAD_VS, FLUID_SPLAT_DYE_FS],
      ['fluidAttractor', QUAD_VS, FLUID_ATTRACTOR_FS],
      ['fluidCurl', QUAD_VS, FLUID_CURL_FS],
      ['fluidVorticity', QUAD_VS, FLUID_VORTICITY_FS],
      ['fluidDivergence', QUAD_VS, FLUID_DIVERGENCE_FS],
      ['fluidPressDamp', QUAD_VS, FLUID_PRESSURE_DAMP_FS],
      ['fluidPressJacobi', QUAD_VS, FLUID_PRESSURE_JACOBI_FS],
      ['fluidGradSub', QUAD_VS, FLUID_GRADIENT_SUB_FS],
      ['fluidAdvectVel', QUAD_VS, FLUID_ADVECT_VEL_FS],
      ['fluidAdvectDye', QUAD_VS, FLUID_ADVECT_DYE_FS],
      ['fluidBloomPre', QUAD_VS, FLUID_BLOOM_PREFILTER_FS],
      ['blur', QUAD_VS, BLUR_FS],
      ['fluidDisplay', QUAD_VS, FLUID_DISPLAY_FS],
      ['reactionStep', QUAD_VS, REACTION_STEP_FS],
      ['reactionBrush', QUAD_VS, REACTION_BRUSH_FS],
      ['reactionDisplay', QUAD_VS, REACTION_DISPLAY_FS],
      ['waveStep', QUAD_VS, WAVE_STEP_FS],
      ['waveBrush', QUAD_VS, WAVE_BRUSH_FS],
      ['waveDisplay', QUAD_VS, WAVE_DISPLAY_FS],
      ['trailFade', QUAD_VS, TRAIL_FADE_FS],
      ['particlePoints', PARTICLE_VS, PARTICLE_FS],
      ['particleDisplay', QUAD_VS, PARTICLE_DISPLAY_FS],
    ];

    for (const [key, vs, fs] of defs) {
      if (!this.compileProgram(key, vs, fs)) {
        return false;
      }
    }
    return true;
  }

  private useProgram(key: string): ShaderProgram {
    const entry = this.programs.get(key);
    if (!entry || !this.gl) {
      throw new Error(`Missing shader program: ${key}`);
    }
    this.gl.useProgram(entry.program);
    return entry;
  }

  private getUniform(prog: ShaderProgram, name: string): WebGLUniformLocation | null {
    if (!prog.uniforms.has(name)) {
      prog.uniforms.set(name, this.gl ? this.gl.getUniformLocation(prog.program, name) : null);
    }
    return prog.uniforms.get(name) ?? null;
  }

  private bindTextureUnit(unit: number, tex: WebGLTexture | null): void {
    const gl = this.gl;
    if (!gl) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    this.boundTextures[unit] = tex;
  }

  private ensureNotBoundAsTexture(tex: WebGLTexture): void {
    const gl = this.gl;
    if (!gl) return;
    for (let unit = 0; unit < this.boundTextures.length; unit++) {
      if (this.boundTextures[unit] === tex) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, null);
        this.boundTextures[unit] = null;
      }
    }
  }

  private bindTarget(target: FboTarget | null): void {
    const gl = this.gl;
    if (!gl) return;
    if (target) {
      this.ensureNotBoundAsTexture(target.texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.width, target.height);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  private drawQuad(): void {
    const gl = this.gl;
    if (!gl || !this.quadVao) return;
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  private createFboTarget(
    width: number,
    height: number,
    filter: number,
    wrap: number,
    preferFloat: boolean,
  ): FboTarget {
    const gl = this.gl!;
    const useFloat = preferFloat && this.useHalfFloat;
    const internalFormat = useFloat ? gl.RGBA16F : gl.RGBA8;
    const type = useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);

    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE && useFloat) {
      // Automatic fallback to RGBA8 if a specific size or wrap rejects RGBA16F
      this.useHalfFloat = false;
      this.encodedFlag = 1.0;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        width,
        height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    return { texture, fbo, width, height };
  }

  private createDoubleFbo(
    width: number,
    height: number,
    filter: number,
    wrap: number,
    preferFloat: boolean,
  ): DoubleFbo {
    let read = this.createFboTarget(width, height, filter, wrap, preferFloat);
    let write = this.createFboTarget(width, height, filter, wrap, preferFloat);
    return {
      get read(): FboTarget {
        return read;
      },
      get write(): FboTarget {
        return write;
      },
      width,
      height,
      swap(): void {
        const tmp = read;
        read = write;
        write = tmp;
      },
    };
  }

  private disposeFboTarget(target: FboTarget | null): void {
    const gl = this.gl;
    if (!gl || !target) return;
    this.ensureNotBoundAsTexture(target.texture);
    gl.deleteFramebuffer(target.fbo);
    gl.deleteTexture(target.texture);
  }

  private disposeDoubleFbo(pair: DoubleFbo | null): void {
    if (!pair) return;
    this.disposeFboTarget(pair.read);
    this.disposeFboTarget(pair.write);
  }

  private clearTarget(target: FboTarget, r: number, g: number, b: number, a: number): void {
    const gl = this.gl;
    if (!gl) return;
    this.bindTarget(target);
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private clearDoubleFbo(pair: DoubleFbo | null, r: number, g: number, b: number, a: number): void {
    if (!pair) return;
    this.clearTarget(pair.read, r, g, b, a);
    this.clearTarget(pair.write, r, g, b, a);
  }

  private getAspect(): number {
    return Math.max(0.4, Math.min(3.0, this.canvas.width / Math.max(1, this.canvas.height)));
  }

  private computeGridDims(baseShortSide: number, maxLongSide: number): [number, number] {
    const aspect = this.getAspect();
    if (aspect >= 1) {
      const h = Math.max(64, Math.round(baseShortSide));
      const w = Math.min(maxLongSide, Math.max(64, Math.round(h * aspect)));
      return [w, h];
    }
    const w = Math.max(64, Math.round(baseShortSide));
    const h = Math.min(maxLongSide, Math.max(64, Math.round(w / aspect)));
    return [w, h];
  }

  private allocateFluidFbos(): void {
    const gl = this.gl;
    if (!gl) return;
    this.disposeFluidFbos();

    const simRes = Math.max(96, Math.min(384, Math.round(this.config.fluid.simResolution)));
    const [simW, simH] = this.computeGridDims(simRes, 576);
    const [dyeW, dyeH] = this.computeGridDims(Math.min(512, simRes * 2), 1024);
    const bloomW = Math.max(64, Math.min(384, Math.round(this.canvas.width / 4)));
    const bloomH = Math.max(64, Math.min(384, Math.round(this.canvas.height / 4)));

    this.fluidSimW = simW;
    this.fluidSimH = simH;

    this.fluidVelocity = this.createDoubleFbo(simW, simH, gl.LINEAR, gl.CLAMP_TO_EDGE, true);
    this.fluidPressure = this.createDoubleFbo(simW, simH, gl.NEAREST, gl.CLAMP_TO_EDGE, true);
    this.fluidCurl = this.createFboTarget(simW, simH, gl.NEAREST, gl.CLAMP_TO_EDGE, true);
    this.fluidDivergence = this.createFboTarget(simW, simH, gl.NEAREST, gl.CLAMP_TO_EDGE, true);
    this.fluidDye = this.createDoubleFbo(dyeW, dyeH, gl.LINEAR, gl.CLAMP_TO_EDGE, true);
    this.bloomA = this.createFboTarget(bloomW, bloomH, gl.LINEAR, gl.CLAMP_TO_EDGE, true);
    this.bloomB = this.createFboTarget(bloomW, bloomH, gl.LINEAR, gl.CLAMP_TO_EDGE, true);

    this.clearFluidBuffers();
  }

  private disposeFluidFbos(): void {
    this.disposeDoubleFbo(this.fluidVelocity);
    this.disposeDoubleFbo(this.fluidDye);
    this.disposeDoubleFbo(this.fluidPressure);
    this.disposeFboTarget(this.fluidCurl);
    this.disposeFboTarget(this.fluidDivergence);
    this.disposeFboTarget(this.bloomA);
    this.disposeFboTarget(this.bloomB);
    this.fluidVelocity = null;
    this.fluidDye = null;
    this.fluidPressure = null;
    this.fluidCurl = null;
    this.fluidDivergence = null;
    this.bloomA = null;
    this.bloomB = null;
  }

  private allocateReactionFbo(): void {
    const gl = this.gl;
    if (!gl) return;
    this.disposeDoubleFbo(this.reactionFbo);
    const [w, h] = this.computeGridDims(360, 576);
    this.reactionW = w;
    this.reactionH = h;
    const filter = this.useHalfFloat ? gl.LINEAR : gl.NEAREST;
    this.reactionFbo = this.createDoubleFbo(w, h, filter, gl.REPEAT, true);
    this.clearReactionBuffers();
  }

  private allocateWaveFbo(): void {
    const gl = this.gl;
    if (!gl) return;
    this.disposeDoubleFbo(this.waveFbo);
    const [w, h] = this.computeGridDims(340, 544);
    this.waveW = w;
    this.waveH = h;
    const filter = this.useHalfFloat ? gl.LINEAR : gl.NEAREST;
    this.waveFbo = this.createDoubleFbo(w, h, filter, gl.CLAMP_TO_EDGE, true);
    this.clearWaveBuffers();
  }

  private allocateTrailFbo(): void {
    const gl = this.gl;
    if (!gl) return;
    this.disposeDoubleFbo(this.trailFbo);
    const w = Math.max(2, Math.min(1920, this.canvas.width));
    const h = Math.max(2, Math.min(1200, this.canvas.height));
    this.trailFbo = this.createDoubleFbo(w, h, gl.LINEAR, gl.CLAMP_TO_EDGE, true);
    this.clearDoubleFbo(this.trailFbo, 0, 0, 0, 1);
  }

  private allocateParticles(requestedCount: number): void {
    const gl = this.gl;
    if (!gl) return;

    const count = Math.max(2000, Math.min(100000, Math.round(requestedCount)));
    this.particleCount = count;
    this.px = new Float32Array(count);
    this.py = new Float32Array(count);
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
    this.pSeed = new Float32Array(count);
    this.particleVertexData = new Float32Array(count * 4);

    if (!this.particleVao) {
      this.particleVao = gl.createVertexArray();
    }
    if (!this.particleVbo) {
      this.particleVbo = gl.createBuffer();
    }

    if (this.particleVao && this.particleVbo) {
      gl.bindVertexArray(this.particleVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.particleVertexData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
  }

  private resizeCanvasIfNeeded(): boolean {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth || this.canvas.width || 960;
    const cssH = this.canvas.clientHeight || this.canvas.height || 600;
    const targetW = Math.max(2, Math.floor(cssW * dpr));
    const targetH = Math.max(2, Math.floor(cssH * dpr));

    if (this.canvas.width === targetW && this.canvas.height === targetH) {
      return false;
    }

    this.canvas.width = targetW;
    this.canvas.height = targetH;

    if (this.gl && this.programs.size > 0) {
      const bloomW = Math.max(64, Math.min(384, Math.round(targetW / 4)));
      const bloomH = Math.max(64, Math.min(384, Math.round(targetH / 4)));
      if (this.bloomA && (this.bloomA.width !== bloomW || this.bloomA.height !== bloomH)) {
        this.disposeFboTarget(this.bloomA);
        this.disposeFboTarget(this.bloomB);
        this.bloomA = this.createFboTarget(bloomW, bloomH, this.gl.LINEAR, this.gl.CLAMP_TO_EDGE, true);
        this.bloomB = this.createFboTarget(bloomW, bloomH, this.gl.LINEAR, this.gl.CLAMP_TO_EDGE, true);
      }
      if (this.trailFbo) {
        const trailW = Math.max(2, Math.min(1920, targetW));
        const trailH = Math.max(2, Math.min(1200, targetH));
        if (Math.abs(this.trailFbo.width - trailW) > 16 || Math.abs(this.trailFbo.height - trailH) > 16) {
          this.allocateTrailFbo();
        }
      }
    }

    return true;
  }

  private nextRandom(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967296;
  }

  // ---------------------------------------------------------------------------
  // Mode Seeding & Clear Helpers
  // ---------------------------------------------------------------------------

  private seedMode(mode: SimulationMode): void {
    this.seededModes.add(mode);
    switch (mode) {
      case 'fluid':
        this.seedFluid();
        break;
      case 'reaction':
        this.seedReaction();
        break;
      case 'waves':
        this.seedWaves();
        break;
      case 'particles':
        this.seedParticles(this.config.particles.behavior);
        break;
    }
  }

  private clearFluidBuffers(): void {
    const z = this.useHalfFloat ? 0.0 : ENC_ZERO_BYTE;
    this.clearDoubleFbo(this.fluidVelocity, z, z, 0, 1);
    this.clearDoubleFbo(this.fluidPressure, z, 0, 0, 1);
    if (this.fluidCurl) this.clearTarget(this.fluidCurl, z, 0, 0, 1);
    if (this.fluidDivergence) this.clearTarget(this.fluidDivergence, z, 0, 0, 1);
    this.clearDoubleFbo(this.fluidDye, 0, 0, 0, 1);
    if (this.bloomA) this.clearTarget(this.bloomA, 0, 0, 0, 1);
    if (this.bloomB) this.clearTarget(this.bloomB, 0, 0, 0, 1);
  }

  private seedFluid(): void {
    this.clearFluidBuffers();
    // 4 colorful colliding corner/diagonal vortex streams + 2 central counter-jets
    const jets: Array<[number, number, number, number, number, number]> = [
      [0.24, 0.28, 2.35, 1.45, 0.055, 0.18],
      [0.76, 0.72, -2.35, -1.45, 0.055, 0.84],
      [0.26, 0.74, 2.15, -1.65, 0.052, 0.42],
      [0.74, 0.26, -2.15, 1.65, 0.052, 0.68],
      [0.42, 0.50, 1.65, 1.25, 0.044, 0.94],
      [0.58, 0.50, -1.65, -1.25, 0.044, 0.30],
    ];

    for (const [x, y, vx, vy, radius, colorCoord] of jets) {
      this.splatFluidVelocity(x, y, vx, vy, radius, 0);
      this.splatFluidDye(x, y, radius * 1.15, 1.15, colorCoord, 0.75, 0);
    }

    // Run 10 warm-up advection & projection steps so frame 1 is already swirling!
    for (let i = 0; i < 10; i++) {
      this.stepFluidPhysics(0.016, false);
    }
  }

  private burstFluid(): void {
    const spokes = 8;
    const baseAngle = this.simTime * 0.7;
    for (let i = 0; i < spokes; i++) {
      const a = baseAngle + (i / spokes) * Math.PI * 2;
      const sx = 0.5 + Math.cos(a) * 0.07;
      const sy = 0.5 + Math.sin(a) * 0.07;
      const speed = 2.65;
      const swirl = 0.85;
      const vx = Math.cos(a) * speed - Math.sin(a) * swirl;
      const vy = Math.sin(a) * speed + Math.cos(a) * swirl;
      const colorCoord = 0.14 + (i / spokes) * 0.82;
      this.splatFluidVelocity(sx, sy, vx, vy, 0.046, 0);
      this.splatFluidDye(sx, sy, 0.052, 1.15, colorCoord, 0.9, 0);
    }
    this.stepFluidPhysics(0.016, false);
  }

  private clearReactionBuffers(): void {
    if (this.useHalfFloat) {
      this.clearDoubleFbo(this.reactionFbo, 1.0, 0.0, 0.0, 1.0);
    } else {
      // U = 1.0 -> (1, 1), V = 0.0 -> (0, 0)
      this.clearDoubleFbo(this.reactionFbo, 1.0, 1.0, 0.0, 0.0);
    }
  }

  private seedReaction(): void {
    this.clearReactionBuffers();

    // Rich symmetric geometric mandala + small organic clusters ideal for mitosis, maze & spots
    this.applyReactionBrush(0.5, 0.5, 0.036, 1);
    const ringCount = 10;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2;
      const rx = 0.5 + Math.cos(a) * 0.16;
      const ry = 0.5 + Math.sin(a) * 0.21;
      this.applyReactionBrush(rx, ry, 0.024, 0);
    }
    const outerCount = 12;
    for (let i = 0; i < outerCount; i++) {
      const a = ((i + 0.5) / outerCount) * Math.PI * 2;
      const rx = 0.5 + Math.cos(a) * 0.30;
      const ry = 0.5 + Math.sin(a) * 0.34;
      this.applyReactionBrush(rx, ry, 0.020, 0);
    }
    for (let i = 0; i < 14; i++) {
      const rx = 0.12 + this.nextRandom() * 0.76;
      const ry = 0.12 + this.nextRandom() * 0.76;
      this.applyReactionBrush(rx, ry, 0.018 + this.nextRandom() * 0.012, 0);
    }

    // Warm up synchronously so coral mitosis, Turing labyrinths, and spots bloom immediately
    this.stepReactionSubsteps(180);
  }

  private burstReaction(): void {
    const petals = 8;
    const phase = this.simTime * 1.1;
    this.applyReactionBrush(0.5, 0.5, 0.065, 2);
    for (let i = 0; i < petals; i++) {
      const a = phase + (i / petals) * Math.PI * 2;
      const r = 0.16 + 0.08 * (i % 2);
      this.applyReactionBrush(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, 0.038, 1);
    }
    this.stepReactionSubsteps(18);
  }

  private clearWaveBuffers(): void {
    if (this.useHalfFloat) {
      this.clearDoubleFbo(this.waveFbo, 0.0, 0.0, 0.0, 1.0);
    } else {
      // 0.0 packed signed 16-bit -> (128/255, 0) for both curr and prev
      this.clearDoubleFbo(this.waveFbo, ENC_ZERO_BYTE, 0.0, ENC_ZERO_BYTE, 0.0);
    }
  }

  private seedWaves(): void {
    this.clearWaveBuffers();
    if (this.config.attractors.length > 0) {
      // Warm up coherent harmonic wave interference from preset attractor emitters
      const wp = this.config.waves;
      for (let step = 0; step < 48; step++) {
        const phase = step * 0.26;
        const pulse = Math.sin(phase) * 0.36;
        for (const attr of this.config.attractors) {
          this.applyWaveBrush(
            attr.x,
            attr.y,
            Math.max(0.015, wp.dropRadius * 0.9),
            pulse * Math.min(1.4, Math.abs(attr.strength)),
            0,
          );
        }
        this.stepWaveSubsteps(1);
      }
      return;
    }

    // Dual interference wave centers + off-axis phase ripples
    const seeds: Array<[number, number, number, number]> = [
      [0.34, 0.52, 0.038, 0.88],
      [0.66, 0.48, 0.038, 0.88],
      [0.50, 0.28, 0.032, -0.75],
      [0.50, 0.74, 0.032, 0.75],
      [0.22, 0.30, 0.028, 0.65],
      [0.78, 0.70, 0.028, -0.65],
    ];
    for (const [x, y, rad, amp] of seeds) {
      this.applyWaveBrush(x, y, rad, amp, 0);
    }
    // Warm up 36 wave propagation steps for crisp colliding concentric rings immediately
    this.stepWaveSubsteps(36);
  }

  private burstWaves(): void {
    this.applyWaveBrush(0.5, 0.5, 0.055, 0.92, 0);
    const count = 6;
    const base = this.simTime * 0.9;
    for (let i = 0; i < count; i++) {
      const a = base + (i / count) * Math.PI * 2;
      const amp = i % 2 === 0 ? 0.78 : -0.78;
      this.applyWaveBrush(0.5 + Math.cos(a) * 0.24, 0.5 + Math.sin(a) * 0.24, 0.032, amp, 0);
    }
    this.stepWaveSubsteps(4);
  }

  private clearParticleBuffers(): void {
    this.clearDoubleFbo(this.trailFbo, 0, 0, 0, 1);
    this.vx.fill(0);
    this.vy.fill(0);
    this.uploadParticleBuffer();
  }

  private seedParticles(behavior: ParticleBehavior): void {
    this.clearDoubleFbo(this.trailFbo, 0, 0, 0, 1);
    const aspect = this.getAspect();
    const n = this.particleCount;

    for (let i = 0; i < n; i++) {
      this.pSeed[i] = this.nextRandom();

      if (behavior === 'galaxy') {
        const arm = i % 3;
        const r = Math.pow(this.nextRandom(), 0.72) * 0.92;
        const armAngle = (arm / 3) * Math.PI * 2;
        const spiral = r * 4.4;
        const spread = (this.nextRandom() - 0.5) * (0.36 + r * 0.42);
        const angle = armAngle + spiral + spread;
        const x = Math.cos(angle) * r;
        const y = Math.sin(angle) * r;
        const orbitalSpeed = Math.sqrt(0.32 / (r + 0.14));
        this.px[i] = x;
        this.py[i] = y;
        this.vx[i] = -Math.sin(angle) * orbitalSpeed;
        this.vy[i] = Math.cos(angle) * orbitalSpeed;
      } else if (behavior === 'vortex') {
        const coreIdx = i % 2;
        const cx = coreIdx === 0 ? -0.36 * aspect : 0.36 * aspect;
        const cy = coreIdx === 0 ? -0.08 : 0.08;
        const r = 0.06 + Math.pow(this.nextRandom(), 0.75) * 0.78;
        const angle = this.nextRandom() * Math.PI * 2;
        const spin = coreIdx === 0 ? 1 : -1;
        this.px[i] = cx + Math.cos(angle) * r;
        this.py[i] = cy + Math.sin(angle) * r;
        const speed = 0.55 + 0.45 / (r + 0.25);
        this.vx[i] = -Math.sin(angle) * speed * spin;
        this.vy[i] = Math.cos(angle) * speed * spin;
      } else if (behavior === 'boids') {
        const angle = this.nextRandom() * Math.PI * 2;
        const r = Math.sqrt(this.nextRandom()) * 0.85;
        this.px[i] = Math.cos(angle) * r * aspect;
        this.py[i] = Math.sin(angle) * r;
        const heading = angle + Math.PI * 0.5 + (this.nextRandom() - 0.5) * 0.8;
        const speed = 0.45 + this.nextRandom() * 0.45;
        this.vx[i] = Math.cos(heading) * speed;
        this.vy[i] = Math.sin(heading) * speed;
      } else {
        // curl flow field
        this.px[i] = (this.nextRandom() * 2 - 1) * aspect;
        this.py[i] = this.nextRandom() * 2 - 1;
        this.vx[i] = (this.nextRandom() - 0.5) * 0.35;
        this.vy[i] = (this.nextRandom() - 0.5) * 0.35;
      }
    }

    // Run 8 warm-up trail frames so particles start with silky luminous arcs on frame 1!
    for (let step = 0; step < 8; step++) {
      this.stepParticles(0.016);
      this.renderParticlesToTrail();
    }
  }

  private burstParticles(): void {
    const n = this.particleCount;
    for (let i = 0; i < n; i++) {
      const dx = this.px[i];
      const dy = this.py[i];
      const dist = Math.hypot(dx, dy) + 0.04;
      const radial = 1.15 / (0.35 + dist);
      const nx = dx / dist;
      const ny = dy / dist;
      this.vx[i] += nx * radial - ny * radial * 0.55;
      this.vy[i] += ny * radial + nx * radial * 0.55;
    }
    this.stepParticles(0.016);
    this.renderParticlesToTrail();
  }

  // ---------------------------------------------------------------------------
  // Animation Loop & Frame Stepping
  // ---------------------------------------------------------------------------

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.onFrame);
  }

  private readonly onFrame = (now: number): void => {
    if (this.disposed) return;

    const rawMs = Math.max(1, Math.min(100, now - this.lastFrameTs));
    this.lastFrameTs = now;

    if (!this.contextLost && this.gl) {
      this.resizeCanvasIfNeeded();

      const dt = Math.min(0.033, rawMs / 1000) * Math.max(0.1, this.config.timeScale);
      if (this.playing) {
        this.simTime += dt;
        this.stepActiveMode(dt);
      }
      this.renderCurrentDisplay();

      const instantFps = 1000 / rawMs;
      this.smoothedFps = this.smoothedFps * 0.88 + instantFps * 0.12;
      this.smoothedFrameMs = this.smoothedFrameMs * 0.88 + rawMs * 0.12;

      if (now - this.lastTelemetryTs >= 250) {
        this.lastTelemetryTs = now;
        this.emitTelemetry();
      }
    }

    this.scheduleNextFrame();
  };

  private emitTelemetry(): void {
    if (!this.callbacks?.onTelemetry) return;
    let gridOrCount: string;
    switch (this.config.mode) {
      case 'fluid':
        gridOrCount = `${this.fluidSimW}×${this.fluidSimH}`;
        break;
      case 'reaction':
        gridOrCount = `${this.reactionW}×${this.reactionH}`;
        break;
      case 'waves':
        gridOrCount = `${this.waveW}×${this.waveH}`;
        break;
      case 'particles':
        gridOrCount = `${Math.round(this.particleCount / 1000)}K pts`;
        break;
    }

    this.callbacks.onTelemetry({
      fps: Math.round(this.smoothedFps),
      frameMs: Number(this.smoothedFrameMs.toFixed(1)),
      width: this.canvas.width,
      height: this.canvas.height,
      activeMode: this.config.mode,
      gridOrCount,
    });
  }

  private stepActiveMode(dt: number): void {
    switch (this.config.mode) {
      case 'fluid':
        this.stepFluidPhysics(dt, this.config.fluid.autoEmitters);
        break;
      case 'reaction': {
        const rawSteps = Math.max(
          1,
          Math.min(24, Math.round(this.config.reaction.stepsPerFrame * this.config.timeScale)),
        );
        this.stepReactionSubsteps(rawSteps);
        break;
      }
      case 'waves': {
        this.stepWavesFrame(dt);
        break;
      }
      case 'particles': {
        this.stepParticles(dt);
        this.renderParticlesToTrail();
        break;
      }
    }
  }

  private renderCurrentDisplay(): void {
    switch (this.config.mode) {
      case 'fluid':
        this.renderFluidDisplay();
        break;
      case 'reaction':
        this.renderReactionDisplay();
        break;
      case 'waves':
        this.renderWaveDisplay();
        break;
      case 'particles':
        this.renderParticleDisplay();
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Mode 1: Navier-Stokes 2D Fluid Passes
  // ---------------------------------------------------------------------------

  private splatFluidVelocity(
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    brushMode: number,
  ): void {
    const gl = this.gl;
    if (!gl || !this.fluidVelocity) return;

    const prog = this.useProgram('fluidSplatVel');
    this.bindTarget(this.fluidVelocity.write);
    this.bindTextureUnit(0, this.fluidVelocity.read.texture);
    gl.uniform1i(this.getUniform(prog, 'uVelocity'), 0);
    gl.uniform2f(this.getUniform(prog, 'uPoint'), x, y);
    gl.uniform2f(this.getUniform(prog, 'uDelta'), vx, vy);
    gl.uniform1f(this.getUniform(prog, 'uRadius'), radius);
    gl.uniform1f(this.getUniform(prog, 'uAspect'), this.getAspect());
    gl.uniform1i(this.getUniform(prog, 'uBrushMode'), brushMode);
    gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
    gl.uniform1f(this.getUniform(prog, 'uVelScale'), VEL_SCALE);
    this.drawQuad();
    this.fluidVelocity.swap();
  }

  private splatFluidDye(
    x: number,
    y: number,
    radius: number,
    strength: number,
    colorCoord: number,
    energy: number,
    brushMode: number,
  ): void {
    const gl = this.gl;
    if (!gl || !this.fluidDye) return;

    const prog = this.useProgram('fluidSplatDye');
    this.bindTarget(this.fluidDye.write);
    this.bindTextureUnit(0, this.fluidDye.read.texture);
    gl.uniform1i(this.getUniform(prog, 'uDye'), 0);
    gl.uniform2f(this.getUniform(prog, 'uPoint'), x, y);
    gl.uniform1f(this.getUniform(prog, 'uRadius'), radius);
    gl.uniform1f(this.getUniform(prog, 'uAspect'), this.getAspect());
    gl.uniform1f(this.getUniform(prog, 'uStrength'), strength);
    gl.uniform1f(this.getUniform(prog, 'uColorCoord'), colorCoord);
    gl.uniform1f(this.getUniform(prog, 'uEnergy'), energy);
    gl.uniform1i(this.getUniform(prog, 'uBrushMode'), brushMode);
    gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
    this.drawQuad();
    this.fluidDye.swap();
  }

  private stepFluidPhysics(dt: number, runAutoEmitters: boolean): void {
    const gl = this.gl;
    if (
      !gl ||
      !this.fluidVelocity ||
      !this.fluidDye ||
      !this.fluidPressure ||
      !this.fluidCurl ||
      !this.fluidDivergence
    ) {
      return;
    }

    const aspect = this.getAspect();
    const texelX = 1.0 / this.fluidVelocity.width;
    const texelY = 1.0 / this.fluidVelocity.height;
    const fp = this.config.fluid;

    // 1. Ambient orbital emitters keep the fluid alive and swirling
    if (runAutoEmitters) {
      const t = this.simTime;
      const emitterStrength = Math.min(0.32, dt * 11.5);
      const emitRad = Math.max(0.019, fp.splatRadius * 0.92);
      const velScale = Math.min(1.85, 0.35 + fp.splatForce * 0.14);

      for (let i = 0; i < 3; i++) {
        const phase = t * (0.48 + i * 0.13) + (i * Math.PI * 2) / 3;
        const ex = 0.5 + Math.cos(phase) * (0.28 + 0.07 * Math.sin(t * 0.35 + i));
        const ey = 0.5 + Math.sin(phase * 1.25) * (0.26 + 0.06 * Math.cos(t * 0.28 + i));
        const vx = -Math.sin(phase) * velScale;
        const vy = Math.cos(phase * 1.25) * velScale;
        const cCoord = 0.14 + 0.82 * (0.5 + 0.5 * Math.sin(t * 0.32 + i * 2.1));
        this.splatFluidVelocity(ex, ey, vx * dt * 14.0, vy * dt * 14.0, emitRad, 0);
        this.splatFluidDye(ex, ey, emitRad * 1.08, emitterStrength, cCoord, 0.45, 0);
      }
    }

    // 2. Apply custom attractors to velocity field
    if (this.config.attractors.length > 0) {
      const progAttr = this.useProgram('fluidAttractor');
      for (const attr of this.config.attractors) {
        this.bindTarget(this.fluidVelocity.write);
        this.bindTextureUnit(0, this.fluidVelocity.read.texture);
        gl.uniform1i(this.getUniform(progAttr, 'uVelocity'), 0);
        gl.uniform2f(this.getUniform(progAttr, 'uCenter'), attr.x, attr.y);
        gl.uniform1f(this.getUniform(progAttr, 'uStrength'), attr.strength);
        gl.uniform1f(this.getUniform(progAttr, 'uAspect'), aspect);
        gl.uniform1f(this.getUniform(progAttr, 'uDt'), dt);
        gl.uniform1f(this.getUniform(progAttr, 'uEncoded'), this.encodedFlag);
        gl.uniform1f(this.getUniform(progAttr, 'uVelScale'), VEL_SCALE);
        this.drawQuad();
        this.fluidVelocity.swap();
      }
    }

    // 3. Curl pass
    {
      const prog = this.useProgram('fluidCurl');
      this.bindTarget(this.fluidCurl);
      this.bindTextureUnit(0, this.fluidVelocity.read.texture);
      gl.uniform1i(this.getUniform(prog, 'uVelocity'), 0);
      gl.uniform2f(this.getUniform(prog, 'uTexelSize'), texelX, texelY);
      gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
      gl.uniform1f(this.getUniform(prog, 'uVelScale'), VEL_SCALE);
      gl.uniform1f(this.getUniform(prog, 'uCurlScale'), CURL_SCALE);
      this.drawQuad();
    }

    // 4. Vorticity confinement pass
    if (fp.curlStrength > 0.01) {
      const prog = this.useProgram('fluidVorticity');
      this.bindTarget(this.fluidVelocity.write);
      this.bindTextureUnit(0, this.fluidVelocity.read.texture);
      this.bindTextureUnit(1, this.fluidCurl.texture);
      gl.uniform1i(this.getUniform(prog, 'uVelocity'), 0);
      gl.uniform1i(this.getUniform(prog, 'uCurlTex'), 1);
      gl.uniform2f(this.getUniform(prog, 'uTexelSize'), texelX, texelY);
      gl.uniform1f(this.getUniform(prog, 'uCurlStrength'), fp.curlStrength);
      gl.uniform1f(this.getUniform(prog, 'uDt'), dt);
      gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
      gl.uniform1f(this.getUniform(prog, 'uVelScale'), VEL_SCALE);
      gl.uniform1f(this.getUniform(prog, 'uCurlScale'), CURL_SCALE);
      this.drawQuad();
      this.fluidVelocity.swap();
    }

    // 5. Divergence pass
    {
      const prog = this.useProgram('fluidDivergence');
      this.bindTarget(this.fluidDivergence);
      this.bindTextureUnit(0, this.fluidVelocity.read.texture);
      gl.uniform1i(this.getUniform(prog, 'uVelocity'), 0);
      gl.uniform2f(this.getUniform(prog, 'uTexelSize'), texelX, texelY);
      gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
      gl.uniform1f(this.getUniform(prog, 'uVelScale'), VEL_SCALE);
      gl.uniform1f(this.getUniform(prog, 'uDivScale'), DIV_SCALE);
      this.drawQuad();
    }

    // 6. Warm-start damp pressure
    {
      const prog = this.useProgram('fluidPressDamp');
      this.bindTarget(this.fluidPressure.write);
      this.bindTextureUnit(0, this.fluidPressure.read.texture);
      gl.uniform1i(this.getUniform(prog, 'uPressure'), 0);
      gl.uniform1f(this.getUniform(prog, 'uDamp'), 0.8);
      gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
      gl.uniform1f(this.getUniform(prog, 'uPressScale'), PRESS_SCALE);
      this.drawQuad();
      this.fluidPressure.swap();
    }

    // 7. Jacobi pressure projection iterations
    {
      const prog = this.useProgram('fluidPressJacobi');
      const iters = Math.max(4, Math.min(48, Math.round(fp.pressureIterations)));
      this.bindTextureUnit(1, this.fluidDivergence.texture);
      gl.uniform1i(this.getUniform(prog, 'uPressure'), 0);
      gl.uniform1i(this.getUniform(prog, 'uDivergence'), 1);
      gl.uniform2f(this.getUniform(prog, 'uTexelSize'), texelX, texelY);
      gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
      gl.uniform1f(this.getUniform(prog, 'uDivScale'), DIV_SCALE);
      gl.uniform1f(this.getUniform(prog, 'uPressScale'), PRESS_SCALE);

      for (let i = 0; i < iters; i++) {
        this.bindTarget(this.fluidPressure.write);
        this.bindTextureUnit(0, this.fluidPressure.read.texture);
        this.drawQuad();
        this.fluidPressure.swap();
      }
    }

    // 8. Gradient subtract (enforce divergence-free velocity field)
    {
      const prog = this.useProgram('fluidGradSub');
      this.bindTarget(this.fluidVelocity.write);
      this.bindTextureUnit(0, this.fluidVelocity.read.texture);
      this.bindTextureUnit(1, this.fluidPressure.read.texture);
      gl.uniform1i(this.getUniform(prog, 'uVelocity'), 0);
      gl.uniform1i(this.getUniform(prog, 'uPressure'), 1);
      gl.uniform2f(this.getUniform(prog, 'uTexelSize'), texelX, texelY);
      gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
      gl.uniform1f(this.getUniform(prog, 'uVelScale'), VEL_SCALE);
      gl.uniform1f(this.getUniform(prog, 'uPressScale'), PRESS_SCALE);
      this.drawQuad();
      this.fluidVelocity.swap();
    }

    // 9. Advect velocity
    {
      const prog = this.useProgram('fluidAdvectVel');
      this.bindTarget(this.fluidVelocity.write);
      this.bindTextureUnit(0, this.fluidVelocity.read.texture);
      gl.uniform1i(this.getUniform(prog, 'uVelocity'), 0);
      gl.uniform1f(this.getUniform(prog, 'uDt'), dt);
      gl.uniform1f(this.getUniform(prog, 'uAspect'), aspect);
      gl.uniform1f(this.getUniform(prog, 'uDissipation'), fp.velocityDissipation);
      gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
      gl.uniform1f(this.getUniform(prog, 'uVelScale'), VEL_SCALE);
      this.drawQuad();
      this.fluidVelocity.swap();
    }

    // 10. Advect dye
    {
      const prog = this.useProgram('fluidAdvectDye');
      this.bindTarget(this.fluidDye.write);
      this.bindTextureUnit(0, this.fluidVelocity.read.texture);
      this.bindTextureUnit(1, this.fluidDye.read.texture);
      gl.uniform1i(this.getUniform(prog, 'uVelocity'), 0);
      gl.uniform1i(this.getUniform(prog, 'uDye'), 1);
      gl.uniform1f(this.getUniform(prog, 'uDt'), dt);
      gl.uniform1f(this.getUniform(prog, 'uAspect'), aspect);
      gl.uniform1f(this.getUniform(prog, 'uDissipation'), fp.dyeDissipation);
      gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
      gl.uniform1f(this.getUniform(prog, 'uVelScale'), VEL_SCALE);
      this.drawQuad();
      this.fluidDye.swap();
    }
  }

  private renderFluidDisplay(): void {
    const gl = this.gl;
    if (!gl || !this.fluidDye || !this.bloomA || !this.bloomB || !this.paletteTex) return;

    const bloomIntensity = this.config.fluid.bloomIntensity;

    // Bloom prefilter & separable blur
    if (bloomIntensity > 0.005) {
      const pre = this.useProgram('fluidBloomPre');
      this.bindTarget(this.bloomA);
      this.bindTextureUnit(0, this.fluidDye.read.texture);
      this.bindTextureUnit(3, this.paletteTex);
      gl.uniform1i(this.getUniform(pre, 'uDye'), 0);
      gl.uniform1i(this.getUniform(pre, 'uPalette'), 3);
      gl.uniform1f(this.getUniform(pre, 'uEncoded'), this.encodedFlag);
      this.drawQuad();

      const blur = this.useProgram('blur');
      const bx = 1.0 / this.bloomA.width;
      const by = 1.0 / this.bloomA.height;
      gl.uniform1i(this.getUniform(blur, 'uTexture'), 0);
      gl.uniform2f(this.getUniform(blur, 'uTexelSize'), bx, by);

      for (let pass = 0; pass < 2; pass++) {
        this.bindTarget(this.bloomB);
        this.bindTextureUnit(0, this.bloomA.texture);
        gl.uniform2f(this.getUniform(blur, 'uDirection'), 1.25, 0.0);
        this.drawQuad();

        this.bindTarget(this.bloomA);
        this.bindTextureUnit(0, this.bloomB.texture);
        gl.uniform2f(this.getUniform(blur, 'uDirection'), 0.0, 1.25);
        this.drawQuad();
      }
    } else {
      this.clearTarget(this.bloomA, 0, 0, 0, 1);
    }

    // Final fluid composite to screen
    const disp = this.useProgram('fluidDisplay');
    this.bindTarget(null);
    this.bindTextureUnit(0, this.fluidDye.read.texture);
    this.bindTextureUnit(1, this.bloomA.texture);
    this.bindTextureUnit(3, this.paletteTex);
    gl.uniform1i(this.getUniform(disp, 'uDye'), 0);
    gl.uniform1i(this.getUniform(disp, 'uBloom'), 1);
    gl.uniform1i(this.getUniform(disp, 'uPalette'), 3);
    gl.uniform2f(
      this.getUniform(disp, 'uTexelSize'),
      1.0 / this.fluidDye.width,
      1.0 / this.fluidDye.height,
    );
    gl.uniform1f(this.getUniform(disp, 'uBloomIntensity'), bloomIntensity);
    gl.uniform1f(this.getUniform(disp, 'uEncoded'), this.encodedFlag);
    this.drawQuad();
  }

  // ---------------------------------------------------------------------------
  // Mode 2: Gray-Scott Reaction-Diffusion Passes
  // ---------------------------------------------------------------------------

  private applyReactionBrush(x: number, y: number, radius: number, brushMode: number): void {
    const gl = this.gl;
    if (!gl || !this.reactionFbo) return;

    const prog = this.useProgram('reactionBrush');
    this.bindTarget(this.reactionFbo.write);
    this.bindTextureUnit(0, this.reactionFbo.read.texture);
    gl.uniform1i(this.getUniform(prog, 'uState'), 0);
    gl.uniform2f(this.getUniform(prog, 'uPoint'), x, y);
    gl.uniform1f(this.getUniform(prog, 'uRadius'), radius);
    gl.uniform1f(this.getUniform(prog, 'uAspect'), this.getAspect());
    gl.uniform1i(this.getUniform(prog, 'uBrushMode'), brushMode);
    gl.uniform1f(this.getUniform(prog, 'uSeedPhase'), this.simTime * 2.4 + x * 11.0);
    gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
    this.drawQuad();
    this.reactionFbo.swap();
  }

  private stepReactionSubsteps(steps: number): void {
    const gl = this.gl;
    if (!gl || !this.reactionFbo) return;

    const rp = this.config.reaction;
    // Enforce CFL stability even at maximum diffU (1.5)
    const maxDiff = Math.max(rp.diffU, rp.diffV, 0.5);
    const stableDt = Math.min(0.92, 0.88 / maxDiff);

    const prog = this.useProgram('reactionStep');
    gl.uniform1i(this.getUniform(prog, 'uState'), 0);
    gl.uniform2f(
      this.getUniform(prog, 'uTexelSize'),
      1.0 / this.reactionFbo.width,
      1.0 / this.reactionFbo.height,
    );
    gl.uniform1f(this.getUniform(prog, 'uFeed'), rp.feedRate);
    gl.uniform1f(this.getUniform(prog, 'uKill'), rp.killRate);
    gl.uniform1f(this.getUniform(prog, 'uDiffU'), rp.diffU);
    gl.uniform1f(this.getUniform(prog, 'uDiffV'), rp.diffV);
    gl.uniform1f(this.getUniform(prog, 'uDt'), stableDt);
    gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);

    for (let i = 0; i < steps; i++) {
      this.bindTarget(this.reactionFbo.write);
      this.bindTextureUnit(0, this.reactionFbo.read.texture);
      this.drawQuad();
      this.reactionFbo.swap();
    }
  }

  private renderReactionDisplay(): void {
    const gl = this.gl;
    if (!gl || !this.reactionFbo || !this.paletteTex) return;

    const prog = this.useProgram('reactionDisplay');
    this.bindTarget(null);
    this.bindTextureUnit(0, this.reactionFbo.read.texture);
    this.bindTextureUnit(3, this.paletteTex);
    gl.uniform1i(this.getUniform(prog, 'uState'), 0);
    gl.uniform1i(this.getUniform(prog, 'uPalette'), 3);
    gl.uniform2f(
      this.getUniform(prog, 'uGridSize'),
      this.reactionFbo.width,
      this.reactionFbo.height,
    );
    gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
    this.drawQuad();
  }

  // ---------------------------------------------------------------------------
  // Mode 3: 2D Shallow-Water Wave Tank Passes
  // ---------------------------------------------------------------------------

  private applyWaveBrush(
    x: number,
    y: number,
    radius: number,
    amplitude: number,
    brushMode: number,
  ): void {
    const gl = this.gl;
    if (!gl || !this.waveFbo) return;

    const prog = this.useProgram('waveBrush');
    this.bindTarget(this.waveFbo.write);
    this.bindTextureUnit(0, this.waveFbo.read.texture);
    gl.uniform1i(this.getUniform(prog, 'uState'), 0);
    gl.uniform2f(this.getUniform(prog, 'uPoint'), x, y);
    gl.uniform1f(this.getUniform(prog, 'uRadius'), radius);
    gl.uniform1f(this.getUniform(prog, 'uAspect'), this.getAspect());
    gl.uniform1f(this.getUniform(prog, 'uAmplitude'), amplitude);
    gl.uniform1i(this.getUniform(prog, 'uBrushMode'), brushMode);
    gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
    this.drawQuad();
    this.waveFbo.swap();
  }

  private stepWavesFrame(dt: number): void {
    const wp = this.config.waves;
    if (wp.autoRain) {
      this.rainCooldown -= dt;
      if (this.rainCooldown <= 0) {
        const rx = 0.1 + this.nextRandom() * 0.8;
        const ry = 0.1 + this.nextRandom() * 0.8;
        const sign = this.nextRandom() > 0.35 ? 1 : -1;
        const rad = wp.dropRadius * (0.75 + this.nextRandom() * 0.65);
        this.applyWaveBrush(rx, ry, rad, sign * (0.48 + this.nextRandom() * 0.36), 0);
        this.rainCooldown = 0.32 + this.nextRandom() * 0.45;
      }
    }

    if (this.config.attractors.length > 0) {
      const coherentWave = Math.sin(this.simTime * 8.5) * 0.34;
      for (const attr of this.config.attractors) {
        const amp = coherentWave * Math.min(1.5, Math.abs(attr.strength));
        this.applyWaveBrush(attr.x, attr.y, Math.max(0.014, wp.dropRadius * 0.9), amp, 0);
      }
    }

    const substeps = Math.max(1, Math.min(4, Math.round(1.4 * this.config.timeScale)));
    this.stepWaveSubsteps(substeps);
  }

  private stepWaveSubsteps(steps: number): void {
    const gl = this.gl;
    if (!gl || !this.waveFbo) return;

    const wp = this.config.waves;
    const prog = this.useProgram('waveStep');
    gl.uniform1i(this.getUniform(prog, 'uState'), 0);
    gl.uniform2f(
      this.getUniform(prog, 'uTexelSize'),
      1.0 / this.waveFbo.width,
      1.0 / this.waveFbo.height,
    );
    gl.uniform1f(this.getUniform(prog, 'uWaveSpeed'), wp.waveSpeed);
    gl.uniform1f(this.getUniform(prog, 'uDamping'), wp.damping);
    gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);

    for (let i = 0; i < steps; i++) {
      this.bindTarget(this.waveFbo.write);
      this.bindTextureUnit(0, this.waveFbo.read.texture);
      this.drawQuad();
      this.waveFbo.swap();
    }
  }

  private renderWaveDisplay(): void {
    const gl = this.gl;
    if (!gl || !this.waveFbo || !this.paletteTex) return;

    const prog = this.useProgram('waveDisplay');
    this.bindTarget(null);
    this.bindTextureUnit(0, this.waveFbo.read.texture);
    this.bindTextureUnit(3, this.paletteTex);
    gl.uniform1i(this.getUniform(prog, 'uState'), 0);
    gl.uniform1i(this.getUniform(prog, 'uPalette'), 3);
    gl.uniform2f(
      this.getUniform(prog, 'uGridSize'),
      this.waveFbo.width,
      this.waveFbo.height,
    );
    gl.uniform1f(this.getUniform(prog, 'uCausticStrength'), this.config.waves.causticStrength);
    gl.uniform1f(this.getUniform(prog, 'uTime'), this.simTime);
    gl.uniform1f(this.getUniform(prog, 'uEncoded'), this.encodedFlag);
    this.drawQuad();
  }

  // ---------------------------------------------------------------------------
  // Mode 4: GPU-Rendered 60K–100K Particle Physics & Trail Persistence
  // ---------------------------------------------------------------------------

  private applyParticlePointer(
    nx: number,
    ny: number,
    dx: number,
    dy: number,
    brushMode: number,
  ): void {
    const aspect = this.getAspect();
    const targetX = (nx * 2 - 1) * aspect;
    const targetY = ny * 2 - 1;
    const moveVx = dx * aspect * 22.0;
    const moveVy = dy * 22.0;
    const radius = 0.42;
    const radiusSq = radius * radius;
    const n = this.particleCount;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;

    for (let i = 0; i < n; i++) {
      const rx = px[i] - targetX;
      const ry = py[i] - targetY;
      const dSq = rx * rx + ry * ry;
      if (dSq >= radiusSq) continue;

      const dist = Math.sqrt(dSq) + 0.025;
      const w = 1.0 - dist / radius;
      const falloff = w * w;

      if (brushMode === 3) {
        vx[i] *= 1.0 - falloff * 0.65;
        vy[i] *= 1.0 - falloff * 0.65;
      } else if (brushMode === 1) {
        // Vortex whirlpool
        const tx = -ry / dist;
        const ty = rx / dist;
        vx[i] += (tx * 1.45 - (rx / dist) * 0.25) * falloff;
        vy[i] += (ty * 1.45 - (ry / dist) * 0.25) * falloff;
      } else if (brushMode === 2) {
        // Radial shockwave repel
        vx[i] += (rx / dist) * 1.8 * falloff;
        vy[i] += (ry / dist) * 1.8 * falloff;
      } else {
        // Drag & energized scatter
        vx[i] += (moveVx * 0.45 - (rx / dist) * 0.32) * falloff;
        vy[i] += (moveVy * 0.45 - (ry / dist) * 0.32) * falloff;
      }
    }
  }

  private stepParticles(dt: number): void {
    const pp = this.config.particles;
    const behavior = pp.behavior;
    const gravity = pp.gravity;
    const turb = pp.turbulence;
    const damping = Math.pow(pp.damping, dt * 60.0);
    const aspect = this.getAspect();
    const t = this.simTime;
    const n = this.particleCount;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;
    const attractors = this.config.attractors;
    const attrCount = attractors.length;

    if (behavior === 'boids') {
      this.boidsCount.fill(0);
      this.boidsSumX.fill(0);
      this.boidsSumY.fill(0);
      this.boidsSumVx.fill(0);
      this.boidsSumVy.fill(0);

      const invTwoAspect = 0.5 / aspect;
      for (let i = 0; i < n; i++) {
        const gx = Math.min(
          BOIDS_GRID_W - 1,
          Math.max(0, Math.floor((px[i] * invTwoAspect + 0.5) * BOIDS_GRID_W)),
        );
        const gy = Math.min(
          BOIDS_GRID_H - 1,
          Math.max(0, Math.floor((py[i] * 0.5 + 0.5) * BOIDS_GRID_H)),
        );
        const cell = gy * BOIDS_GRID_W + gx;
        this.boidsCount[cell] += 1;
        this.boidsSumX[cell] += px[i];
        this.boidsSumY[cell] += py[i];
        this.boidsSumVx[cell] += vx[i];
        this.boidsSumVy[cell] += vy[i];
      }

      const avgDensity = n / BOIDS_CELLS;
      for (let i = 0; i < n; i++) {
        let x = px[i];
        let y = py[i];
        let ux = vx[i];
        let uy = vy[i];

        const gx = Math.min(
          BOIDS_GRID_W - 1,
          Math.max(0, Math.floor((x * invTwoAspect + 0.5) * BOIDS_GRID_W)),
        );
        const gy = Math.min(
          BOIDS_GRID_H - 1,
          Math.max(0, Math.floor((y * 0.5 + 0.5) * BOIDS_GRID_H)),
        );
        const cell = gy * BOIDS_GRID_W + gx;
        const cnt = this.boidsCount[cell];

        if (cnt > 1) {
          const invC = 1.0 / cnt;
          const avgVx = this.boidsSumVx[cell] * invC;
          const avgVy = this.boidsSumVy[cell] * invC;
          const avgX = this.boidsSumX[cell] * invC;
          const avgY = this.boidsSumY[cell] * invC;

          // Alignment + cohesion
          ux += (avgVx - ux) * 2.2 * dt;
          uy += (avgVy - uy) * 2.2 * dt;
          const cohSign = cnt > avgDensity * 2.1 ? -1.4 : 0.75 * gravity;
          ux += (avgX - x) * cohSign * 2.4 * dt;
          uy += (avgY - y) * cohSign * 2.4 * dt;
        }

        // Gentle orbital flow + curl turbulence + attractor beacons
        ux += (-y * 0.32 + Math.cos(y * 3.1 + t * 1.1) * 0.45 * turb) * dt;
        uy += (x * 0.32 + Math.sin(x * 3.1 - t * 0.9) * 0.45 * turb) * dt;

        for (let a = 0; a < attrCount; a++) {
          const ax = (attractors[a].x * 2 - 1) * aspect - x;
          const ay = attractors[a].y * 2 - 1 - y;
          const ad2 = ax * ax + ay * ay + 0.08;
          const invAd = 1.0 / Math.sqrt(ad2);
          const pull = (attractors[a].strength * 0.42) * invAd;
          ux += (ax * invAd * pull - ay * invAd * pull * 0.6) * dt;
          uy += (ay * invAd * pull + ax * invAd * pull * 0.6) * dt;
        }

        // Soft containment near borders
        if (Math.abs(x) > aspect * 0.94) ux -= Math.sign(x) * 2.2 * dt;
        if (Math.abs(y) > 0.94) uy -= Math.sign(y) * 2.2 * dt;

        ux *= damping;
        uy *= damping;
        const spd = Math.hypot(ux, uy) + 1e-4;
        const targetMin = 0.28;
        const targetMax = 1.55;
        if (spd < targetMin) {
          const s = targetMin / spd;
          ux *= s;
          uy *= s;
        } else if (spd > targetMax) {
          const s = targetMax / spd;
          ux *= s;
          uy *= s;
        }

        x += ux * dt;
        y += uy * dt;
        if (x > aspect) x -= 2 * aspect;
        else if (x < -aspect) x += 2 * aspect;
        if (y > 1.0) y -= 2.0;
        else if (y < -1.0) y += 2.0;

        px[i] = x;
        py[i] = y;
        vx[i] = ux;
        vy[i] = uy;
      }
    } else if (behavior === 'galaxy') {
      const gScale = gravity * 0.48;
      const tScale = turb * 0.32;
      for (let i = 0; i < n; i++) {
        let x = px[i];
        let y = py[i];
        let ux = vx[i];
        let uy = vy[i];

        if (attrCount > 0) {
          for (let a = 0; a < attrCount; a++) {
            const ax = (attractors[a].x * 2 - 1) * aspect - x;
            const ay = attractors[a].y * 2 - 1 - y;
            const ad2 = ax * ax + ay * ay + 0.055;
            const invAd = 1.0 / Math.sqrt(ad2);
            const strength = attractors[a].strength * gScale * 0.65;
            const pull = strength / ad2;
            const swirl = 0.3 * strength * invAd;
            ux += (ax * invAd * pull - ay * invAd * swirl) * dt;
            uy += (ay * invAd * pull + ax * invAd * swirl) * dt;
          }
        } else {
          const r2 = x * x + y * y + 0.045;
          const invR = 1.0 / Math.sqrt(r2);
          const pull = gScale / r2;
          const swirl = 0.28 * gScale * invR;
          ux += (-x * invR * pull - y * invR * swirl) * dt;
          uy += (-y * invR * pull + x * invR * swirl) * dt;
        }

        // Subtle spiral-arm curl turbulence
        ux += Math.cos(y * 3.6 + t * 0.8) * tScale * dt;
        uy += Math.sin(x * 3.6 - t * 0.7) * tScale * dt;

        ux *= damping;
        uy *= damping;
        x += ux * dt;
        y += uy * dt;

        if (x > aspect * 1.15 || x < -aspect * 1.15 || y > 1.15 || y < -1.15) {
          const ang = this.pSeed[i] * Math.PI * 2 + t;
          const rad = 0.65 + this.pSeed[i] * 0.25;
          x = Math.cos(ang) * rad;
          y = Math.sin(ang) * rad;
          ux = -Math.sin(ang) * 0.6;
          uy = Math.cos(ang) * 0.6;
        }

        px[i] = x;
        py[i] = y;
        vx[i] = ux;
        vy[i] = uy;
      }
    } else if (behavior === 'vortex') {
      const c1x = -0.36 * aspect * Math.cos(t * 0.35);
      const c1y = -0.14 * Math.sin(t * 0.45);
      const c2x = -c1x;
      const c2y = -c1y;
      const gScale = gravity * 0.82;
      const tScale = turb * 0.35;

      for (let i = 0; i < n; i++) {
        let x = px[i];
        let y = py[i];
        let ux = vx[i];
        let uy = vy[i];

        const d1x = x - c1x;
        const d1y = y - c1y;
        const r1Sq = d1x * d1x + d1y * d1y + 0.035;
        const inv1 = 1.0 / r1Sq;

        const d2x = x - c2x;
        const d2y = y - c2y;
        const r2Sq = d2x * d2x + d2y * d2y + 0.035;
        const inv2 = 1.0 / r2Sq;

        // Twin counter-rotating Rankine vortices
        ux += ((-d1y * 0.55 - d1x * 0.22) * inv1 + (d2y * 0.55 - d2x * 0.22) * inv2) * gScale * dt;
        uy += ((d1x * 0.55 - d1y * 0.22) * inv1 + (-d2x * 0.55 - d2y * 0.22) * inv2) * gScale * dt;

        ux += Math.sin(y * 4.0 + t) * tScale * dt;
        uy += Math.cos(x * 4.0 - t) * tScale * dt;

        ux *= damping;
        uy *= damping;
        x += ux * dt;
        y += uy * dt;

        if (x > aspect) x -= 2 * aspect;
        else if (x < -aspect) x += 2 * aspect;
        if (y > 1.0) y -= 2.0;
        else if (y < -1.0) y += 2.0;

        px[i] = x;
        py[i] = y;
        vx[i] = ux;
        vy[i] = uy;
      }
    } else {
      // Curl noise divergence-free stream function
      const curlGain = 1.15 * turb;
      const pullGain = 0.22 * gravity;
      for (let i = 0; i < n; i++) {
        let x = px[i];
        let y = py[i];
        let ux = vx[i];
        let uy = vy[i];

        // Analytical curl of multi-octave trig stream function psi(x, y, t)
        const s1 = Math.sin(x * 2.4 + t * 0.55) * Math.cos(y * 2.4 - t * 0.45);
        const c1 = Math.cos(x * 2.4 + t * 0.55) * Math.sin(y * 2.4 - t * 0.45);
        const s2 = Math.sin((x + y) * 3.8 - t * 0.72);
        const c2 = Math.cos((x - y) * 3.8 + t * 0.61);

        const fx = (-2.4 * c1 + 1.4 * c2 + 0.9 * s2) * curlGain;
        const fy = (-2.4 * s1 + 1.4 * c2 - 0.9 * s2) * curlGain;

        ux += (fx - x * pullGain) * dt;
        uy += (fy - y * pullGain) * dt;

        for (let a = 0; a < attrCount; a++) {
          const ax = (attractors[a].x * 2 - 1) * aspect - x;
          const ay = attractors[a].y * 2 - 1 - y;
          const ad2 = ax * ax + ay * ay + 0.06;
          ux += ((ax * attractors[a].strength * 0.35) / ad2) * dt;
          uy += ((ay * attractors[a].strength * 0.35) / ad2) * dt;
        }

        ux *= damping;
        uy *= damping;
        x += ux * dt;
        y += uy * dt;

        if (x > aspect) x -= 2 * aspect;
        else if (x < -aspect) x += 2 * aspect;
        if (y > 1.0) y -= 2.0;
        else if (y < -1.0) y += 2.0;

        px[i] = x;
        py[i] = y;
        vx[i] = ux;
        vy[i] = uy;
      }
    }

    this.uploadParticleBuffer();
  }

  private uploadParticleBuffer(): void {
    const gl = this.gl;
    if (!gl || !this.particleVbo) return;

    const aspect = this.getAspect();
    const invAspect = 1.0 / aspect;
    const n = this.particleCount;
    const px = this.px;
    const py = this.py;
    const vx = this.vx;
    const vy = this.vy;
    const seed = this.pSeed;
    const data = this.particleVertexData;

    for (let i = 0; i < n; i++) {
      const idx = i * 4;
      data[idx] = px[i] * invAspect;
      data[idx + 1] = py[i];
      const spd = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
      data[idx + 2] = spd < 1.8 ? spd * 0.555 : 1.0;
      data[idx + 3] = seed[i];
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  private renderParticlesToTrail(): void {
    const gl = this.gl;
    if (!gl || !this.trailFbo || !this.particleVao || !this.paletteTex) return;

    const pp = this.config.particles;
    const decay = Math.max(0.55, Math.min(0.985, 1.0 - pp.trailFade));

    // 1. Fade previous trail into write FBO
    const fadeProg = this.useProgram('trailFade');
    this.bindTarget(this.trailFbo.write);
    this.bindTextureUnit(0, this.trailFbo.read.texture);
    gl.uniform1i(this.getUniform(fadeProg, 'uTexture'), 0);
    gl.uniform1f(this.getUniform(fadeProg, 'uDecay'), decay);
    this.drawQuad();

    // 2. Additive-blend glowing point sprites into write FBO
    const ptProg = this.useProgram('particlePoints');
    this.bindTextureUnit(3, this.paletteTex);
    gl.uniform1i(this.getUniform(ptProg, 'uPalette'), 3);
    gl.uniform1f(this.getUniform(ptProg, 'uPointSize'), pp.pointSize);
    gl.uniform1f(this.getUniform(ptProg, 'uDpr'), Math.min(window.devicePixelRatio || 1, 2));
    // Auto-balance additive brightness across 8K..100K particle densities
    const densityScale = Math.sqrt(32000 / Math.max(4000, this.particleCount));
    const brightness = Math.max(0.09, Math.min(0.42, 0.22 * densityScale));
    gl.uniform1f(this.getUniform(ptProg, 'uBrightness'), brightness);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.bindVertexArray(this.particleVao);
    gl.drawArrays(gl.POINTS, 0, this.particleCount);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);

    this.trailFbo.swap();
  }

  private renderParticleDisplay(): void {
    const gl = this.gl;
    if (!gl || !this.trailFbo || !this.paletteTex) return;

    const disp = this.useProgram('particleDisplay');
    this.bindTarget(null);
    this.bindTextureUnit(0, this.trailFbo.read.texture);
    this.bindTextureUnit(3, this.paletteTex);
    gl.uniform1i(this.getUniform(disp, 'uTrails'), 0);
    gl.uniform1i(this.getUniform(disp, 'uPalette'), 3);
    this.drawQuad();
  }
}
