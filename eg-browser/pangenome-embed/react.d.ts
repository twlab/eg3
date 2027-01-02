import type { CSSProperties, ReactElement } from "react";
import type { ComparisonView, ViewerOptions } from "./index.js";

export interface PangenomeProps extends Pick<ViewerOptions, "theme" | "onChange" | "onError"> {
  view?: Partial<ComparisonView>;
  className?: string;
  style?: CSSProperties;
}
export function PangenomeViewer(props: PangenomeProps): ReactElement;
