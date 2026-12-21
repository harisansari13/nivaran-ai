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

// Cloth lattice & bolster physics constants tuned to reference velvet pillow
const GRID_PITCH = 0.05;
const MAX_COLS = 160;
const MAX_ROWS = 96;
const CLOTH_TX = 3.2;
const CLOTH_TY = 1.6;
const MARGIN = 0.55;
const REST_PUFF = 0.38;
const DOME_H = 0.22;
const HOVER_GROW = 0.07;
const SWELL_XY = 0.34;
const SWELL_Z = 0.32;
const PRESS_Z = 0.38;
const FOLD_DRIFT = 0.48;
const DRIFT_RATE = 5.0;
const IDLE_DIVISOR = 2;
const TEXT_SIZE = 0.28;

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

float fbmCrease(vec2 p) {
  float s = 0.0;
  float a = 0.52;
  mat2 m = mat2(0.92, -0.39, 0.39, 0.92);
  for (int i = 0; i < 3; i++) {
    float n = vnoise(p);
    // Ridged velvet fold valley
    s += a * (1.0 - abs(n * 2.0 - 1.0));
    p = m * p * 1.95 + vec2(2.7, 1.3);
    a *= 0.5;
  }
  return s;
}

vec4 sampleCloth(vec2 q) {
  vec2 uv = (q - u_gridOrigin) / u_gridSpan;
  return texture(uCloth, clamp(uv, 0.002, 0.998));
}

float surfaceHeight(vec2 q, vec4 D, float e, float wr) {
  float dome = ${DOME_H.toFixed(3)} * pow(sin(clamp(e, 0.0, 1.0) * 1.5707963), 0.56);
  float hemTuck = -0.028 * exp(-e * uHem) * smoothstep(0.0, 0.025, e);

  // Horizontal + diagonal crushed velvet folds synced with cloth displacement & strain
  vec2 fc = vec2(q.x * 1.85, q.y * 5.2) + vec2(D.x * 2.8, D.y * 3.6);
  fc.y += sin(q.x * 1.65 + uTime * 0.25 + D.z * 2.0) * 0.42;
  float primaryFold = sin(fc.y * 2.75 + vnoise(fc * 0.95) * 2.8);
  float crushed = fbmCrease(fc * 1.35 + vec2(D.w * 1.2, -D.z * 0.8));
  float foldPattern = (0.55 * abs(primaryFold) + 0.65 * crushed - 0.42);

  return dome + D.z * 0.26 + hemTuck - foldPattern * wr * 2.6;
}

void main() {
  // Normalized pill space: half-height = 1.0
  vec2 q = (v_uv * 2.0 - 1.0) * u_canvasHalf;

  vec4 D = sampleCloth(q);
  float grow = ${HOVER_GROW.toFixed(3)} * uHover;
  vec2 halfGrown = uHalf + vec2(grow * 0.65, grow * 0.55);
  float radGrown = uRad + grow * 0.55;

  // Cloth-advected pill silhouette
  vec2 qShape = q - D.xy * 0.22;
  float d = sdRR(qShape, halfGrown, radGrown);

  // Tightly bounded contact shadow directly beneath pill (strictly 0 outside drop zone; +y is up in GL)
  float dSh = max(sdRR(q + vec2(0.0, 0.045 + 0.03 * uInflate), uHalf, uRad), 0.0);
  float shadow = 0.22 * exp(-dSh / 0.04) * smoothstep(0.18, 0.0, dSh);

  float pxSize = 2.0 * u_canvasHalf.y / max(u_btnPx.y, 1.0);
  float aa = max(pxSize * 1.1, 0.008);
  float fuzzNoise = (vnoise(q * 38.0 + D.xy * 12.0) - 0.5) * uFuzz * pxSize * 1.6;
  float cover = 1.0 - smoothstep(-aa, aa, d + fuzzNoise * smoothstep(0.04, 0.0, abs(d)));

  if (cover <= 0.001 && shadow <= 0.001) {
    outColor = vec4(0.0);
    return;
  }

  float e = max(0.0, -d);
  float wr = uLook.z * (0.015 + 0.03 * max(uInflate - 0.35, 0.0) + 0.055 * D.w) * smoothstep(0.0, 0.08, e);

  // Normal via finite differences of pillow + crease height field
  float eps = 0.014;
  vec4 Dx = sampleCloth(q + vec2(eps, 0.0));
  vec4 Dy = sampleCloth(q + vec2(0.0, eps));
  float ex = max(0.0, -sdRR(q + vec2(eps, 0.0) - Dx.xy * 0.22, halfGrown, radGrown));
  float ey = max(0.0, -sdRR(q + vec2(0.0, eps) - Dy.xy * 0.22, halfGrown, radGrown));
  float wrX = uLook.z * (0.015 + 0.03 * max(uInflate - 0.35, 0.0) + 0.055 * Dx.w) * smoothstep(0.0, 0.08, ex);
  float wrY = uLook.z * (0.015 + 0.03 * max(uInflate - 0.35, 0.0) + 0.055 * Dy.w) * smoothstep(0.0, 0.08, ey);

  float hC = surfaceHeight(q, D, e, wr);
  float hX = surfaceHeight(q + vec2(eps, 0.0), Dx, ex, wrX);
  float hY = surfaceHeight(q + vec2(0.0, eps), Dy, ey, wrY);

  vec3 N = normalize(vec3((hC - hX) / eps, (hC - hY) / eps, 0.56));

  // Fine combed velour nap grain deflected by local cloth movement
  float napDir = vnoise(q * vec2(18.0, 42.0) + D.xy * 14.0);
  float napFine = vnoise(q * vec2(65.0, 95.0) - D.xy * 18.0);
  vec3 napPerturb = vec3((napDir - 0.5) * 0.22 * uLook.x, (napFine - 0.5) * 0.26 * uLook.y, 0.0);
  N = normalize(N + napPerturb * smoothstep(0.0, 0.14, e));

  // Key overhead-left sun light shifting gently with pointer + grazing velvet sheen
  vec3 L = normalize(vec3(-0.28 + 0.22 * uPointer.x * uHover, 0.62 + 0.20 * uPointer.y * uHover, 0.73));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  float diff = max(dot(N, L), 0.0);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndv, 2.25);
  float spec = pow(max(dot(N, H), 0.0), 14.0);
  // Velour retro-reflection peaks along grazing slopes & fold crests
  float pileSheen = pow(max(dot(reflect(-V, N), L), 0.0), 3.0) * uLook.w;

  // Crushed moss-velour -> vibrant chartreuse crest palette
  vec3 foldDeep = uFabric * vec3(0.32, 0.42, 0.28);
  vec3 midVelour = uFabric * vec3(0.95, 1.04, 0.85);
  vec3 brightVelour = min(uFabric * vec3(1.52, 1.56, 0.86) + vec3(0.10, 0.16, 0.01), vec3(0.97));
  vec3 rimHighlight = min(uFabric * vec3(1.68, 1.72, 1.02) + vec3(0.18, 0.22, 0.04), vec3(1.0));

  vec3 surfCol = mix(foldDeep, midVelour, smoothstep(0.08, 0.58, diff));
  surfCol = mix(surfCol, brightVelour, smoothstep(0.55, 0.96, diff + 0.18 * D.w + 0.12 * pileSheen));
  surfCol += rimHighlight * fresnel * (0.36 + 0.18 * uLook.w + 0.12 * uHover);
  surfCol += vec3(0.88, 1.0, 0.72) * spec * 0.26 * uLook.w;

  // Subtle stitched hem darkening right inside perimeter
  float hemShade = mix(0.76, 1.0, smoothstep(0.0, 0.11, e));
  surfCol *= hemShade;

  // Sample cloth-advected flock ink text texture
  vec2 textPlaneQ = q - D.xy * 0.42 - vec2(0.0, D.z * 0.04);
  vec2 textUv = textPlaneQ / (2.0 * uHalf) + 0.5;
  float inTextBox = step(0.0, textUv.x) * step(textUv.x, 1.0) * step(0.0, textUv.y) * step(textUv.y, 1.0);
  float textAlpha = texture(uText, clamp(textUv, 0.0, 1.0)).a * inTextBox;
  // Soft micro-shadow below heat-pressed flock letters (+y is up)
  vec2 textShadowUv = (textPlaneQ + vec2(0.0, 0.016)) / (2.0 * uHalf) + 0.5;
  float textShadow = texture(uText, clamp(textShadowUv, 0.0, 1.0)).a * inTextBox;
  surfCol *= 1.0 - 0.22 * textShadow * (1.0 - textAlpha);

  // Flock ink lights up naturally across folds
  vec3 flockLit = uTextColor * (0.78 + 0.26 * diff + 0.10 * fresnel);
  surfCol = mix(surfCol, flockLit, textAlpha * 0.96);

  // Zero glow on light surfaces; dither applied ONLY where cover > 0.001
  float glow = 0.0;
  vec3 rgb = surfCol + glow;
  if (cover > 0.001) {
    float nDither = hash21(gl_FragCoord.xy) - 0.5;
    vec3 dither = vec3(nDither) * cover / 255.0;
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
  if (Number.isNaN(num)) return [0.294, 0.541, 0.063];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

// IEEE-754 float32 -> float16 converter for core-WebGL2 RGBA16F linear texture upload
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
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export default function VelourBolster({
  text,
  fabric = "#4B8A10",
  textColor = "#E9FFD4",
  width = 310,
  height = 98,
  radius = 49,
  loading = false,
  disabled = false,
  onClick,
  type = "button",
  className = "",
}: VelourBolsterProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textTexRef = useRef<{
    gl: WebGL2RenderingContext | null;
    tex: WebGLTexture | null;
    draw: () => void;
  }>({ gl: null, tex: null, draw: () => {} });

  const [webglReady, setWebglReady] = useState(true);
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
    rafId: 0,
    needsRender: true,
  });

  useEffect(() => {
    stateRef.current.loading = loading;
    stateRef.current.disabled = disabled;
    if (loading) {
      stateRef.current.hoverTarget = 0;
      stateRef.current.pressTarget = 0;
    }
    stateRef.current.needsRender = true;
  }, [loading, disabled]);

  // Re-bake flock text texture whenever label/color/font changes
  useEffect(() => {
    textTexRef.current.draw();
    stateRef.current.needsRender = true;
  }, [text, textColor, width, height]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    stateRef.current.reducedMotion = mq.matches;
    const handleMq = (e: MediaQueryListEvent) => {
      stateRef.current.reducedMotion = e.matches;
      stateRef.current.needsRender = true;
    };
    mq.addEventListener("change", handleMq);

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
    });

    if (!gl) {
      setWebglReady(false);
      mq.removeEventListener("change", handleMq);
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      setWebglReady(false);
      mq.removeEventListener("change", handleMq);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setWebglReady(false);
      mq.removeEventListener("change", handleMq);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setWebglReady(false);
      mq.removeEventListener("change", handleMq);
      return;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    // Cloth lattice state buffers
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

    const clothTexture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, clothTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const textTexture = gl.createTexture();
    const textCanvas = document.createElement("canvas");

    const drawTextTexture = () => {
      const btnW = Math.max(160, stateRef.current.btnW);
      const btnH = Math.max(48, stateRef.current.btnH);
      const scale = 2;
      textCanvas.width = Math.round(btnW * scale);
      textCanvas.height = Math.round(btnH * scale);
      const ctx = textCanvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, textCanvas.width, textCanvas.height);
      const pxPerUnit = (btnH * scale) * 0.5;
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

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, textTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        textCanvas
      );
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    };

    textTexRef.current = { gl, tex: textTexture, draw: drawTextTexture };

    const locPos = gl.getAttribLocation(program, "a_pos");
    const uCanvasHalf = gl.getUniformLocation(program, "u_canvasHalf");
    const uBtnPx = gl.getUniformLocation(program, "u_btnPx");
    const uHalfLoc = gl.getUniformLocation(program, "uHalf");
    const uRadLoc = gl.getUniformLocation(program, "uRad");
    const uGridOriginLoc = gl.getUniformLocation(program, "u_gridOrigin");
    const uGridSpanLoc = gl.getUniformLocation(program, "u_gridSpan");
    const uFabricLoc = gl.getUniformLocation(program, "uFabric");
    const uTextColorLoc = gl.getUniformLocation(program, "uTextColor");
    const uInflateLoc = gl.getUniformLocation(program, "uInflate");
    const uHoverLoc = gl.getUniformLocation(program, "uHover");
    const uPressLoc = gl.getUniformLocation(program, "uPress");
    const uPointerLoc = gl.getUniformLocation(program, "uPointer");
    const uLookLoc = gl.getUniformLocation(program, "uLook");
    const uFuzzLoc = gl.getUniformLocation(program, "uFuzz");
    const uHemLoc = gl.getUniformLocation(program, "uHem");
    const uTimeLoc = gl.getUniformLocation(program, "uTime");
    const uClothLoc = gl.getUniformLocation(program, "uCloth");
    const uTextLoc = gl.getUniformLocation(program, "uText");

    let destroyed = false;

    const syncSize = () => {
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

      gl.viewport(0, 0, canvas.width, canvas.height);
      rebuildLattice(btnW, btnH);
      drawTextTexture();
      stateRef.current.needsRender = true;
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(wrapper);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!destroyed) {
          drawTextTexture();
          stateRef.current.needsRender = true;
        }
      });
    }

    // Inverse-displacement hit test so sweeping onto the ballooned pill edge remains hovered cleanly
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

      // Estimate local cloth advection at q to test against grown silhouette
      const u = Math.max(0, Math.min(1, (qx - gridOriginX) / gridSpanX));
      const v = Math.max(0, Math.min(1, (qy - gridOriginY) / gridSpanY));
      const gi = Math.round(u * (cols - 1));
      const gj = Math.round(v * (rows - 1));
      const idx = gj * cols + gi;
      const advX = (dxArr[idx] || 0) * 0.22;
      const advY = (dyArr[idx] || 0) * 0.22;

      const grow = HOVER_GROW * st.hoverCurr;
      const d = sdRoundedPillJS(
        qx - advX,
        qy - advY,
        halfX + grow * 0.65,
        halfY + grow * 0.55,
        uRad + grow * 0.55
      );
      return {
        inside: d <= 0.035,
        normX: Math.max(-1.25, Math.min(1.25, qx / Math.max(halfX, 1.0))),
        normY: Math.max(-1.25, Math.min(1.25, qy)),
      };
    };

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
      st.needsRender = true;
    };

    window.addEventListener("pointermove", handleWindowPointerMove, { passive: true });

    const stepCloth = (tSec: number, dt: number) => {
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

          // Rest & hover swell + cursor indentation
          const dxP = x - ptrX;
          const dyP = y - ptrY;
          const dist2 = dxP * dxP + dyP * dyP;
          const radialFalloff = Math.exp(-dist2 / 0.85);

          // Organic horizontal velvet fold drift even at rest
          const ambientFoldY =
            Math.sin(y * 3.8 + x * 0.65 + driftPhase) *
            Math.cos(x * 1.25 - driftPhase * 0.6) *
            0.055 *
            FOLD_DRIFT;
          const ambientFoldX =
            Math.sin(x * 1.9 - y * 1.4 + driftPhase * 0.8) * 0.032 * FOLD_DRIFT;

          const targetDx =
            ambientFoldX +
            pin *
              (dxP * radialFalloff * SWELL_XY * 0.26 * st.hoverCurr +
                st.ptrVelX * radialFalloff * 0.09 * st.hoverCurr);
          const targetDy =
            ambientFoldY +
            pin *
              (dyP * radialFalloff * SWELL_XY * 0.34 * st.hoverCurr +
                st.ptrVelY * radialFalloff * 0.11 * st.hoverCurr);

          const targetDz =
            pin *
            (REST_PUFF * 0.26 +
              SWELL_Z * 0.42 * st.hoverCurr * (1.0 - 0.38 * radialFalloff) -
              PRESS_Z * (0.34 * st.hoverCurr + 0.68 * st.pressCurr) * radialFalloff);

          // Anisotropic neighbor smoothing (stiffer horizontal X, supple fold-friendly Y)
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

      // Decay pointer velocity smoothly
      st.ptrVelX *= 0.85;
      st.ptrVelY *= 0.85;

      // Compute strain D.w from compression divergence & pack RGBA16F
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
            0.22 +
            0.26 * Math.abs(Math.sin(y * 3.1 + driftPhase * 0.7)) * Math.min(1, edgeArr[idx] * 2.5);
          const strain = Math.min(
            1.0,
            restFold + Math.abs(dDx + dDy) * 1.45 + Math.abs(dDzY) * 0.42
          );

          const base = idx * 4;
          halfPack[base] = floatToHalf(dxArr[idx]);
          halfPack[base + 1] = floatToHalf(dyArr[idx]);
          halfPack[base + 2] = floatToHalf(dzArr[idx]);
          halfPack[base + 3] = floatToHalf(strain);
        }
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, clothTexture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA16F,
        cols,
        rows,
        0,
        gl.RGBA,
        gl.HALF_FLOAT,
        halfPack
      );
    };

    const drawScene = (tSec: number) => {
      const st = stateRef.current;
      const halfX = st.btnW / Math.max(st.btnH, 1);
      const halfY = 1.0;
      const uRad = Math.min((2 * radius) / Math.max(st.btnH, 1), halfX, 1.0);
      const cHalfX = halfX + MARGIN;
      const cHalfY = halfY + MARGIN;

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(locPos);
      gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(uCanvasHalf, cHalfX, cHalfY);
      gl.uniform2f(uBtnPx, st.btnW, st.btnH);
      gl.uniform2f(uHalfLoc, halfX, halfY);
      gl.uniform1f(uRadLoc, uRad);
      gl.uniform2f(uGridOriginLoc, gridOriginX, gridOriginY);
      gl.uniform2f(uGridSpanLoc, gridSpanX, gridSpanY);
      gl.uniform3f(uFabricLoc, fabricRgb[0], fabricRgb[1], fabricRgb[2]);
      gl.uniform3f(uTextColorLoc, textRgb[0], textRgb[1], textRgb[2]);
      gl.uniform1f(uInflateLoc, st.inflateCurr);
      gl.uniform1f(uHoverLoc, st.hoverCurr);
      gl.uniform1f(uPressLoc, st.pressCurr);
      gl.uniform2f(uPointerLoc, st.ptrCurrX, st.ptrCurrY);
      gl.uniform4f(uLookLoc, 1.2, 1.0, 1.45, 1.2); // nap, pile, wrinkles, sheen
      gl.uniform1f(uFuzzLoc, 0.45);
      gl.uniform1f(uHemLoc, 6.0);
      gl.uniform1f(uTimeLoc, tSec);
      gl.uniform1i(uClothLoc, 0);
      gl.uniform1i(uTextLoc, 1);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    let lastTime = performance.now();

    const tick = (now: number) => {
      if (destroyed) return;
      const st = stateRef.current;

      if (!st.visible) {
        st.rafId = 0;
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
        st.rafId = requestAnimationFrame(tick);
        return;
      }

      const lerp = 0.16;
      st.hoverCurr += (st.hoverTarget - st.hoverCurr) * lerp;
      st.pressCurr += (st.pressTarget - st.pressCurr) * 0.28;
      st.ptrCurrX += (st.ptrTargetX - st.ptrCurrX) * 0.2;
      st.ptrCurrY += (st.ptrTargetY - st.ptrCurrY) * 0.2;
      st.inflateCurr = REST_PUFF + (1.0 - REST_PUFF) * st.hoverCurr;

      // Throttle idle breathing simulation to half framerate when untouched
      const shouldStep = activeInteraction || st.needsRender || st.frameTick % IDLE_DIVISOR === 0;
      if (shouldStep) {
        st.needsRender = false;
        const tSec = now * 0.001;
        stepCloth(tSec, activeInteraction ? rawDt : rawDt * IDLE_DIVISOR);
        drawScene(tSec);
      }

      st.rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (!stateRef.current.rafId && stateRef.current.visible && !destroyed) {
        lastTime = performance.now();
        stateRef.current.rafId = requestAnimationFrame(tick);
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        const isVis = entries[0]?.isIntersecting ?? true;
        stateRef.current.visible = isVis;
        if (isVis) {
          stateRef.current.needsRender = true;
          startLoop();
        }
      },
      { threshold: 0.01 }
    );
    io.observe(wrapper);

    // Initial seed & start
    stepCloth(0, 0.016);
    drawScene(0);
    startLoop();

    return () => {
      destroyed = true;
      cancelAnimationFrame(stateRef.current.rafId);
      io.disconnect();
      ro.disconnect();
      mq.removeEventListener("change", handleMq);
      window.removeEventListener("pointermove", handleWindowPointerMove);
      gl.deleteBuffer(buf);
      gl.deleteTexture(clothTexture);
      gl.deleteTexture(textTexture);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [fabricRgb, textRgb, height, radius, width]);

  const setPressed = (down: boolean) => {
    setIsPressed(down);
    stateRef.current.pressTarget = down ? 1 : 0;
    stateRef.current.needsRender = true;
  };

  return (
    <div
      ref={wrapperRef}
      style={{
        height,
        maxWidth: width,
        background: "transparent",
        border: "none",
        boxShadow: "none",
        overflow: "visible",
      }}
      className={`relative w-full select-none ${
        disabled || loading ? "opacity-75" : ""
      } ${className}`}
    >
      {webglReady ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute z-0"
        />
      ) : null}

      <button
        type={type}
        disabled={disabled || loading}
        onClick={onClick}
        onPointerDown={() => {
          if (!disabled && !loading) setPressed(true);
        }}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onMouseLeave={() => setPressed(false)}
        aria-label={text}
        style={{
          height,
          borderRadius: radius,
          color: textColor,
          background: webglReady
            ? "transparent"
            : `linear-gradient(180deg, #5AA316 0%, ${fabric} 58%, #34630A 100%)`,
          boxShadow: webglReady
            ? "none"
            : "0 10px 22px -6px rgba(34, 70, 8, 0.42), inset 0 2px 3px rgba(255,255,255,0.28), inset 0 -4px 8px rgba(18, 42, 4, 0.35)",
        }}
        className={`relative z-10 flex w-full items-center justify-center gap-2.5 font-display text-base font-extrabold uppercase tracking-[0.03em] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-4 disabled:cursor-not-allowed ${
          isPressed ? "translate-y-[1px]" : ""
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
