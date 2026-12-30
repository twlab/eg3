# Local custom genome benchmarks

For pangenome measurements, see the separate [MHC graph benchmark and HPRC v2.1 check](../../docs/phase-19c.md).

[Try the small example](../../docs/docs/use-the-browser/custom-genome-example.md) or [download the ZIP](../../docs/static/downloads/local/eg3-custom-genome-example.zip). Extract it once and follow `README.txt`. The FASTA with GTF, indexed FASTA with GFF3 and saved genome project should give the same 75 bases and two isoforms at `ctgA:11-85`. Only `DEMO_T1` contains the middle exon at `ctgA:36-47`.

The automated benchmark asks how much preparation time a matching FASTA index saves. It also times opening a region, fetching bases, building a searchable gene track and finding both transcripts. [See the recorded results and figure](results/README.md).

## Run from the repository root

Use a Git checkout, Node 22, Yarn 1.22.22 and Google Chrome. To choose a Chromium executable, set `CHROME_PATH` to its full path. Building requires the workspace dependencies. The actual trials use only the local build and generated files.

```sh
yarn install --frozen-lockfile
yarn package:browser
node --test scripts/benchmarks/*.test.mjs
node scripts/benchmarks/run.mjs
```

The quick run checks all three routes through the downloadable ZIP, then runs three timed trials with a 1 Mb FASTA and 100 genes. CI checks correctness without a speed threshold. To regenerate the download after editing the example files, run `node scripts/benchmarks/example.mjs` and rerun the checks.

### Repeat the full experiment

Keep other activity low. Allow at least 5 GB of free space in the temporary directory. The runner writes about 3.2 GB of synthetic inputs, then removes them when it exits normally or handles an error. Use a new output directory under an existing parent for each run.

```sh
node scripts/benchmarks/run.mjs --paper --out dist/paper-run
```

- With no `--out`, results go to a new `dist/benchmarks-<timestamp>` directory. The runner refuses to overwrite previous results.
- For the Basic edition, build with `yarn package:basic` and add `--basic` to the runner command. Keep results from different editions separate.
- Rebuild after switching commits. `environment.json` records the Git revision at run time, build stamp, HTML and script hashes, input sizes and hashes, and machine and browser details. Compare the input hashes when repeating the experiment. Build stamps can change across builds of the same revision.
- `trials.csv` records completed trials in order. Blank cells mean the step belongs to a different workflow. The runner writes `summary.csv` only after validating the full schedule and every expected timing. For the six-round run, the median is the mean of the third and fourth sorted values. The range includes every round.

### Regenerate the figure

Python is optional. For the recorded figure we used Python 3.11, Matplotlib 3.7.2 and NumPy 1.24.3. The script prints the median and range of the within-round differences and writes editable SVG and PDF, a PNG preview and a compressed TIFF. Use a new output stem to keep earlier figures.

```sh
python3.11 -m venv dist/plot-env
dist/plot-env/bin/python -m pip install matplotlib==3.7.2 numpy==1.24.3
dist/plot-env/bin/python scripts/benchmarks/plot.py scripts/benchmarks/results/trials.csv dist/preparation
```

To plot your experiment, replace the input with `dist/paper-run/trials.csv`. The plot requires one complete set of 18 matched FASTA pairs.

## Protocol

[inputs.mjs](inputs.mjs) writes ordinary uncompressed FASTA files containing 1,000,000, 100,000,000 or 3,000,000,000 bases on one sequence, `chrDemo`. Each repeats the same 1 Mb deterministic DNA motif (seed 1404), wrapped at 80 bases with LF line endings. The supplied five-column `.fai` is calculated directly from the file layout. The largest FASTA occupies 3,037,500,009 bytes.

Each of six rounds has three blocks. Each block contains a matched pair of FASTA trials with and without the supplied index and one separate annotation trial. The first block rotates across the three sizes. Odd rounds use scan, supplied index, then annotation. Even rounds use the reverse order. Each condition runs six times, for 54 trials overall. The [schedule and summary code](report.mjs) keeps every completed observation.

The [browser driver](browser.mjs) runs the three untimed example checks first. Each check and timed trial gets a fresh Playwright context in the same headless Chrome process, with an English locale and a 1280 × 860 viewport. Requests are intercepted and served from the local production build with an empty site configuration. External species logos are blocked. Unexpected network requests and uncaught page errors fail the run.

Timing begins with the browser input, change or click event and ends when a DOM observer detects the requested UI state. Both timestamps use `performance.now()` in the page. Times exclude generating files, starting the browser, loading the application, using the file picker and checking the results afterward. They measure when the UI elements exist in the document. Painting the pixels may take longer.

### FASTA trials

| Field | Start | End and validation |
| --- | --- | --- |
| `prep` | Select the FASTA alone (`scan`) or with its matching `.fai` (`index`) | The assembly summary appears and **Save and open** is enabled. Compare each generated index byte for byte with the supplied index after timing. |
| `open` | Click **Save and open** for the same 2 kb region | The ruler line appears. Confirm the coordinates are `chrDemo:1-2000`. This step includes opening the reference reader. |
| `fetch` | Click **Batch fetch** | The results appear. Compare both 120-base sequences and headers with the expected values. |

The first interval spans the midpoint of the two smaller references. For the 3 Gb reference it crosses file offset 2³¹ bytes, accounting for the header and line breaks. The second interval always ends on the final base. The expected bases come directly from the motif.

### Gene trials

All three full-run annotation sizes use the same 100 Mb FASTA and supplied index. The GTF has 100, 5,000 or 50,000 loci, spaced 1 kb apart. Each has two noncoding transcripts on the positive strand, one with three exons and the other with two. There are seven rows per locus. Preparation of the reference and opening the first region are outside the three annotation timings.

| Field | Start | End and validation |
| --- | --- | --- |
| `build` | Select the local GTF | A track label is available and **Save and open** is enabled. Includes conversion to refBed, compression, coordinate and name indexes, and ZIP creation. Check both locus and transcript counts. |
| `suggest` | Enter the last gene symbol in one input event after the first gene renders | A matching suggestion appears. Check the symbol, position and strand. Includes the 150 ms typing delay. |
| `isoforms` | Click that suggestion | Both transcript choices appear. Check the two IDs against the expected pair. |

The target gene is outside the opening region. Each context runs one exact-symbol query. The test measures this specific interaction, including any index loading that occurs during it. It does not estimate throughput for repeated searches or broad prefixes.
