import { lazy, Suspense, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PortalContext, type ITrackModel } from "wuepgg3-track";
import {
  InteractionViews, type InteractionRequest, type InteractionSource,
} from "wuepgg3-track/src/lib/InteractionViews";
import { createSourceRegistry } from "@/lib/sourceRegistry";

const Panel = lazy(() => import("./InteractionPanel"));

export default function InteractionHost({ children, tracks }: { children: ReactNode; tracks: ITrackModel[] }) {
  const [request, open] = useState<InteractionRequest | null>(null);
  const [views] = useState(() => ({ ...createSourceRegistry<InteractionSource>(), open }));
  const target = useContext(PortalContext);
  const model = request && tracks.find(track => String(track.id) === request.id);
  useEffect(() => { if (!model) open(null); }, [model]);
  return (
    <InteractionViews.Provider value={views}>
      {children}
      {request && model && target && createPortal(
        <Suspense fallback={<div role="status">Loading interaction views…</div>}>
          <OpenPanel key={request.id} views={views} request={request} />
        </Suspense>, target)}
    </InteractionViews.Provider>
  );
}

function OpenPanel({ views, request }: {
  views: ReturnType<typeof createSourceRegistry<InteractionSource>> & { open: (request: InteractionRequest | null) => void };
  request: InteractionRequest;
}) {
  const source = useSyncExternalStore(views.subscribe, () => views.get(request.id), () => undefined);
  return <Panel source={source} request={request} onClose={() => views.open(null)} />;
}
