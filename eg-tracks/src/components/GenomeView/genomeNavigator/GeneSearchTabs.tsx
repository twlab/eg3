import { useEffect, useRef, useState } from "react";
import type { SearchTab } from "../../../geneSearch/sources";

interface Props {
  id: string;
  tabs: SearchTab[];
  selected: number;
  onReload?: () => void;
  reloading: boolean;
  onSelect: (index: number, pointer: boolean) => void;
}

// Browsing tab labels (including with the arrow keys) never fetches a
// release. Enter, Space or a click explicitly activates it.
export default function GeneSearchTabs({ id, tabs, selected, onSelect, onReload, reloading }: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const list = strip.current!;
    function measure() {
      const left = list.scrollLeft > 1;
      const right = list.scrollWidth - list.scrollLeft > list.clientWidth + 1;
      setEdges(prev => prev.left === left && prev.right === right ? prev : { left, right });
    }
    measure();
    // A narrower panel must still show the active tab. Scrolling the tab
    // strip to browse other labels should not move focus or select a track.
    const resize = new ResizeObserver(() => {
      const target = list.querySelector('[aria-selected="true"]');
      if (target) {
        const rect = target.getBoundingClientRect();
        const bounds = list.getBoundingClientRect();
        if (rect.left < bounds.left) list.scrollLeft -= bounds.left - rect.left;
        if (rect.right > bounds.right) list.scrollLeft += rect.right - bounds.right;
      }
      measure();
    });
    resize.observe(list);
    list.addEventListener("scroll", measure);
    return () => { resize.disconnect(); list.removeEventListener("scroll", measure); };
  }, [tabs, selected]);

  const overflow = edges.left || edges.right;
  function scroll(step: number) {
    const list = strip.current!;
    list.scrollBy({ left: step * list.clientWidth * 0.75 });
  }

  return (
    <div className="eg-gene-tabs">
      {overflow && <button type="button" disabled={!edges.left} aria-label="Scroll annotations left"
        onClick={() => scroll(-1)}>‹</button>}
      <div role="tablist" aria-label="Gene annotations" ref={strip}>
        {tabs.map(({ label }, i) => (
          <button type="button" key={i} role="tab" id={id + "-tab-" + i}
            title={label} aria-selected={selected === i} tabIndex={selected === i ? 0 : -1}
            aria-controls={id + "-panel"}
            onClick={event => {
              event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              onSelect(i, event.detail > 0);
            }}
            onKeyDown={event => {
              let index: number;
              switch (event.key) {
                case "ArrowLeft": index = (i + tabs.length - 1) % tabs.length; break;
                case "ArrowRight": index = (i + 1) % tabs.length; break;
                case "Home": index = 0; break;
                case "End": index = tabs.length - 1; break;
                default: return;
              }
              event.preventDefault();
              event.stopPropagation();
              const target = strip.current?.children[index] as HTMLButtonElement;
              target.focus({ preventScroll: true });
              target.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}>
            {label}
          </button>
        ))}
      </div>
      {overflow && <button type="button" disabled={!edges.right} aria-label="Scroll annotations right"
        onClick={() => scroll(1)}>›</button>}
      {onReload && <button type="button" className="eg-gene-reload" onClick={onReload}
        disabled={reloading} title={`Reload the search index for ${tabs[selected].label}`}>
        <span aria-hidden="true">↻</span> Reload index
      </button>}
    </div>
  );
}
