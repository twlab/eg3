/**
 * implementing UCSC like binning schema in JS
 * check http://genomewiki.ucsc.edu/index.php/Bin_indexing_system
 * modified from tabix C code
 * @author: Daofeng Li
 */

// Keep the original hierarchy within each block of 2^29 bases.
// Use arithmetic for absolute positions to avoid signed 32-bit truncation.
// Intervals spanning blocks go in the shared root, which is queried once.
const blockSize = 2 ** 29;
const binsPerBlock = 37448;
const levels = [[1, 26], [9, 23], [73, 20], [585, 17], [4681, 14]];

export function reg2bin(beg: number, end: number): number {
  const block = Math.floor(beg / blockSize);
  if (beg < 0 || end <= beg || Math.floor((end - 1) / blockSize) !== block) return 0;
  const left = beg - block * blockSize;
  const right = end - 1 - block * blockSize;
  for (let i = levels.length - 1; i >= 0; i--) {
    const [offset, shift] = levels[i];
    if ((left >> shift) === (right >> shift)) {
      return block * binsPerBlock + offset + (left >> shift);
    }
  }
  return 0;
}

// For very wide queries scan occupied bins instead of allocating a list
// proportional to the chromosome length. Callers filter candidate records.
export function reg2bins(beg: number, end: number): number[] | null {
  beg = Math.max(0, Math.floor(beg));
  end = Math.ceil(end);
  if (!Number.isSafeInteger(beg) || !Number.isSafeInteger(end) || beg >= end) return [];
  if (end - beg > blockSize) return null;
  const bins = [0];
  for (let block = Math.floor(beg / blockSize); block <= Math.floor((end - 1) / blockSize); block++) {
    const left = Math.max(0, beg - block * blockSize);
    const right = Math.min(blockSize - 1, end - 1 - block * blockSize);
    for (const [offset, shift] of levels) {
      for (let k = left >> shift; k <= (right >> shift); k++) {
        bins.push(block * binsPerBlock + offset + k);
      }
    }
  }
  return bins;
}

/**
 * atoms with hover event added
 * add click event instead, hover seems slow
 * @param {*} atoms2
 */
// assginAtomsCallbacks = (atoms2) => {
//     const atoms = {};
//     const chroms = this.viewRegionToChroms();
//     Object.keys(atoms2).forEach((hap) => {
//         const addevents = atoms2[hap].map((atom2) => {
//             // mouse over and click handler
//             const atom = Object.assign({}, atom2);
//             // atom.hoverable = true;
//             // let oldStyle;
//             // atom.hover_callback = (at) => {
//             //     // console.log('hover', at.resi)
//             //     this.setState({ hoveringAtom: at });
//             //     oldStyle = { ...at.style };
//             //     // console.log(oldStyle)
//             //     // this.viewer.setStyle({resi: at.resi}, {sphere: {color: 'pink', opacity: 1, radius: 2}});
//             //     // this.viewer.setStyle({resi: at.resi}, {cross: {color: 'pink', opacity: 1, radius: 2}});
//             //     this.viewer.setStyle(
//             //         { resi: [`${at.resi}-${at.resi + 1}`] },
//             //         { cartoon: { color: "#ff3399", style: "trace", thickness: 1 } }
//             //     );
//             //     this.viewer.render();
//             // };
//             // atom.unhover_callback = (at) => {
//             //     // console.log('unhover', at);
//             //     this.setState({ hoveringAtom: null });
//             //     this.viewer.setStyle({ resi: [`${at.resi}-${at.resi + 1}`] }, oldStyle);
//             //     this.viewer.render();
//             // };
//             if (chroms.includes(atom.chain)) {
//                 atom.clickable = true;
//                 atom.callback = (at) => {
//                     // at.color = 0x0000ff;
//                     // at.style= {cartoon: {color: '#ff3399', style: 'trace', thickness: 1}}
//                     // console.log("clicked", at, this.viewer.modelToScreen(at));

//                 };
//             }
//             return atom;
//         });
//         atoms[hap] = addevents;
//     });
//     return atoms;
// };

// clearMainScene = () => {
//     this.viewer.clear();
//     this.model = {};
// };

// updateMainViewerClickable = () => {
//     const { resolution } = this.state;
//     const resString = resolution.toString();
//     const atoms = this.assginAtomsCallbacks(this.atomData[resString][0]);
//     this.atomData[resString][1] = atoms;
// };

// updateMainViewer = () => {
//     this.clearMainScene();
//     const { resolution } = this.state;
//     const resString = resolution.toString();
//     const atoms = this.atomData[resString][1];
//     Object.keys(atoms).forEach((hap) => {
//         this.model[hap] = this.viewer.addModel();
//         this.model[hap].addAtoms(atoms[hap]);
//     });
//     this.viewer.setStyle({}, { line: { colorscheme: "chrom", opacity: 0.3 } });
//     this.viewer.zoomTo();
//     this.viewer.render();
// };
