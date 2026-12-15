import { useEffect, useMemo, useRef, useState } from "react";

import type { HaplotypeSummary } from "wuepgg3-track";

import { useAppDispatch } from "@/lib/redux/hooks";
import { createSession } from "@/lib/redux/slices/browserSlice";
import { hprcReferenceOf, loadHprcCatalog, toEgTrack } from "../../core/hprc/hprcCatalog";
import type { HprcTrack } from "../../core/hprc/hprcCatalog";
import { initialWindow } from "../genome-view/graphFetchConfig";
import type { GraphFetchConfig } from "../genome-view/graphFetchConfig";
import { parseQuickQuery } from "../genome-picker/quickQuery";
import Contents from "./Contents";
import DataSection from "./DataSection";
import HaplotypeSection from "./HaplotypeSection";
import LookSection from "./LookSection";
import TrackSection from "./TrackSection";
import { HOME_DATABASES } from "./homeDatabases";
import type { HomeDatabase } from "./homeDatabases";
import { Swoosh } from "./homeIcons";
import {
  alternatesOf,
  assignColours,
  checkPlace,
  contigsOf,
  countsOf,
  formatPlace,
  keepCells,
  moveRow,
  parsePlace,
  placeOnContig,
  quickCells,
  referencesOf,
  samplesOf,
  stepStates,
  toggleHaplotype,
  toggleSample,
  tracksForCells,
} from "./homeLogic";
import type { ContigRange, Place, SampleRow, TrackTweak } from "./homeLogic";
import { openPangenomeSession } from "./openPangenomeSession";
import { useContigRanges } from "./useContigRanges";
import { useHprcCatalog } from "./useHprcCatalog";
import { usePangenomeDatabase } from "./usePangenomeDatabase";
import "./pangenomeHome.css";

/* ══════════════════════════════════════════════════════════════════════════
   The start page when the title is switched to the Pangenome Browser.

   One scrolling page: one glass panel in the middle, with the four
   sections on it, see-through; and, once a pangenome is chosen, the
   contents panel to its left, outside it, which follows the reader down
   the page. Four sections - choose a
   pangenome, where to look, haplotypes, tracks - each opening once the one
   before it is answered. Open, in the contents panel, makes the view.

   The design is the approved mockup's (claude-memory/diagrams/
   pangenome-home-flow, PLAN-pangenome-home.md). What the page works out is
   in homeLogic.ts; this file holds its state and hands it to the sections.

   The quick query's line, in section 2, fills the page in and opens the
   view at once: what the tests type.
   ══════════════════════════════════════════════════════════════════════════ */

/** What the reader has chosen in the open pangenome. */
interface Choice {
  reference: string | null;
  contig: string | null;
  place: Place | null;
  /** Bases round the place, for what other haplotypes branch out to. */
  context: number;
  /** `sample#haplotype`, in the order of the view's rows. */
  haps: string[];
  /** Each picked haplotype's colour number: its dot here, kept as rows move. */
  colours: Record<string, number>;
  /** `haplotype|kind` for each track cell added. */
  cells: string[];
}

const NOTHING: Choice = {
  reference: null,
  contig: null,
  place: null,
  context: 32,
  haps: [],
  colours: {},
  cells: [],
};

const SECTIONS = ["pgh-data", "pgh-look", "pgh-haps", "pgh-tracks"];

/** A hosted file's name: what follows the last / of its address. */
const fileNameOf = (address: string) => {
  try {
    return decodeURIComponent(new URL(address).pathname.split("/").pop() || address);
  } catch {
    return address;
  }
};

export default function PangenomeHome() {
  const dispatch = useAppDispatch();
  const root = useRef<HTMLDivElement>(null);
  const database = usePangenomeDatabase();
  const { summary } = database;
  const ranges = useContigRanges(summary);

  /* The pangenome chosen: its card's file, when it is a card, and the name
     to show for it - from the moment it is chosen, before it has opened. */
  const [picked, setPicked] = useState<{ file: string | null; name: string } | null>(null);
  const [folded, setFolded] = useState(false);
  const [choice, setChoice] = useState<Choice>(NOTHING);
  /* The place field as it is being typed; null when it shows the place
     written out. */
  const [placeText, setPlaceText] = useState<string | null>(null);
  /* The place and its range before the contig or the reference changed:
     the new place is the same share of the way along (placeOnContig). */
  const [carry, setCarry] = useState<{ place: Place; range: ContigRange } | null>(null);
  const [quick, setQuick] = useState("");
  const [quickProblems, setQuickProblems] = useState<string[]>([]);
  /* The view is being made: by Open, or by the quick query. */
  const [viewOpening, setViewOpening] = useState(false);

  const opening = !!database.opening;
  /* One that did not open is not chosen: its problem is shown, and section
     1 is open again to choose another. */
  const failed = !!database.problem && !summary && !opening;
  const name = failed ? null : (picked?.name ?? null);
  const card = failed ? null : (HOME_DATABASES.find((one) => one.file === picked?.file) ?? null);

  /* Only an indexed path can start an interval query. */
  const queryable = useMemo(
    () => summary?.haplotypes.filter((h) => h.isReference) ?? [],
    [summary],
  );
  const references = useMemo(
    () => (summary ? referencesOf(summary.haplotypes) : null),
    [summary],
  );
  const read = useMemo(() => (summary ? countsOf(summary.haplotypes) : null), [summary]);
  const samples = useMemo(() => (summary ? samplesOf(summary.haplotypes) : []), [summary]);
  /* The HPRC's track list, asked for as soon as a reference it knows is
     chosen. */
  const tracks = useHprcCatalog(!!choice.reference && hprcReferenceOf(choice.reference) !== null);

  /** The picked haplotypes changed: each keeps its colour, a new one takes
      the first free, and a haplotype taken off takes its track cells. */
  const setHaps = (change: (haps: string[]) => string[]) =>
    setChoice((was) => {
      const haps = change(was.haps);
      return { ...was, haps, colours: assignColours(was.colours, haps), cells: keepCells(was.cells, haps) };
    });

  const contigs = useMemo(
    () => (summary && choice.reference ? contigsOf(summary.haplotypes, choice.reference) : []),
    [summary, choice.reference],
  );
  /* The path the place is on, and its range in the graph: undefined while
     it is measured, null when it has none. */
  const chosenPath =
    queryable.find((h) => h.sample === choice.reference && h.contig === choice.contig) ?? null;
  const range = chosenPath ? ranges.rangeFor(chosenPath) : undefined;
  const { measure } = ranges;
  useEffect(() => {
    if (chosenPath) void measure(chosenPath);
  }, [chosenPath, measure]);

  /** The contig a reference starts on: the one already chosen when it has
      it too, its card's own place's, its first otherwise. */
  const contigFor = (reference: string, current: string | null) => {
    const has = summary ? contigsOf(summary.haplotypes, reference) : [];
    if (current && has.includes(current)) return current;
    return card && has.includes(card.place.contig) ? card.place.contig : (has[0] ?? null);
  };

  /** What goes when the contig or the reference changes: the place, kept
      with its range so the new one can be put as far along. */
  const leavePlace = (was: Choice) => {
    setCarry(was.place && range ? { place: was.place, range } : null);
    setPlaceText(null);
  };

  const pickReference = (reference: string) => {
    if (choice.reference === reference) return;
    leavePlace(choice);
    setChoice({ ...choice, reference, contig: contigFor(reference, choice.contig), place: null });
  };

  const pickContig = (contig: string) => {
    if (choice.contig === contig) return;
    leavePlace(choice);
    setChoice({ ...choice, contig, place: null });
  };

  /* A contig with no place yet, once its range is known: as far along as
     the place before it; or, the first time, the card's own place where it
     fits this contig, and the start page's window otherwise
     (graphFetchConfig.ts initialWindow). */
  useEffect(() => {
    if (!chosenPath || !range || choice.place) return;
    const { sample, contig } = chosenPath;
    const own = card && card.place.contig === contig ? { contig, start: card.place.start, end: card.place.end } : null;
    const place = carry
      ? placeOnContig(carry, contig, range)
      : own && !checkPlace(own, range, sample)
        ? own
        : { contig, ...initialWindow({ sample, contig }, range) };
    setCarry(null);
    setChoice((was) =>
      was.place || was.reference !== sample || was.contig !== contig ? was : { ...was, place },
    );
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [chosenPath, range, choice.place]);

  /* The place field: what is typed is kept as typed, and is the place as
     soon as it reads as one - on another contig, if it names one. */
  const readTyped = (text: string) =>
    parsePlace(text, {
      contigs,
      reference: choice.reference ?? "",
      ...(choice.place ? { example: formatPlace(choice.place) } : {}),
    });
  const typePlace = (text: string) => {
    setPlaceText(text);
    const typed = readTyped(text).place;
    if (!typed) return;
    setCarry(null);
    setChoice((was) => ({ ...was, contig: typed.contig, place: typed }));
  };
  const typedProblem = placeText !== null && choice.reference ? readTyped(placeText).problem : null;
  const placeProblem =
    typedProblem ??
    (choice.place && chosenPath ? checkPlace(choice.place, range ?? null, chosenPath.sample) : null);

  /* A pangenome has opened. One with a single reference has it chosen: the
     reader has nothing to choose there. And a card whose written counts are
     not the file's is said in the console, so it gets corrected. */
  useEffect(() => {
    if (!summary || !references || !read) return;
    if (references.length === 1) pickReference(references[0]);
    if (card && (card.haplotypes !== read.haplotypes || card.references.join() !== read.references.join())) {
      console.warn(
        `homeDatabases.ts is stale for ${card.file}: it says ${card.haplotypes} haplotypes on ${card.references.join(", ")}; the file has ${read.haplotypes} on ${read.references.join(", ")}.`,
      );
    }
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [summary]);

  const startAgain = () => {
    setChoice(NOTHING);
    setPlaceText(null);
    setCarry(null);
    setQuick("");
    setQuickProblems([]);
  };

  const pickCard = (one: HomeDatabase) => {
    /* The chosen card clicked again: nothing to reopen. */
    if (!failed && picked?.file === one.file) {
      setFolded(true);
      return;
    }
    startAgain();
    setPicked({ file: one.file, name: one.title });
    setFolded(true);
    database.openUrl(one.url, one.title);
  };

  const openUrl = (address: string) => {
    const hosted = HOME_DATABASES.find((one) => one.url === address.trim());
    if (hosted) {
      pickCard(hosted);
      return;
    }
    if (!database.openUrl(address)) return;
    startAgain();
    setPicked({ file: null, name: fileNameOf(address.trim()) });
    setFolded(true);
  };

  const openFile = (file: File) => {
    startAgain();
    setPicked({ file: null, name: file.name });
    setFolded(true);
    database.openFile(file);
  };

  const startOver = () => {
    database.close();
    startAgain();
    setPicked(null);
    setFolded(false);
  };

  /* ── The view ──────────────────────────────────────────────────────
     What Open hands on: the reference path and the place to query, the
     haplotypes as rows in their order, and the added cells' tracks. The
     path's range is measured first - the place is checked against it, and
     the view's contig is as long as it. */
  const openView = async (ask: {
    path: HaplotypeSummary;
    place: Place;
    context: number;
    /** The rows, in order. */
    haps: string[];
    /** True when the rows are every haplotype: the query then asks for
        all, with no list to filter by. */
    every: boolean;
    cells: string[];
  }): Promise<string | null> => {
    if (!summary) return null;
    const { path, place, haps } = ask;
    const range = await ranges.measure(path);
    const wrong = checkPlace(place, range, path.sample);
    if (wrong) return wrong.text;

    /* A test may name tracks to add or leave out over what the cells give
       (homeLogic.ts TrackTweak). */
    const tweak = (window as { __pgvHomeTracks?: TrackTweak }).__pgvHomeTracks;
    let tracks: HprcTrack[] = [];
    if ((ask.cells.length || tweak) && hprcReferenceOf(path.sample)) {
      try {
        tracks = tracksForCells(await loadHprcCatalog(), path.sample, haps, ask.cells, tweak);
      } catch (error) {
        /* The view opens without them, as it did before this page. */
        console.warn("The HPRC track list did not load:", error);
      }
    }
    const config: GraphFetchConfig = {
      database: summary.id,
      format: "json",
      contig: path.contig,
      sample: path.sample,
      interval: `${place.start}..${place.end}`,
      context: ask.context,
      ...(ask.every ? {} : { haplotypes: haps }),
      /* Named either way: each is a row of the view. */
      lanes: haps,
      ...(tracks.length ? { tracks: tracks.map(toEgTrack) } : {}),
      /* Measured already, so the session need not measure it again. */
      ...(range ? { range: { start: range.start, end: range.end } } : {}),
    };
    const genome = await openPangenomeSession(summary, config);
    dispatch(createSession({ genome }));
    return null;
  };

  const openChosen = async () => {
    if (!chosenPath || !choice.place || viewOpening) return;
    setViewOpening(true);
    try {
      const problem = await openView({
        path: chosenPath,
        place: choice.place,
        context: choice.context,
        haps: choice.haps,
        every: false,
        cells: choice.cells,
      });
      if (problem) setQuickProblems([problem]);
    } catch (error) {
      setQuickProblems([error instanceof Error ? error.message : String(error)]);
    } finally {
      setViewOpening(false);
    }
  };

  /* ── The quick query: a line in place of the page ──────────────────
     Region, haplotypes, tracks - see quickQuery.ts - put into the page as
     if chosen there, then opened. Not held to Open's rule of a haplotype: a
     line that names none opens the reference alone, as it always has. */
  const runQuick = async () => {
    if (!summary || !references || viewOpening) return;
    const { query, problems } = parseQuickQuery(quick, {
      queryable,
      haplotypes: summary.haplotypes,
      genome: choice.reference ?? references[0] ?? "",
    });
    setQuickProblems(problems);
    if (!query) return;
    const sample = query.path.sample;
    const every = query.haplotypes === null;
    const haps = query.haplotypes ?? alternatesOf(summary.haplotypes, sample);
    /* Only on a reference the HPRC catalog has tracks on. */
    const cells = hprcReferenceOf(sample) ? quickCells(haps, query.layers) : [];
    const place = { contig: query.path.contig, start: query.start, end: query.end };
    setChoice((was) => ({
      ...was,
      reference: sample,
      contig: place.contig,
      place,
      haps,
      colours: assignColours(was.colours, haps),
      cells,
    }));
    setPlaceText(null);
    setCarry(null);
    setViewOpening(true);
    try {
      const problem = await openView({ path: query.path, place, context: choice.context, haps, every, cells });
      if (problem) setQuickProblems([problem]);
    } catch (error) {
      setQuickProblems([error instanceof Error ? error.message : String(error)]);
    } finally {
      setViewOpening(false);
    }
  };

  const { steps, canOpen, openNote } = stepStates({
    chosen: name !== null,
    opening,
    name: name ?? "",
    reference: choice.reference,
    contig: choice.contig,
    placeProblem: !!placeProblem,
    haps: choice.haps.length,
    cells: choice.cells.length,
  });

  const jumpTo = (n: number) => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.current
      ?.querySelector(`#${SECTIONS[n - 1]}`)
      ?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  };

  return (
    <div
      className="pgh"
      ref={root}
      /* For the tests: how many paths the open file lists. */
      data-pgv-paths={summary ? summary.haplotypes.length : undefined}
    >
      <div className="pgh-page">
        <div className="pgh-cols">
          {/* Not in the page until a pangenome is chosen - a card clicked, a
              URL or a file starting to open - and gone again when an open
              fails or on Start over: until then there is one thing to do,
              and the sections take the panel's width. */}
          {name !== null && (
            <Contents
              steps={steps}
              canOpen={canOpen && !!choice.place}
              openNote={openNote}
              opening={viewOpening}
              onJump={jumpTo}
              onStartOver={startOver}
              onOpen={() => void openChosen()}
            />
          )}
          <div className="pgh-aero">
            <Swoosh />
            <main className="pgh-main">
              <DataSection
                databases={HOME_DATABASES}
                chosenFile={card?.file ?? null}
                name={name}
                tags={read ?? card}
                done={!!summary}
                folded={folded && name !== null}
                onToggleFold={() => setFolded(!folded)}
                onPickCard={pickCard}
                onOpenUrl={openUrl}
                onOpenFile={openFile}
              />
              <LookSection
                name={name}
                opening={opening}
                problem={database.problem}
                references={references}
                reference={choice.reference}
                onPickReference={pickReference}
                contigs={contigs}
                contig={choice.contig}
                onPickContig={pickContig}
                range={range}
                place={choice.place}
                placeText={placeText ?? (choice.place ? formatPlace(choice.place) : "")}
                placeProblem={placeProblem?.text ?? null}
                onTypePlace={typePlace}
                onLeavePlace={() => {
                  if (!typedProblem) setPlaceText(null);
                }}
                onPlace={(place) => {
                  setPlaceText(null);
                  setChoice((was) => ({ ...was, place }));
                }}
                context={choice.context}
                onContext={(context) => setChoice((was) => ({ ...was, context }))}
                done={steps[1].state === "done"}
                quick={{
                  text: quick,
                  onChange: setQuick,
                  onRun: () => void runQuick(),
                  pending: viewOpening,
                  problems: quickProblems,
                }}
              />
              {summary && choice.reference && (
                <HaplotypeSection
                  samples={samples}
                  haps={choice.haps}
                  colours={choice.colours}
                  onToggleHap={(key) => setHaps((haps) => toggleHaplotype(haps, key))}
                  onToggleSample={(row: SampleRow) => setHaps((haps) => toggleSample(haps, row))}
                  onClear={() => setHaps(() => [])}
                />
              )}
              {summary && choice.reference && choice.haps.length > 0 && (
                <TrackSection
                  reference={choice.reference}
                  haps={choice.haps}
                  colours={choice.colours}
                  cells={choice.cells}
                  catalog={tracks.catalog}
                  problem={tracks.problem}
                  onCells={(cells) => setChoice((was) => ({ ...was, cells }))}
                  onMove={(from, to) => setChoice((was) => ({ ...was, haps: moveRow(was.haps, from, to) }))}
                />
              )}
            </main>
          </div>
        </div>
      </div>
    </div>
  );
}
