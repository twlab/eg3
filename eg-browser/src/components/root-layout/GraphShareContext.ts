import { createContext } from "react";

// Keep source URLs and link choices inside the mounted graph. The ordinary
// Share panel can ask it to open a dialog, but never sees the URLs to shorten.
export const GraphShareContext = createContext<(() => void) | undefined>(undefined);
