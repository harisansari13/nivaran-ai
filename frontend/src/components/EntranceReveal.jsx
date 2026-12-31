import React, { useEffect, useState } from "react";

const LETTERS = ["N", "I", "V", "A", "R", "A", "N"];

function getInitialGrid() {
  if (typeof window === "undefined") {
    return { cols: 6, rows: 4 };
  }
  return window.innerWidth < 640 ? { cols: 4, rows: 6 } : { cols: 6, rows: 4 };
}

export default function EntranceReveal({ onComplete }) {
  const [grid] = useState(getInitialGrid);
  const [reducedMotion] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  // Phases: "letters" (0-930ms) -> "fade" (930-1080ms) -> "reveal" (1080-1980ms)
  const [phase, setPhase] = useState("letters");

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (reducedMotion) {
      const tFade = window.setTimeout(() => setPhase("reducedFade"), 30);
      const tDone = window.setTimeout(() => onComplete?.(), 280);
      return () => {
        window.clearTimeout(tFade);
        window.clearTimeout(tDone);
        document.body.style.overflow = prevOverflow;
      };
    }

    const tFadeWord = window.setTimeout(() => setPhase("fade"), 930);
    const tReveal = window.setTimeout(() => setPhase("reveal"), 1080);
    const tDone = window.setTimeout(() => onComplete?.(), 2020);

    return () => {
      window.clearTimeout(tFadeWord);
      window.clearTimeout(tReveal);
      window.clearTimeout(tDone);
      document.body.style.overflow = prevOverflow;
    };
  }, [onComplete, reducedMotion]);

  if (reducedMotion) {
    return (
      <div
        aria-hidden="true"
        className={`fixed inset-0 z-[9999] flex items-center justify-center bg-[#060611] transition-opacity duration-250 ${
          phase === "reducedFade" ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        <span className="bg-gradient-to-r from-white via-violet-200 to-orange-200 bg-clip-text font-display text-4xl font-black tracking-[0.14em] text-transparent sm:text-6xl">
          NIVARAN.
        </span>
      </div>
    );
  }

  const totalTiles = grid.cols * grid.rows;
  const tiles = Array.from({ length: totalTiles }, (_, idx) => ({
    key: idx,
    row: Math.floor(idx / grid.cols),
    col: idx % grid.cols,
  }));

  const isRevealing = phase === "reveal";
  const isWordFading = phase === "fade" || phase === "reveal";

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[9999] overflow-hidden ${
        isRevealing ? "pointer-events-none" : "pointer-events-auto"
      }`}
    >
      {/* Seamless Obsidian Diagonal Square Grid Shrink Overlay */}
      <div
        className="grid h-screen w-screen gap-0"
        style={{
          gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))`,
        }}
      >
        {tiles.map((tile) => (
          <div
            key={tile.key}
            className="entrance-tile bg-[#060611]"
            style={{
              transformOrigin: "center",
              transform: isRevealing ? "scale(0)" : "scale(1.015)",
              transition: isRevealing
                ? `transform 420ms cubic-bezier(0.65, 0, 0.35, 1) ${(tile.row + tile.col) * 55}ms`
                : "none",
              willChange: "transform",
            }}
          />
        ))}
      </div>

      {/* Staggered Masked Kinetic Typography with White → Lavender → Peach Shimmer */}
      <div
        className={`pointer-events-none fixed inset-0 flex items-center justify-center transition-opacity duration-150 ease-out ${
          isWordFading ? "opacity-0" : "opacity-100"
        }`}
      >
        <div
          className="pointer-events-none absolute h-48 w-96 rounded-full opacity-25 blur-3xl"
          style={{
            background: "linear-gradient(90deg, #A855F7 0%, #EC4899 52%, #FDBA74 100%)",
          }}
        />
        <div className="relative flex items-baseline font-display text-4xl font-black uppercase tracking-[0.14em] sm:text-6xl">
          {LETTERS.map((ch, idx) => {
            const tilt = idx % 2 === 0 ? "-6deg" : "5deg";
            return (
              <span key={`${ch}-${idx}`} className="inline-block overflow-hidden py-1">
                <span
                  className="entrance-letter inline-block bg-gradient-to-b from-white via-violet-100 to-orange-200 bg-clip-text text-transparent"
                  style={{
                    "--start-tilt": tilt,
                    animationDelay: `${idx * 65}ms`,
                  }}
                >
                  {ch}
                </span>
              </span>
            );
          })}
          <span className="inline-block overflow-hidden py-1">
            <span
              className="entrance-letter inline-block cosmic-gradient-text"
              style={{
                "--start-tilt": "4deg",
                animationDelay: `${LETTERS.length * 65}ms`,
              }}
            >
              .
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
