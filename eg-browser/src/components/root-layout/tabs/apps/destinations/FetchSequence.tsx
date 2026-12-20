import { sessionPosition } from "@/lib/sessionPosition";
import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  DisplayedRegionModel,
  TwoBitSource,
  CopyToClip,
  GenomeSerializer,
  RegionSet,
  GenomeCoordinate,
} from "wuepgg3-track";
import "./FetchSequence.css";
import "./AppForms.css";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import NavigationContext from "wuepgg3-track/src/models/NavigationContext";

const SEQ_LIMIT = 10000; // 10kb

const defaultQueryList = `chr6:52425276-52425961
chr1:10001000-10001400`;

export const FetchSequence: React.FC = () => {
  useExpandedNavigationTab();
  const currentSession = useAppSelector(selectCurrentSession);
  const _genomeConfig = useCurrentGenome();
  const userViewRegion = currentSession?.selectedRegionSet
    ? currentSession.userViewRegion
    : currentSession && sessionPosition(currentSession);

  const genomeConfig = useMemo(
    () => (_genomeConfig ? GenomeSerializer.deserialize(_genomeConfig) : null),
    [_genomeConfig],
  );
  // Memoize selectedRegion to avoid unnecessary recalculation
  const selectedRegion = useMemo(() => {
    if (currentSession && genomeConfig) {
      let newViewRegion;
      try {
        const selectedRegionSet: any = currentSession?.selectedRegionSet;
        if (userViewRegion) {
          if (selectedRegionSet) {
            let setNavContext;
            if (typeof selectedRegionSet === "object") {
              const newRegionSet = RegionSet.deserialize(selectedRegionSet);
              setNavContext = newRegionSet.makeNavContext();
            } else {
              setNavContext = selectedRegionSet.makeNavContext();
            }
            setNavContext._isRegionSet = true;

            const contextCoord = setNavContext.parse(
              userViewRegion as GenomeCoordinate,
            );

            return new DisplayedRegionModel(setNavContext, ...contextCoord);
          } else {
            newViewRegion = genomeConfig.navContext.parse(
              userViewRegion as GenomeCoordinate,
            );
          }
        } else {
          newViewRegion = genomeConfig.navContext.parse(
            genomeConfig.defaultRegion,
          );
        }

        if (newViewRegion) {
          return new DisplayedRegionModel(
            genomeConfig.navContext,
            ...newViewRegion,
          );
        }
      } catch (e) {
        return new DisplayedRegionModel(genomeConfig.navContext);
      }
    }
  }, [genomeConfig, userViewRegion, currentSession?.selectedRegionSet]);

  const twoBitSourceRef = useRef<TwoBitSource | null>(null);
  const handleClearCurrentSeq = () => {
    setCurrentRegionSeq("");
  };
  useEffect(() => {
    if (genomeConfig?.twoBitURL) {
      twoBitSourceRef.current = new TwoBitSource(genomeConfig.twoBitURL);
    } else {
      twoBitSourceRef.current = null;
    }
  }, [genomeConfig?.twoBitURL]);

  const [currentRegionSeq, setCurrentRegionSeq] = useState<string>("");
  const [queryList, setQueryList] = useState<string>(defaultQueryList);
  const [listRegionSeq, setListRegionSeq] = useState<string>("");

  const fetchSequence = async (region: any): Promise<string | undefined> => {
    if (!twoBitSourceRef.current) {
      setCurrentRegionSeq("Genomic sequence is not added to this genome yet.");
      return;
    }
    try {
      const sequence = await twoBitSourceRef.current.getData(region);
      return sequence[0].sequence;
    } catch (error: any) {
      return error.toString();
    }
  };

  const handleCurrentFetch = async () => {
    if (!selectedRegion) {
      setCurrentRegionSeq("No region selected.");
      return;
    }
    setCurrentRegionSeq("Loading...");
    const seq = await fetchSequence(selectedRegion);
    setCurrentRegionSeq(seq || "");
  };

  const handleListFetch = async () => {
    setListRegionSeq("Loading...");
    const inputListRaw = queryList.trim().split("\n");
    const inputListRaw2 = inputListRaw.map((item) => item.trim());
    const inputList = inputListRaw2.filter((item) => item !== "");
    if (inputList.length > 100) {
      window.alert("Input list too long (> 100)");
      setListRegionSeq("");
      return null;
    }
    if (!selectedRegion) {
      window.alert("No region context available.");
      setListRegionSeq("");
      return null;
    }
    const context = selectedRegion.getNavigationContext();
    if (inputList.length === 0) {
      window.alert(
        "Input content is empty or cannot find any location on genome",
      );
      setListRegionSeq("");
      return null;
    }
    const promise = inputList.map((symbol) => {
      try {
        const interval = context.parse(symbol);
        if (interval && interval.getLength() <= SEQ_LIMIT) {
          const reg = new DisplayedRegionModel(context, ...interval);
          return fetchSequence(reg);
        }
      } catch (error) {
        return Promise.resolve("");
      }
      return Promise.resolve("");
    });
    const seqs = await Promise.all(promise);
    const seqFasta = seqs.map((seq, i) => `>${inputList[i]}\n${seq}`);
    setListRegionSeq(seqFasta.join("\n"));
  };

  const handleListChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setQueryList(event.target.value);
  };

  const resetList = () => {
    setQueryList("");
  };

  useEffect(() => {
    setCurrentRegionSeq("");
  }, [selectedRegion]);

  const region = selectedRegion?.currentRegionAsInput();
  const seq = region && currentRegionSeq ? '>' + region + '\n' + currentRegionSeq : "";

  return (
    <div className="eg-app-form">
      {region && (
        <section className="eg-panel-section">
          <h2 className="eg-panel-heading">Current region</h2>
          <div className="eg-app-row">
            <span>{region}</span>
            <button className="eg-action" onClick={handleCurrentFetch}>Fetch</button>
            {seq && <>
              <CopyToClip value={seq} />
              <button className="eg-action eg-outline" onClick={handleClearCurrentSeq}>Clear</button>
            </>}
          </div>
          <p className="eg-panel-note">For the current view, zoom to 10 kb or less.</p>
          {seq && <pre className="FetchSequence-seq">{seq}</pre>}
        </section>
      )}
      <section className="eg-panel-section">
        <label className="eg-app-field">
          <span className="eg-panel-heading">List of regions</span>
          <span className="eg-panel-note font-normal">
            Enter up to 100 regions, one per line. Regions longer than 10 kb are skipped.
          </span>
          <textarea value={queryList} onChange={handleListChange} rows={8} spellCheck={false} />
        </label>
        <div className="eg-app-row">
          <button className="eg-action" onClick={handleListFetch}>Batch fetch</button>
          <button className="eg-action eg-outline" onClick={resetList}>Reset</button>
          {listRegionSeq && <CopyToClip value={listRegionSeq} />}
        </div>
        {listRegionSeq && <pre className="FetchSequence-seq">{listRegionSeq}</pre>}
      </section>
    </div>
  );
};

export default FetchSequence;
