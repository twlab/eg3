import React, { createContext, useMemo } from "react";
import type { CSSProperties, PropsWithChildren } from "react";
import type {
  DraggableSyntheticListeners,
  UniqueIdentifier,
} from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import "./SortableItem.css";

interface Props {
  id: UniqueIdentifier;
  onMouseDown?: React.MouseEventHandler<HTMLDivElement>;
  onContextMenu?: React.MouseEventHandler<HTMLDivElement>;
  selectedTool: any;
}

interface Context {
  attributes: Record<string, any>;
  listeners: DraggableSyntheticListeners;
  ref(node: HTMLElement | null): void;
}

const SortableItemContext = createContext<Context>({
  attributes: {},
  listeners: undefined,
  ref() {},
});

export function SortableItem({
  children,
  id,
  onMouseDown,
  onContextMenu,
  selectedTool,
}: PropsWithChildren<Props>) {
  const disableDnD = !(selectedTool.title === "Reorder" && selectedTool.isSelected);
  const {
    attributes,
    isDragging,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
  } = useSortable({ id, disabled: disableDnD });
  const context = useMemo(
    () => ({
      attributes,
      listeners,
      ref: setActivatorNodeRef,
    }),
    [attributes, listeners, setActivatorNodeRef],
  );
  const style: CSSProperties = {
    opacity: isDragging ? 0.4 : undefined,
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLLIElement>) => {
    // Let a swipe on a label scroll long lists even while Reorder is active.
    if (!disableDnD && event.pointerType === "touch" &&
        !(event.target as Element).closest("[data-eg-track-plot]")) return;
    // If dnd-kit provided a pointer listener, call it first so dragging still works.
    const dndPointer = (listeners as any)?.onPointerDown;
    if (typeof dndPointer === "function") {
      dndPointer(event as any);
    }
    // Forward the pointer event to the existing onMouseDown prop (if provided).
    if (onMouseDown) {
      onMouseDown(event as unknown as React.MouseEvent<HTMLDivElement>);
    }
  };

  const handleContextMenu = (event) => {
    event.preventDefault();
    if (onContextMenu) {
      onContextMenu(event);
    }
  };
  return (
    <SortableItemContext.Provider value={context}>
      <li
        className="SortableItem"
        data-eg-reorder={disableDnD ? undefined : ""}
        ref={setNodeRef}
        style={style}
        // A disabled drag handle would mark the entire row, including Retry, disabled.
        {...(disableDnD ? {} : attributes)}
        {...listeners}
        onPointerDown={handlePointerDown}
        onContextMenu={handleContextMenu}
      >
        {children}
      </li>
    </SortableItemContext.Provider>
  );
}
