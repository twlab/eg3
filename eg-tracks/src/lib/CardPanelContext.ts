import { createContext } from "react";
import type { ComponentType, ReactNode } from "react";

/**
 * The panel a kept card is drawn in (the pangenome view's KeptPanel.tsx).
 *
 * The app that shows the tracks has its own panel, which the user can move,
 * resize and pin: eg-browser's ResizablePanel. This package cannot import
 * from the app, so the app hands its panel down here (RootLayout). With
 * none handed down, a kept card is a plain box of the same size.
 */
export interface CardPanelProps {
  /** The size it opens at, in pixels. */
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  /** Asked for by its close button, and by a press outside it while it is
      not pinned. */
  onClose: () => void;
  /** The size the user left it at, when a resize ends. */
  onResize: (width: number, height: number) => void;
  onPinChange?: (pinned: boolean) => void;
  children?: ReactNode;
}

const CardPanelContext = createContext<ComponentType<CardPanelProps> | null>(null);

export default CardPanelContext;
