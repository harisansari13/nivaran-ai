import React, { useEffect, useMemo, useRef, useState } from "react";

interface VelourBolsterProps {
  text: string;
  fabric?: string;
  textColor?: string;
  width?: number;
  height?: number;
  radius?: number;
  loading?: boolean;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  type?: "button" | "submit" | "reset";
  className?: string;
}

// Smooth plush cloth lattice & bolster physics constants
const GRID_PITCH = 0.05;
const MAX_COLS = 160;
const MAX_ROWS = 96;
const CLOTH_TX = 3.2;
const CLOTH_TY = 1.6;
const MARGIN = 0.55;
const REST_PUFF = 0.38;
const DOME_H = 0.22;
const HOVER_GROW = 0.075;
const SWELL_XY = 0.34;
const SWELL_Z = 0.32;
const PRESS_Z = 0.38;
const FOLD_DRIFT = 0.48;
const DRIFT_RATE = 5.0;
const IDLE_DIVISOR = 2;
const TEXT_SIZE = 0.48;

const VERTEX_SHADER = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_canvasHalf;
uniform vec2 u_btnPx;
uniform vec2 uHalf;
uniform float uRad;
uniform vec2 u_gridOrigin;
uniform vec2 u_gridSpan;
uniform vec3 uFabric;
uniform vec3 uTextColor;
uniform float uInflate;
uniform float uHover;
uniform float uPress;
uniform vec2 uPointer;
uniform vec4 uLook; // x: nap, y: pile, z: wrinkles, w: sheen
uniform float uFuzz;
uniform float uHem;
uniform float uTime;
uniform sampler2D uCloth;
uniform sampler2D uText;

float sdRR(vec2 p, vec2 b, float r) {
  vec2 d = abs(p) - b + vec2(r);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbmSoft(vec2 p) {
  float s = 0.0;
  float a = 0.52;
  mat2 m = mat2(0.92, -0.39, 0.39, 0.92);
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = m * p * 1.9 + vec2(2.3, 1.1);
    a *= 0.5;
  }
  return s;
}

vec4 sampleCloth(vec2 q) {
  vec2 uv = (q - u_gridOrigin) / u_gridSpan;
  return texture(uCloth, clamp(uv, 0.002, 0.998));
}

float surfaceHeight(vec2 q, vec4 D, float e, float wr) {
  float domeScale = 1.0 + 0.24 * uHover - 0.28 * uPress;
  float dome = ${DOME_H.toFixed(3)} * domeScale * pow(sin(clamp(e, 0.0, 1.0) * 1.5707963), 0.56);
  float hemTuck = -0.022 * exp(-e * uHem) * smoothstep(0.0, 0.025, e);

  // Smooth undulating velvet folds (zero harsh zebra stripes)
  vec2 fc = vec2(q.x * 1.45, q.y * 3.8) + vec2(D.x * 2.2, D.y * 2.6);
  fc.y += sin(q.x * 1.35 + uTime * 0.22 + D.z * 1.6) * 0.35;
  float wave = sin(fc.y * 2.1 + fbmSoft(fc * 0.85) * 2.2);
  float ripple = fbmSoft(fc * 1.15 + vec2(D.w * 0.9, -D.z * 0.6));
  float softFold = 0.45 * wave + 0.55 * (ripple - 0.5);

  return dome + D.z * 0.28 + hemTuck - softFold * wr * 1.4;
}

void main() {
  vec2 q = (v_uv * 2.0 - 1.0) * u_canvasHalf;

  vec4 D = sampleCloth(q);
  float grow = ${HOVER_GROW.toFixed(3)} * uHover - 0.025 * uPress;
  vec2 halfGrown = uHalf + vec2(grow * 0.65, grow * 0.55);
  float radGrown = uRad + grow * 0.55;

  vec2 qShape = q - D.xy * 0.20;
  float d = sdRR(qShape, halfGrown, radGrown);

  // Tightly bounded contact shadow directly beneath pill (+y is up in GL)
  float dSh = max(sdRR(q + vec2(0.0, 0.045 + 0.03 * uInflate), uHalf, uRad), 0.0);
  float shadow = 0.22 * exp(-dSh / 0.04) * smoothstep(0.18, 0.0, dSh);

  float pxSize = 2.0 * u_canvasHalf.y / max(u_btnPx.y, 1.0);
  float aa = max(pxSize * 1.1, 0.008);
  float fuzzNoise = (vnoise(q * 36.0 + D.xy * 10.0) - 0.5) * uFuzz * pxSize * 1.5;
  float cover = 1.0 - smoothstep(-aa, aa, d + fuzzNoise * smoothstep(0.04, 0.0, abs(d)));

  if (cover <= 0.001 && shadow <= 0.001) {
    outColor = vec4(0.0);
    return;
  }

  float e = max(0.0, -d);
  float wr = uLook.z * (0.004 + 0.012 * max(uInflate - 0.35, 0.0) + 0.024 * D.w) * smoothstep(0.0, 0.08, e);

  float eps = 0.016;
  vec4 Dx = sampleCloth(q + vec2(eps, 0.0));
  vec4 Dy = sampleCloth(q + vec2(0.0, eps));
  float ex = max(0.0, -sdRR(q + vec2(eps, 0.0) - Dx.xy * 0.20, halfGrown, radGrown));
  float ey = max(0.0, -sdRR(q + vec2(0.0, eps) - Dy.xy * 0.20, halfGrown, radGrown));
  float wrX = uLook.z * (0.004 + 0.012 * max(uInflate - 0.35, 0.0) + 0.024 * Dx.w) * smoothstep(0.0, 0.08, ex);
  float wrY = uLook.z * (0.004 + 0.012 * max(uInflate - 0.35, 0.0) + 0.024 * Dy.w) * smoothstep(0.0, 0.08, ey);

  float hC = surfaceHeight(q, D, e, wr);
  float hX = surfaceHeight(q + vec2(eps, 0.0), Dx, ex, wrX);
  float hY = surfaceHeight(q + vec2(0.0, eps), Dy, ey, wrY);

  vec3 N = normalize(vec3((hC - hX) / eps, (hC - hY) / eps, 0.70));

  float napDir = vnoise(q * vec2(16.0, 36.0) + D.xy * 12.0);
  float napFine = vnoise(q * vec2(52.0, 76.0) - D.xy * 14.0);
  vec3 napPerturb = vec3((napDir - 0.5) * 0.14 * uLook.x, (napFine - 0.5) * 0.16 * uLook.y, 0.0);
  N = normalize(N + napPerturb * smoothstep(0.0, 0.14, e));

  vec3 L = normalize(vec3(-0.26 + 0.26 * uPointer.x * uHover, 0.64 + 0.22 * uPointer.y * uHover, 0.72));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  float diff = max(dot(N, L), 0.0);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndv, 2.2);
  float spec = pow(max(dot(N, H), 0.0), 14.0);
  float pileSheen = pow(max(dot(reflect(-V, N), L), 0.0), 2.8) * uLook.w;

  // Capped fold valley darkening at max 0.22 so Forest Emerald stays plush & uniform
  float valleyDarken = min(0.22, 0.22 * (1.0 - smoothstep(0.25, 0.78, diff)));
  vec3 foldValley = uFabric * (1.0 - valleyDarken);
  vec3 midVelour = uFabric * vec3(1.02, 1.04, 1.0);
  vec3 crestVelour = min(uFabric * vec3(1.28, 1.32, 1.16) + vec3(0.04, 0.07, 0.03), vec3(0.96));
  vec3 rimHighlight = min(uFabric * vec3(1.45, 1.50, 1.28) + vec3(0.10, 0.14, 0.08), vec3(1.0));

  vec3 surfCol = mix(foldValley, midVelour, smoothstep(0.12, 0.62, diff));
  surfCol = mix(surfCol, crestVelour, smoothstep(0.58, 0.96, diff + 0.12 * D.w + 0.14 * pileSheen));
  surfCol += rimHighlight * fresnel * (0.28 + 0.14 * uLook.w + 0.14 * uHover);
  surfCol += vec3(0.90, 1.0, 0.94) * spec * (0.20 + 0.12 * uHover) * uLook.w;

  float hemShade = mix(0.82, 1.0, smoothstep(0.0, 0.11, e));
  surfCol *= hemShade;

  // Razor-sharp flock-ink text sampling with smoothstep(0.02, 0.14, nz.g)
  vec2 textPlaneQ = q - D.xy * 0.36 - vec2(0.0, D.z * 0.03);
  vec2 textUv = textPlaneQ / (2.0 * uHalf) + 0.5;
  float inTextBox = step(0.0, textUv.x) * step(textUv.x, 1.0) * step(0.0, textUv.y) * step(textUv.y, 1.0);
  vec4 nz = texture(uText, clamp(textUv, 0.0, 1.0));
  float textAlpha = smoothstep(0.02, 0.14, nz.g) * inTextBox;

  vec2 textShadowUv = (textPlaneQ + vec2(0.0, 0.014)) / (2.0 * uHalf) + 0.5;
  float textShadow = smoothstep(0.04, 0.22, texture(uText, clamp(textShadowUv, 0.0, 1.0)).g) * inTextBox;
  surfCol *= 1.0 - 0.14 * textShadow * (1.0 - textAlpha);

  vec3 flockLit = uTextColor * (0.95 + 0.05 * diff);
  surfCol = mix(surfCol, flockLit, textAlpha);

  float glow = 0.0;
  vec3 rgb = surfCol + glow;
  if (cover > 0.001) {
    float nDither = hash21(gl_FragCoord.xy) - 0.5;
    vec3 dither = vec3(nDither) * (1.0 - textAlpha * 0.9) * cover / 255.0;
    rgb = clamp(rgb + dither, 0.0, 1.0);
  }

  outColor = vec4(rgb * cover, clamp(cover + (1.0 - cover) * shadow, 0.0, 1.0));
}
`;

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0.165, 0.514, 0.373];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

const f32View = new Float32Array(1);
const u32View = new Uint32Array(f32View.buffer);
function floatToHalf(val: number): number {
  f32View[0] = val;
  const x = u32View[0];
  const sign = (x >>> 16) & 0x8000;
  let mantissa = x & 0x007fffff;
  let exp = (x >>> 23) & 0xff;
  if (exp === 0xff) {
    return sign | 0x7c00 | (mantissa ? 1 : 0);
  }
  exp = exp - 127 + 15;
  if (exp >= 31) {
    return sign | 0x7c00;
  }
  if (exp <= 0) {
    if (exp < -10) return sign;
    mantissa = (mantissa | 0x00800000) >>> (1 - exp);
    return sign | (mantissa >>> 13);
  }
  return sign | (exp << 10) | (mantissa >>> 13);
}

function sdRoundedPillJS(x: number, y: number, hx: number, hy: number, r: number): number {
  const dx = Math.abs(x) - hx + r;
  const dy = Math.abs(y) - hy + r;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn("VelourBolster shader compile error:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function shouldUseLiteButton(): boolean {
  if (typeof window === "undefined") return false;
  if (window.innerWidth < 768 || window.matchMedia?.("(max-width: 767px)")?.matches) {
    return true;
  }
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
    return true;
  }
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.hardwareConcurrency === "number" &&
    navigator.hardwareConcurrency > 0 &&
    navigator.hardwareConcurrency <= 4
  ) {
    return true;
  }
  return false;
}

export default function VelourBolster({
  text,
  fabric = "#0D7A5F",
  textColor = "#FFFFFF",
  width = 260,
  height = 64,
  radius = 32,
  loading = false,
  disabled = false,
  onClick,
  type = "button",
  className = "",
}: VelourBolsterProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textTexRef = useRef<{
    draw: () => void;
  }>({ draw: () => {} });
  const wakeRef = useRef<() => void>(() => {});

  const [webglReady, setWebglReady] = useState(() => !shouldUseLiteButton());
  const [isPressed, setIsPressed] = useState(false);

  const fabricRgb = useMemo(() => hexToRgb01(fabric), [fabric]);
  const textRgb = useMemo(() => hexToRgb01(textColor), [textColor]);

  const stateRef = useRef({
    btnW: width,
    btnH: height,
    hoverTarget: 0,
    hoverCurr: 0,
    inflateCurr: REST_PUFF,
    pressTarget: 0,
    pressCurr: 0,
    ptrTargetX: 0,
    ptrTargetY: 0,
    ptrCurrX: 0,
    ptrCurrY: 0,
    ptrVelX: 0,
    ptrVelY: 0,
    loading,
    disabled,
    visible: true,
    reducedMotion: false,
    frameTick: 0,
    needsRender: true,
    lost: false,
  });

  useEffect(() => {
    stateRef.current.loading = loading;
    stateRef.current.disabled = disabled;
    if (loading) {
      stateRef.current.hoverTarget = 0;
      stateRef.current.pressTarget = 0;
    }
    stateRef.current.needsRender = true;
    wakeRef.current();
  }, [loading, disabled]);

  useEffect(() => {
    textTexRef.current.draw();
    stateRef.current.needsRender = true;
    wakeRef.current();
  }, [text, textColor, width, height]);

  useEffect(() => {
    const syncCapability = () => {
      const nextReady = !shouldUseLiteButton();
      setWebglReady((prev) => (prev === nextReady ? prev : nextReady));
    };
    const mqReduce = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    window.addEventListener("resize", syncCapability, { passive: true });
    mqReduce?.addEventListener?.("change", syncCapability);
    return () => {
      window.removeEventListener("resize", syncCapability);
      mqReduce?.removeEventListener?.("change", syncCapability);
    };
  }, []);

  useEffect(() => {
    if (!webglReady) return;
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    stateRef.current.reducedMotion = Boolean(mq.matches);
    const handleMq = (e: MediaQueryListEvent) => {
      stateRef.current.reducedMotion = Boolean(e.matches);
      stateRef.current.needsRender = true;
      wake();
    };
    mq.addEventListener("change", handleMq);

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: "high-performance",
      });
    } catch (err) {
      console.warn("VelourBolster WebGL2 init error:", err);
      gl = null;
    }

    if (!gl) {
      setWebglReady(false);
      mq.removeEventListener("change", handleMq);
      return;
    }

    const glCtx = gl;
    let running = true;
    let rafId = 0;
    let program: WebGLProgram | null = null;
    let vs: WebGLShader | null = null;
    let fs: WebGLShader | null = null;
    let buf: WebGLBuffer | null = null;
    let clothTexture: WebGLTexture | null = null;
    let textTexture: WebGLTexture | null = null;

    let cols = 64;
    let rows = 32;
    let gridOriginX = -3.3;
    let gridOriginY = -1.15;
    let gridSpanX = 6.6;
    let gridSpanY = 2.3;
    let dxArr = new Float32Array(cols * rows);
    let dyArr = new Float32Array(cols * rows);
    let dzArr = new Float32Array(cols * rows);
    let vxArr = new Float32Array(cols * rows);
    let vyArr = new Float32Array(cols * rows);
    let vzArr = new Float32Array(cols * rows);
    let edgeArr = new Float32Array(cols * rows);
    let halfPack = new Uint16Array(cols * rows * 4);

    let locPos = -1;
    let uCanvasHalf: WebGLUniformLocation | null = null;
    let uBtnPx: WebGLUniformLocation | null = null;
    let uHalfLoc: WebGLUniformLocation | null = null;
    let uRadLoc: WebGLUniformLocation | null = null;
    let uGridOriginLoc: WebGLUniformLocation | null = null;
    let uGridSpanLoc: WebGLUniformLocation | null = null;
    let uFabricLoc: WebGLUniformLocation | null = null;
    let uTextColorLoc: WebGLUniformLocation | null = null;
    let uInflateLoc: WebGLUniformLocation | null = null;
    let uHoverLoc: WebGLUniformLocation | null = null;
    let uPressLoc: WebGLUniformLocation | null = null;
    let uPointerLoc: WebGLUniformLocation | null = null;
    let uLookLoc: WebGLUniformLocation | null = null;
    let uFuzzLoc: WebGLUniformLocation | null = null;
    let uHemLoc: WebGLUniformLocation | null = null;
    let uTimeLoc: WebGLUniformLocation | null = null;
    let uClothLoc: WebGLUniformLocation | null = null;
    let uTextLoc: WebGLUniformLocation | null = null;

    const textCanvas = document.createElement("canvas");

    const rebuildLattice = (btnW: number, btnH: number) => {
      const halfX = btnW / Math.max(btnH, 1);
      const halfY = 1.0;
      const uRad = Math.min((2 * radius) / Math.max(btnH, 1), halfX, 1.0);
      const pad = 0.15;
      gridOriginX = -halfX - pad;
      gridOriginY = -halfY - pad;
      gridSpanX = (halfX + pad) * 2;
      gridSpanY = (halfY + pad) * 2;
      cols = Math.min(MAX_COLS, Math.max(24, Math.ceil(gridSpanX / GRID_PITCH) + 1));
      rows = Math.min(MAX_ROWS, Math.max(16, Math.ceil(gridSpanY / GRID_PITCH) + 1));
      const count = cols * rows;
      dxArr = new Float32Array(count);
      dyArr = new Float32Array(count);
      dzArr = new Float32Array(count);
      vxArr = new Float32Array(count);
      vyArr = new Float32Array(count);
      vzArr = new Float32Array(count);
      edgeArr = new Float32Array(count);
      halfPack = new Uint16Array(count * 4);

      for (let j = 0; j < rows; j++) {
        const y = gridOriginY + (j / (rows - 1)) * gridSpanY;
        for (let i = 0; i < cols; i++) {
          const x = gridOriginX + (i / (cols - 1)) * gridSpanX;
          const d = sdRoundedPillJS(x, y, halfX, halfY, uRad);
          edgeArr[j * cols + i] = Math.max(0, -d);
        }
      }
    };

    const drawTextTexture = () => {
      if (!running || stateRef.current.lost || !textTexture) return;
      const btnW = Math.max(160, stateRef.current.btnW);
      const btnH = Math.max(48, stateRef.current.btnH);
      const scale = 2;
      textCanvas.width = Math.round(btnW * scale);
      textCanvas.height = Math.round(btnH * scale);
      const ctx = textCanvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, textCanvas.width, textCanvas.height);
      const pxPerUnit = btnH * scale * 0.5;
      const fontPx = Math.round(TEXT_SIZE * pxPerUnit);
      const label = (text || "REVIEW & SUBMIT").toUpperCase();

      ctx.fillStyle = "#ffffff";
      ctx.font = `800 ${fontPx}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if ("letterSpacing" in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(
          fontPx * 0.03
        ).toFixed(2)}px`;
      }
      ctx.fillText(label, textCanvas.width * 0.5, textCanvas.height * 0.5 + 1);

      glCtx.activeTexture(glCtx.TEXTURE1);
      glCtx.bindTexture(glCtx.TEXTURE_2D, textTexture);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.LINEAR);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.LINEAR);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
      glCtx.pixelStorei(glCtx.UNPACK_FLIP_Y_WEBGL, true);
      glCtx.pixelStorei(glCtx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      glCtx.texImage2D(
        glCtx.TEXTURE_2D,
        0,
        glCtx.RGBA,
        glCtx.RGBA,
        glCtx.UNSIGNED_BYTE,
        textCanvas
      );
      glCtx.pixelStorei(glCtx.UNPACK_FLIP_Y_WEBGL, false);
    };

    const initResources = (): boolean => {
      vs = compileShader(glCtx, glCtx.VERTEX_SHADER, VERTEX_SHADER);
      fs = compileShader(glCtx, glCtx.FRAGMENT_SHADER, FRAGMENT_SHADER);
      if (!vs || !fs) return false;

      program = glCtx.createProgram();
      if (!program) return false;
      glCtx.attachShader(program, vs);
      glCtx.attachShader(program, fs);
      glCtx.linkProgram(program);
      if (!glCtx.getProgramParameter(program, glCtx.LINK_STATUS)) {
        console.warn("VelourBolster link error:", glCtx.getProgramInfoLog(program));
        return false;
      }

      buf = glCtx.createBuffer();
      glCtx.bindBuffer(glCtx.ARRAY_BUFFER, buf);
      glCtx.bufferData(
        glCtx.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        glCtx.STATIC_DRAW
      );

      clothTexture = glCtx.createTexture();
      glCtx.activeTexture(glCtx.TEXTURE0);
      glCtx.bindTexture(glCtx.TEXTURE_2D, clothTexture);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.LINEAR);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.LINEAR);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);

      textTexture = glCtx.createTexture();

      locPos = glCtx.getAttribLocation(program, "a_pos");
      uCanvasHalf = glCtx.getUniformLocation(program, "u_canvasHalf");
      uBtnPx = glCtx.getUniformLocation(program, "u_btnPx");
      uHalfLoc = glCtx.getUniformLocation(program, "uHalf");
      uRadLoc = glCtx.getUniformLocation(program, "uRad");
      uGridOriginLoc = glCtx.getUniformLocation(program, "u_gridOrigin");
      uGridSpanLoc = glCtx.getUniformLocation(program, "u_gridSpan");
      uFabricLoc = glCtx.getUniformLocation(program, "uFabric");
      uTextColorLoc = glCtx.getUniformLocation(program, "uTextColor");
      uInflateLoc = glCtx.getUniformLocation(program, "uInflate");
      uHoverLoc = glCtx.getUniformLocation(program, "uHover");
      uPressLoc = glCtx.getUniformLocation(program, "uPress");
      uPointerLoc = glCtx.getUniformLocation(program, "uPointer");
      uLookLoc = glCtx.getUniformLocation(program, "uLook");
      uFuzzLoc = glCtx.getUniformLocation(program, "uFuzz");
      uHemLoc = glCtx.getUniformLocation(program, "uHem");
      uTimeLoc = glCtx.getUniformLocation(program, "uTime");
      uClothLoc = glCtx.getUniformLocation(program, "uCloth");
      uTextLoc = glCtx.getUniformLocation(program, "uText");
      return true;
    };

    if (!initResources()) {
      setWebglReady(false);
      mq.removeEventListener("change", handleMq);
      return;
    }

    textTexRef.current = { draw: drawTextTexture };

    const syncSize = () => {
      if (!running || stateRef.current.lost) return;
      const rect = wrapper.getBoundingClientRect();
      const btnW = Math.max(180, Math.round(rect.width || width));
      const btnH = height;
      stateRef.current.btnW = btnW;
      stateRef.current.btnH = btnH;

      const marginPx = Math.round(MARGIN * (btnH * 0.5));
      const cw = btnW + marginPx * 2;
      const ch = btnH + marginPx * 2;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      canvas.style.width = `${cw}px`;
      canvas.style.height = `${ch}px`;
      canvas.style.left = `${-marginPx}px`;
      canvas.style.top = `${-marginPx}px`;

      glCtx.viewport(0, 0, canvas.width, canvas.height);
      rebuildLattice(btnW, btnH);
      drawTextTexture();
      stateRef.current.needsRender = true;
      wake();
    };

    const clothPoint = (clientX: number, clientY: number) => {
      const rect = wrapper.getBoundingClientRect();
      const st = stateRef.current;
      if (rect.width <= 0 || rect.height <= 0) {
        return { inside: false, normX: 0, normY: 0 };
      }
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const halfH = rect.height * 0.5;
      const qx = (clientX - cx) / halfH;
      const qy = -(clientY - cy) / halfH;
      const halfX = rect.width / rect.height;
      const halfY = 1.0;
      const uRad = Math.min((2 * radius) / Math.max(rect.height, 1), halfX, 1.0);

      const u = Math.max(0, Math.min(1, (qx - gridOriginX) / gridSpanX));
      const v = Math.max(0, Math.min(1, (qy - gridOriginY) / gridSpanY));
      const gi = Math.round(u * (cols - 1));
      const gj = Math.round(v * (rows - 1));
      const idx = gj * cols + gi;
      const advX = (dxArr[idx] || 0) * 0.20;
      const advY = (dyArr[idx] || 0) * 0.20;

      const grow = HOVER_GROW * st.hoverCurr;
      const d = sdRoundedPillJS(
        qx - advX,
        qy - advY,
        halfX + grow * 0.65,
        halfY + grow * 0.55,
        uRad + grow * 0.55
      );
      return {
        inside: d <= 0.04,
        normX: Math.max(-1.25, Math.min(1.25, qx / Math.max(halfX, 1.0))),
        normY: Math.max(-1.25, Math.min(1.25, qy)),
      };
    };

    const stepCloth = (tSec: number, dtRaw: number) => {
      if (!running || stateRef.current.lost || !clothTexture) return;
      const dt = Math.min(0.025, Math.max(0.008, dtRaw));
      const st = stateRef.current;
      const halfX = st.btnW / Math.max(st.btnH, 1);
      const ptrX = st.ptrCurrX * halfX;
      const ptrY = st.ptrCurrY * 1.0;

      const damp = Math.exp(-8.5 * dt);
      const driftPhase = tSec * DRIFT_RATE * 0.22;

      for (let j = 0; j < rows; j++) {
        const y = gridOriginY + (j / (rows - 1)) * gridSpanY;
        for (let i = 0; i < cols; i++) {
          const idx = j * cols + i;
          const e = edgeArr[idx];
          if (e <= 0.001) {
            dxArr[idx] = 0;
            dyArr[idx] = 0;
            dzArr[idx] = 0;
            vxArr[idx] = 0;
            vyArr[idx] = 0;
            vzArr[idx] = 0;
            continue;
          }

          const x = gridOriginX + (i / (cols - 1)) * gridSpanX;
          const pin = Math.min(1.0, e * 2.2);

          const dxP = x - ptrX;
          const dyP = y - ptrY;
          const dist2 = dxP * dxP + dyP * dyP;
          const radialFalloff = Math.exp(-dist2 / 0.85);

          const ambientFoldY =
            Math.sin(y * 3.2 + x * 0.65 + driftPhase) *
            Math.cos(x * 1.25 - driftPhase * 0.6) *
            0.042 *
            FOLD_DRIFT;
          const ambientFoldX =
            Math.sin(x * 1.8 - y * 1.3 + driftPhase * 0.8) * 0.024 * FOLD_DRIFT;

          const targetDx =
            ambientFoldX +
            pin *
              (dxP * radialFalloff * SWELL_XY * 0.26 * st.hoverCurr +
                st.ptrVelX * radialFalloff * 0.10 * st.hoverCurr);
          const targetDy =
            ambientFoldY +
            pin *
              (dyP * radialFalloff * SWELL_XY * 0.34 * st.hoverCurr +
                st.ptrVelY * radialFalloff * 0.12 * st.hoverCurr);

          const targetDz =
            pin *
            (REST_PUFF * 0.26 +
              SWELL_Z * 0.52 * st.hoverCurr * (1.0 - 0.20 * radialFalloff) -
              PRESS_Z * (0.22 * st.hoverCurr + 0.85 * st.pressCurr) * radialFalloff);

          const left = i > 0 ? dxArr[idx - 1] : 0;
          const right = i < cols - 1 ? dxArr[idx + 1] : 0;
          const up = j > 0 ? dyArr[idx - cols] : 0;
          const down = j < rows - 1 ? dyArr[idx + cols] : 0;
          const lapX = (left + right) * 0.5 - dxArr[idx];
          const lapY = (up + down) * 0.5 - dyArr[idx];

          const fx = (targetDx - dxArr[idx]) * (CLOTH_TX * 8.5) + lapX * (CLOTH_TX * 5.0);
          const fy = (targetDy - dyArr[idx]) * (CLOTH_TY * 8.5) + lapY * (CLOTH_TY * 5.0);
          const fz = (targetDz - dzArr[idx]) * 18.0;

          vxArr[idx] = (vxArr[idx] + fx * dt) * damp;
          vyArr[idx] = (vyArr[idx] + fy * dt) * damp;
          vzArr[idx] = (vzArr[idx] + fz * dt) * damp;

          dxArr[idx] += vxArr[idx] * dt;
          dyArr[idx] += vyArr[idx] * dt;
          dzArr[idx] += vzArr[idx] * dt;
        }
      }

      st.ptrVelX *= 0.85;
      st.ptrVelY *= 0.85;

      const inv2dx = 1.0 / ((2.0 * gridSpanX) / Math.max(cols - 1, 1));
      const inv2dy = 1.0 / ((2.0 * gridSpanY) / Math.max(rows - 1, 1));

      for (let j = 0; j < rows; j++) {
        const y = gridOriginY + (j / (rows - 1)) * gridSpanY;
        const j0 = Math.max(0, j - 1);
        const j1 = Math.min(rows - 1, j + 1);
        for (let i = 0; i < cols; i++) {
          const i0 = Math.max(0, i - 1);
          const i1 = Math.min(cols - 1, i + 1);
          const idx = j * cols + i;

          const dDx = (dxArr[j * cols + i1] - dxArr[j * cols + i0]) * inv2dx;
          const dDy = (dyArr[j1 * cols + i] - dyArr[j0 * cols + i]) * inv2dy;
          const dDzY = (dzArr[j1 * cols + i] - dzArr[j0 * cols + i]) * inv2dy;
          const restFold =
            0.16 +
            0.18 * Math.abs(Math.sin(y * 2.6 + driftPhase * 0.6)) * Math.min(1, edgeArr[idx] * 2.5);
          const strain = Math.min(
            1.0,
            restFold + Math.abs(dDx + dDy) * 1.15 + Math.abs(dDzY) * 0.34
          );

          const base = idx * 4;
          halfPack[base] = floatToHalf(dxArr[idx]);
          halfPack[base + 1] = floatToHalf(dyArr[idx]);
          halfPack[base + 2] = floatToHalf(dzArr[idx]);
          halfPack[base + 3] = floatToHalf(strain);
        }
      }

      glCtx.activeTexture(glCtx.TEXTURE0);
      glCtx.bindTexture(glCtx.TEXTURE_2D, clothTexture);
      glCtx.texImage2D(
        glCtx.TEXTURE_2D,
        0,
        glCtx.RGBA16F,
        cols,
        rows,
        0,
        glCtx.RGBA,
        glCtx.HALF_FLOAT,
        halfPack
      );
    };

    const drawScene = (tSec: number) => {
      if (!running || stateRef.current.lost || !program) return;
      const st = stateRef.current;
      const halfX = st.btnW / Math.max(st.btnH, 1);
      const halfY = 1.0;
      const uRad = Math.min((2 * radius) / Math.max(st.btnH, 1), halfX, 1.0);
      const cHalfX = halfX + MARGIN;
      const cHalfY = halfY + MARGIN;

      glCtx.clearColor(0, 0, 0, 0);
      glCtx.clear(glCtx.COLOR_BUFFER_BIT);
      glCtx.useProgram(program);
      glCtx.bindBuffer(glCtx.ARRAY_BUFFER, buf);
      glCtx.enableVertexAttribArray(locPos);
      glCtx.vertexAttribPointer(locPos, 2, glCtx.FLOAT, false, 0, 0);

      glCtx.uniform2f(uCanvasHalf, cHalfX, cHalfY);
      glCtx.uniform2f(uBtnPx, st.btnW, st.btnH);
      glCtx.uniform2f(uHalfLoc, halfX, halfY);
      glCtx.uniform1f(uRadLoc, uRad);
      glCtx.uniform2f(uGridOriginLoc, gridOriginX, gridOriginY);
      glCtx.uniform2f(uGridSpanLoc, gridSpanX, gridSpanY);
      glCtx.uniform3f(uFabricLoc, fabricRgb[0], fabricRgb[1], fabricRgb[2]);
      glCtx.uniform3f(uTextColorLoc, textRgb[0], textRgb[1], textRgb[2]);
      glCtx.uniform1f(uInflateLoc, st.inflateCurr);
      glCtx.uniform1f(uHoverLoc, st.hoverCurr);
      glCtx.uniform1f(uPressLoc, st.pressCurr);
      glCtx.uniform2f(uPointerLoc, st.ptrCurrX, st.ptrCurrY);
      glCtx.uniform4f(uLookLoc, 0.65, 0.8, 0.55, 0.95);
      glCtx.uniform1f(uFuzzLoc, 0.45);
      glCtx.uniform1f(uHemLoc, 6.0);
      glCtx.uniform1f(uTimeLoc, tSec);
      glCtx.uniform1i(uClothLoc, 0);
      glCtx.uniform1i(uTextLoc, 1);

      glCtx.drawArrays(glCtx.TRIANGLES, 0, 6);
    };

    let lastTime = performance.now();

    const tick = (now: number) => {
      if (!running) {
        rafId = 0;
        return;
      }
      const st = stateRef.current;

      if (!st.visible || st.lost) {
        rafId = 0;
        return;
      }

      const rawDt = Math.min(0.033, Math.max(0.008, (now - lastTime) * 0.001));
      lastTime = now;
      st.frameTick++;

      const activeInteraction =
        st.hoverTarget > 0 ||
        st.pressTarget > 0 ||
        st.hoverCurr > 0.01 ||
        st.pressCurr > 0.01;

      if (st.reducedMotion) {
        if (st.needsRender) {
          st.hoverCurr = st.hoverTarget;
          st.pressCurr = st.pressTarget;
          st.inflateCurr = REST_PUFF + (1.0 - REST_PUFF) * st.hoverCurr;
          st.ptrCurrX = st.ptrTargetX;
          st.ptrCurrY = st.ptrTargetY;
          stepCloth(0, 0.016);
          drawScene(0);
          st.needsRender = false;
        }
        rafId = requestAnimationFrame(tick);
        return;
      }

      const lerp = 0.18;
      st.hoverCurr += (st.hoverTarget - st.hoverCurr) * lerp;
      st.pressCurr += (st.pressTarget - st.pressCurr) * 0.28;
      st.ptrCurrX += (st.ptrTargetX - st.ptrCurrX) * 0.22;
      st.ptrCurrY += (st.ptrTargetY - st.ptrCurrY) * 0.22;
      st.inflateCurr = REST_PUFF + (1.0 - REST_PUFF) * st.hoverCurr;

      const shouldStep = activeInteraction || st.needsRender || st.frameTick % IDLE_DIVISOR === 0;
      if (shouldStep) {
        st.needsRender = false;
        const tSec = now * 0.001;
        stepCloth(tSec, activeInteraction ? rawDt : rawDt * IDLE_DIVISOR);
        drawScene(tSec);
      }

      rafId = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (!running || stateRef.current.lost || !stateRef.current.visible) return;
      stateRef.current.needsRender = true;
      if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    wakeRef.current = wake;

    const handleWindowPointerMove = (e: PointerEvent) => {
      const st = stateRef.current;
      const hit = clothPoint(e.clientX, e.clientY);
      const prevX = st.ptrTargetX;
      const prevY = st.ptrTargetY;

      st.ptrTargetX = hit.normX;
      st.ptrTargetY = hit.normY;
      st.ptrVelX = Math.max(-0.8, Math.min(0.8, (hit.normX - prevX) * 6.0));
      st.ptrVelY = Math.max(-0.8, Math.min(0.8, (hit.normY - prevY) * 6.0));

      if (!st.loading) {
        st.hoverTarget = hit.inside ? 1 : 0;
      } else {
        st.hoverTarget = 0;
      }
      wake();
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      stateRef.current.lost = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleContextRestored = () => {
      stateRef.current.lost = false;
      if (initResources()) {
        syncSize();
        wake();
      } else {
        setWebglReady(false);
      }
    };

    window.addEventListener("pointermove", handleWindowPointerMove, { passive: true });
    canvas.addEventListener("webglcontextlost", handleContextLost);
    canvas.addEventListener("webglcontextrestored", handleContextRestored);

    const ro = new ResizeObserver(syncSize);
    ro.observe(wrapper);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (running && !stateRef.current.lost) {
          drawTextTexture();
          wake();
        }
      });
    }

    const io = new IntersectionObserver(
      (entries) => {
        const isVis = entries[0]?.isIntersecting ?? true;
        stateRef.current.visible = isVis;
        if (isVis) {
          wake();
        }
      },
      { threshold: 0.01 }
    );
    io.observe(wrapper);

    stateRef.current.visible = true;
    stateRef.current.lost = false;
    syncSize();
    stepCloth(0, 0.016);
    drawScene(0);
    wake();

    return () => {
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      wakeRef.current = () => {};
      io.disconnect();
      ro.disconnect();
      mq.removeEventListener("change", handleMq);
      window.removeEventListener("pointermove", handleWindowPointerMove);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      if (buf) glCtx.deleteBuffer(buf);
      if (clothTexture) glCtx.deleteTexture(clothTexture);
      if (textTexture) glCtx.deleteTexture(textTexture);
      if (program) glCtx.deleteProgram(program);
      if (vs) glCtx.deleteShader(vs);
      if (fs) glCtx.deleteShader(fs);
    };
  }, [fabricRgb, textRgb, height, radius, width, webglReady]);

  const setHovered = (hovering: boolean) => {
    if (stateRef.current.loading) return;
    stateRef.current.hoverTarget = hovering ? 1 : 0;
    wakeRef.current();
  };

  const setPressed = (down: boolean) => {
    setIsPressed(down);
    stateRef.current.pressTarget = down ? 1 : 0;
    wakeRef.current();
  };

  const isBusy = Boolean(loading || disabled);

  return (
    <div
      ref={wrapperRef}
      style={{
        width,
        maxWidth: "100%",
        height,
        background: "transparent",
        border: "none",
        boxShadow: "none",
        overflow: "visible",
      }}
      className={`relative shrink-0 select-none ${
        isBusy ? "opacity-80" : ""
      } ${className}`}
    >
      {webglReady ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{ zIndex: 1, pointerEvents: "none" }}
          className="pointer-events-none absolute"
        />
      ) : null}

      <button
        type={type}
        disabled={isBusy}
        onClick={(e) => {
          if (isBusy) return;
          onClick?.(e);
        }}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => {
          setHovered(false);
          setPressed(false);
        }}
        onPointerDown={() => {
          if (!isBusy) setPressed(true);
        }}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => {
          setHovered(false);
          setPressed(false);
        }}
        onKeyDown={(e) => {
          if (!isBusy && (e.key === "Enter" || e.key === " ")) {
            setPressed(true);
          }
        }}
        onKeyUp={() => setPressed(false)}
        aria-label={text}
        style={
          webglReady
            ? {
                height,
                borderRadius: radius,
                color: textColor,
                zIndex: 10,
                pointerEvents: "auto",
                cursor: isBusy ? "wait" : "pointer",
                background: "transparent",
                boxShadow: "none",
              }
            : {
                color: textColor,
                zIndex: 10,
                pointerEvents: "auto",
                cursor: isBusy ? "wait" : "pointer",
              }
        }
        className={`relative z-10 flex items-center justify-center gap-2.5 font-display text-[15px] uppercase focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F2942] focus-visible:ring-offset-4 ${
          !webglReady
            ? "w-full max-w-[260px] h-[64px] rounded-full bg-[#0D7A5F] hover:bg-[#236f50] active:scale-[0.98] text-white font-extrabold tracking-wide shadow-md transition-all"
            : isPressed
            ? "w-full tracking-[0.03em] font-extrabold translate-y-[1px]"
            : "w-full tracking-[0.03em] font-extrabold"
        }`}
      >
        {webglReady ? (
          <span className="sr-only">{text}</span>
        ) : (
          <>
            {loading && (
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
              />
            )}
            <span>{text}</span>
          </>
        )}
      </button>
    </div>
  );
}
