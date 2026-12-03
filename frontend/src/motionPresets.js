// Shared `motion` (motion/react) animation presets, reused across pages so
// the whole site shares the same easing, duration and stagger timing.

// Fades a section in as it scrolls into view (plays once per section).
export const fadeInUp = {
  initial: { opacity: 0, y: 28 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.3 },
  transition: { duration: 0.6, ease: 'easeOut' },
};

// Same fade, but plays immediately on mount instead of waiting for scroll,
// for content that is already visible above the fold.
export const fadeInUpOnMount = {
  initial: { opacity: 0, y: 28 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.6, ease: 'easeOut' },
};

// Reveals a group of cards one after another as the group scrolls into view.
export const staggerContainer = {
  initial: 'hidden',
  whileInView: 'show',
  viewport: { once: true, amount: 0.2 },
  variants: {
    hidden: {},
    show: { transition: { staggerChildren: 0.12 } },
  },
};

// Same stagger timing, but the group plays on mount instead of on scroll.
export const staggerContainerOnMount = {
  initial: 'hidden',
  animate: 'show',
  variants: staggerContainer.variants,
};

export const staggerItem = {
  variants: {
    hidden: { opacity: 0, y: 24 },
    show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: 'easeOut' } },
  },
};

// A lighter touch for compact chrome (nav links, pills) where a vertical
// lift would look cramped — scale only.
export const navHover = {
  whileHover: { scale: 1.06 },
  whileTap: { scale: 0.94 },
  transition: { duration: 0.15, ease: 'easeOut' },
};

export const hoverLift = {
  whileHover: { y: -4, scale: 1.02 },
  whileTap: { scale: 0.98 },
  transition: { duration: 0.2, ease: 'easeOut' },
};

// A staggered card that also lifts on hover/tap — the common combination
// for grids/lists of clickable cards.
export const staggerCard = {
  variants: staggerItem.variants,
  ...hoverLift,
};
