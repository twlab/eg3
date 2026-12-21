import { useEffect, useRef, useState } from "react";
import { Manager, Reference, Popper } from "react-popper";
import parseColor from "parse-color";
import { getContrastingColor } from "../../models/util";

interface ColorPickerProps {
  id?: string;
  inTrackMenu?: boolean;
  color?: string;
  label?: string;
  onChange: (color: { hex: string }) => void;
  disableAlpha?: boolean;
}

const loadPicker = () => import("react-color").then(module => module.SketchPicker);

// Mount only while the popover is open. A failed download can be retried
// without closing the track menu or remounting the browser.
function PickerContents({ color, onChange, disableAlpha }: ColorPickerProps) {
  const [Picker, setPicker] = useState<Awaited<ReturnType<typeof loadPicker>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    let active = true;
    loadPicker().then(
      SketchPicker => { if (active) setPicker(() => SketchPicker); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [failed]);

  if (failed) {
    return <button type="button" onClick={() => setFailed(false)}>Retry color picker</button>;
  }
  if (!Picker) return <span role="status">Loading colors…</span>;
  return <Picker color={color} onChangeComplete={onChange} disableAlpha={disableAlpha} />;
}

export default function ColorPicker({
  id,
  inTrackMenu,
  color,
  label,
  onChange,
  disableAlpha = true,
}: ColorPickerProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const automatic = !color || color === "var(--bg-color)" || color === "var(--font-color)";
  const value = automatic ? "Default" : parseColor(color).hex || color;
  // Highlight, gene and scatter plots share this picker and label the button itself.
  const buttonStyle = inTrackMenu ? undefined : {
    backgroundColor: color,
    color: getContrastingColor(color || "var(--bg-color)"),
    border: "1px solid grey",
    borderRadius: "0.3em",
    padding: "0 5px",
    minWidth: 50,
  };

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (root.current && !event.composedPath().includes(root.current)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return (
    <div ref={root} className={inTrackMenu ? "TrackContextMenu-color" : undefined}>
      <Manager>
        <Reference>
          {({ ref }) => (
            <button
              ref={ref}
              id={id}
              type="button"
              className={inTrackMenu ? "TrackContextMenu-swatch" : undefined}
              style={buttonStyle}
              aria-label={label}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {inTrackMenu && <span style={{ backgroundColor: color }} />}
              {inTrackMenu ? value : label || value}
            </button>
          )}
        </Reference>
        {open && (
          <Popper
            strategy="fixed"
            placement="right-start"
            modifiers={[
              { name: "offset", options: { offset: [0, 6] } },
              { name: "flip", options: { fallbackPlacements: ["left", "right", "top", "bottom"] } },
              { name: "preventOverflow", options: { padding: 8, altAxis: true } },
            ]}
          >
            {({ ref, style }) => (
              <div ref={ref} style={style} className="TrackContextMenu-picker">
                <PickerContents
                  color={automatic ? undefined : color}
                  onChange={onChange}
                  disableAlpha={disableAlpha}
                />
              </div>
            )}
          </Popper>
        )}
      </Manager>
    </div>
  );
}
