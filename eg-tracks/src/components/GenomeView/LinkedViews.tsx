import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Actions, Layout, Model, TabSetNode } from "flexlayout-react";
import { BROWSER, IMAGE, fitFloatingPanels, linkedLayout, revealImage, syncPanels, tabId, toggleFloat } from "../../models/layoutUtils";
import type TrackModel from "../../models/TrackModel";
import { MicroscopyPane, type MicroscopyImage } from "./TrackComponents/imageTrackComponents/Microscopy";
import "flexlayout-react/style/light.css";
import "./AppLayout.css";

const STACK_AT = 780;

interface Props {
  browser: ReactNode;
  genome: string;
  dark: boolean;
  height?: number | null;
  structures: TrackModel[];
  image?: MicroscopyImage;
  onCloseImage: () => void;
  onCloseStructures: (closed: TrackModel[]) => void;
  renderStructure: (track: TrackModel) => ReactNode;
}

export default function LinkedViews({
  browser, genome, dark, height, structures, image, onCloseImage, onCloseStructures, renderStructure,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);
  const [model, setModel] = useState<Model>();
  const hasImage = !!image;
  const figure = hasImage && structures.length > 0;
  const reset = useCallback(() => {
    const narrow = host.current!.clientWidth < STACK_AT;
    // Reuse the existing tab instances, including their WebGL contexts.
    setModel(linkedLayout(genome, structures, hasImage, narrow, model));
  }, [genome, structures, hasImage, model]);

  useLayoutEffect(() => {
    if (!model) {
      reset();
      return;
    }
    syncing.current = true;
    try {
      syncPanels(model, structures, hasImage);
    } finally {
      syncing.current = false;
    }
  }, [model, structures, hasImage, reset]);

  // A tool dock or an embedded host can change the available space even
  // when the browser window stays the same size.
  useLayoutEffect(() => {
    if (!model) return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect;
      if (!width || !height) return;
      const vertical = width < STACK_AT;
      if (vertical !== model.isRootOrientationVertical()) {
        model.doAction(Actions.updateModelAttributes({ rootOrientationVertical: vertical }));
      }
      const fitted = fitFloatingPanels(model, width, height);
      if (fitted !== model) setModel(fitted);
    });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, [model]);

  const selection = useRef<MicroscopyImage | undefined>(undefined);
  useLayoutEffect(() => {
    if (!model) return;
    if (image && selection.current !== image) revealImage(model);
    selection.current = image;
  }, [model, image]);

  return (
    <div ref={host} className="eg-linked-views" data-dark={dark} style={{ height: height || undefined }}>
      {model && <Layout
        model={model}
        supportsPopout={false}
        constrainFloatPanels
        onModelChange={current => {
          if (syncing.current) return;
          // Also handle multi-tab closes from the keyboard and context menu.
          const closed = structures.filter(track => !current.getNodeById(tabId(track)));
          if (closed.length) onCloseStructures(closed);
          if (image && !current.getNodeById(IMAGE)) onCloseImage();
        }}
        onRenderTabSet={(set, values) => {
          if (!(set instanceof TabSetNode)) return;
          const tab = set.getSelectedNode();
          if (!tab) return;
          if (tab.getId() === BROWSER) {
            values.buttons.push(
              <button key="reset" type="button" className="eg-pane-action" onClick={reset}
                title={figure ? "Restore the genome, 3D and microscopy arrangement" : "Return all panels to their starting positions"}>
                {figure ? "Figure 1 layout" : "Reset layout"}
              </button>,
            );
          } else {
            const floating = tab.getLayoutId() !== Model.MAIN_LAYOUT_ID;
            values.buttons.push(
              <button key="dock" type="button" className="eg-pane-action"
                onClick={() => toggleFloat(model, tab, host.current!.clientWidth, host.current!.clientHeight)}>
                {floating ? "Dock" : "Float"} {tab.getId() === IMAGE ? "image" : "3D"}
              </button>,
            );
          }
        }}
        factory={node => {
          const id = node.getId();
          if (id === BROWSER) return <div className="eg-linear-pane">{browser}</div>;
          if (id === IMAGE) return image && <MicroscopyPane image={image} />;
          const track = structures.find(item => tabId(item) === id);
          return track && renderStructure(track);
        }}
      />}
    </div>
  );
}
