# Persistent UI/UX, Motion & Visual Craft Constitution

Whenever you design, build, or refactor any UI component, page, layout, or animation in this workspace, strictly obey these library and aesthetic standards. Never generate generic, boilerplate "AI-template" interfaces.

## 1. Mandatory Component & Motion Libraries
Before writing any custom UI primitive from scratch, adapt patterns from these three libraries using clean React, Tailwind CSS, `lucide-react`, and `framer-motion`:
- **Skiper UI (`https://skiper-ui.com/`):** Use for ShadCN CLI-compatible, single-file interactive components—Dynamic Island status pills, smooth image/card reveal effects, tactile hover cards, drag-and-scroll interactions, and refined auth/menu flows. Keep components modular and single-file without dependency bloat.
- **Vengeance UI (`https://www.vengenceui.com/`):** Use for structural layouts, navigation, and tactile micro-interactions—asymmetric Bento grids, floating Glass Dock, Spotlight Navbar, Kinetic Loaders, Folder Previews, displacement hover buttons, interactive input focus effects, and animated tooltips.
- **Animmaster Lib (`https://animmasterlib.dev/`):** Use for 60fps motion choreography—smooth page/tab transitions, scroll-linked reveals, subtle cursor/hover physics, kinetic text reveals, and understated ambient background motion.

## 2. Visual Aesthetic, Layout & Typography Benchmarks
Draw layout rhythm, whitespace, typography, and visual identity from these curated benchmarks:
- **Hero & Section Storytelling:** `Lapa.ninja` (`https://www.lapa.ninja/`), `Land-book.com` (`https://land-book.com/`), `OnePageLove` (`https://onepagelove.com/`), `Landing.love` (`https://www.landing.love/`) — clear narrative hierarchy, decisive CTAs, and purposeful section flow.
- **Minimalism & Surface Discipline:** `Minimal.gallery` (`https://minimal.gallery/`), `Darkmodedesign` (`https://www.darkmodedesign.com/`) — generous breathing room, clutter-free functional surfaces, crisp `1px solid` low-opacity borders, and refined neutral palettes (deep charcoal/obsidian in dark mode; warm alabaster/off-white in light mode—never harsh pure `#000` + neon clutter).
- **Typography & Editorial Hierarchy:** `Fonts In Use` (`https://fontsinuse.com/`) — intentional font pairings, tight letter-spacing (`tracking-tight`) on display headlines, `tabular-nums` on metrics/IDs/timers, and unmistakable contrast between display headers, uppercase micro-labels, and body copy.
- **Swiss Grid & Modern Web Polish:** `Bestwebsite.gallery` (`https://bestwebsite.gallery/`), `Siteinspire.com` (`https://www.siteinspire.com/`), `Httpster.net` (`https://httpster.net/`), `Hoverstat.es` (`https://www.hoverstat.es/`), `Designmadeingermany.de` (`https://www.designmadeingermany.de/`) — disciplined Swiss/editorial grids, crisp alignment, and tasteful micro-interactions that elevate usability.

## 3. Anti-Generic ("No AI-Slop") Guardrails
- **Banned Patterns:** Never use default purple-blue AI gradients, repetitive 3-column icon-in-a-box grids, generic drop-shadow cards everywhere, or unstyled browser inputs.
- **Performance First:** Keep all animations smooth at 60fps using GPU-composited properties (`transform`, `opacity`). Avoid heavy WebGL/3D canvases on data-dense dashboards or forms where speed and readability come first.
- **Clean Integration:** Install required packages (`framer-motion`, `lucide-react`, etc.) cleanly via npm without breaking existing API integrations or state logic.