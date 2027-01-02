import React, { useRef, useCallback, useEffect } from "react";
import { MouseButton } from "../../../models/util";

export interface CoordinateDiff {
  dx: number;
  dy: number;
}

interface DragAcrossDivProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "onDragStart" | "onDrag" | "onDragEnd"
  > {
  mouseButton?: MouseButton;
  onDragStart?(event: React.PointerEvent<HTMLDivElement>): void;
  onDragCancel?(): void;
  onDrag?(
    event: React.PointerEvent<HTMLDivElement>,
    coordinateDiff: CoordinateDiff,
  ): void;
  onDragEnd?(
    event: React.PointerEvent<HTMLDivElement>,
    coordinateDiff: CoordinateDiff,
  ): void;
}

function doNothing() {}

/**
 * A <div> that listens for drag-across events, where a user drags the cursor inside the div.  The drag callbacks will
 * fire even for short clicks; be sure to take this possibility into account when working with this component!
 *
 * Implemented as a function component using hooks.
 */
export function DragAcrossDiv(props: DragAcrossDivProps) {
  const {
    mouseButton,
    onDragStart = doNothing,
    onDragCancel = doNothing,
    onDrag = doNothing,
    onDragEnd = doNothing,
    children,
    ...remainingProps
  } = props;

  const originRef = useRef<{ x: number; y: number; id: number; target: Element } | null>(null);

  const cancel = useCallback(() => {
    const origin = originRef.current;
    if (!origin) return;
    originRef.current = null;
    if (origin.target.hasPointerCapture(origin.id)) {
      origin.target.releasePointerCapture(origin.id);
    }
    onDragCancel();
  }, [onDragCancel]);

  useEffect(() => {
    // A pinch can start with one finger on the navigator and another outside it.
    const secondTouch = (event: PointerEvent) => {
      if (event.pointerType === "touch" && !event.isPrimary) cancel();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    const lost = (event: PointerEvent) => {
      if (event.pointerId === originRef.current?.id) cancel();
    };
    window.addEventListener("pointerdown", secondTouch, true);
    window.addEventListener("lostpointercapture", lost, true);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("pointerdown", secondTouch, true);
      window.removeEventListener("lostpointercapture", lost, true);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancel);
    };
  }, [cancel]);

  const mousedown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!event.isPrimary || originRef.current || event.button !== mouseButton) return;
      // Keep clicks on the original SVG target (including the navigator's GOTO arrow).
      const target = event.target as Element;
      target.setPointerCapture(event.pointerId);
      originRef.current = { x: event.clientX, y: event.clientY, id: event.pointerId, target };
      onDragStart(event);
    },
    [mouseButton, onDragStart],
  );

  const mousemove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (originRef.current?.id === event.pointerId) {
        const diff = {
          dx: event.clientX - originRef.current.x,
          dy: event.clientY - originRef.current.y,
        };
        onDrag(event, diff);
      }
    },
    [onDrag],
  );

  const mouseup = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (originRef.current?.id === event.pointerId) {
        const diff = {
          dx: event.clientX - originRef.current.x,
          dy: event.clientY - originRef.current.y,
        };
        originRef.current = null;
        onDragEnd(event, diff);
      }
    },
    [onDragEnd],
  );

  return (
    <div
      onPointerDown={mousedown}
      onPointerMove={mousemove}
      onPointerUp={mouseup}
      onPointerCancel={event => {
        if (event.pointerId === originRef.current?.id) cancel();
      }}
      {...remainingProps}
    >
      {children}
    </div>
  );
}
