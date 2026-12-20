import { useState } from "react";
import type { FourDnImage } from "../../../../models/FourDnFeature";
import "./FourDnDetail.css";

const PAGE_SIZE = 3;

function ImageLinks({ image }: { image: FourDnImage }) {
  const { accession, imageId, fileUrl, viewerUrl, assay, biosource, dataset, condition, replicate, lab } = image;
  return (
    <li>
      <div className="eg-4dn-links">
        {fileUrl
          ? <a href={fileUrl} target="_blank" rel="noopener noreferrer">{accession} ↗</a>
          : <strong>Image {imageId}</strong>}
        {viewerUrl && (
          <a href={viewerUrl} target="_blank" rel="noopener noreferrer"
            aria-label={"View image " + (accession || imageId) + " in PathViewer"}>
            View image ↗
          </a>
        )}
      </div>
      <div>{[assay, biosource].filter(Boolean).join(" · ")}</div>
      {dataset && <div>{dataset}</div>}
      <div className="eg-gene-metrics">{[condition, replicate, lab].filter(Boolean).join(" · ")}</div>
    </li>
  );
}

// Some intervals link to 600 files. Keep navigation local and only open a
// provider when requested, without loading hundreds of third-party images.
export function FourDnDetail({ images }: { images: FourDnImage[] }) {
  const [search, setSearch] = useState("");
  const [start, setStart] = useState(0);
  const query = search.trim().toLowerCase();
  const matches = query ? images.filter(image =>
    [image.accession, image.imageId, image.assay, image.biosource, image.dataset,
      image.condition, image.replicate, image.lab].some(item => item.toLowerCase().includes(query)),
  ) : images;
  const end = Math.min(start + PAGE_SIZE, matches.length);

  return (
    <div className="eg-4dn-detail">
      {images.length > PAGE_SIZE && (
        <>
          <input type="search" aria-label="Search 4DN images" placeholder="Search accession, sample, assay or lab"
            value={search} onChange={event => {
              setSearch(event.currentTarget.value);
              setStart(0);
            }} />
          <div className="eg-4dn-pages">
            <span role="status">{matches.length ? (start + 1) + "–" + end + " of " + matches.length : "No matching images"}</span>
            <button type="button" disabled={!start} onClick={() => setStart(start - PAGE_SIZE)}>Previous</button>
            <button type="button" disabled={end === matches.length} onClick={() => setStart(end)}>Next</button>
          </div>
        </>
      )}
      <ul>
        {matches.slice(start, end).map(image =>
          <ImageLinks key={image.accession || image.imageId} image={image} />)}
      </ul>
    </div>
  );
}
