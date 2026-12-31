export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

// Set VITE_DEMO_MODE=false in production builds to hide sample complaints and time-warp controls
// for clean government handover & paper screenshots.
export const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE !== "false";
