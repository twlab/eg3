import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  panelCounter,
  onPathChange,
}: {
  children: React.ReactNode;
  destinations?: NavigationDestination[];
  rootOptions?: NavigationDestinationOptions;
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
  const setPath = (p: NavigationPath) => {
    setPathState(p);
    onPathChange?.(p);
  };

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
      <div className="flex flex-col h-full bg-white dark:bg-dark-background">
        {/* <NavigationToolbar
          options={currentOptions}
          canGoBack={path.length > 0}
          pop={() => setPath(path.slice(0, -1))}
        /> */}
        <div className="relative flex-1 overflow-hidden min-w-[5vw]" ref={ref}>
          <div
            className="absolute overflow-y-scroll"
            style={{
              width,
              height,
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
                key={element.path}
                className="absolute overflow-y-scroll bg-white dark:bg-dark-background"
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
                  <destination.component />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </NavigationStackContext.Provider>
  );
}
