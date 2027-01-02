import { useMemo, useState } from "react";
import { isGenomeAlignment } from "@/lib/trackAssemblies";
import { useQueryGenomes } from "@/lib/hooks/useQueryGenomes";
import CollectionView, {
  ICollectionViewDataSource,
} from "@/components/ui/collection/CollectionView";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  selectCurrentSession,
  updateCurrentSession,
} from "@/lib/redux/slices/browserSlice";
import { ChevronDownIcon } from "@heroicons/react/24/solid";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import "./TrackDirectory.css";

export default function AnnotationTracks() {
  useExpandedNavigationTab();
  const dispatch = useAppDispatch();
  const session = useAppSelector(selectCurrentSession);
  const genomeConfig = useCurrentGenome();
  const queryGenomes = useQueryGenomes(session?.tracks, genomeConfig?.id);
  // The primary genome can arrive after the panel mounts. Remember only
  // explicit choices so it starts open, even on a cold catalog load.
  const [expanded, setExpanded] = useState(new Map<string, boolean>());
  const [lastAdded, setLastAdded] = useState<{ id: string; message: string }>();

  const selectedIds = useMemo(() => {
    return new Set(
      session?.tracks?.map((track) => {
        let trackId;
        if (isGenomeAlignment(track)) {
          trackId = track.url;
        } else {
          const secondaryId = track?.metadata?.genome
            ? track?.metadata?.genome
            : track?.querygenome
              ? track?.querygenome
              : track?.genome
                ? track?.genome
                : genomeConfig?.name
                  ? genomeConfig.name
                  : "";
          trackId = (track.name || track.url) + secondaryId;
        }
        return trackId;
      }),
    );
  }, [session?.tracks, genomeConfig?.name]);

  const combinedGenomeData = useMemo(() => {
    const querySet = new Set<string>();
    const resultArr: Array<any> = [];

    // find annotation from primary genome
    if (genomeConfig) {
      const tracks = genomeConfig.annotationTracks || {};
      resultArr.push({
        genomeName: genomeConfig.name ?? "none",
        tracks: Object.entries(tracks).flatMap(([section, value]) => {
          let trackList: any[] = [];

          if (
            Array.isArray(value) &&
            value.length > 0 &&
            Array.isArray(value[0])
          ) {
            trackList = value.flat();
          } else if (
            !Array.isArray(value) &&
            typeof value === "object" &&
            value !== null
          ) {
            trackList = Object.values(value as Record<string, unknown>).flat();
          } else {
            trackList = Array.isArray(value) ? value : [value];
          }

          const genomeName = genomeConfig.name ?? "none";
          return trackList.map((track) => ({
            section,
            genomeName,
            // composite id (name + genome) so it matches the selectedIds key,
            // which disambiguates the same track name across genomes
            id: (track.name || track.url) + genomeName,
            title: track.label || track.name || track.url,
            data: track,
          }));
        }),
      });
    }

    // find queryGenome genome geomealign
    if (session?.tracks && genomeConfig) {
      for (let i = 0; i < session.tracks.length; i++) {
        const track = session.tracks[i];
        const queryGenome = track?.querygenome
          ? track.querygenome
          : track?.metadata?.genome
            ? track.metadata.genome
            : null;
        if (
          queryGenome &&
          queryGenome !== genomeConfig.name &&
          !querySet.has(queryGenome)
        ) {
          const queryGenomeConfig = queryGenomes.get(queryGenome);
          const queryAnnotationTracks =
            queryGenomeConfig?.annotationTracks || {};
          querySet.add(queryGenome);
          resultArr.push({
            genomeName: queryGenome,
            tracks: Object.entries(queryAnnotationTracks).flatMap(
              ([section, value]) => {
                let trackList: any[] = [];

                if (
                  Array.isArray(value) &&
                  value.length > 0 &&
                  Array.isArray(value[0])
                ) {
                  trackList = value.flat();
                } else if (
                  !Array.isArray(value) &&
                  typeof value === "object" &&
                  value !== null
                ) {
                  trackList = Object.values(
                    value as Record<string, unknown>,
                  ).flat();
                } else {
                  trackList = Array.isArray(value) ? value : [value];
                }

                const genomeName =
                  queryGenomeConfig?.genome.getName() ?? "none";
                return trackList.map((track) => ({
                  section,
                  genomeName,
                  // composite id (name + genome) so it matches the selectedIds key,
                  // which disambiguates the same track name across genomes
                  id: (track.name || track.url) + genomeName,
                  title: track.label || track.name || track.url,
                  data: track,
                }));
              },
            ),
          });
        }
      }
    }

    return resultArr;
  }, [genomeConfig, session?.tracks, queryGenomes]);

  const handleSelect = (item: ICollectionViewDataSource<any>) => {
    const track = { ...item.data };

    track.metadata = {
      ...track.metadata,
      genome: item && item.genomeName ? item.genomeName : "none",
    };

    dispatch(
      updateCurrentSession({
        tracks: [...session!.tracks, track],
      }),
    );
    setLastAdded({
      id: isGenomeAlignment(track) ? track.url : item.id,
      message: `Added ${item.title} (${track.metadata.genome}).`,
    });
  };

  return (
    <div className="eg-track-directory">
      <span role="status" className="sr-only">
        {lastAdded && selectedIds.has(lastAdded.id) && lastAdded.message}
      </span>
      {combinedGenomeData.map((genomeData) => {
        const isPrimary = genomeData.genomeName === genomeConfig?.name;
        const isExpanded = expanded.get(genomeData.genomeName) ?? isPrimary;

        return (
          <section key={genomeData.genomeName}>
            <button
              type="button"
              className="track-genome"
              aria-expanded={isExpanded}
              onClick={() => setExpanded(prev => new Map(prev).set(genomeData.genomeName, !isExpanded))}
            >
              <ChevronDownIcon aria-hidden="true" />
              <strong>{genomeData.genomeName}</strong>
              {isPrimary && <span>Primary</span>}
              <span>{genomeData.tracks.length} track{genomeData.tracks.length !== 1 && "s"}</span>
            </button>
            <div hidden={!isExpanded}>
              <CollectionView
                isPrimaryGenome={isPrimary}
                data={genomeData.tracks}
                selectedIds={selectedIds}
                onSelect={handleSelect}
                searchLabel={`Search ${genomeData.genomeName} annotations`}
              />
            </div>
          </section>
        );
      })}
    </div>
  );
}
