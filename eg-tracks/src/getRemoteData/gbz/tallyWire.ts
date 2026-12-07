import type { Carriers, InnerSite } from "./subgraph";

/* ══════════════════════════════════════════════════════════════════════════
   The site tally on the wire (PLAN-rows-first.md, step B).

   The tally lists the nodes of every allele of every site: on a band of a
   repeat, hundreds of thousands of small objects, most of the reply's size,
   copied by the worker's message and unpacked by the page whether or not
   anyone reads them. Here each allele's node list is packed into one string
   for the message - "id+ id- ...", the form the page keys an allele by - and
   on the page each allele gives its `nodes` when they are first read, from
   that string. What is read is what the worker counted: unpacking every list
   gives the tally back exactly.
   ══════════════════════════════════════════════════════════════════════════ */

type Hand = { id: string; reverse: boolean };
type Allele = { nodes: Hand[]; bases: number; count: number; who?: number[] };

/** A node list as one string, handles on the listed strand: "12+ 13- 14+";
    "" for no node. */
export const packNodes = (nodes: Hand[]): string => nodes.map((n) => `${n.id}${n.reverse ? "-" : "+"}`).join(" ");

/** The node list of a packed string. */
export const unpackNodes = (packed: string): Hand[] =>
  packed === "" ? [] : packed.split(" ").map((handle) => ({ id: handle.slice(0, -1), reverse: handle.endsWith("-") }));

/* Who reads an allele (subgraph.ts versionWho): a list of ascending
   indexes, as one string, whichever is shorter of the two forms: "l" and
   the indexes in base 36 with dots between ("l3.a.1f"), or "b" and a set of
   bits, six a letter of BITS, the first letter the indexes 0 to 5. A common
   allele's hundreds of readers are then some 80 letters, a rare one's a
   few. */
const BITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function packWho(who: number[]): string {
  const list = `l${who.map((n) => n.toString(36)).join(".")}`;
  if (!who.length) return list;
  const letters = Math.floor(who[who.length - 1] / 6) + 1;
  if (letters + 1 >= list.length) return list;
  const sets = new Array<number>(letters).fill(0);
  for (const n of who) sets[Math.floor(n / 6)] |= 1 << (n % 6);
  return `b${sets.map((set) => BITS[set]).join("")}`;
}
export function unpackWho(packed: string): number[] {
  if (packed[0] === "l") return packed.length === 1 ? [] : packed.slice(1).split(".").map((n) => parseInt(n, 36));
  const out: number[] = [];
  for (let i = 1; i < packed.length; i++) {
    const set = BITS.indexOf(packed[i]);
    for (let bit = 0; bit < 6; bit++) if (set & (1 << bit)) out.push((i - 1) * 6 + bit);
  }
  return out;
}

type PackedAllele = { nodes: string; bases: number; count: number; who?: string };
type PackedInner = Omit<InnerSite, "readings"> & { readings: PackedAllele[] };
type Packed<T> = Omit<T, "versions" | "inner" | "straightWho"> & { versions: PackedAllele[]; inner?: PackedInner[]; straightWho?: string };
/** The tally as the worker sends it: every allele's nodes one string. */
export type PackedCarriers = Omit<Carriers, "versions" | "merged"> & {
  versions?: Record<string, Packed<NonNullable<Carriers["versions"]>[string]>>;
  merged?: Record<string, Packed<NonNullable<Carriers["merged"]>[string]>>;
};

/* What an unpacked allele keeps of its packed form, off the list of its own
   properties: the string (its key) and how many nodes it names. */
const packedForm = new WeakMap<object, { key: string; size: number }>();
/** The key and the number of nodes of an allele that came packed, without
    its nodes being made; undefined for one that did not. */
export const packedOf = (allele: object): { key: string; size: number } | undefined => packedForm.get(allele);

/* How many node lists have been made from their strings: for the tests. */
let listsMade = 0;
export const nodeListsMade = (): number => listsMade;

const packAlleles = (list: Allele[]): PackedAllele[] => list.map(({ nodes, bases, count, who }) => ({ nodes: packNodes(nodes), bases, count, ...(who ? { who: packWho(who) } : {}) }));
const packSite = <T extends { versions: Allele[]; inner?: InnerSite[]; straightWho?: number[] }>(site: T): Packed<T> => ({
  ...site,
  ...(site.straightWho ? { straightWho: packWho(site.straightWho) } : {}),
  versions: packAlleles(site.versions),
  ...(site.inner ? { inner: site.inner.map((one) => ({ ...one, readings: packAlleles(one.readings) })) } : {}),
});
const mapValues = <A, B>(record: Record<string, A> | undefined, f: (value: A) => B): Record<string, B> | undefined =>
  record ? Object.fromEntries(Object.entries(record).map(([key, value]) => [key, f(value)])) : undefined;

/** The tally with every allele's node list packed, for the worker's message. */
export function packCarriers(carriers: Carriers): PackedCarriers {
  const { versions, merged, ...rest } = carriers;
  /* The keys in the order the tally has them, so that unpacked it is the same object over. */
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(carriers)) {
    out[key] = key === "versions" ? mapValues(versions, packSite) : key === "merged" ? mapValues(merged, packSite) : (rest as Record<string, unknown>)[key];
  }
  return out as PackedCarriers;
}

/** One allele whose nodes are made from the packed string when first read. */
function lazyAllele({ nodes: packed, bases, count, who }: PackedAllele): Allele {
  let made: Hand[] | null = null;
  const allele: Allele = {
    get nodes() {
      if (!made) {
        made = unpackNodes(packed);
        listsMade += 1;
      }
      return made;
    },
    bases,
    count,
    ...(who !== undefined ? { who: unpackWho(who) } : {}),
  };
  let size = 0;
  if (packed !== "") {
    size = 1;
    for (let i = packed.indexOf(" "); i >= 0; i = packed.indexOf(" ", i + 1)) size += 1;
  }
  packedForm.set(allele, { key: packed, size });
  return allele;
}
const unpackSite = <T extends { versions: Allele[]; inner?: InnerSite[]; straightWho?: number[] }>(site: Packed<T>): T =>
  ({
    ...site,
    ...(site.straightWho !== undefined ? { straightWho: unpackWho(site.straightWho) } : {}),
    versions: site.versions.map(lazyAllele),
    ...(site.inner ? { inner: site.inner.map((one) => ({ ...one, readings: one.readings.map(lazyAllele) })) } : {}),
  }) as unknown as T;

/** The tally of a packed one: the same object, every allele's `nodes` made
    when first read. */
export function unpackCarriers(packed: PackedCarriers): Carriers {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(packed)) {
    out[key] =
      key === "versions"
        ? mapValues(packed.versions, unpackSite)
        : key === "merged"
          ? mapValues(packed.merged, unpackSite)
          : (packed as unknown as Record<string, unknown>)[key];
  }
  return out as unknown as Carriers;
}
