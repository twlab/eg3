import type { CardPanelProps } from "wuepgg3-track";
import ResizablePanel from "./ResizablePanel";

/**
 * The panel a kept card of the pangenome view is drawn in: ResizablePanel,
 * handed down to the tracks package through its CardPanelContext
 * (RootLayout), since that package cannot import from this app.
 *
 * A panel of its own (`independent`): its size is the cards' own, which the
 * tracks package keeps in the browser, and not the navigation tabs'.
 */
export default function CardPanel({
  width,
  height,
  minWidth,
  minHeight,
  onClose,
  onResize,
  onPinChange,
  children,
}: CardPanelProps) {
  return (
    <ResizablePanel
      initialWidth={width}
      initialHeight={height}
      minWidth={minWidth}
      minHeight={minHeight}
      onClose={onClose}
      onResize={onResize}
      onPinChange={onPinChange}
      navigationPath={[]}
      header
      independent
    >
      {children}
    </ResizablePanel>
  );
}
