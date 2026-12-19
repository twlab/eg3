import { createContext } from "react";

/**
 * Provides a DOM element to use as the React portal target.
 * Set this to the root layout container so portals (e.g. config menus)
 * are scoped to the package root rather than document.body.
 */
const PortalContext = createContext<HTMLElement | null>(null);

export default PortalContext;

// Popovers positioned with page coordinates need a target outside the
// scrollable track area. Each full embed provides its own scoped overlay.
export const PagePortalContext = createContext<HTMLElement | null>(null);
