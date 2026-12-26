// Motion presets calibrated from ui-animation-skill (`EASE_PRO` & `SPRING_PRO`)
// adapted for crisp, 60fps GPU-only (transform + opacity) civic web interactions.

export const EASE_ENTER = [0.5, 0, 0, 1] as const;
export const EASE_SNAP = [0.16, 1, 0.3, 1] as const;
export const EASE_MOVE = [0.85, 0, 0.15, 1] as const;
export const EASE_EXIT = [0.7, 0, 0.84, 0] as const;
export const EASE_SMOOTH = EASE_SNAP;

export const SPRING_SNAPPY = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
  mass: 0.75,
};

export const SPRING_GENTLE = {
  type: "spring" as const,
  stiffness: 320,
  damping: 28,
  mass: 0.85,
};

export const SPRING_POP = {
  type: "spring" as const,
  stiffness: 460,
  damping: 26,
  mass: 0.65,
};

export const SPRING_MORPH = {
  type: "spring" as const,
  stiffness: 360,
  damping: 28,
  mass: 0.8,
};

export const TAB_PAGE_VARIANTS = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.22, ease: EASE_SNAP },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.14, ease: EASE_EXIT },
  },
};

export const MODAL_BACKDROP_VARIANTS = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.18, ease: EASE_ENTER } },
  exit: { opacity: 0, transition: { duration: 0.14, ease: EASE_EXIT } },
};

export const MODAL_PANEL_VARIANTS = {
  initial: { opacity: 0, scale: 0.96, y: 10 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: SPRING_SNAPPY,
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    y: 6,
    transition: { duration: 0.14, ease: EASE_EXIT },
  },
};

export const STAGGER_CONTAINER = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.045, delayChildren: 0.02 },
  },
};

export const STAGGER_ITEM = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: EASE_SNAP },
  },
};

export const DISCLOSURE_VARIANTS = {
  initial: { opacity: 0, y: -4 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.18, ease: EASE_SNAP },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.12, ease: EASE_EXIT },
  },
};
