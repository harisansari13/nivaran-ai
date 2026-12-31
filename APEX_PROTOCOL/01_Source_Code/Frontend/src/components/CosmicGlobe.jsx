import React, { useEffect, useRef } from "react";

// Lightweight 60fps 3D rotating dotted sphere representing Nanded District taluka sync
export default function CosmicGlobe({ className = "" }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const size = 220;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    // Fibonacci sphere points (~150 dots for ultra-low CPU cost)
    const count = 150;
    const points = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (i / (count - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const theta = golden * i;
      const isPing = i % 19 === 0;
      points.push({
        x: Math.cos(theta) * r,
        y,
        z: Math.sin(theta) * r,
        isPing,
        phase: (i * 0.7) % (Math.PI * 2),
      });
    }

    let angle = 0;
    let rafId = 0;
    const radius = 84;
    const cx = size / 2;
    const cy = size / 2;

    const draw = (timeMs) => {
      ctx.clearRect(0, 0, size, size);

      // Subtle globe halo
      const halo = ctx.createRadialGradient(cx, cy, radius * 0.25, cx, cy, radius * 1.15);
      halo.addColorStop(0, "rgba(168, 85, 247, 0.14)");
      halo.addColorStop(0.65, "rgba(236, 72, 153, 0.06)");
      halo.addColorStop(1, "rgba(6, 6, 17, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Hairline meridian ring
      ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const tilt = 0.28;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const rx = p.x * cosA - p.z * sinA;
        const rz1 = p.x * sinA + p.z * cosA;
        const ry = p.y * cosT - rz1 * sinT;
        const rz = p.y * sinT + rz1 * cosT;

        const depth = (rz + 1) / 2; // 0 (back) -> 1 (front)
        const sx = cx + rx * radius;
        const sy = cy + ry * radius;

        if (p.isPing && rz > -0.15) {
          const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.004 + p.phase);
          ctx.beginPath();
          ctx.arc(sx, sy, 2.2 + pulse * 4.5, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(236, 72, 153, ${0.18 + pulse * 0.25})`;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(253, 186, 116, ${0.65 + depth * 0.35})`;
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(sx, sy, 0.9 + depth * 1.15, 0, Math.PI * 2);
          ctx.fillStyle =
            depth > 0.65
              ? `rgba(196, 181, 253, ${0.28 + depth * 0.52})`
              : `rgba(148, 163, 184, ${0.1 + depth * 0.26})`;
          ctx.fill();
        }
      }

      if (!reduced) {
        angle += 0.0055;
        rafId = requestAnimationFrame(draw);
      }
    };

    draw(0);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`h-[220px] w-[220px] select-none ${className}`}
    />
  );
}
