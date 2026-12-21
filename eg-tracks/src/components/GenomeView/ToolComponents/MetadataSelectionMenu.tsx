import { useLayoutEffect, useRef, useState } from "react";
import { PlusIcon, XMarkIcon } from "@heroicons/react/24/outline";
import type { TrackModel } from "../../../models/TrackModel";
import "./MetadataSelectionMenu.css";

type MetadataTrack = Pick<TrackModel, "id" | "type" | "name" | "metadata">;

interface MetadataSelectionMenuProps {
  terms?: string[];
  open: boolean;
  onNewTerms?: (newTerms: string[]) => void;
  suggestedMetaSets?: Set<string>;
  onRemoveTerm?: (termToRemove: string[]) => void;
  tracks?: MetadataTrack[];
  onTracksChange?: (tracks: MetadataTrack[]) => void;
}

export default function MetadataSelectionMenu({
  terms = [],
  open,
  onNewTerms,
  suggestedMetaSets = new Set<string>(),
  onRemoveTerm,
  tracks = [],
  onTracksChange,
}: MetadataSelectionMenuProps) {
  const [customTerm, setCustomTerm] = useState("");
  const [customValue, setCustomValue] = useState("");
  const [pending, setPending] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState(new Set<TrackModel["id"]>());
  const custom = useRef<HTMLDivElement>(null);
  const focusCustom = useRef(false);
  const name = customTerm.trim();
  const value = customValue.trim();
  const current = new Set(terms);
  const duplicate = current.has(name);
  const suggestions = [...suggestedMetaSets].filter(term => !current.has(term));

  // Short track lists can end just below the toolbar. Use the native top
  // layer to escape that scroll container while retaining the local theme
  // and the existing outside-click handling in TrackManager.
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = menu.current;
    const trigger = panel?.previousElementSibling;
    if (!open || !panel?.showPopover || !trigger) return;
    panel.popover = "manual";
    const place = () => {
      const anchor = trigger.getBoundingClientRect();
      const spaceBelow = window.innerHeight - anchor.bottom - 12;
      const above = spaceBelow < 300 && anchor.top > spaceBelow;
      const width = Math.min(290, window.innerWidth - 16);
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.right - width));
      Object.assign(panel.style, {
        left: left + "px",
        top: above ? "auto" : anchor.bottom + 4 + "px",
        bottom: above ? window.innerHeight - anchor.top + 4 + "px" : "auto",
        maxHeight: Math.min(420, above ? anchor.top - 12 : spaceBelow) + "px",
      });
    };
    place();
    panel.showPopover();
    const observer = new ResizeObserver(place);
    observer.observe(trigger.closest(".eg-view-tools") || trigger);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      panel.hidePopover();
    };
  }, [open]);

  // Move focus between the name field and the list only when the user changes
  // steps. The menu stays mounted while hidden in the toolbar.
  useLayoutEffect(() => {
    if (focusCustom.current) {
      custom.current?.querySelector<HTMLElement>("input, button")?.focus();
      focusCustom.current = false;
    }
  }, [pending]);

  function toggleTrack(id: TrackModel["id"]) {
    setSelectedTrackIds(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function reset() {
    focusCustom.current = true;
    setPending(false);
    setCustomTerm("");
    setCustomValue("");
    setSelectedTrackIds(new Set());
  }

  function confirm() {
    onNewTerms?.([name]);
    if (selectedTrackIds.size && onTracksChange) {
      onTracksChange(tracks.map(track => selectedTrackIds.has(track.id)
        ? { ...track, metadata: { ...track.metadata, [name]: value } }
        : track));
    }
    reset();
  }

  function termList(items: string[], remove: boolean) {
    if (!items.length) return <p className="metadata-empty">None</p>;
    const action = remove ? "Remove" : "Add";
    const Icon = remove ? XMarkIcon : PlusIcon;
    return items.map(term => (
      <button key={term} type="button" className="metadata-term"
        aria-label={`${action} "${term}"`} title={`${action} "${term}"`}
        onClick={event => {
          // The chosen button moves to the other group. Retain keyboard focus.
          if (event.detail === 0) {
            const row = event.currentTarget;
            const next = row.nextElementSibling ?? row.previousElementSibling;
            if (next instanceof HTMLButtonElement) next.focus();
            else custom.current?.querySelector<HTMLElement>("input, button")?.focus();
          }
          if (remove) onRemoveTerm?.([term]);
          else onNewTerms?.([term]);
        }}>
        <span>{term}</span>
        <span className="metadata-action"><Icon width={15} aria-hidden="true" />{action}</span>
      </button>
    ));
  }

  return (
    <div className="MetadataSelectionMenu" ref={menu} hidden={!open} role="region" aria-label="Metadata"
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        if (pending) {
          event.stopPropagation();
          reset();
        } else {
          // Let the browser's Escape handler close the menu.
          event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(".eg-metadata-trigger")?.focus();
        }
      }}>
      <h3>Current terms</h3>
      {termList(terms, true)}
      <h3>Suggested terms</h3>
      {termList(suggestions, false)}
      <h3>Custom term</h3>
      <div className="metadata-custom" ref={custom}>
        {pending ? (
          <>
            <p>Apply <strong>"{name}"</strong>{value && <> = <strong>"{value}"</strong></>} to tracks:</p>
            <div className="metadata-tracks">
              {!tracks.length && <p className="metadata-empty">No tracks loaded</p>}
              {tracks.map(track => (
                <label key={track.id}>
                  <input type="checkbox" checked={selectedTrackIds.has(track.id)}
                    onChange={() => toggleTrack(track.id)} />
                  <span><span className="metadata-type">{track.type}</span> {track.name || track.id}</span>
                </label>
              ))}
            </div>
            <div className="metadata-actions">
              <button type="button" className="metadata-primary" onClick={confirm}>Confirm</button>
              <button type="button" onClick={reset}>Cancel</button>
            </div>
          </>
        ) : (
          <form onSubmit={event => {
            event.preventDefault();
            if (!name || duplicate) return;
            focusCustom.current = true;
            setPending(true);
          }}>
            <input type="text" aria-label="Term name" value={customTerm} placeholder="Term name..."
              aria-invalid={duplicate} onChange={event => setCustomTerm(event.target.value)} />
            {duplicate && <p role="status">This term is already displayed.</p>}
            <div className="metadata-actions">
              <input type="text" aria-label="Value (optional)" value={customValue} placeholder="Value (optional)..."
                onChange={event => setCustomValue(event.target.value)} />
              <button type="submit" className="metadata-primary" disabled={!name || duplicate}
                title="Add custom term" aria-label="Add custom term">Add</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
