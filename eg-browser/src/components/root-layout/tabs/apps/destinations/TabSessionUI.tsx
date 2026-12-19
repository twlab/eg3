import React, { useState } from "react";
import {
  ArrowPathIcon,
  ArrowTurnDownLeftIcon,
} from "@heroicons/react/24/outline";

import _ from "lodash";
import { motion, AnimatePresence } from "framer-motion";
import { AppStateSaver, generateUUID, HELP_LINKS } from "wuepgg3-track";
import type { BundleProps } from "./Session";
import { useAppDispatch } from "@/lib/redux/hooks";
import { removeSessionFromBundle } from "@/lib/redux/slices/hubSlice";
import { importOneSession } from "@/lib/redux/thunk/session";
import { LegacyBundleInput } from "@/components/sessions/LegacyBundlePanel";
import OnlineSessionPanel from "@/components/sessions/OnlineSessionPanel";
import { button } from "@/components/sessions/SharingPanel";
import { siteConfig } from "@/lib/siteConfig";
import {
  deleteBundleSession,
  onRetrieveSession,
  saveBundle,
} from "@/lib/sessionBundles";

import Button from "../../../../ui/button/Button";
import FileInput from "@/components/ui/input/FileInput";

interface HasBundleId {
  bundleId: string;
}

interface SessionUIProps extends HasBundleId {
  downloadsOnly?: boolean;
  onRestoreSession: (session: object) => Promise<boolean>;
  onRetrieveBundle: (newBundle: any) => void;
  updateBundle: (bundle: any) => void;
  withGenomePicker?: boolean;
  state?: BundleProps;
  curBundle: any;
}

function SectionCard({
  accent,
  title,
  description,
  children,
}: {
  /** Colour of the rule that marks the section. */
  accent: "load" | "save";
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white/70 dark:bg-dark-background/40 p-3">
      <div className="flex items-stretch gap-2.5 mb-3">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-primary dark:text-dark-primary">
            {title}
          </h2>
          <p className="text-xs text-primary/70 dark:text-dark-primary/70">
            {description}
          </p>
        </div>
      </div>
      {children}
    </section>
  );
}

const TabSessionUI: React.FC<SessionUIProps> = ({
  downloadsOnly,
  onRestoreSession,
  onRetrieveBundle,
  withGenomePicker,
  updateBundle,

  state,
  curBundle,
  bundleId,
}) => {
  const dispatch = useAppDispatch();
  const [retrieveId, setRetrieveId] = useState<string>("");
  const [newSessionLabel, setNewSessionLabel] = useState<string>(
    state?.title && !bundleId && state.title !== "Untitled Session"
      ? state.title
      : "",
  );

  const [lastBundleId, setLastBundleId] = useState<string>(bundleId);
  const [sortSession, setSortSession] = useState<string>("date"); // or label
  const [bundle, setBundle] = useState<{ [key: string]: any }>(
    curBundle ? curBundle : {},
  );
  const [showCreateInput, setShowCreateInput] = useState<boolean>(false);
  const [showFullUI, setShowFullUI] = useState<boolean>(() => !!bundleId);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const [codeHover, setCodeHover] = useState<boolean>(false);
  const [saveCurveActive, setSaveCurveActive] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const handleCopyBundleId = async () => {
    const id = bundle && bundle.bundleId ? bundle.bundleId : "";
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1500);
      console.log("Bundle ID copied to clipboard", "success", 1500);
    } catch (e) {
      console.error("Failed to copy bundle ID", e);
    }
  };
  const saveSession = async (): Promise<boolean> => {
    const newSessionObj = {
      label: newSessionLabel ? newSessionLabel : getFunName(),
      date: Date.now(),
      state: state ? state : {},
    };

    const sessionId = generateUUID();
    let curBundleId;
    if (!bundle || !bundle.bundleId) {
      curBundleId = generateUUID();
    } else {
      curBundleId = bundle.bundleId;
    }

    if (!curBundleId || curBundleId.length === 0) {
      console.log("Session bundle ID cannot be empty.", "error", 2000);
      return false;
    }
    let newBundle = {
      bundleId: curBundleId,
      currentId: sessionId,
      sessionsInBundle: {
        ...bundle.sessionsInBundle,
        [sessionId]: newSessionObj,
      },
    };

    try {
      await saveBundle(curBundleId, newBundle);
      setBundle(newBundle);
      updateBundle(newBundle);
      setNewSessionLabel("");
      setLastBundleId(curBundleId);

      console.log("Session saved!", "success", 2000);
      return true;
    } catch (error) {
      console.error(error);
      console.log("Error while saving session", "error", 2000);

      return false;
    }
  };

  const handleAttemptSave = async () => {
    const ok = await saveSession();
    if (ok) {
      setShowFullUI(true);
      setShowCreateInput(false);
      setSaveCurveActive(true);
      setTimeout(() => setSaveCurveActive(false), 800);
    } else {
      console.log("Failed to save session", "error", 2000);
      setSaveError(
        "Failed to save session. Please check your connection and try again.",
      );
      setTimeout(() => setSaveError(null), 4000);
    }
  };

  const downloadSession = (asHub = false) => {
    if (state) {
      const bundleId = siteConfig.sessionProvider === "firebase" ? bundle.bundleId : null;
      const sessionInJSON = new AppStateSaver().toObject({
        ...state,
        bundleId,
      });
      const content = asHub ? (sessionInJSON as any).tracks : sessionInJSON;
      const descriptor = asHub ? "hub" : "session";
      const sessionString =
        "data:text/json;charset=utf-8," +
        encodeURIComponent(JSON.stringify(content));
      const dl = document.createElement("a");
      document.body.appendChild(dl); // This line makes it work in Firefox.
      dl.setAttribute("href", sessionString);
      const suffix = bundleId
        ? `${bundle.currentId}-${bundleId}`
        : state.genomeName;
      dl.download = `eg-${descriptor}-${suffix}.json`;
      dl.click();
      dl.remove();
    }
  };

  const downloadAsSession = () => {
    downloadSession(false);
  };

  const downloadAsHub = () => {
    downloadSession(true);
  };

  const downloadWholeBundle = async () => {
    const { sessionsInBundle, bundleId } = bundle;
    if (_.isEmpty(sessionsInBundle)) {
      console.log("Session bundle is empty, skipping...", "error", 2000);
      return;
    }
    const JSZip = await import("jszip").then(module => module.default, () => null);
    if (!JSZip) {
      setSaveError("Couldn’t load the ZIP exporter. Reload the page and try again.");
      return;
    }
    const zip = new JSZip();
    const zipName = `${bundle.bundleId}.zip`;
    Object.keys(sessionsInBundle).forEach((k) => {
      const session = sessionsInBundle[k];
      zip.file(
        `${session.label}-${k}.json`,
        JSON.stringify(session.state) + "\n",
      );
    });
    zip.generateAsync({ type: "base64" }).then((content) => {
      const dl = document.createElement("a");
      document.body.appendChild(dl); // This line makes it work in Firefox.
      dl.setAttribute("href", "data:application/zip;base64," + content);
      dl.setAttribute("download", zipName);
      dl.click();
      console.log("Whole bundle downloaded!", "success", 2000);
    });
  };

  const restoreSession = async (sessionId: string) => {
    if (sessionId) {
      const newBundle: any = {
        ...bundle,
        currentId: sessionId,
      };

      const curSessionId = newBundle.currentId;
      const sessionBundle = {
        ...newBundle.sessionsInBundle[`${curSessionId}`].state,
      };

      sessionBundle["title"] = newBundle.sessionsInBundle[curSessionId].label;

      try {
        if (!await onRestoreSession(sessionBundle)) return;
      } catch {
        setRestoreError("Could not open the genome in this session.");
        return;
      }
      setBundle(newBundle);
      setLastBundleId(bundle.bundleId);
      onRetrieveBundle(newBundle);

      if (!bundle?.bundleId || bundle?.bundleId.length === 0) {
        console.log("Session bundle ID cannot be empty.", "error", 2000);
        return null;
      }
      try {
        await saveBundle(bundle.bundleId, newBundle);
        setNewSessionLabel("");

        console.log("Session restored.", "success", 2000);
      } catch (error) {
        console.error(error);
        console.log("Error while restoring session", "error", 2000);
        setRestoreError(
          "Failed to restore session. Please check your connection and try again.",
        );
        setTimeout(() => setRestoreError(null), 4000);
      }
    }
  };

  const deleteSession = async (sessionId: string) => {
    try {
      const { bundleId } = bundle;
      await deleteBundleSession(bundleId, sessionId);
      dispatch(removeSessionFromBundle({ bundleId, sessionId }));
      setBundle((current) => {
        if (current.bundleId !== bundleId) return current;
        const sessionsInBundle = { ...current.sessionsInBundle };
        delete sessionsInBundle[sessionId];
        return {
          ...current,
          sessionsInBundle,
          currentId: current.currentId === sessionId ? null : current.currentId,
        };
      });
      console.log("Session deleted.", "success", 2000);
    } catch (error) {
      console.error(error);
      console.log("Error while deleting session", "error", 2000);
    }
  };

  const renderSavedSessions = () => {
    if (bundle) {
      const sessions = Object.entries(bundle.sessionsInBundle || {});
      if (!sessions.length) {
        return (
          <div className={classes.emptyState}>
            {/* <div style={{ fontSize: "48px", marginBottom: "12px" }}>📝</div> */}
            <h3 className="text-gray-800 dark:text-dark-primary font-semibold text-lg mb-2">
              No Sessions Saved
            </h3>
            <p
              style={{
                margin: "0 0 16px 0",
                fontSize: "16px",
                lineHeight: "1.4",
              }}
            >
              Save your sessions and restore them with the "Session Bundle ID".
            </p>
            <div
              style={{
                fontSize: "12px",
                fontStyle: "italic",
                opacity: 0.8,
              }}
            >
              Each session saves your current browser state and view.
            </div>
          </div>
        );
      }
      if (sortSession === "date") {
        sessions.sort(([, a]: any, [, b]: any) => b.date - a.date);
      }
      if (sortSession === "label") {
        sessions.sort(([, a]: any, [, b]: any) =>
          a.label > b.label ? 1 : b.label > a.label ? -1 : 0,
        );
      }
      const buttons = sessions.map(([id, session]: any, index: number) => (
        <li key={id} className={classes.sessionItem}>
          <span className="text-sm font-medium text-primary dark:text-dark-primary ml-4 shrink-0">
            {index + 1}.
          </span>
          <span className="flex-1 text-sm text-primary dark:text-dark-primary">
            <>{session.label}</> - {new Date(session.date).toLocaleString()}
          </span>
          <div className="flex gap-2">
            {lastBundleId === bundle.bundleId && id === bundle.currentId ? (
              <Button
                disabled
                style={{
                  width: "fit-content",
                  padding: "4px 6px",
                  backgroundColor: "#E5E7EB",
                  color: "#6B7280",
                  borderRadius: "6px",
                  fontSize: "16px",
                }}
              >
                Restored
              </Button>
            ) : (
              <Button
                onClick={() => restoreSession(id)}
                style={{
                  width: "fit-content",
                  padding: "4px 6px",
                  backgroundColor: "#E6F7EA",
                  color: "#1F6E3A",
                  borderRadius: "6px",
                  fontSize: "16px",
                }}
              >
                Restore
              </Button>
            )}

            <Button
              onClick={() => deleteSession(id)}
              style={{
                width: "fit-content",
                padding: "4px 6px",
                backgroundColor: "#FDE8E8",
                color: "#8B1C1C",
                borderRadius: "6px",
                fontSize: "16px",
              }}
            >
              Delete
            </Button>
          </div>
        </li>
      ));
      return (
        <div>
          {/* Table Header */}
          <div className="grid grid-cols-[1fr_auto_auto] gap-3 mt-3">
            <h1 className="text-md text-primary dark:text-dark-primary">
              Sessions In Bundle ({sessions.length}){" "}
            </h1>

            <div className="flex items-center gap-3">
              <span className="text-sm text-primary dark:text-dark-primary">
                Sort by:
              </span>
              <label className="flex items-center gap-1 cursor-pointer text-sm">
                <input
                  type="radio"
                  value="date"
                  name="sort"
                  checked={sortSession === "date"}
                  onChange={(e) => setSortSession(e.target.value)}
                />
                <span>Date</span>
              </label>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  cursor: "pointer",
                  fontSize: "16px",
                }}
              >
                <input
                  type="radio"
                  name="sort"
                  value="label"
                  checked={sortSession === "label"}
                  onChange={(e) => setSortSession(e.target.value)}
                />
                <span>Name</span>
              </label>
            </div>
          </div>

          {/* Table Body */}
          <ol className=" flex flex-col">{buttons}</ol>
        </div>
      );
    }
  };

  const handleUploadFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const bundleSession = JSON.parse(text);

      if (siteConfig.sessionProvider !== "firebase") {
        await dispatch(
          importOneSession({
            session: bundleSession,
            navigatingToSession: true,
          }),
        ).unwrap();
        setRestoreError(null);
        return;
      }

      let useFallback = !bundleSession.bundleId;

      if (bundleSession.bundleId) {
        try {
          const bundleRes = await onRetrieveSession(bundleSession.bundleId);

          if (bundleRes) {
            bundleRes["currentId"] = null;
            setLastBundleId(bundleRes.bundleId);
            setBundle(bundleRes);
            onRetrieveBundle(bundleRes);
            setShowFullUI(true);
          } else {
            useFallback = true;
          }
        } catch (error) {
          useFallback = true;
        }
      }

      if (useFallback) {
        const object = bundleSession;

        let viewInterval;
        if (object.viewInterval) {
          viewInterval = object.viewInterval;
        } else {
          viewInterval = { start: 0, end: 1 };
        }

        const newBundle = {
          genomeId: object.genomeId
            ? object.genomeId
            : object.genomeName
              ? object.genomeName
              : object.name
                ? object.name
                : object.id
                  ? object.id
                  : null,
          viewInterval,
          chromosomes: object.chromosomes || null,
          customGenome: object.customGenome,
          tracks: object.tracks,
          metadataTerms: object.metadataTerms || [],
          regionSets: object.regionSets,
          regionSetView: object.regionSetView,
          trackLegendWidth: object.trackLegendWidth || 120,
          bundleId: object.bundleId,
          isShowingNavigator: object.isShowingNavigator,
          isShowingVR: object.isShowingVR,
          layout: object.layout || {},
          highlights: object.highlights || [],
          darkTheme: object.darkTheme || false,
          viewRegion: object.viewRegion,
          title: object.title ? object.title : "Untitled Session",
        };

        await onRestoreSession(newBundle);
      }
    } catch {
      setRestoreError(
        "Unable to load this file. Choose a valid session JSON file.",
      );
    }
  };
  const retrieveBundle = async (retrieveBundleId: string) => {
    const bundleRes = await onRetrieveSession(retrieveBundleId);

    if (bundleRes) {
      bundleRes["currentId"] = null;
      setLastBundleId(bundleRes.bundleId);
      setBundle(bundleRes);
      onRetrieveBundle(bundleRes);
      setShowFullUI(true);
    }
  };
  if (downloadsOnly) {
    return (
      <>
        <button type="button" className={button} onClick={downloadAsSession} disabled={!state}>
          Download session JSON
        </button>
        <button type="button" className={button} onClick={downloadAsHub} disabled={!state}>
          Download as datahub
        </button>
      </>
    );
  }
  if (siteConfig.sessionProvider !== "firebase") {
    const buttonStyle = { padding: "6px 12px", fontSize: "14px" };
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 py-3">
        {siteConfig.sessionProvider === "api" && <OnlineSessionPanel />}
        <SectionCard
          accent="save"
          title="Save a copy"
          description="Sessions are stored in this browser. Download a JSON file to keep a backup or move your work to another computer."
        >
          <div className="flex flex-wrap gap-2">
            <Button
              backgroundColor="tint"
              onClick={downloadAsSession}
              style={buttonStyle}
              disabled={!state}
            >
              Download current session
            </Button>
            <Button
              outlined
              onClick={downloadAsHub}
              style={buttonStyle}
              disabled={!state}
            >
              Download as datahub
            </Button>
          </div>
        </SectionCard>
        <SectionCard
          accent="load"
          title="Load a session"
          description="Open a JSON file as a new session. Your current session stays in the list."
        >
          <LegacyBundleInput />
          <FileInput
            accept=".json"
            onFileChange={handleUploadFile}
            dragMessage="Drop a session file here or click to choose one"
            clickMessage=""
            orMessage=""
            className="!h-20 px-3 text-center text-sm"
            containerClassName="w-full"
          />
          {restoreError && (
            <p
              role="alert"
              className="mt-2 text-sm text-red-600 dark:text-red-300"
            >
              {restoreError}
            </p>
          )}
        </SectionCard>
      </div>
    );
  }

  const classes: any = {
    emptyState:
      "border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-8 text-center bg-secondary dark:bg-dark-secondary text-primary dark:text-dark-primary mt-2",
    sessionItem:
      "outline outline-gray-100 dark:outline-gray-700 rounded-md text-xs flex justify-between items-center bg-secondary dark:bg-dark-secondary text-primary dark:text-dark-primary",
    bundleCode:
      "flex-1 text-xs text-gray-900 dark:text-gray-100 font-mono overflow-hidden truncate",
    label: "block mb-2",
    row: "flex flex-wrap items-center gap-2",
    additionalActions: "flex flex-wrap gap-2 mt-2",
    disclaimer: "pt-4 italic text-primary dark:text-dark-primary",
    emphasis: "font-semibold",
    link: "text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300",
  };

  return (
    <div className="w-full max-w-2xl mx-auto bg-secondary dark:bg-dark-secondary rounded-lg p-3 shadow-sm">
      <AnimatePresence>
        {restoreError && (
          <motion.div
            key="restore-error-toast"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
            className="flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-md text-sm"
            style={{ backgroundColor: "#FDE8E8", color: "#8B1C1C" }}
          >
            <span>{restoreError}</span>
            <button
              type="button"
              onClick={() => setRestoreError(null)}
              className="shrink-0 font-bold hover:opacity-60"
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "#8B1C1C",
              }}
            >
              ✕
            </button>
          </motion.div>
        )}
        {saveError && (
          <motion.div
            key="save-error-toast"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
            className="flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-md text-sm"
            style={{ backgroundColor: "#FDE8E8", color: "#8B1C1C" }}
          >
            <span>{saveError}</span>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              className="shrink-0 font-bold hover:opacity-60"
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "#8B1C1C",
              }}
            >
              ✕
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <div className={classes.inputContainer}>
        {!withGenomePicker && (
          <div className="flex flex-col gap-3">
            <SectionCard
              accent="load"
              title="Load a session"
              description="Retrieve a saved bundle by its ID, or upload a session file."
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  className="w-70 h-7 px-2 outline outline-gray-300 dark:outline-gray-600 rounded-md bg-secondary dark:bg-dark-secondary dark:text-dark-primary text-primary text-sm truncate"
                  placeholder="Session Bundle ID"
                  value={retrieveId}
                  onChange={(e) => setRetrieveId(e.target.value.trim())}
                />
                <Button
                  style={{
                    width: "fit-content",
                    padding: "4px 6px",
                    fontSize: "16px",
                    backgroundColor: "#5E7AC4",
                    color: "white",
                    borderRadius: "6px",
                  }}
                  onClick={() => retrieveBundle(retrieveId)}
                >
                  Retrieve
                </Button>
                <FileInput
                  accept=".json"
                  onFileChange={handleUploadFile}
                  dragMessage="Drop / Click Upload"
                  clickMessage=""
                  orMessage=""
                  containerClassName=""
                  className="!h-8 px-3 border border-gray-300 rounded-lg text-sm whitespace-nowrap w-auto"
                />
              </div>
            </SectionCard>

            <SectionCard
              accent="save"
              title="Save this session"
              description="Store the current view remotely and get a bundle ID you can share."
            >
              <AnimatePresence initial={false}>
                {showFullUI ? (
                  <motion.div
                    key="fullUI"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22 }}
                  >
                    <>
                      <div className={classes.inputContainer}>
                        <div className={classes.label}>
                          <div
                            style={{
                              display: "flex",
                              flexWrap: "wrap",
                              alignItems: "center",
                              justifyContent: "flex-start",
                              columnGap: "12px",
                              rowGap: "0px",
                              width: "100%",
                              marginTop: "10px",
                            }}
                          >
                            <h1 className="text-md shrink-0 text-primary dark:text-dark-primary">
                              Add New Session To Bundle
                            </h1>

                            <div className="flex items-center p-0.5 bg-[#f8f9fa] dark:bg-dark-secondary rounded">
                              <code
                                onClick={handleCopyBundleId}
                                onMouseEnter={() => setCodeHover(true)}
                                onMouseLeave={() => setCodeHover(false)}
                                title={
                                  bundle && bundle.bundleId
                                    ? "Click to copy bundle ID"
                                    : "Save a session to generate ID"
                                }
                                className={classes.bundleCode}
                                style={{
                                  color:
                                    bundle && bundle.bundleId
                                      ? "#0b5cff"
                                      : "#8b949e",
                                  textDecoration: codeHover
                                    ? "underline"
                                    : "none",
                                  cursor:
                                    bundle && bundle.bundleId
                                      ? "pointer"
                                      : "default",
                                }}
                              >
                                {bundle && bundle.bundleId
                                  ? bundle.bundleId
                                  : "ID will generate after saving a session"}
                              </code>
                              {copiedId && (
                                <span className="text-xs text-green-600 dark:text-green-400 ml-1">
                                  Copied
                                </span>
                              )}
                            </div>
                          </div>
                          <div className={classes.row}>
                            <div
                              style={{
                                position: "relative",
                                flex: "1",
                                // marginTop: "4px",
                              }}
                            >
                              <input
                                type="text"
                                value={newSessionLabel}
                                className="w-full pr-20 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-secondary dark:bg-dark-secondary text-primary dark:text-dark-primary text-sm h-7"
                                placeholder="Enter new session name (optional)"
                                onChange={(e) =>
                                  setNewSessionLabel(e.target.value.trim())
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    saveSession();
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="text-primary dark:text-dark-primary hover:opacity-60"
                                style={{
                                  position: "absolute",
                                  right: "48px",
                                  top: "50%",
                                  transform: "translateY(-50%)",
                                  background: "none",
                                  border: "none",
                                  cursor: "pointer",
                                  padding: "4px",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                                onClick={saveSession}
                                title="Save session (Enter)"
                              >
                                <ArrowTurnDownLeftIcon
                                  className="w-4 h-4"
                                  style={{
                                    backgroundColor: "transparent",
                                    border: "none",
                                    outline: "none",
                                  }}
                                />
                              </button>
                              <div
                                style={{
                                  position: "absolute",
                                  right: "38px",
                                  top: "50%",
                                  transform: "translateY(-50%)",
                                  width: "1px",
                                  height: "60%",
                                  backgroundColor: "#ccc",
                                }}
                              />
                              <button
                                type="button"
                                style={{
                                  position: "absolute",
                                  right: "8px",
                                  top: "50%",
                                  transform: "translateY(-50%)",
                                  background: "none",
                                  border: "none",
                                  cursor: "pointer",
                                  color: "#F0AD4E",
                                  padding: "4px",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                                onMouseOver={(e) =>
                                  (e.currentTarget.style.color = "#EC971F")
                                }
                                onMouseOut={(e) =>
                                  (e.currentTarget.style.color = "#F0AD4E")
                                }
                                onClick={() => setNewSessionLabel(getFunName())}
                                title="Generate random name"
                              >
                                <ArrowPathIcon
                                  className="w-4 h-4"
                                  style={{
                                    backgroundColor: "transparent",
                                    border: "none",
                                    outline: "none",
                                  }}
                                />
                              </button>
                            </div>
                            <Button
                              onClick={saveSession}
                              style={{
                                width: "fit-content",
                                padding: "4px 6px",
                                fontSize: "16px",
                                backgroundColor: "#5E7AC4",
                                color: "white",
                                borderRadius: "6px",
                              }}
                            >
                              Save session
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* Saved Sessions */}
                      {renderSavedSessions()}
                      <div className={classes.additionalActions}>
                        <Button
                          onClick={downloadAsSession}
                          backgroundColor="tint"
                          style={{
                            width: "fit-content",
                            padding: "4px 6px",
                            fontSize: "16px",
                          }}
                        >
                          Download current session
                        </Button>

                        <Button
                          onClick={downloadAsHub}
                          backgroundColor="tint"
                          style={{
                            width: "fit-content",
                            padding: "4px 6px",
                            fontSize: "16px",
                          }}
                        >
                          Download as datahub
                        </Button>

                        <Button
                          onClick={downloadWholeBundle}
                          backgroundColor="tint"
                          style={{
                            width: "fit-content",
                            padding: "4px 6px",
                            fontSize: "16px",
                          }}
                        >
                          Download whole bundle
                        </Button>
                      </div>
                    </>
                  </motion.div>
                ) : (
                  <motion.div
                    key="compact"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22 }}
                  >
                    <div
                      className="mt-4"
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                      }}
                    >
                      <AnimatePresence initial={false} mode="wait">
                        {!showCreateInput ? (
                          <motion.div
                            key="create-button"
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -8 }}
                            transition={{ duration: 0.18 }}
                            className="w-full flex justify-center"
                          >
                            <Button
                              onClick={() => {
                                setShowCreateInput(true);

                                setNewSessionLabel(
                                  state?.title &&
                                    !bundleId &&
                                    state.title !== "Untitled Session"
                                    ? state.title
                                    : "",
                                );
                              }}
                              style={{
                                backgroundColor: "#5E7AC4",
                                color: "white",
                                fontSize: "16px",
                                width: "fit-content",
                                padding: "4px 6px",
                                borderRadius: "6px",
                              }}
                            >
                              Create remote bundle and save session
                            </Button>
                          </motion.div>
                        ) : (
                          <motion.div
                            key="create-input"
                            initial={{ opacity: 0, x: 8 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -8 }}
                            transition={{ duration: 0.18 }}
                            className="flex items-center gap-1 w-full justify-start"
                          >
                            <input
                              type="text"
                              value={newSessionLabel}
                              onChange={(e) =>
                                setNewSessionLabel(e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  handleAttemptSave();
                                }
                              }}
                              placeholder="Enter new session name (optional)"
                              className="flex-1 h-7 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-secondary dark:bg-dark-secondary text-primary dark:text-dark-primary text-sm"
                            />
                            <Button
                              onClick={handleAttemptSave}
                              style={{
                                padding: "4px 6px",
                                width: "fit-content",

                                background: "white",
                                borderRadius: "6px",
                                backgroundColor: "#5E7AC4",
                                color: "white",
                              }}
                            >
                              Save
                            </Button>
                            <motion.div
                              initial={false}
                              animate={{
                                borderRadius: saveCurveActive ? 20 : 8,
                                borderColor: saveCurveActive
                                  ? "#4285F4"
                                  : "transparent",
                                boxShadow: saveCurveActive
                                  ? "0 6px 18px rgba(66,133,244,0.12)"
                                  : "none",
                              }}
                              transition={{
                                type: "spring",
                                stiffness: 400,
                                damping: 30,
                              }}
                              style={{
                                display: "inline-block",

                                //   padding: "2px",
                                //   borderStyle: "solid",
                                //   borderWidth: "1px",
                                borderRadius: 8,
                              }}
                            >
                              <Button
                                onClick={() => {
                                  setShowCreateInput(false);
                                  setNewSessionLabel(
                                    state?.title &&
                                      !bundleId &&
                                      state.title !== "Untitled Session"
                                      ? state.title
                                      : "",
                                  );
                                }}
                                outlined
                                style={{
                                  padding: "4px 6px",
                                  width: "fit-content",

                                  borderRadius: "6px",
                                }}
                              >
                                Cancel
                              </Button>
                            </motion.div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                      <div
                        className={classes.additionalActions}
                        style={{ marginTop: "12px" }}
                      >
                        <Button
                          onClick={downloadAsSession}
                          backgroundColor="tint"
                          style={{
                            width: "fit-content",
                            padding: "4px 6px",
                            fontSize: "16px",
                          }}
                        >
                          Download current session
                        </Button>

                        <Button
                          onClick={downloadAsHub}
                          backgroundColor="tint"
                          style={{
                            width: "fit-content",
                            padding: "4px 6px",
                            fontSize: "16px",
                          }}
                        >
                          Download as datahub
                        </Button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </SectionCard>
          </div>
        )}

        <div className={classes.disclaimer}>
          Disclaimer: please use{" "}
          <span className={classes.emphasis}>sessionFile</span> or{" "}
          <span className={classes.emphasis}>hub</span> URL for publishing using
          the Browser. Session id is supposed to be shared with trusted people
          only. Please check our docs for{" "}
          <a
            href={HELP_LINKS.publish}
            target="_blank"
            rel="noopener noreferrer"
            className={classes.link}
          >
            Publish with the browser
          </a>
          . Thank you!
        </div>
      </div>
    </div>
  );
};

export default TabSessionUI;
export function getFunName() {
  const adjectives = [
    "Crazy",
    "Excited",
    "Amazing",
    "Adventurous",
    "Acrobatic",
    "Adorable",
    "Arctic",
    "Astonished",
    "Awkward",
    "Awesome",
    "Beautiful",
    "Boring",
    "Bossy",
    "Bright",
    "Clever",
    "Confused",
    "Crafty",
    "Enchanted",
    "Evil",
    "Exhausted",
    "Small",
    "Large",
    "Fabulous",
    "Funny",
    "Glamorous",
    "Glistening",
    "Glittering",
    "Great",
    "Handsome",
    "Happy",
    "Honest",
    "Humongous",
    "Hungry",
    "Incredible",
    "Intelligent",
    "Jumbo",
    "Lazy",
    "Lonely",
    "Lucky",
    "Magnificent",
    "Majestic",
    "Marvelous",
    "Memorable",
    "Mysterious",
    "Nervous",
    "Outstanding",
    "Peaceful",
    "Perfect",
    "Pesky",
    "Playful",
    "Powerful",
    "Quarrelsome",
    "Radiant",
    "Scholarly",
    "Scientific",
    "Silly",
    "Smart",
    "Splendid",
    "Spotted",
    "Strange",
    "Terrific",
    "Unlucky",
    "Vibrant",
    "Whimsical",
  ];

  const colors = [
    "red",
    "orange",
    "yellow",
    "green",
    "blue",
    "indigo",
    "violet",
    "brown",
    "gray",
    "black",
    "white",
    "turquiose",
    "amber",
    "apricot",
    "aquamarine",
    "beige",
    "bronze",
    "silver",
    "gold",
    "carmine",
    "charcoal",
    "chartreuse",
    "copper",
    "cyan",
    "eggplant",
    "emerald",
    "pink",
    "lavendar",
    "lilac",
    "lime",
    "lemon",
    "peach",
    "periwinkle",
    "rose",
    "rainbow",
    "magenta",
    "salmon",
    "sapphire",
    "scarlet",
    "slate",
    "tangerine",
    "teal",
    "topaz",
  ];

  const nouns = [
    "elephant",
    "buffalo",
    "squirrel",
    "otter",
    "dragon",
    "unicorn",
    "hippo",
    "hippogriff",
    "phoenix",
    "centaur",
    "octopus",
    "squid",
    "platypus",
    "niffler",
    "troll",
    "griffin",
    "slug",
    "eagle",
    "owl",
    "horse",
    "rhino",
    "lion",
    "lynx",
    "porcupine",
    "snake",
    "bull",
    "dog",
    "wolf",
    "lizard",
    "wallaby",
    "opossum",
    "alligator",
    "badger",
    "beaver",
    "bison",
    "goose",
    "turtle",
    "turtoise",
    "turkey",
    "pelican",
    "walrus",
    "anteater",
    "bandicoot",
    "fox",
    "whale",
    "dolphin",
    "bat",
    "dog",
    "cat",
    "bear",
    "moose",
    "swan",
    "spider",
    "monkey",
    "lemur",
    "marmoset",
    "kangaroo",
    "deer",
    "flamingo",
    "ferret",
    "stork",
    "deer",
    "macaw",
    "duck",
    "shark",
    "chinchilla",
    "python",
    "aardvark",
    "toad",
    "frog",
    "lizard",
    "ant",
    "bear",
    "buffalo",
    "caterpillar",
    "dingo",
    "mouse",
    "rat",
    "donkey",
    "dragonfly",
    "duck",
    "crocodile",
    "penguin",
    "leopard",
    "tiger",
    "jaguar",
    "coyote",
    "crab",
    "eel",
    "tamarin",
    "seal",
    "gharial",
    "clam",
    "panda",
    "beetle",
    "goat",
    "hyena",
    "jellyfish",
    "iguana",
    "liger",
    "tigon",
    "llama",
    "lobster",
    "lynx",
    "manatee",
    "newt",
    "ostrich",
    "oyster",
    "puma",
    "rabbit",
    "scorpion",
    "sloth",
    "stingray",
    "zonkey",
  ];

  const getRandomElement = (array: string[]) =>
    array[Math.floor(Math.random() * array.length)];

  return `${getRandomElement(adjectives)}-${getRandomElement(
    colors,
  )}-${getRandomElement(nouns)}`;
}
