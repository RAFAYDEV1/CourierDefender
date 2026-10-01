/**
 * One animation language for the whole app.
 * Short, transform/opacity only, and purposeful.
 */
export const EASE = [0.22, 0.61, 0.36, 1] as const;

export const pageEnter = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.22, ease: EASE },
};

export const listStagger = {
  animate: { transition: { staggerChildren: 0.035 } },
};

export const listItem = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE } },
};

export const popIn = {
  initial: { opacity: 0, scale: 0.98 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.98 },
  transition: { duration: 0.15, ease: EASE },
};

export const dropdown = {
  initial: { opacity: 0, y: -4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
  transition: { duration: 0.14, ease: EASE },
};
