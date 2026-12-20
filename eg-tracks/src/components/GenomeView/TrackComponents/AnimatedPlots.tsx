import { lazy, Suspense, type ComponentType } from "react";
import { BASIC } from "../../../lib/browserFeatures";

type Renderers = typeof import("./DynamicRenderers");
const load = BASIC ? null : () => import("./DynamicRenderers");

function plot<Props extends { options: { height?: number } }>(select: (module: Renderers) => ComponentType<Props>) {
  if (!load) return (_props: Props) => null;
  const View = lazy(async () => ({ default: select(await load()) }));

  return function AnimatedPlot(props: Props) {
    return (
      <Suspense fallback={<div role="status" style={{ height: props.options.height }}>Loading animation…</div>}>
        <View {...props} />
      </Suspense>
    );
  };
}

export const DynamicplotTrackComponent = plot(module => module.DynamicplotTrackComponent);
export const DynamicInteractionTrackComponents = plot(module => module.DynamicInteractionTrackComponents);
export const DynamicBedTrackComponents = plot(module => module.DynamicBedTrackComponents);
export const DynamicNumericalTrack = plot(module => module.DynamicNumericalTrack);
