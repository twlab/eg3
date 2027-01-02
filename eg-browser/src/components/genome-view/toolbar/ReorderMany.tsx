import React, { useState, useEffect, useContext } from "react";
import { createPortal } from "react-dom";
import { PortalContext } from "wuepgg3-track"
import ResizablePanel from "../../ui/panel/ResizablePanel";
import "./ReorderMany.css";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { updateCurrentSession } from "../../../lib/redux/slices/browserSlice";
import { useAppDispatch } from "../../../lib/redux/hooks";
import { ITrackModel } from "wuepgg3-track";

interface ReorderManyProps {
  tracks: ITrackModel[];
  windowWidth: number;
  handleToolClick: (tool: any) => void;
  anchorEl?: React.RefObject<HTMLElement | null>;
}

// Sortable Item Component using @dnd-kit
interface SortableItemProps {
  id: string;
  track: ITrackModel;
  index: number;
}

const SortableItem: React.FC<SortableItemProps> = ({ id, track, index }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    borderLeftColor: track.options?.color,
  };

  return (
    <div
      ref={setNodeRef}
      className="eg-order-item"
      style={style}
      {...attributes}
      {...listeners}
    >
      <svg aria-hidden="true" className="eg-order-grip" width="8" height="14" viewBox="0 0 8 14" fill="currentColor">
        <circle cx="2" cy="2" r="1.2" /><circle cx="6" cy="2" r="1.2" />
        <circle cx="2" cy="7" r="1.2" /><circle cx="6" cy="7" r="1.2" />
        <circle cx="2" cy="12" r="1.2" /><circle cx="6" cy="12" r="1.2" />
      </svg>
      <span className="eg-panel-note">{index + 1}.</span>
      <span>
        {track.options?.label ? `${track.options.label}` : "Untitled"}
        {track.type && <span className="eg-panel-note">{` (${track.type})`}</span>}
      </span>
    </div>
  );
};

// Custom Slider Component
interface CustomSliderProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
}

const CustomSlider: React.FC<CustomSliderProps> = ({
  value,
  onChange,
  min,
  max,
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const roundedValue = Math.round(parseFloat(e.target.value)); // Ensure the value is an integer
    onChange(roundedValue);
  };

  return (
    <label className="eg-order-columns">
      <span>Columns {value}</span>
      <input
        aria-label="Columns"
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={handleChange}
      />
    </label>
  );
};

// Grid Container Component
interface GridProps {
  items: ITrackModel[];
  colNum: number;
}

const Grid: React.FC<GridProps> = ({ items, colNum }) => {
  return (
    <div
      className="eg-order-grid"
      style={{ gridTemplateColumns: `repeat(${colNum}, minmax(124px, 1fr))` }}
    >
      {items.map((track, index) => (
        <SortableItem
          key={
            track.id || `track-${track.type}-${track.options?.label || index}`
          }
          id={`item-${index}`}
          track={track}
          index={index}
        />
      ))}
    </div>
  );
};

const ReorderMany: React.FC<ReorderManyProps> = ({
  tracks,
  handleToolClick,
  anchorEl,
}) => {
  const dispatch = useAppDispatch();
  const portalTarget = useContext(PortalContext);
  const [items, setItems] = useState<ITrackModel[]>([]);
  const [columnCount, setColumnCount] = useState<number>(1);
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  useEffect(() => {
    setItems([...tracks]);
  }, [tracks]);

  const handleCloseModal = () => {
    handleToolClick(null);
  };

  const anchorRect = anchorEl?.current?.getBoundingClientRect();
  const panelTop = anchorRect ? Math.round(anchorRect.bottom) + 8 : 90;
  const panelLeft = anchorRect ? Math.round(anchorRect.left) : 100;
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = items.findIndex(
        (_, index) => `item-${index}` === active.id
      );
      const newIndex = items.findIndex(
        (_, index) => `item-${index}` === over.id
      );

      setItems((items) => arrayMove(items, oldIndex, newIndex));
    }
  };

  const handleColumnChange = (value: number) => {
    setColumnCount(value);
  };

  return createPortal(
    <div style={{ position: "fixed", top: panelTop, left: panelLeft, zIndex: 1000 }}>
      <ResizablePanel
        title="Reorder Tracks"
        initialWidth={600}
        initialHeight={500}
        onClose={handleCloseModal}
        navigationPath={[]}
        header
        excludeRefs={anchorEl ? [anchorEl] : []}
      >
        <div className="eg-track-order">
          <div className="eg-panel-section">
            <div className="eg-order-actions">
              <p className="eg-panel-note">Drag the dotted handles to reorder tracks, then choose Apply.</p>
              <button
                type="button"
                onClick={() =>
                  dispatch(updateCurrentSession({ tracks: items }))
                }
                className="eg-action"
              >
                Apply
              </button>
            </div>
            <CustomSlider
              value={columnCount}
              onChange={handleColumnChange}
              min={1}
              max={20}
            />
          </div>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={items.map((_, index) => `item-${index}`)}
              strategy={rectSortingStrategy}
            >
              <Grid items={items} colNum={columnCount} />
            </SortableContext>
          </DndContext>
        </div>
      </ResizablePanel>
    </div>,
    portalTarget ?? document.body
  );
};

export default ReorderMany;
