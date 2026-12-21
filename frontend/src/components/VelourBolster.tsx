import React, { useEffect, useMemo, useRef, useState } from "react";

interface VelourBolsterProps {
  text: string;
  fabric?: string;
  textColor?: string;
  height?: number;
  radius?: number;
  loading?: boolean;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  type?: "button" | "submit" | "reset";
  className?: string;
}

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

uniform vec2 u_canvasSize;
uniform vec2 u_btnSize;
uniform float u_radius;
uniform vec3 u_fabric;
uniform float u_hover;
uniform float u_press;
uniform vec2 u_pointer;
uniform float u_time;

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float bolsterHeight(vec2 p, vec2 halfB, float r, vec2 cursorLocal, float hoverAmt, float pressAmt) {
  float d = sdRoundedBox(p, halfB, r);
  float inside = clamp(-d / max(r, 1.0), 0.0, 1.0);
  // Plush pillow roll curvature
  float dome = pow(sin(clamp(inside, 0.0, 1.0) * 1.5707963), 0.55);
  float lift = dome * (1.0 + 0.14 * hoverAmt - 0.18 * pressAmt);

  // Subtle plush indentation near cursor when hovering/pressing
  vec2 delta = p - cursorLocal;
  float dist2 = dot(delta, delta);
  float indent = (0.16 * hoverAmt + 0.24 * pressAmt) * exp(-dist2 / 2400.0);
  return max(0.0, lift - indent);
}

void main() {
  vec2 px = v_uv * u_canvasSize;
  vec2 center = u_canvasSize * 0.5;
  vec2 p = px - center;
  vec2 halfB = u_btnSize * 0.5;
  float r = min(u_radius, min(halfB.x, halfB.y));

  float d = sdRoundedBox(p, halfB, r);

  // Clean premultiplied contact shadow outside pill (zero light-theme edge fringe)
  float shadowOffsetY = mix(4.5, 7.0, u_hover) * (1.0 - 0.45 * u_press);
  float shadowSpread = mix(11.0, 15.0, u_hover) * (1.0 - 0.3 * u_press);
  float dShadow = sdRoundedBox(p - vec2(0.0, shadowOffsetY), halfB - vec2(2.0, 1.5), max(r - 1.5, 2.0));
  float shadowMask = exp(-max(dShadow, 0.0) / shadowSpread) * smoothstep(-2.0, 6.0, dShadow + 1.0);
  float shadowAlpha = shadowMask * mix(0.24, 0.32, u_hover) * (1.0 - 0.35 * u_press);
  vec3 shadowCol = mix(vec3(0.05, 0.12, 0.03), u_fabric * 0.28, 0.45);

  // Crisp pill coverage
  float cov = 1.0 - smoothstep(-0.8, 0.8, d);
  if (cov <= 0.001 && shadowAlpha <= 0.001) {
    outColor = vec4(0.0);
    return;
  }

  vec2 cursorLocal = u_pointer * halfB;
  float eps = 1.5;
  float hC = bolsterHeight(p, halfB, r, cursorLocal, u_hover, u_press);
  float hX = bolsterHeight(p + vec2(eps, 0.0), halfB, r, cursorLocal, u_hover, u_press);
  float hY = bolsterHeight(p + vec2(0.0, eps), halfB, r, cursorLocal, u_hover, u_press);
  vec3 N = normalize(vec3((hC - hX) * 6.5, (hC - hY) * 6.5, 1.0));

  vec3 L1 = normalize(vec3(-0.28 + 0.35 * u_pointer.x * u_hover, -0.58 + 0.25 * u_pointer.y * u_hover, 0.76));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L1 + V);

  float diff = max(dot(N, L1), 0.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.1);
  float spec = pow(max(dot(N, H), 0.0), 18.0) * 0.22;

  // Velour nap sheen: deep velvety base -> rich sunlit moss crest -> soft top rim
  vec3 deepVelour = u_fabric * 0.62;
  vec3 crestVelour = min(u_fabric * vec3(1.22, 1.26, 1.12) + vec3(0.04, 0.07, 0.01), vec3(0.96));
  vec3 rimSheen = min(u_fabric * 1.48 + vec3(0.14, 0.18, 0.04), vec3(1.0));

  vec3 surfCol = mix(deepVelour, crestVelour, smoothstep(0.18, 0.92, diff));
  surfCol += rimSheen * fresnel * (0.34 + 0.14 * u_hover);
  surfCol += vec3(0.92, 1.0, 0.85) * spec * (0.8 + 0.35 * u_hover);

  // Micro-weave velour grain strictly inside pill interior (never at anti-aliased border)
  float innerSafe = smoothstep(0.0, 3.5, -d);
  float grain = (hash21(floor(px * 0.75) + floor(u_time * 0.0)) - 0.5) * 0.032 * innerSafe;
  surfCol = clamp(surfCol + grain, 0.0, 1.0);

  // Composite premultiplied foreground pill cleanly over premultiplied soft contact shadow
  vec4 fg = vec4(surfCol * cov, cov);
  vec4 bg = vec4(shadowCol * shadowAlpha, shadowAlpha);
  outColor = fg + bg * (1.0 - fg.a);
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

const PAD_X = 18;
const PAD_Y = 16;

export default function VelourBolster({
  text,
  fabric = "#4B8A10",
  textColor = "#ECFFD8",
  height = 54,
  radius = 27,
  loading = false,
  disabled = false,
  onClick,
  type = "button",
  className = "",
}: VelourBolsterProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglReady, setWebglReady] = useState(true);
  const [isPressed, setIsPressed] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const fabricRgb = useMemo(() => hexToRgb01(fabric), [fabric]);

  const animRef = useRef({
    hoverTarget: 0,
    hoverCurr: 0,
    pressTarget: 0,
    pressCurr: 0,
    ptrTargetX: 0,
    ptrTargetY: 0,
    ptrCurrX: 0,
    ptrCurrY: 0,
    width: 320,
    height,
    rafId: 0,
    needsRender: true,
  });

  useEffect(() => {
    animRef.current.height = height;
    animRef.current.needsRender = true;
  }, [height]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
    });

    if (!gl) {
      setWebglReady(false);
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      setWebglReady(false);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setWebglReady(false);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setWebglReady(false);
      return;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const locPos = gl.getAttribLocation(program, "a_pos");
    const uCanvasSize = gl.getUniformLocation(program, "u_canvasSize");
    const uBtnSize = gl.getUniformLocation(program, "u_btnSize");
    const uRadius = gl.getUniformLocation(program, "u_radius");
    const uFabric = gl.getUniformLocation(program, "u_fabric");
    const uHover = gl.getUniformLocation(program, "u_hover");
    const uPress = gl.getUniformLocation(program, "u_press");
    const uPointer = gl.getUniformLocation(program, "u_pointer");
    const uTime = gl.getUniformLocation(program, "u_time");

    let destroyed = false;

    const syncSize = () => {
      const rect = wrapper.getBoundingClientRect();
      const btnW = Math.max(120, Math.round(rect.width));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = btnW + PAD_X * 2;
      const ch = height + PAD_Y * 2;
      animRef.current.width = btnW;
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      canvas.style.width = `${cw}px`;
      canvas.style.height = `${ch}px`;
      gl.viewport(0, 0, canvas.width, canvas.height);
      animRef.current.needsRender = true;
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(wrapper);

    const handleWindowPointerMove = (e: PointerEvent) => {
      const rect = wrapper.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = (e.clientX - cx) / (rect.width * 0.5);
      const dy = (e.clientY - cy) / (rect.height * 0.5);

      const insideX = e.clientX >= rect.left && e.clientX <= rect.right;
      const insideY = e.clientY >= rect.top && e.clientY <= rect.bottom;
      const nearPad = 24;
      const near =
        e.clientX >= rect.left - nearPad &&
        e.clientX <= rect.right + nearPad &&
        e.clientY >= rect.top - nearPad &&
        e.clientY <= rect.bottom + nearPad;

      if (insideX && insideY) {
        animRef.current.hoverTarget = 1;
      } else if (near) {
        animRef.current.hoverTarget = 0.45;
      } else {
        animRef.current.hoverTarget = 0;
      }

      animRef.current.ptrTargetX = Math.max(-1.2, Math.min(1.2, dx));
      animRef.current.ptrTargetY = Math.max(-1.2, Math.min(1.2, dy));
      animRef.current.needsRender = true;
    };

    window.addEventListener("pointermove", handleWindowPointerMove, { passive: true });

    const renderFrame = (now: number) => {
      if (destroyed) return;
      const st = animRef.current;

      const lerp = 0.18;
      st.hoverCurr += (st.hoverTarget - st.hoverCurr) * lerp;
      st.pressCurr += (st.pressTarget - st.pressCurr) * 0.28;
      st.ptrCurrX += (st.ptrTargetX - st.ptrCurrX) * lerp;
      st.ptrCurrY += (st.ptrTargetY - st.ptrCurrY) * lerp;

      const settling =
        Math.abs(st.hoverTarget - st.hoverCurr) > 0.002 ||
        Math.abs(st.pressTarget - st.pressCurr) > 0.002 ||
        Math.abs(st.ptrTargetX - st.ptrCurrX) > 0.002 ||
        Math.abs(st.ptrTargetY - st.ptrCurrY) > 0.002;

      if (st.needsRender || settling) {
        st.needsRender = false;
        const cw = st.width + PAD_X * 2;
        const ch = height + PAD_Y * 2;

        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(locPos);
        gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

        gl.uniform2f(uCanvasSize, cw, ch);
        gl.uniform2f(uBtnSize, st.width, height);
        gl.uniform1f(uRadius, radius);
        gl.uniform3f(uFabric, fabricRgb[0], fabricRgb[1], fabricRgb[2]);
        gl.uniform1f(uHover, st.hoverCurr);
        gl.uniform1f(uPress, st.pressCurr);
        gl.uniform2f(uPointer, st.ptrCurrX, st.ptrCurrY);
        gl.uniform1f(uTime, now * 0.001);

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      st.rafId = requestAnimationFrame(renderFrame);
    };

    animRef.current.rafId = requestAnimationFrame(renderFrame);

    return () => {
      destroyed = true;
      cancelAnimationFrame(animRef.current.rafId);
      ro.disconnect();
      window.removeEventListener("pointermove", handleWindowPointerMove);
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [fabricRgb, height, radius]);

  const setPressed = (down: boolean) => {
    setIsPressed(down);
    animRef.current.pressTarget = down ? 1 : 0;
    animRef.current.needsRender = true;
  };

  return (
    <div
      ref={wrapperRef}
      style={{ height }}
      className={`relative w-full select-none ${
        disabled ? "opacity-60" : ""
      } ${className}`}
    >
      {webglReady ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{ left: -PAD_X, top: -PAD_Y }}
          className="pointer-events-none absolute z-0"
        />
      ) : null}

      <button
        type={type}
        disabled={disabled || loading}
        onClick={onClick}
        onMouseEnter={() => {
          setIsHovered(true);
          animRef.current.hoverTarget = 1;
          animRef.current.needsRender = true;
        }}
        onMouseLeave={() => {
          setIsHovered(false);
          setPressed(false);
          animRef.current.hoverTarget = 0;
          animRef.current.needsRender = true;
        }}
        onPointerDown={() => {
          if (!disabled && !loading) setPressed(true);
        }}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        style={{
          height,
          borderRadius: radius,
          color: textColor,
          ...(!webglReady
            ? {
                background: `linear-gradient(180deg, ${fabric} 0%, #396B0B 100%)`,
                boxShadow:
                  "0 6px 18px rgba(75, 138, 16, 0.30), inset 0 2px 0 rgba(255,255,255,0.24)",
              }
            : {}),
        }}
        className={`relative z-10 flex w-full items-center justify-center gap-2.5 font-display text-sm font-extrabold tracking-wide transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 disabled:cursor-not-allowed ${
          isPressed ? "translate-y-[1px] scale-[0.992]" : isHovered ? "-translate-y-[1px]" : ""
        }`}
      >
        {loading && (
          <span
            aria-hidden="true"
            className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        )}
        <span>{text}</span>
      </button>
    </div>
  );
}
