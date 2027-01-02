"use client";
import { createElement, useEffect, useRef, useState } from "react";
import { createPangenome } from "./index.js";

// Mount only on the client. A React app can feed onChange back to view
// without replacing the reader, resetting the plot or starting a loop.
export function PangenomeViewer({ view = {}, theme, onChange, onError, className, style }) {
  const host = useRef(null);
  const callbacks = useRef({});
  const instance = useRef();
  const [error, setError] = useState("");
  const serialized = JSON.stringify(view);
  const graph = view.graph ?? "example-1";
  const assembly = view.assembly ?? "hg38";
  useEffect(() => { callbacks.current = { onChange, onError }; });
  useEffect(() => () => {
    instance.current?.viewer.destroy();
    instance.current = undefined;
  }, []);
  useEffect(() => {
    const previous = instance.current;
    setError("");
    if (previous && previous.graph === graph && previous.assembly === assembly && previous.theme === theme) {
      if (previous.last === serialized) return;
      let active = true;
      previous.viewer.ready.then(() => {
        if (!active) return;
        try {
          previous.viewer.setView(JSON.parse(serialized));
          previous.last = serialized;
        } catch (reason) {
          callbacks.current.onError?.(reason);
          setError(reason.message);
        }
      }, () => {});
      return () => { active = false; };
    }

    previous?.viewer.destroy();
    instance.current = undefined;
    try {
      const viewer = createPangenome(host.current, {
        ...JSON.parse(serialized), theme,
        onChange(next) {
          if (instance.current?.viewer !== viewer) return;
          instance.current.last = JSON.stringify(next);
          callbacks.current.onChange?.(next);
        },
        onError(reason) { callbacks.current.onError?.(reason); },
      });
      instance.current = { viewer, last: serialized, graph, assembly, theme };
    } catch (reason) {
      setError(reason.message);
      callbacks.current.onError?.(reason);
    }
  }, [graph, assembly, theme, serialized]);
  return createElement("div", { className, style },
    createElement("div", { ref: host }),
    error && createElement("div", { role: "alert" }, error));
}
