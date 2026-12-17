/**
 * implementing UCSC like binning schema in JS
 * check http://genomewiki.ucsc.edu/index.php/Bin_indexing_system
 * modified from tabix C code
 * @author: Daofeng Li
 */

import _ from "lodash";

const BIN_LEVELS = [[1, 26], [9, 23], [73, 20], [585, 17], [4681, 14]];

/**
 *convert region to bin
 *
 * @export
 * @param {*} beg
 * @param {*} end
 * @returns
 */
export function reg2bin(beg: number, end: number) {
    if (Number.isNaN(beg) || Number.isNaN(end)) {
        // console.log(beg, end);
        console.error("beg and end must be numbers");
        return 0;
    }
    end -= 1;
    if (beg >> 14 === end >> 14) {
        return 4681 + (beg >> 14);
    }
    if (beg >> 17 === end >> 17) {
        return 585 + (beg >> 17);
    }
    if (beg >> 20 === end >> 20) {
        return 73 + (beg >> 20);
    }
    if (beg >> 23 === end >> 23) {
        return 9 + (beg >> 23);
    }
    if (beg >> 26 === end >> 26) {
        return 1 + (beg >> 26);
    }
    return 0;
}

/**
 *convert region to bins
 *
 * @export
 * @param {*} beg
 * @param {*} end
 * @returns
 */
export function reg2bins(beg: number, end: number): number[] {
    if (!Number.isFinite(beg) || !Number.isFinite(end)) {
        return [];
    }
    const bins = [0];
    // Tabix bins cover [0, 2^29). Clamp before iterating so a region
    // beyond that range cannot start an unbounded descending loop.
    beg = Math.max(0, beg);
    end = Math.min(1 << 29, end);
    if (beg >= end) {
        return bins;
    }
    const last = end - 1;
    for (const [offset, shift] of BIN_LEVELS) {
        for (let bin = beg >> shift; bin <= (last >> shift); bin++) {
            bins.push(offset + bin);
        }
    }
    return bins;
}

// function overlapHalf(s1, e1, start, end) {
//     return (Math.min(e1, end) - Math.max(s1, start)) / (e1 - s1) >= 0.5;
// }

function justOverlap(s1, e1, start, end) {
    return Math.min(e1, end) - Math.max(s1, start) > 0;
}

// function overlapBase(s1, e1, start, end) {
//     return Math.min(e1, end) - Math.max(s1, start);
// }

/** Find the first atom covering the center of the region in each displayed haplotype. */
export function findAtomsWithRegion<T extends { properties: { start: number } }>(
    keeper: Record<string, Record<string, Record<number, T[]>>>,
    chr: string,
    start: number,
    end: number,
    resolution: number,
    displayedModelKeys: string[]
): T[] {
    const atoms: T[] = [];
    const bins = reg2bins(start, end);
    const center = 0.5 * (start + end);
    for (const hap of displayedModelKeys) {
        const chromosome = keeper[hap]?.[chr];
        if (!chromosome) continue;
        for (const bin of bins) {
            const atom = chromosome[bin]?.find(({ properties }) =>
                center >= properties.start && center <= properties.start + resolution
            );
            if (atom) {
                atoms.push(atom);
                break;
            }
        }
    }
    return atoms;
}

export function getBigwigValueForAtom(keepers, atom, resolution) {
    // console.log(keepers, atom);
    const values: number[] = [];
    const binkeys = reg2bins(atom.properties.start, atom.properties.start + resolution).map((k) => k.toString());
    // console.log(binkeys);
    binkeys.forEach((binkey) => {
        if (keepers.hasOwnProperty(atom.chain)) {
            if (keepers[atom.chain].hasOwnProperty(binkey)) {
                keepers[atom.chain][binkey].forEach((item) => {
                    //center not looking good, many data missing
                    // if (item.start >= atom.properties.start && item.end <= atom.properties.start + resolution) {
                    // if (overlapHalf(item.start, item.end, atom.properties.start, atom.properties.start + resolution)) {
                    if (justOverlap(item.start, item.end, atom.properties.start, atom.properties.start + resolution)) {
                        values.push(item.score);
                    }
                });
            }
        }
    });
    // console.log(values);
    return values.length ? _.mean(values) : undefined;
}

export function getCompartmentNameForAtom(keepers, atom, resolution, usePromoter = false) {
    // console.log(keepers, atom);
    if (!keepers.hasOwnProperty(atom.chain)) {
        return undefined;
    }
    const binkeys = reg2bins(atom.properties.start, atom.properties.start + resolution).map((k) => k.toString());
    for (let i = 0; i < binkeys.length; i++) {
        const items = keepers[atom.chain][binkeys[i]];
        if (items && items.length) {
            for (let j = 0; j < items.length; j++) {
                // if (justOverlap(items[j].start, items[j].end, atom.properties.start, atom.properties.start+resolution)) {
                const start = usePromoter ? items[j].startp : items[j].start;
                const end = usePromoter ? items[j].endp : items[j].end;
                if (atom.properties.start >= start && end >= atom.properties.start) {
                    return items[j].name;
                }
            }
        }
    }
    return undefined;
}

export function atomInFilterRegions(atom, filterRegions) {
    const chroms = Object.keys(filterRegions);
    let inRegion = false;
    if (!chroms.includes(atom.chain)) {
        return inRegion;
    }
    // chroms.every((chrom) => {
    //     return filterRegions[chrom].every((r) => {
    //         if (atom.chain === chrom && atom.properties.start >= r[0] && atom.properties.start <= r[1]) {
    //             inRegion = true;
    //             return false;
    //         }
    //         return true;
    //     });
    // });
    let i, j;
    for (i = 0; i < chroms.length; i++) {
        for (j = 0; j < filterRegions[chroms[i]].length; j++) {
            if (
                atom.chain === chroms[i] &&
                atom.properties.start >= filterRegions[chroms[i]][j][0] &&
                atom.properties.start <= filterRegions[chroms[i]][j][1]
            ) {
                inRegion = true;
                break;
            }
        }
        if (inRegion) {
            break;
        }
    }
    return inRegion;
}
