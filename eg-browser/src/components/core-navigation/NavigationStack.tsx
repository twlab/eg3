import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import NotFound from "./NotFound";
import { useElementGeometry } from "@/lib/hooks/useElementGeometry";
// animations removed: no framer-motion

export interface NavigationPathElement {
  path: string;
  params?: Record<string, string>;
}

export type NavigationPath = NavigationPathElement[];

export interface NavigationComponentProps {
  tab?: boolean;
  params?: Record<string, string>;
}

export interface NavigationDestination {
  path: string;
  component: React.ComponentType<NavigationComponentProps>;
  options?: NavigationDestinationOptions;
}

export interface NavigationDestinationOptions {
  tab?: boolean;
  title?: string;
  trailing?: React.ReactNode;
}

interface NavigationStackContext {
  path: NavigationPath;
  setPath: (path: NavigationPath) => void;
  panelCounter?: number;
}

const NavigationStackContext = createContext<NavigationStackContext | null>(
  null,
);

export function useNavigation() {
  const context = useContext(NavigationStackContext);

  if (!context) {
    throw new Error("useNavigation must be used within a NavigationStack");
  }

  const push = useCallback(
    (path: NavigationPathElement) => {
      context?.setPath([...context.path, path]);
    },
    [context],
  );

  const pop = useCallback(() => {
    context?.setPath(context.path.slice(0, -1));
  }, [context]);

  const canGoBack = useMemo(() => context?.path.length > 0, [context?.path]);

  return { push, pop, canGoBack };
}

const notFoundDestination: NavigationDestination = {
  path: "*",
  component: NotFound,
  options: {
    title: "Not Found",
  },
};

export default function NavigationStack({
  children,
  destinations = [],
  rootOptions,
  autoHeightRoot,
  panelCounter,
  onPathChange,
}: {
  children: React.ReactNode;
  destinations?: NavigationDestination[];
  rootOptions?: NavigationDestinationOptions;
  /** Let a content-sized panel such as Share grow with its first page. */
  autoHeightRoot?: boolean;
  panelCounter?: number;
  onPathChange?: (path: NavigationPath) => void;
}) {
  const { ref, width, height } = useElementGeometry();
  useEffect(() => {
    if (panelCounter) {
      if (path.length > 0) setPath(path.slice(0, -1));
    }
  }, [panelCounter]);
  const [path, setPathState] = useState<NavigationPath>([]);
  const stack = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLElement | null)[]>([]);
  const keyboardMove = useRef<{ from: HTMLElement; to: HTMLElement | null } | null>(null);
  const setPath = (p: NavigationPath) => {
    const entering = p.length > path.length;
    const panel = stack.current?.closest(".eg-panel");
    const from = panel?.querySelector<HTMLElement>("button:focus");
    const row = entering ? null : rows.current.pop();
    if (entering) rows.current.push(from ?? null);
    if (from?.matches(":focus-visible") && (entering || row)) {
      keyboardMove.current = { from, to: row ?? null };
    }
    setPathState(p);
    onPathChange?.(p);
  };

  useLayoutEffect(() => {
    const move = keyboardMove.current;
    keyboardMove.current = null;
    if (!move) return;
    // A destination may have already focused its own input.
    const doc = move.from.ownerDocument;
    if (doc.activeElement !== move.from && doc.activeElement !== doc.body) return;
    const target = move.to ?? stack.current?.closest(".eg-panel")
      ?.querySelector<HTMLElement>('.eg-panel-bar button[aria-label="Back"]');
    target?.focus({ preventScroll: true });
  }, [path]);

  const destinationMap: Record<string, NavigationDestination> = useMemo(
    () =>
      destinations.reduce(
        (acc, destination) => {
          acc[destination.path] = destination;
          return acc;
        },
        {} as Record<string, NavigationDestination>,
      ),
    [destinations],
  );

  const currentDestination = useMemo(
    () =>
      path.length > 0 ? destinationMap[path[path.length - 1]?.path] : null,
    [destinationMap, path],
  );

  const currentOptions = useMemo(
    () => (path.length > 0 ? currentDestination?.options : rootOptions),
    [path.length, currentDestination?.options, rootOptions],
  );

  return (
    <NavigationStackContext.Provider value={{ path, setPath, panelCounter }}>
      <div ref={stack} className="flex flex-col h-full eg-panel-page">
        {/* <NavigationToolbar
          options={currentOptions}
          canGoBack={path.length > 0}
          pop={() => setPath(path.slice(0, -1))}
        /> */}
        <div className="relative flex-1 overflow-hidden min-w-[5vw]" ref={ref}>
          <div
            className={autoHeightRoot ? "h-full overflow-auto" : "absolute overflow-auto"}
            style={{
              ...(!autoHeightRoot && { width, height }),
              visibility: path.length ? "hidden" : "visible",
              // transform: path.length > 0 ? "translateX(-33%)" : "translateX(0)",
              // opacity: path.length > 0 ? 0.3 : 1,
              // transition: "transform 220ms ease, opacity 220ms ease",
            }}
          >
            {children}
          </div>

          {path.map((element, idx) => {
            const destination =
              destinationMap[element.path] ?? notFoundDestination;
            // const transform =
            //   idx === path.length - 1 ? "translateX(0)" : "translateX(-33%)";

            return (
              <div
                key={idx + ":" + element.path}
                className="absolute inset-0 overflow-auto eg-panel-page"
                style={{
                  width,
                  height,
                  visibility: idx === path.length - 1 ? "visible" : "hidden",
                  // transition: "transform 220ms ease",
                }}
              >
                {destination.path === "session" ? (
                  <destination.component tab={currentOptions?.tab} />
                ) : (
                  <destination.component params={element.params} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </NavigationStackContext.Provider>
  );
}
