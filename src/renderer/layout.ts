/**
 * The window widths the layout changes at. styles.css uses the same numbers in its width media
 * queries (tests/unit/design-tokens.test.ts keeps them equal); no other width query exists.
 */

/** Up to this width the list is narrower and dense bars drop their labels. */
export const COMPACT_MAX_WIDTH = 1279;

/**
 * Up to this width the main navigation is off-canvas behind a menu button. The minimum window
 * (1080 px) keeps it docked; narrower widths are only reached through zoom.
 */
export const OFF_CANVAS_MAX_WIDTH = 1079;

export const OFF_CANVAS_QUERY = `(max-width: ${String(OFF_CANVAS_MAX_WIDTH)}px)`;
