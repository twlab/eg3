import React, { useState, useRef } from "react";
import "../AppForms.css";
import {
  PlusIcon,
  PencilSquareIcon,
  TrashIcon,
  XMarkIcon,
  CheckCircleIcon,
} from "@heroicons/react/24/outline";

// Local Component
import RegionSetConfig from "./RegionSetConfig";
import Button from "@/components/ui/button/Button";
import type { IRegionSet } from "wuepgg3-track/src/models/RegionSet";
// wuepgg3-track Imports
import {
  RegionSet,
  geneSearchTabs,
  GenomeSerializer,
  DisplayedRegionModel,
} from "wuepgg3-track";

// Redux Imports
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { changeRegionSet } from "@/lib/redux/regionSets";

// Custom Hooks
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";



import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
const RegionSetSelector: React.FC = () => {
  useMidSizeNavigationTab()
  const [showCreate, setShowCreate] = useState(false);
  const [editingSet, setEditingSet] = useState<IRegionSet | null>(null);
  const createSectionRef = useRef<HTMLDivElement>(null);

  const currentSession = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const _genomeConfig = useCurrentGenome();

  const genomeConfig = React.useMemo(
    () => _genomeConfig && GenomeSerializer.deserialize(_genomeConfig), [_genomeConfig],
  );
  const sets = React.useMemo<RegionSet[]>(() => genomeConfig
    ? (currentSession?.regionSets ?? []).map(item => RegionSet.deserialize(item)) : [],
    [currentSession?.regionSets, genomeConfig],
  );
  const errors = React.useMemo(() => sets.map(set => set.getValidationError()), [sets]);
  React.useEffect(() => {
    if (editingSet && !currentSession?.regionSets?.includes(editingSet)) setEditingSet(null);
  }, [currentSession?.regionSets, editingSet]);
  if (!currentSession || !_genomeConfig || !genomeConfig) {
    return null;
  }

  const { genome, annotationTracks, defaultTracks } = genomeConfig;
  const tabs = geneSearchTabs(annotationTracks, currentSession.tracks, genome.getName(),
    currentSession.genomeId, !!currentSession.customGenome, defaultTracks);
  const editorKey = JSON.stringify([currentSession.id, currentSession.genomeId, genome.getName()]);

  const selectedId = currentSession.selectedRegionSet?.id;
  const fullRegion = (set: RegionSet) => new DisplayedRegionModel(set.makeNavContext()).currentRegionAsInput();
  const setConfigured = (newSet: RegionSet) => {
    const set = newSet.serialize();
    if (currentSession.customGenome) set.customChromosomes = _genomeConfig.chromosomes;
    dispatch(changeRegionSet(currentSession.id, {
      type: "save", set, original: editingSet, coordinate: fullRegion(newSet),
    }));
    setEditingSet(null);
    setShowCreate(false);
  };

  const onSetSelected = (index: number | null) => {
    dispatch(changeRegionSet(currentSession.id, {
      type: "view",
      set: index === null ? null : currentSession.regionSets[index],
      coordinate: index === null ? genomeConfig.defaultRegion : fullRegion(sets[index]),
    }));
  };

  const deleteSet = (index: number) => {
    dispatch(changeRegionSet(currentSession.id, {
      type: "delete", original: currentSession.regionSets[index], coordinate: genomeConfig.defaultRegion,
    }));
  };

  const handleAddNewSet = () => {
    setEditingSet(null);
    setShowCreate(true);
    setTimeout(() => {
      createSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 80);
  };

  const handleEditToggle = (index: number) => {
    setShowCreate(false);
    const set = currentSession.regionSets[index];
    setEditingSet(editingSet === set ? null : set);
  };

  return (
    <div className="eg-app-form">
      <div className="eg-app-heading">
        <h3>Gene and region sets</h3>
        {currentSession.selectedRegionSet && (
          <Button outlined onClick={() => onSetSelected(null)}>
            Exit region set view
          </Button>
        )}
      </div>

      {sets.map((set, index) => {
        const isCurrentView = !!selectedId && set.id === selectedId;
        const isEditing = editingSet === currentSession.regionSets[index];
        const numRegions = set.features.length;
        const name = set.name || `Unnamed set of ${numRegions} region(s)`;

        return (
          <div key={set.id ?? index} className="eg-set-item">
            <div className="eg-app-row eg-set-row" aria-current={isCurrentView}>
              <div>
                <strong>{name}</strong>
                <p className="eg-set-summary">
                  {numRegions} region{numRegions !== 1 ? "s" : ""}
                  {isCurrentView && (
                    <span><CheckCircleIcon className="size-4" /> Active view</span>
                  )}
                </p>
              </div>
              <div className="eg-app-row">
                {!isCurrentView && (
                  <Button outlined onClick={() => onSetSelected(index)} disabled={!!errors[index]}>
                    Enter View
                  </Button>
                )}
                <button
                  onClick={() => handleEditToggle(index)}
                  className="eg-app-icon"
                  aria-expanded={isEditing}
                  title={isEditing ? "Close edit" : "Edit set"}
                >
                  <PencilSquareIcon className="size-4" />
                </button>
                <button
                  onClick={() => deleteSet(index)}
                  className="eg-app-icon eg-app-delete"
                  title="Delete set"
                >
                  <TrashIcon className="size-4" />
                </button>
              </div>
            </div>
            {errors[index] && !isEditing && (
              <div className="eg-panel-section" role="alert">Edit this set to continue. {errors[index]}</div>
            )}
            {isEditing && (
              <>
                <div className="eg-app-heading eg-set-edit">
                  <h4 className="eg-panel-heading">Editing &ldquo;{name}&rdquo;</h4>
                  <button
                    onClick={() => setEditingSet(null)}
                    className="eg-app-icon"
                    aria-label="Close editor"
                  >
                    <XMarkIcon className="size-4" />
                  </button>
                </div>
                <RegionSetConfig
                  key={editorKey}
                  tabs={tabs}
                  set={set}
                  onSetConfigured={setConfigured}
                  onClose={() => setEditingSet(null)}
                  genome={genome}
                />
              </>
            )}
          </div>
        );
      })}

      {showCreate ? (
        <div ref={createSectionRef}>
          <div className="eg-app-heading eg-set-edit">
            <h4 className="eg-panel-heading">Create new set</h4>
            <button
              onClick={() => setShowCreate(false)}
              className="eg-app-icon"
              aria-label="Close editor"
            >
              <XMarkIcon className="size-4" />
            </button>
          </div>
          <RegionSetConfig
            key={editorKey}
            tabs={tabs}
            onSetConfigured={setConfigured}
            onClose={() => setShowCreate(false)}
            genome={genome}
          />
        </div>
      ) : (
        <div className="eg-panel-section">
          {sets.length === 0 && (
            <p>Create a set of genes or coordinates to view them side by side or use them in a plot.</p>
          )}
          <div className="eg-app-row">
            <Button onClick={handleAddNewSet} leftIcon={<PlusIcon className="size-4" />}>
              Add New Set
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default RegionSetSelector;
