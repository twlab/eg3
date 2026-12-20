import { useMemo, useState } from "react";
import { CheckIcon, MagnifyingGlassIcon, PlusIcon } from "@heroicons/react/24/outline";
import { useElementGeometry } from "@/lib/hooks/useElementGeometry";

export interface ICollectionViewDataSource<T> {
  section?: string;
  id: string;
  title: string;
  data: T;
  genomeName?: string;
}

export default function CollectionView<T extends { url?: string; type?: string; filetype?: string }>({
  data,
  onSelect,
  selectedIds,
  isPrimaryGenome,
  searchLabel,
}: {
  data: ICollectionViewDataSource<T>[];
  onSelect: (element: ICollectionViewDataSource<T>) => void;
  selectedIds?: Set<string | undefined>;
  isPrimaryGenome?: boolean;
  searchLabel: string;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const searchBarGeometry = useElementGeometry();

  const groups = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const matches = query
      ? data.filter(item =>
          [item.title, item.id, item.section, ...Object.values(item.data)].some(
            value => value != null && String(value).toLowerCase().includes(query)
          )
        )
      : data;
    const hasSections = matches.some(item => item.section !== undefined);
    const grouped = new Map<string, ICollectionViewDataSource<T>[]>();
    for (const item of matches) {
      const section = hasSections ? item.section || "Other" : "";
      const items = grouped.get(section);
      if (items) items.push(item);
      else grouped.set(section, [item]);
    }
    return Array.from(grouped);
  }, [data, searchQuery]);

  const renderItem = (item: ICollectionViewDataSource<T>) => {
    const comparison = item.section === "Genome Comparison";
    const primaryOnly = comparison && isPrimaryGenome === false;
    const added = selectedIds?.has(item.id) || (comparison && selectedIds?.has(item.data.url));

    return (
      <li key={item.id} className="track-row">
        <span>{item.title}</span>
        {primaryOnly ? (
          <span className="track-unavailable">Only available in primary genome</span>
        ) : (
          <>
            <span className="track-type">{item.data.type || item.data.filetype}</span>
            {selectedIds && (
              <span className="track-action">
                {added ? (
                  <span className="track-added"><CheckIcon aria-hidden="true" />Added</span>
                ) : (
                  <button
                    type="button"
                    aria-label={`Add ${item.title}`}
                    onClick={e => {
                      e.stopPropagation();
                      onSelect(item);
                    }}
                  >
                    <PlusIcon aria-hidden="true" />Add
                  </button>
                )}
              </span>
            )}
          </>
        )}
      </li>
    );
  };

  return (
    <>
      <label className="track-filter" ref={searchBarGeometry.ref}>
        <MagnifyingGlassIcon aria-hidden="true" />
        <input
          type="search"
          aria-label={searchLabel}
          placeholder="Search annotations"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
      </label>
      {groups.length === 0 && (
        <p className="track-empty" role="status">
          {data.length ? "No matching annotations." : "No annotation tracks available."}
        </p>
      )}
      {groups.map(([name, items]) => (
        <div key={name}>
          {name && (
            <h3 className="track-group" style={{ top: searchBarGeometry.height }}>{name}</h3>
          )}
          <ul>{items.map(renderItem)}</ul>
        </div>
      ))}
    </>
  );
}
