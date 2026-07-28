/**
 * The one place the app decides which Entitlements implementation is live.
 *
 * At M7 this swaps `devEntitlements` for the RevenueCat-backed implementation
 * and no screen changes.
 */

import { createContext, useContext, type ReactNode } from 'react';
import { devEntitlements, type Entitlements } from './entitlements';

const EntitlementsContext = createContext<Entitlements>(devEntitlements);

export function EntitlementsProvider({
  children,
  value = devEntitlements,
}: {
  children: ReactNode;
  value?: Entitlements;
}) {
  return <EntitlementsContext.Provider value={value}>{children}</EntitlementsContext.Provider>;
}

export function useEntitlements(): Entitlements {
  return useContext(EntitlementsContext);
}
