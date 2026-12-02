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
type Allele = { nodes: Hand[]; bases: number; count: number };

/** A node list as one string, handles on the listed strand: "12+ 13- 14+";
    "" for no node. */
export const packNodes = (nodes: Hand[]): string => nodes.map((n) => `${n.id}${n.reverse ? "-" : "+"}`).join(" ");

/** The node list of a packed string. */
export const unpackNodes = (packed: string): Hand[] =>
  packed === "" ? [] : packed.split(" ").map((handle) => ({ id: handle.slice(0, -1), reverse: handle.endsWith("-") }));

type PackedAllele = { nodes: string; bases: number; count: number };
type PackedInner = Omit<InnerSite, "readings"> & { readings: PackedAllele[] };
type Packed<T> = Omit<T, "versions" | "inner"> & { versions: PackedAllele[]; inner?: PackedInner[] };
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

const packAlleles = (list: Allele[]): PackedAllele[] => list.map(({ nodes, bases, count }) => ({ nodes: packNodes(nodes), bases, count }));
const packSite = <T extends { versions: Allele[]; inner?: InnerSite[] }>(site: T): Packed<T> => ({
  ...site,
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
function lazyAllele({ nodes: packed, bases, count }: PackedAllele): Allele {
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
  };
  let size = 0;
  if (packed !== "") {
    size = 1;
    for (let i = packed.indexOf(" "); i >= 0; i = packed.indexOf(" ", i + 1)) size += 1;
  }
  packedForm.set(allele, { key: packed, size });
  return allele;
}
const unpackSite = <T extends { versions: Allele[]; inner?: InnerSite[] }>(site: Packed<T>): T =>
  ({
    ...site,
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
