# Phase 22A browser audit

The starting point was [v65.0.0](https://github.com/twlab/eg3/releases/tag/v65.0.0), commit `9b42fe796`. The delivery change below runs independently of the proposed browser changes.

## What visitors download

The [AWS mirror](https://epigenomegateway.org/browser/) now serves compressed browser assets. Only the CloudFront compression flag for `/browser/*` changed. After refreshing that path, we verified both public sites against the same v65 release archive and checked that their site configurations were unchanged.

| Cold navigation | AWS before | AWS after | WashU baseline |
| --- | ---: | ---: | ---: |
| Genome picker | 1,346,333 B | 421,972 B | 417,210 B |
| [hg38 at TP53](https://epigenomegateway.org/browser/?genome=hg38&position=chr17:7660001-7690000) | 2,289,031 B | 739,615 B | 728,420 B |

Values are median JavaScript transfer bytes in three fresh Chrome 159 processes per case, at 1440 × 900. Each run used an empty profile with service workers blocked. Sum Chrome DevTools Protocol `Network.loadingFinished.encodedDataLength` for requests of type `Script` through 780 ms after the picker search box or first TP53 gene label appeared. This includes transfer overhead and excludes images, styles and genomic data. On the AWS mirror the median time to a TP53 label was 2.24 s before and 2.10 s after. Three samples from one network establish a byte reduction but cannot predict latency for another user.

## Opening the intended genome

- **Direct links.** All six original hg38 visits briefly drew the picker while waiting for the assembly. The candidate shows the loading state instead. In a local comparison with the same public catalog, Full and Basic each requested one species image instead of 30. The other 29 images accounted for approximately 629 kB on the original AWS visit. The picker still loads normally at home. During a slow lookup, use **Choose another genome** in a fresh tab or **Keep previous session** in a returning tab.
- **Search.** In the bundled picker, typing `mm10` then quickly pressing Tab and Enter could select `hg38` during a 300 ms delay. Local collection results now update with the input. GenArk still waits before scanning its large directory and withdraws stale results immediately.
- **Keyboard.** Open the collection selector with Enter, Space or Down. Use arrows or Tab to move between choices and Space to toggle a collection. Escape returns to the trigger. Tab from the last item continues to search. The coordinate button now announces its search function as well as the region.
- **JavaScript.** Hub parsing and the custom assembly form load on demand. The compiled Full picker went from 1,344,532 to 1,198,010 JS bytes and a direct hg38 view went from 2,281,838 to 2,135,861. These are uncompressed local build sizes, measured separately from the transfer table.

## Remaining priorities

1. **Touch gestures.** At 390 and 768 CSS pixels, dragging the view worked, but Chrome could take over swipes intended to zoom, highlight, reorder or navigate a chromosome. At 390 px a 115 px Zoom swipe left the original 30 kb range and the selection overlay. A mouse drag at the same coordinates produced a 14.7 kb range. Test gesture direction, pointer cancellation, two-finger zoom and ordinary page scrolling together.
2. **Narrow track panes.** A saved 320 px label width left only one pixel for data on a 320 px screen. At 80 px the plot had 204 px and two labeled ticks. Constrain the displayed width using the available pane while keeping the saved preference for wider views. Suppress mouse-only hints after touch input.
3. **Keyboard focus after navigation.** Opening an assembly or adding an annotation can remove the focused control. Move focus to a useful destination and announce the result without interrupting pointer users.

Mobile checks used emulated touch in Chrome with a local ruler fixture at `hg38 chr17:7660000-7690000`. Default panels fit at widths 320, 375, 390, 600, 768, 844 and 1024. Confirm gesture changes on physical phones and tablets before release.

## Local checks

Use the [development setup](../README.md) and a Chrome installation. From the repository root run

```sh
yarn package:browser
node scripts/check-panels.mjs
node scripts/check-many-tracks.mjs --measure eg-browser/dist 240
yarn package:basic
node scripts/check-basic.mjs
```

The [startup checks](../scripts/check-startup.mjs) run inside the panel suite. They intercept requests, delay or fail an assembly lookup, and exercise the keyboard path without a live service. The large-track check exercises 240 synthetic bedGraphs and a ruler. Both v65 and the candidate kept rows aligned through pan, reorder and offscreen export. These checks assert behavior without a machine-specific timing threshold.
