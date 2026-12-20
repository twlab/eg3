import React, { useRef, useEffect } from "react";

interface OutsideClickDetectorProps {
  ignoreSelector?: string;
  onOutsideClick?: () => void;
  innerRef?: (node: Node | null) => void;
  children: React.ReactNode;
}

const OutsideClickDetector: React.FC<OutsideClickDetectorProps> = ({
  onOutsideClick,
  ignoreSelector,
  children,
}) => {
  const nodeRef = useRef<Node | null>(null);

  const handleRef = (node: Node | null) => {
    nodeRef.current = node;
  };

  const detectOutsideClick = (event: MouseEvent) => {
    const path = event.composedPath();
    if (
      nodeRef.current &&
      // A shadow root retargets event.target to the host for document listeners.
      !path.includes(nodeRef.current) &&
      !(ignoreSelector && path.some(node => node instanceof Element && node.matches(ignoreSelector))) &&
      onOutsideClick
    ) {
      onOutsideClick();
    }
  };

  useEffect(() => {
    // Use mouseup (and touchend) so users can press-and-drag to select
    // text inside the tooltip without it closing on initial mousedown.
    document.addEventListener("pointerup", detectOutsideClick);

    return () => {
      document.removeEventListener("pointerup", detectOutsideClick);
    };
  }, []);

  return (
    <div style={{ position: "relative", zIndex: 50 }} ref={handleRef}>
      {children}
    </div>
  );
};

export default OutsideClickDetector;
