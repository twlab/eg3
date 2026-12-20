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
import { generateUUID, GenomeCoordinate } from "wuepgg3-track";
// wuepgg3-track Imports
import {
  RegionSet,
  GenomeSerializer,
  DisplayedRegionModel,
} from "wuepgg3-track";

// Redux Imports
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  selectCurrentSession,
  updateCurrentSession,
} from "@/lib/redux/slices/browserSlice";

// Custom Hooks
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";



import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
const RegionSetSelector: React.FC = () => {
  useMidSizeNavigationTab()
  const [showCreate, setShowCreate] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const createSectionRef = useRef<HTMLDivElement>(null);

  const currentSession = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const _genomeConfig = useCurrentGenome();

  if (!currentSession || !_genomeConfig) {
    return null;
  }
  const genomeConfig = GenomeSerializer.deserialize(_genomeConfig);
  const genome = genomeConfig?.genome || null;
  if (!genome) {
    return null;
  }

  // Deserialize sets and restore custom `id` that doesn't survive RegionSet.deserialize
  const sets: RegionSet[] = currentSession?.regionSets
    ? currentSession.regionSets.map((item: any) => {
      if (typeof item === "object") {
        const rs = RegionSet.deserialize(item);
        if (item.id) (rs as any).id = item.id;
        return rs;
      }
      return item;
    })
    : [];

  // Use the raw stored id for comparison to avoid object-reference issues
  const selectedId = (currentSession?.selectedRegionSet as any)?.id ?? null;

  const setConfigured = (newSet: RegionSet) => {
    if (editingIndex !== null && editingIndex >= 0 && editingIndex < sets.length) {
      replaceSet(editingIndex, newSet);
      setEditingIndex(null);
    } else {
      addSet(newSet);
      setShowCreate(false);
    }
  };

  const addSet = (newSet: RegionSet) => {
    (newSet as any).id = generateUUID();
    dispatch(
      updateCurrentSession({
        regionSets: [...(currentSession?.regionSets ?? []), newSet],
      }),
    );
  };
  function onSetSelected(set: RegionSet | null) {
    let coordinate: GenomeCoordinate | null = null;
    if (set) {
      coordinate = new DisplayedRegionModel(set.makeNavContext()).currentRegionAsInput();
    } else {
      if (genomeConfig) {
        coordinate = genomeConfig.defaultRegion;
      }
    }
    dispatch(
      updateCurrentSession({
        selectedRegionSet: set,
        userViewRegion: coordinate,
      }),
    );
  }
  function onSetsChanged(newSets: Array<RegionSet>) {
    dispatch(
      updateCurrentSession({
        regionSets: newSets,
      }),
    );
  }
  const replaceSet = (index: number, replacement: RegionSet) => {
    const nextSets: Array<any> = sets.slice();
    nextSets[index] = replacement;
    onSetsChanged(nextSets);
    handleSetChangeSideEffects(index, replacement);
  };

  const deleteSet = (index: number) => {
    const nextSets = sets.filter((_, i) => i !== index);
    if (nextSets.length !== sets.length) {
      onSetsChanged(nextSets);
      handleSetChangeSideEffects(index, null);
      if (editingIndex === index) setEditingIndex(null);
    }
  };

  const handleSetChangeSideEffects = (
    changedIndex: number,
    newSet: RegionSet | null,
  ) => {
    const oldSet = sets[changedIndex];
    if (selectedId && (oldSet as any).id === selectedId) {
      onSetSelected(newSet);
    }
  };

  const handleAddNewSet = () => {
    setEditingIndex(null);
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
    setEditingIndex(editingIndex === index ? null : index);
  };

  return (
    <div className="eg-app-form">
      <div className="eg-app-heading">
        <h3>Gene and region sets</h3>
        {selectedId && (
          <Button outlined onClick={() => onSetSelected(null)}>
            Exit region set view
          </Button>
        )}
      </div>

      {sets.map((set, index) => {
        const isCurrentView = !!selectedId && (set as any).id === selectedId;
        const isEditing = editingIndex === index;
        const numRegions = set.features.length;
        const name = set.name || `Unnamed set of ${numRegions} region(s)`;

        return (
          <div key={(set as any).id ?? index} className="eg-set-item">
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
                  <Button outlined onClick={() => onSetSelected(set)} disabled={numRegions <= 0}>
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
            {isEditing && (
              <>
                <div className="eg-app-heading eg-set-edit">
                  <h4 className="eg-panel-heading">Editing &ldquo;{name}&rdquo;</h4>
                  <button
                    onClick={() => setEditingIndex(null)}
                    className="eg-app-icon"
                    aria-label="Close editor"
                  >
                    <XMarkIcon className="size-4" />
                  </button>
                </div>
                <RegionSetConfig
                  set={set}
                  onSetConfigured={setConfigured}
                  onClose={() => setEditingIndex(null)}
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
