/**
 * Entitlements: what this player has paid to unlock.
 *
 * This lives in /app on purpose. /core must not know that money exists — game
 * rules that ask a purchase API are untestable and unsimulatable, and the sim
 * harness would have to stub a store SDK to run a fight.
 *
 * Until M7 the implementation is hardcoded. At M7 the RevenueCat implementation
 * gets written against this same interface and swapped in at the provider, and
 * nothing else in the app changes.
 *
 * The plan, for reference: free to download, act 1 playable forever with no
 * timers and no ads, one non-consumable unlock for acts 2 and 3, the extra
 * characters, and daily runs.
 */

export interface Entitlements {
  /** True when the player owns the full-version unlock. */
  hasFullVersion(): boolean;
}

/**
 * Dev toggle. Flip this to false to walk through the locked experience without
 * a store account.
 *
 * M7 replaces this whole implementation; it never learns about RevenueCat.
 */
const DEV_HAS_FULL_VERSION = true;

export const devEntitlements: Entitlements = {
  hasFullVersion: () => DEV_HAS_FULL_VERSION,
};

/** Always locked. Used to check the paywall path without touching the toggle above. */
export const lockedEntitlements: Entitlements = {
  hasFullVersion: () => false,
};
