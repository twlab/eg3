import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

import {
  addCustomGenome,
  deleteCustomGenome,
  clearAllGenomes,
  refreshLocalGenomes,
} from "@/lib/redux/thunk/genome-hub";
import { PlusIcon } from "@heroicons/react/24/outline";
import {
  ChevronRightIcon,
  XMarkIcon,
  CheckIcon,
  ExclamationTriangleIcon,
  ArrowTopRightOnSquareIcon,
  RectangleStackIcon,
} from "@heroicons/react/24/outline";
import FileInput from "../ui/input/FileInput";
import { GenomeSerializer, type IGenome } from "wuepgg3-track";
import { PublicFastaChoice } from "./PublicFastaChoice";
import GenomeSchemaView from "./GenomeSchemaView";
import PanelDialog from "@/components/ui/panel/PanelDialog";
import { selectCustomGenomesLoadStatus } from "@/lib/redux/slices/genomeHubSlice";
import { motion, AnimatePresence } from "framer-motion";
import {
  addCustomCollection,
  removeCustomCollection,
  addGenomeToCollection,
  removeGenomeFromCollection,
  removeAssemblyFromCollection,
  removeAssembliesFromAllCollections,
  selectCustomCollections,
  type CustomGenomeEntry,
} from "@/lib/redux/slices/settingsSlice";
import {
  selectOpenNewCollectionForm,
  setOpenNewCollectionForm,
  setGenomePickerTab,
  setFocusCollection,
} from "@/lib/redux/slices/navigationSlice";
import { selectCustomGenomes } from "@/lib/redux/slices/genomeHubSlice";
import GenomePicker from "../genome-picker/GenomePicker";
import { type SpeciesInfo } from "wuepgg3-track";

const panels = { build: "Build from sizes", project: "Open project", upload: "Import JSON", existing: "Add existing genome" } as const;
const OpenGenomeProject = lazy(() => import("./OpenGenomeProject"));
const AssemblyBuilderForm = lazy(() => import("./AssemblyBuilderForm"));

// Shared control styling so every header button is the same height/shape.
const CTRL_BASE =
  "h-9 inline-flex items-center gap-2 px-3 rounded-lg text-sm font-medium whitespace-nowrap transition-colors focus:outline-none focus:ring-2 focus:ring-tint cursor-pointer";
const CTRL_SECONDARY = `${CTRL_BASE} border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-surface text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700`;
const CTRL_PRIMARY = `${CTRL_BASE} bg-tint text-white border border-tint hover:opacity-90`;

export default function AddCustomGenome() {
  const dispatch = useAppDispatch();
  const customCollections = useAppSelector(selectCustomCollections) ?? {};
  const collectionKeys = Object.keys(customCollections);
  const hasCollections = collectionKeys.length > 0;
  const openNewCollectionForm = useAppSelector(selectOpenNewCollectionForm);
  const customGenomes = useAppSelector(selectCustomGenomes) ?? [];
  const customGenomesLoadStatus = useAppSelector(selectCustomGenomesLoadStatus);

  const [review, setReview] = useState<IGenome[]>();
  const [allowed, setAllowed] = useState(new Set<number>());
  const importId = useRef(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<ReturnType<
    typeof GenomeSerializer.validateGenomeObject
  > | null>(null);
  const [fieldWarnings, setFieldWarnings] = useState<
    { label: string; missing: string[] }[]
  >([]);
  const [unusedFieldWarnings, setUnusedFieldWarnings] = useState<
    { label: string; keys: string[] }[]
  >([]);
  const [saveError, setSaveError] = useState("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [showSchema, setShowSchema] = useState(false);

  // Collection management
  const [showCreateInput, setShowCreateInput] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [selected, setSelectedCollection] = useState("");
  // Do not persist the default collection until someone actually adds a genome.
  const selectedCollection = collectionKeys.includes(selected) ? selected : collectionKeys[0] ?? "My genomes";
  const [collectionDropdownOpen, setCollectionDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Add genome panel mode
  const [activePanel, setActivePanel] = useState<keyof typeof panels>("build");
  const [genomesExpanded, setGenomesExpanded] = useState(false);
  const [hubPanelOpen, setHubPanelOpen] = useState(false);

  // Toast notification
  const [toast, setToast] = useState<{
    visible: boolean;
    collection: string;
    already: boolean;
  }>({
    visible: false,
    collection: "",
    already: false,
  });
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Show the toast; `already` = the genome was already in the collection.
  const showToast = (collection: string, already = false) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ visible: true, collection, already });
    toastTimerRef.current = setTimeout(
      () => setToast((t) => ({ ...t, visible: false })),
      7000,
    );
  };

  // Add an uploaded custom genome to the current collection, or tell the user
  // (via toast) if it's already there.
  const addCustomGenomeToCollection = (genome: IGenome) => {
    if (!hasCollections) dispatch(addCustomCollection(selectedCollection));
    const already = (customCollections[selectedCollection] ?? []).some(
      (entry) => entry.name === (genome.name || genome.id) && entry.assemblies.includes(genome.id),
    );
    if (already) {
      showToast(selectedCollection, true);
      return;
    }
    const entry: CustomGenomeEntry = {
      name: genome.name || genome.id,
      logoUrl: "",
      assemblies: [],
      color: "white",
    };
    dispatch(
      addGenomeToCollection({
        collectionName: selectedCollection,
        genome: entry,
        assemblyName: genome.id,
      }),
    );
    showToast(selectedCollection, false);
  };

  // Refresh custom genomes from IndexedDB when panel opens
  useEffect(() => {
    if (hubPanelOpen && customGenomesLoadStatus === "idle") {
      dispatch(refreshLocalGenomes());
    }
  }, [hubPanelOpen, customGenomesLoadStatus, dispatch]);

  // Reset confirm-delete when panel closes
  useEffect(() => {
    if (!hubPanelOpen) setConfirmDeleteId(null);
  }, [hubPanelOpen]);

  // Consume the "open new collection form" flag dispatched from GenomePicker
  useEffect(() => {
    if (openNewCollectionForm) {
      setShowCreateInput(true);
      dispatch(setOpenNewCollectionForm(false));
    }
  }, [openNewCollectionForm, dispatch]);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setCollectionDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => () => { importId.current++; }, []);

  async function readDefinition(file: File | null) {
    const id = ++importId.current;
    setReview(undefined);
    setAllowed(new Set());
    setSaveError("");
    setFieldWarnings([]);
    setUnusedFieldWarnings([]);
    setValidationErrors(null);
    setIsLoading(!!file);
    if (!file) return;
    try {
      const json = await file.text();
      if (id !== importId.current) return;
      const parsedJson = JSON.parse(json);

      // Normalize to array and auto-fill name from id if missing
      const items: IGenome[] = Array.isArray(parsedJson)
        ? parsedJson
        : [parsedJson];
      items.forEach((item) => {
        if (item && !item.name && item.id) {
          item.name = item.id;
        }
      });

      // Check required fields per genome and collect warnings
      const REQUIRED = ["id", "chromosomes", "defaultRegion"] as const;
      const warnings: { label: string; missing: string[] }[] = [];
      items.forEach((item, i) => {
        const missing = REQUIRED.filter((f) => !item[f]);
        if (missing.length > 0) {
          const label = item.name || item.id || `Genome #${i + 1}`;
          warnings.push({ label, missing });
        }
      });
      setFieldWarnings(warnings);

      const result = GenomeSerializer.validateGenomeObject(items);

      // Extra keys not in the schema shouldn't block the upload — as long
      // as the required/type checks pass, let the genome through and just
      // warn the user that those keys are ignored on load.
      const allErrors = result.errors ?? [];
      const blockingErrors = allErrors.filter(
        (e) => e.keyword !== "additionalProperties",
      );
      const extraKeyErrors = allErrors.filter(
        (e) => e.keyword === "additionalProperties",
      );

      const unusedByGenome = new Map<string, Set<string>>();
      extraKeyErrors.forEach((e) => {
        const idxMatch = String(e.instancePath).match(/^\[(\d+)\]/);
        const idx = idxMatch ? Number(idxMatch[1]) : 0;
        const item = items[idx];
        const label = item?.name || item?.id || `Genome #${idx + 1}`;
        const key = e.params?.additionalProperty;
        if (!key) return;
        if (!unusedByGenome.has(label))
          unusedByGenome.set(label, new Set());
        unusedByGenome.get(label)!.add(key);
      });
      setUnusedFieldWarnings(
        Array.from(unusedByGenome.entries()).map(([label, keys]) => ({
          label,
          keys: Array.from(keys),
        })),
      );

      setValidationErrors({
        ...result,
        valid: blockingErrors.length === 0,
        errors: blockingErrors,
      });
      if (blockingErrors.length) return;
      // Picking a JSON file never grants permission to contact a FASTA host.
      if (items.some(genome => genome.publicFasta)) setReview(items);
      else await importGenomes(items);
    } catch {
      if (id === importId.current) setValidationErrors({
        valid: false, normalizedData: [],
        errors: [{ keyword: "parse", instancePath: "", schemaPath: "#", params: {}, message: "Invalid JSON format" }],
      });
    } finally {
      if (id === importId.current) setIsLoading(false);
    }
  }

  async function importGenomes(genomes: IGenome[]) {
    setSaveError("");
    setIsLoading(true);
    try {
      await dispatch(addCustomGenome(genomes)).unwrap();
      if (!hasCollections) dispatch(addCustomCollection(selectedCollection));
      for (const genome of genomes) {
        const entry: CustomGenomeEntry = {
          name: genome.name || genome.id, logoUrl: "", assemblies: [], color: "white",
        };
        dispatch(addGenomeToCollection({ collectionName: selectedCollection, genome: entry, assemblyName: genome.id }));
      }
      setReview(undefined);
      showToast(selectedCollection, false);
    } catch {
      setSaveError("Could not save the genome. Check browser storage and try again.");
    } finally {
      setIsLoading(false);
    }
  }

  function importReviewed() {
    if (!review) return;
    void importGenomes(review.map((genome, index) => {
      if (allowed.has(index)) return genome;
      const local = { ...genome };
      delete local.publicFasta;
      return local;
    }));
  }

  const handleCreateCollection = () => {
    const name = newCollectionName.trim();
    if (!name || name in Object.prototype || name === "prototype") return;
    dispatch(addCustomCollection(name));
    setSelectedCollection(name);
    setNewCollectionName("");
    setShowCreateInput(false);
  };

  const handleAddGenome = (genome: SpeciesInfo, assemblyName: string) => {
    if (!hasCollections) dispatch(addCustomCollection(selectedCollection));
    const already = (customCollections[selectedCollection] ?? []).some(
      (entry) => entry.name === genome.name && entry.assemblies.includes(assemblyName),
    );
    if (already) {
      showToast(selectedCollection, true);
      return;
    }
    const entry: CustomGenomeEntry = {
      name: genome.name,
      logoUrl: genome.logoUrl ?? "",
      assemblies: [],
      color: genome.color ?? "white",
    };
    dispatch(
      addGenomeToCollection({
        collectionName: selectedCollection,
        genome: entry,
        assemblyName,
      }),
    );
    showToast(selectedCollection, false);
  };

  const renderFieldWarnings = () => {
    if (fieldWarnings.length === 0) return null;
    return (
      <div className="bg-orange-50 border border-orange-200 rounded-md p-4 mt-4">
        <h3 className="text-orange-800 font-medium mb-2">
          Missing Required Fields:
        </h3>
        <ul className="list-disc pl-5 text-orange-700 text-sm">
          {fieldWarnings.map(({ label, missing }, i) => (
            <li key={i} className="mb-1">
              <span className="font-mono text-xs">{label}</span> is missing:{" "}
              {missing.map((f) => (
                <span
                  key={f}
                  className="font-mono text-xs bg-orange-100 px-1 rounded mr-1"
                >
                  {f}
                </span>
              ))}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  const renderUnusedFieldWarnings = () => {
    if (unusedFieldWarnings.length === 0) return null;
    return (
      <div className="bg-yellow-50 border border-yellow-200 rounded-md p-4 mt-4">
        <h3 className="text-yellow-800 font-medium mb-2">
          Unused Fields (ignored on load):
        </h3>
        <ul className="list-disc pl-5 text-yellow-700 text-sm">
          {unusedFieldWarnings.map(({ label, keys }, i) => (
            <li key={i} className="mb-1">
              <span className="font-mono text-xs">{label}</span> has fields that
              aren't part of the genome schema and will be ignored:{" "}
              {keys.map((k) => (
                <span
                  key={k}
                  className="font-mono text-xs bg-yellow-100 px-1 rounded mr-1"
                >
                  {k}
                </span>
              ))}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  const renderValidationErrors = () => {
    if (
      !validationErrors ||
      validationErrors.valid ||
      !validationErrors.errors
    ) {
      return null;
    }
    return (
      <div className="bg-red-50 border border-red-200 rounded-md p-4 mt-4">
        <h3 className="text-red-800 font-medium mb-2">Validation Errors:</h3>
        <ul className="list-disc pl-5 text-red-700 text-sm">
          {validationErrors.errors.map((error, index: number) => (
            <li key={index} className="mb-1">
              {error.instancePath && (
                <span className="font-mono text-xs">{error.instancePath}</span>
              )}{" "}
              {error.message}
              {error.params?.missingProperty && (
                <span className="font-mono text-xs">
                  {" "}
                  (missing: '{error.params.missingProperty}')
                </span>
              )}
              {error.params?.additionalProperty && (
                <span className="font-mono text-xs">
                  {" "}
                  (extra: '{error.params.additionalProperty}')
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <div className="flex flex-col relative mb-30">
      {/* Toast notification */}
      <AnimatePresence>
        {toast.visible && (
          <motion.div
            key="genome-toast"
            initial={{ opacity: 0, y: -24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -24 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="fixed top-4 left-1/2 z-[100] -translate-x-1/2 flex items-center gap-3 px-4 py-2.5 rounded-xl shadow-lg bg-gray-900 dark:bg-dark-surface text-white text-sm font-medium"
          >
            <span>
              {toast.already ? "Already in " : "Added to "}
              <span className="font-semibold text-tint">
                "{toast.collection}"
              </span>
            </span>
            <button
              onClick={() => {
                setToast((t) => ({ ...t, visible: false }));
                dispatch(setFocusCollection(toast.collection));
                dispatch(setGenomePickerTab("picker"));
              }}
              className="underline text-blue-300 hover:text-blue-200 cursor-pointer"
            >
              View
            </button>
            <button
              onClick={() => setToast((t) => ({ ...t, visible: false }))}
              className="text-gray-400 hover:text-white ml-1"
              aria-label="Dismiss"
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {showSchema && (
        <PanelDialog title="Custom genome JSON schema" width="72rem" onClose={() => setShowSchema(false)}>
          <div className="eg-panel-section">
            <GenomeSchemaView />
          </div>
        </PanelDialog>
      )}

      <div className="w-full flex justify-center">
        <div className="w-full max-w-3xl px-3 mt-4 flex flex-col gap-3">
                {/* Header toolbar: selector + actions */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Collection</span>
                    {/* Collection selector: name (switch) + count (expand list) */}
                    {!hasCollections ? <strong className="text-sm">{selectedCollection}</strong> :
                    <div className="relative" ref={dropdownRef}>
                      <div className="inline-flex items-stretch h-9 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-surface overflow-hidden">
                        <button
                          onClick={() => setCollectionDropdownOpen((o) => !o)}
                          className="inline-flex items-center gap-2 px-3 text-sm font-semibold text-tint hover:bg-gray-50 dark:hover:bg-gray-700 focus:outline-none cursor-pointer"
                        >
                          <span>
                            {selectedCollection}
                          </span>
                          <motion.div
                            animate={{
                              rotate: collectionDropdownOpen ? 90 : 0,
                            }}
                            transition={{ duration: 0.2, ease: "easeInOut" }}
                          >
                            <ChevronRightIcon className="w-3.5 h-3.5 text-tint" />
                          </motion.div>
                        </button>
                        {hasCollections && (
                          <button
                            onClick={() => setGenomesExpanded((e) => !e)}
                            className="inline-flex items-center gap-1.5 px-2.5 border-l border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-dark-background text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none cursor-pointer"
                            title="View genomes in this collection"
                          >
                            <RectangleStackIcon className="w-3.5 h-3.5 text-tint" />
                            <span className="text-xs font-semibold">
                              {(
                                customCollections[selectedCollection] ?? []
                              ).reduce(
                                (sum, g) => sum + (g.assemblies?.length ?? 1),
                                0,
                              )}
                            </span>
                            <motion.div
                              animate={{ rotate: genomesExpanded ? 90 : 0 }}
                              transition={{ duration: 0.2, ease: "easeInOut" }}
                            >
                              <ChevronRightIcon className="w-3 h-3" />
                            </motion.div>
                          </button>
                        )}
                      </div>
                      <AnimatePresence>
                        {collectionDropdownOpen && (
                          <motion.div
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.15, ease: "easeOut" }}
                            className="absolute z-20 mt-1 min-w-max rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-dark-surface shadow-lg py-1"
                          >
                            {collectionKeys.map((key) => (
                              <div
                                key={key}
                                className="flex items-center group hover:bg-gray-100 dark:hover:bg-gray-700"
                              >
                                <button
                                  onClick={() => {
                                    setSelectedCollection(key);
                                    setCollectionDropdownOpen(false);
                                  }}
                                  className="flex-1 flex items-center gap-2 px-4 py-2 text-sm text-gray-800 dark:text-gray-200"
                                >
                                  <span>{key}</span>
                                  {key === selectedCollection && (
                                    <span className="text-tint text-xs font-bold">
                                      ✓
                                    </span>
                                  )}
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    dispatch(removeCustomCollection(key));
                                    if (key === selectedCollection)
                                      setCollectionDropdownOpen(false);
                                  }}
                                  className="pr-3 pl-1 py-2 text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                                  aria-label={`Remove ${key}`}
                                >
                                  <XMarkIcon className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>}

                    {/* Actions grouped to the right */}
                    <div className="flex items-center gap-2 sm:ml-auto">
                      {/* Open the current collection in the Genome Picker */}
                      {hasCollections && (
                        <button
                          onClick={() => {
                            dispatch(setFocusCollection(selectedCollection));
                            dispatch(setGenomePickerTab("picker"));
                          }}
                          className={CTRL_PRIMARY}
                          title={`Open "${selectedCollection}" in the Genome Picker`}
                        >
                          <ArrowTopRightOnSquareIcon className="w-4 h-4" />
                          View Genomes
                        </button>
                      )}

                      {/* New collection — opens the create row on the line below */}
                      <button
                        onClick={() => setShowCreateInput((s) => !s)}
                        className={
                          showCreateInput
                            ? `${CTRL_SECONDARY} ring-2 ring-tint`
                            : CTRL_SECONDARY
                        }
                      >
                        <PlusIcon className="w-4 h-4" />
                        New collection
                      </button>
                    </div>
                  </div>

                  {/* Second line: create-collection input */}
                  <AnimatePresence initial={false}>
                    {showCreateInput && (
                      <motion.div
                        key="create-row"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.18, ease: "easeInOut" }}
                        style={{ overflow: "hidden" }}
                      >
                        <div className="flex items-center flex-wrap gap-2 px-0.5 py-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={newCollectionName}
                            onChange={(e) =>
                              setNewCollectionName(e.target.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleCreateCollection();
                              if (e.key === "Escape") {
                                setShowCreateInput(false);
                                setNewCollectionName("");
                              }
                            }}
                            placeholder="Collection name"
                            className="h-9 px-3 rounded-lg border border-gray-300 dark:border-gray-600 bg-secondary dark:bg-dark-secondary text-primary dark:text-dark-primary text-sm focus:outline-none focus:ring-2 focus:ring-tint"
                          />
                          <button
                            onClick={handleCreateCollection}
                            className={CTRL_PRIMARY}
                          >
                            Create
                          </button>
                          <button
                            onClick={() => {
                              setShowCreateInput(false);
                              setNewCollectionName("");
                            }}
                            className={CTRL_SECONDARY}
                          >
                            Cancel
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                {/* Genomes in collection — animated list */}
                {hasCollections && (
                  <AnimatePresence initial={false}>
                    {genomesExpanded && (
                      <motion.div
                        key="genome-list"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.22, ease: "easeInOut" }}
                        style={{ overflow: "hidden" }}
                      >
                        <div className="py-3 flex flex-col gap-1.5">
                          {(customCollections[selectedCollection]?.length ??
                            0) === 0 ? (
                            <p className="text-xs text-gray-400 py-2">
                              No genomes in this collection yet.
                            </p>
                          ) : (
                            <>
                              {(
                                customCollections[selectedCollection] ?? []
                              ).map((genome) => (
                                <div
                                  key={genome.name}
                                  className="flex flex-col gap-1 px-3 py-2 rounded-md bg-gray-50 dark:bg-dark-background border border-gray-100 dark:border-gray-700"
                                >
                                  <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                                    {genome.name}
                                  </span>
                                  <div className="flex flex-wrap gap-1">
                                    {genome.assemblies.map((assembly) => (
                                      <span
                                        key={assembly}
                                        className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-tint/10 text-tint text-xs font-medium"
                                      >
                                        {assembly}
                                        <button
                                          onClick={() =>
                                            dispatch(
                                              removeAssemblyFromCollection({
                                                collectionName:
                                                  selectedCollection,
                                                genomeName: genome.name,
                                                assemblyName: assembly,
                                              }),
                                            )
                                          }
                                          className="text-tint/60 hover:text-red-500 transition-colors"
                                          aria-label={`Remove ${assembly}`}
                                        >
                                          <XMarkIcon className="w-3 h-3" />
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ))}
                              <button
                                onClick={() =>
                                  (
                                    customCollections[selectedCollection] ?? []
                                  ).forEach((genome) =>
                                    dispatch(
                                      removeGenomeFromCollection({
                                        collectionName: selectedCollection,
                                        genomeName: genome.name,
                                      }),
                                    ),
                                  )
                                }
                                className="mt-1 text-xs text-red-400 hover:text-red-500 cursor-pointer text-left"
                              >
                                Clear all
                              </button>
                            </>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                )}
                <div className="flex flex-col gap-3">
                  <div role="group" aria-label="Add to collection" className="grid grid-cols-2 sm:flex sm:flex-wrap sm:gap-1 border-b border-gray-200 dark:border-gray-600">
                    {(["build", "project", "upload", "existing"] as const).map((panel) => (
                      <button key={panel} type="button" aria-pressed={activePanel === panel}
                        onClick={() => setActivePanel(panel)}
                        className={`cursor-pointer text-sm px-1 sm:px-3 py-2 border-b-2 ${panel === activePanel
                          ? "text-[var(--panel-accent)] font-semibold border-[var(--panel-accent)]" : "text-[var(--panel-muted)] border-transparent hover:text-[var(--panel-accent)]"}`}>
                        {panels[panel]}
                      </button>
                    ))}
                  </div>
                  <AnimatePresence mode="wait" initial={false}>
                    {activePanel === "build" ? (
                      <Suspense key="builder" fallback={<p role="status">Loading genome builder…</p>}>
                        <AssemblyBuilderForm collection={selectedCollection} />
                      </Suspense>
                    ) : activePanel === "project" ? (
                      <Suspense key="project" fallback={<p role="status">Loading project options…</p>}>
                        <OpenGenomeProject collection={selectedCollection} />
                      </Suspense>
                    ) : activePanel === "upload" ? (
                        <motion.div
                          key="upload-panel"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18, ease: "easeInOut" }}
                          className="flex flex-col gap-4"
                        >
                          <div className="flex flex-col sm:flex-row gap-4 items-stretch">
                            {/* Left: drag-and-drop */}
                            <div className="flex-1 flex flex-col">
                              <FileInput
                                accept=".json"
                                onFileChange={readDefinition}
                                dragMessage="Drag and drop a .json genome file here"
                                containerClassName="w-full h-full"
                                className="!h-full"
                              />
                            </div>
                            {/* Right: description */}
                            <div className="flex-1 flex flex-col justify-center gap-3 text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                              <p>
                                Choose a JSON definition for one or more genomes. Each needs an ID, chromosome sizes and an opening region. Importing an existing local ID replaces its definition.
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  aria-haspopup="dialog"
                                  onClick={() => setShowSchema(true)}
                                  className="rounded border border-[var(--panel-border)] px-2 py-1 font-medium text-[var(--panel-accent)] hover:bg-[var(--panel-hover)]"
                                >
                                  View Schema
                                </button>
                                <a href={import.meta.env.BASE_URL + "example_hg19.json"}
                                  className="inline-flex items-center text-[var(--panel-accent)] underline" download>
                                  Download example JSON
                                </a>
                              </div>
                            </div>
                          </div>
                          {review && <div className="min-w-0">
                            <p className="text-sm">Choose which public references to keep. Unchecked links are omitted from the imported genomes.</p>
                            {review.map((genome, index) => genome.publicFasta && <PublicFastaChoice
                              key={index} reference={genome.publicFasta} checked={allowed.has(index)}
                              label={"Remember public FASTA for " + genome.id} disabled={isLoading}
                              hint="Connect to these files when the assembly opens."
                              onChange={checked => setAllowed(previous => {
                                const next = new Set(previous);
                                if (checked) next.add(index);
                                else next.delete(index);
                                return next;
                              })} />)}
                            <div className="flex flex-wrap gap-2">
                              <button type="button" className={CTRL_PRIMARY} disabled={isLoading} onClick={importReviewed}>
                                {review.length === 1 ? "Import genome" : "Import genomes"}
                              </button>
                              <button type="button" className={CTRL_SECONDARY} disabled={isLoading}
                                onClick={() => { setReview(undefined); setSaveError(""); }}>Cancel</button>
                            </div>
                          </div>}
                          {saveError && <p role="alert" className="text-red-600">{saveError}</p>}
                          {isLoading ? (
                            <p className="text-sm text-gray-500 text-center">
                              Validating...
                            </p>
                          ) : (
                            <>
                              {renderFieldWarnings()}
                              {renderUnusedFieldWarnings()}
                              {renderValidationErrors()}
                            </>
                          )}
                          {/* Genome Hub Panel accordion */}
                          <div>
                            <button
                              onClick={() => setHubPanelOpen((o) => !o)}
                              className="flex items-center justify-between w-full py-3 text-sm text-gray-800 dark:text-gray-100 hover:text-tint dark:hover:text-tint border-b border-gray-200 dark:border-gray-700"
                            >
                              <span className="flex items-center gap-2">
                                Uploaded Custom Genomes
                                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-tint/15 text-tint text-xs font-semibold">
                                  {customGenomes.length}
                                </span>
                              </span>
                              <motion.div
                                animate={{ rotate: hubPanelOpen ? 90 : 0 }}
                                transition={{
                                  duration: 0.2,
                                  ease: "easeInOut",
                                }}
                              >
                                <ChevronRightIcon className="w-5 h-5" />
                              </motion.div>
                            </button>
                            <AnimatePresence initial={false}>
                              {hubPanelOpen && (
                                <motion.div
                                  key="hub-panel"
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: "auto", opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{
                                    duration: 0.22,
                                    ease: "easeInOut",
                                  }}
                                  style={{ overflow: "hidden" }}
                                >
                                  <div className="py-3 flex flex-col gap-2">
                                    {/* Header: clear all */}
                                    {customGenomes.length > 0 && (
                                      <div className="flex justify-end">
                                        <button
                                          onClick={() => {
                                            dispatch(
                                              removeAssembliesFromAllCollections(
                                                customGenomes.map(({ id, name }) => ({ id, name })),
                                              ),
                                            );
                                            dispatch(clearAllGenomes());
                                          }}
                                          className="text-xs text-red-400 hover:text-red-500 cursor-pointer"
                                        >
                                          Clear all custom genomes
                                        </button>
                                      </div>
                                    )}

                                    {customGenomes.length === 0 ? (
                                      <div className="flex flex-col items-center gap-2 py-6 text-gray-400">
                                        <ExclamationTriangleIcon className="w-8 h-8 opacity-40" />
                                        <p className="text-sm font-medium">
                                          No Custom Genomes
                                        </p>
                                        <p className="text-xs text-center max-w-xs">
                                          Custom genomes are stored locally in
                                          your browser. Upload a genome file
                                          above and it will appear here.
                                        </p>
                                      </div>
                                    ) : (
                                      customGenomes.map((genome) => {
                                        const isInCollection =
                                          selectedCollection
                                            ? (
                                                customCollections[
                                                  selectedCollection
                                                ] ?? []
                                              ).some((entry) =>
                                                entry.name === (genome.name || genome.id) &&
                                                entry.assemblies.includes(
                                                  genome.id,
                                                ),
                                              )
                                            : false;
                                        // Every collection this genome belongs to
                                        const containingCollections =
                                          Object.entries(customCollections)
                                            .filter(([, entries]) =>
                                              (entries ?? []).some((entry) =>
                                                entry.name === (genome.name || genome.id) &&
                                                entry.assemblies.includes(
                                                  genome.id,
                                                ),
                                              ),
                                            )
                                            .map(([name]) => name);
                                        // Collections other than the current one
                                        const otherCollections =
                                          containingCollections.filter(
                                            (c) => c !== selectedCollection,
                                          );
                                        const isConfirming =
                                          confirmDeleteId === genome.id;
                                        return (
                                          <div
                                            key={genome.id}
                                            className={`flex flex-row justify-between items-center gap-3 p-3 rounded-xl border transition-colors ${
                                              isInCollection
                                                ? "bg-tint/5 border-tint/20"
                                                : "bg-secondary dark:bg-dark-secondary border-transparent"
                                            }`}
                                          >
                                            {/* Left: genome info */}
                                            <div className="flex flex-col gap-1 min-w-0">
                                              <div className="flex items-center gap-2 flex-wrap">
                                                <span className="text-sm font-medium">
                                                  {genome.name}
                                                </span>
                                                {isInCollection &&
                                                  selectedCollection && (
                                                    <button
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        dispatch(
                                                          setFocusCollection(
                                                            selectedCollection,
                                                          ),
                                                        );
                                                        dispatch(
                                                          setGenomePickerTab(
                                                            "picker",
                                                          ),
                                                        );
                                                      }}
                                                      className="inline-flex items-center gap-1 text-xs text-tint font-semibold px-2 py-0.5 rounded-full bg-tint/10 hover:bg-tint/20 transition-colors cursor-pointer"
                                                      title={`Go to "${selectedCollection}" in Choose a genome`}
                                                    >
                                                      <CheckIcon className="w-3.5 h-3.5" />
                                                      In "{selectedCollection}"
                                                    </button>
                                                  )}
                                              </div>
                                              <span className="text-xs text-gray-400">
                                                {genome.chromosomes.length > 0
                                                  ? genome.chromosomes
                                                      .slice(0, 3)
                                                      .map((c) => c.name)
                                                      .join(", ") +
                                                    (genome.chromosomes.length >
                                                    3
                                                      ? ` +${
                                                          genome.chromosomes
                                                            .length - 3
                                                        } more`
                                                      : "")
                                                  : "No chromosomes"}
                                              </span>
                                              {otherCollections.length > 0 && (
                                                <div className="flex items-center gap-1 flex-wrap text-xs text-gray-400">
                                                  <span>Also in:</span>
                                                  {otherCollections.map(
                                                    (col) => (
                                                      <button
                                                        key={col}
                                                        onClick={(e) => {
                                                          e.stopPropagation();
                                                          dispatch(
                                                            setFocusCollection(
                                                              col,
                                                            ),
                                                          );
                                                          dispatch(
                                                            setGenomePickerTab(
                                                              "picker",
                                                            ),
                                                          );
                                                        }}
                                                        className="inline-flex items-center px-2 py-0.5 rounded-full bg-tint/10 text-tint hover:bg-tint/20 transition-colors cursor-pointer"
                                                        title={`Go to "${col}" in Choose a genome`}
                                                      >
                                                        {col}
                                                      </button>
                                                    ),
                                                  )}
                                                </div>
                                              )}
                                            </div>

                                            {/* Right: actions */}
                                            <div className="flex items-center gap-2 shrink-0">
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  addCustomGenomeToCollection(
                                                    genome,
                                                  );
                                                }}
                                                disabled={!selectedCollection}
                                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                                                  !selectedCollection
                                                    ? "bg-gray-100 dark:bg-dark-background text-gray-400 cursor-not-allowed"
                                                    : isInCollection
                                                      ? "bg-tint/10 text-tint cursor-pointer hover:bg-tint/20"
                                                      : "bg-tint text-white cursor-pointer hover:opacity-90"
                                                }`}
                                                title={
                                                  !selectedCollection
                                                    ? "Select a collection first"
                                                    : isInCollection
                                                      ? `Already in "${selectedCollection}"`
                                                      : `Add to "${selectedCollection}"`
                                                }
                                              >
                                                {isInCollection ? (
                                                  <>
                                                    <CheckIcon className="w-3.5 h-3.5" />
                                                    In collection
                                                  </>
                                                ) : (
                                                  <>
                                                    <PlusIcon className="w-3.5 h-3.5" />
                                                    Add
                                                  </>
                                                )}
                                              </button>
                                              <button
                                                onClick={async (e) => {
                                                  e.stopPropagation();
                                                  if (!isConfirming) {
                                                    setConfirmDeleteId(
                                                      genome.id,
                                                    );
                                                    setTimeout(
                                                      () =>
                                                        setConfirmDeleteId(
                                                          (id) =>
                                                            id === genome.id
                                                              ? null
                                                              : id,
                                                        ),
                                                      2000,
                                                    );
                                                    return;
                                                  }
                                                  setConfirmDeleteId(null);
                                                  await dispatch(
                                                    deleteCustomGenome(
                                                      genome.id,
                                                    ),
                                                  ).unwrap();
                                                  dispatch(
                                                    removeAssembliesFromAllCollections(
                                                      [{ id: genome.id, name: genome.name }],
                                                    ),
                                                  );
                                                }}
                                                className={`p-1 rounded-md transition-colors ${
                                                  isConfirming
                                                    ? "bg-red-500 text-white"
                                                    : "text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                                                }`}
                                                aria-label={
                                                  isConfirming
                                                    ? `Confirm delete ${genome.name}`
                                                    : `Delete ${genome.name}`
                                                }
                                                title={
                                                  isConfirming
                                                    ? "Click again to confirm"
                                                    : "Delete genome"
                                                }
                                              >
                                                {isConfirming ? (
                                                  <ExclamationTriangleIcon className="w-4 h-4" />
                                                ) : (
                                                  <XMarkIcon className="w-4 h-4" />
                                                )}
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })
                                    )}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="picker-panel"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18, ease: "easeInOut" }}
                        >
                          <GenomePicker
                            variant="tab"
                            currentCollection={selectedCollection ?? undefined}
                            onSelectGenome={(genome, assemblyName) => {
                              handleAddGenome(genome, assemblyName);
                            }}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                </div>
        </div>
      </div>
    </div>
  );
}
