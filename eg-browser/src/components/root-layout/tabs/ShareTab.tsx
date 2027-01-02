import { siteConfig } from "@/lib/siteConfig";
import { createShortLink } from "@/lib/shortLinks";
import { useAppSelector, useAppDispatch } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import {
  selectShortLink,
  setShortLink,
  selectFullUrlForShortLink,
} from "@/lib/redux/slices/utilitySlice";
import TabView from "@/components/ui/tab-view/TabView";
import Button from "@/components/ui/button/Button";
import { QRCodeSVG } from "qrcode.react";
import { shareableView } from "@/lib/shareableView";
import { projectTrack } from "@/lib/genomeProject/model";
import NavigationStack, { useNavigation, type NavigationPath } from "@/components/core-navigation/NavigationStack";
import { projectDestinations } from "./tracks/projectDestinations";
import type { IGenome } from "wuepgg3-track";
import { useContext, useState, useMemo } from "react";
import { GraphShareContext } from "../GraphShareContext";
import { viewLink } from "@/lib/browserViewLink";

function ShareProject({ hasGenes, omitted }: { hasGenes: boolean; omitted: boolean }) {
  const { push } = useNavigation();
  return (
    <section className="eg-panel-section mx-4 mt-3 rounded-md border border-[var(--panel-line)] bg-[var(--panel-header)]">
      <h2 className="eg-panel-heading">Share this custom genome</h2>
      <p className="eg-panel-note">
        Recipients need the same custom genome installed to use a view link.{" "}
        {omitted && "Tracks that use local files are omitted. "}
        {hasGenes
          ? "Send a project ZIP to include local searchable genes and optional DNA."
          : "A GenomeHub can package the assembly for hosting. Remote tracks are excluded."}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {hasGenes && <button type="button" className="eg-action"
          onClick={() => push({ path: "save-genome-project" })}>
          Save project ZIP
        </button>}
        <button type="button" className="eg-panel-link font-semibold"
          onClick={() => push({ path: "save-genome-project", params: { mode: "hub" } })}>
          Export for web hosting
        </button>
      </div>
    </section>
  );
}

interface Props {
  genome?: IGenome | null;
  panelCounter?: number;
  onNavigationPathChange?: (path: NavigationPath) => void;
}

export default function ShareTab({ genome, panelCounter, onNavigationPathChange }: Props) {
  const session = useAppSelector(selectCurrentSession);
  const shareGraph = useContext(GraphShareContext);
  const shortLink = useAppSelector(selectShortLink);
  const storedFullUrl = useAppSelector(selectFullUrlForShortLink);
  const dispatch = useAppDispatch();
  const [copiedShortLink, setCopiedShortLink] = useState(false);
  const [copiedFullLink, setCopiedFullLink] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const { fullUrl, omittedLocalTracks, includesGraph } = useMemo(() => {
    const view = session ? shareableView(session) : null;
    return {
      fullUrl: viewLink(view),
      includesGraph: !!view?.pangenome,
      omittedLocalTracks: view?.tracks.length !== session?.tracks.length,
    };
  }, [session]);

  // TinyURL's /create endpoint rejects non-public origins (localhost / private
  // network IPs) with a 422, and a short link pointing at such an origin would
  // be useless to share anyway. Detect those and skip the request.
  const canShorten = siteConfig.tinyUrl && (() => {
    const host = window.location.hostname;
    return !(
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "[::1]" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "" ||
      host.endsWith(".local") ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  })();

  const generateShortLink = async () => {
    if (!canShorten || isGenerating) return;

    setFailedUrl(null);
    setIsGenerating(true);

    try {
      const shortLink = await createShortLink(fullUrl);
      dispatch(setShortLink({ shortLink, fullUrl }));
    } catch {
      setFailedUrl(fullUrl);
    } finally {
      setIsGenerating(false);
    }
  };

  // A pinned Share panel can outlive a region change or a pending request.
  const currentShortLink = canShorten && storedFullUrl === fullUrl ? shortLink : "";
  const linkToShare = currentShortLink || fullUrl;
  const emailLink = `mailto:?subject=Browser%20View&body=${encodeURIComponent(
    linkToShare,
  )}`;
  const iframeContent = `<iframe src="${linkToShare}" width="100%" height="1200" frameborder="0" style="border:0" allowfullscreen></iframe>`;

  const copyToClipboard = async (
    text: string,
    setStateFn: (val: boolean) => void,
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setStateFn(true);
      setTimeout(() => setStateFn(false), 2000);
    } catch (err) {
      console.error("Failed to copy:", err);
    }
  };

  const inputCls = "min-w-0 flex-1";

  // Shortening sends the view to TinyURL. Both tabs require an explicit
  // action and share the result for this exact view.
  const createLinkControls = (forQR: boolean) => (
    <div className="flex flex-col items-start gap-2">
      <p className="eg-panel-note">
        {forQR ? "The QR code uses a short link. " : ""}
        Creating a short link sends the full view, including track URLs,
        through this site’s link service to TinyURL. Only shorten views
        with public data.
      </p>
      <button
        type="button"
        className="eg-action"
        onClick={generateShortLink}
        disabled={isGenerating}
      >
        {isGenerating ? "Creating…" : forQR ? "Create QR code" : "Create TinyURL"}
      </button>
      {failedUrl === fullUrl && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-300">
          TinyURL could not create a link. Try again or copy the full link
          from the URL tab.
        </p>
      )}
    </div>
  );

  const shortLinkRow = (
    <div className="flex w-full items-center gap-2">
      <input
        aria-label="Shortened link"
        value={currentShortLink}
        readOnly
        className={inputCls}
      />
      <Button
        outlined
        onClick={() => copyToClipboard(currentShortLink, setCopiedShortLink)}
      >
        {copiedShortLink ? "✓ Copied" : "Copy"}
      </Button>
    </div>
  );

  const UrlTab = () => (
    <div>
      {shareGraph && (
        <section className="eg-panel-section">
          <h2 className="eg-panel-heading">Pangenome sources</h2>
          <p className="eg-panel-note">The links below omit custom graph and signal URLs. Choose which sources to include in a separate full link.</p>
          <button type="button" className="eg-action" onClick={shareGraph}>Choose pangenome sources</button>
        </section>
      )}
      {canShorten && (
        <div className="eg-panel-section">
          <h2 className="eg-panel-heading">Shortened link</h2>
          {currentShortLink ? shortLinkRow : createLinkControls(false)}
        </div>
      )}

      <div className="eg-panel-section">
        <h2 className="eg-panel-heading">Full link</h2>
        <p className="eg-panel-note">
          The link contains the view settings and track URLs. Anyone with the link can read them.
          Creating it does not upload files.
        </p>
        <div className="flex items-center gap-2">
          <input
            type="text"
            aria-label="Full link"
            value={fullUrl}
            readOnly
            className={inputCls}
          />
          <Button outlined={canShorten} onClick={() => copyToClipboard(fullUrl, setCopiedFullLink)}>
            {copiedFullLink ? "✓ Copied" : "Copy"}
          </Button>
        </div>
      </div>

      <div className="eg-panel-section">
        <a className="eg-panel-link w-fit" href={emailLink} target="_blank" rel="noopener noreferrer">
          Email the current browser view
        </a>
      </div>
    </div>
  );

  const EmbedTab = () => (
    <div>
      <div className="eg-panel-section">
        <h2 className="eg-panel-heading">Embed code</h2>
        <textarea
          aria-label="Embed code"
          className="w-full h-32 font-mono resize-y"
          value={iframeContent}
          readOnly
        />
        <div>
          <Button
            onClick={() => copyToClipboard(iframeContent, setCopiedEmbed)}
          >
            {copiedEmbed ? "✓ Copied" : "Copy embed code"}
          </Button>
        </div>
      </div>
    </div>
  );

  const QRTab = () => (
    <div className="flex flex-col items-center gap-3 p-4">
      {currentShortLink ? (
        <>
          <QRCodeSVG
            value={currentShortLink}
            title="Scan to open the current browser view"
            size={222}
            marginSize={4}
            level="M"
            className="h-auto max-w-full rounded"
          />
          <div className="w-full max-w-sm">{shortLinkRow}</div>
        </>
      ) : canShorten ? (
        createLinkControls(true)
      ) : (
        <p className="eg-panel-note">
          QR codes need a short link. Link shortening is unavailable on this
          site. You can copy the full link from the URL tab.
        </p>
      )}
    </div>
  );

  const tabs = [
    { label: "URL", value: "url", component: <UrlTab /> },
    { label: "Embed", value: "embed", component: <EmbedTab /> },
    { label: "QR Code", value: "qr", component: <QRTab /> },
  ];

  if (session?.customGenome) {
    // Use the exporter's own eligibility check. A disconnected file, remote
    // track or track for a different assembly cannot form a local project.
    const hasGenes = !!genome && genome.id === session.genomeId &&
      session.tracks.some(track => !!projectTrack(track, genome));
    return (
      <NavigationStack autoHeightRoot destinations={projectDestinations}
        panelCounter={panelCounter} onPathChange={onNavigationPathChange}>
        <ShareProject hasGenes={hasGenes} omitted={omittedLocalTracks} />
        <TabView tabs={tabs} />
      </NavigationStack>
    );
  }

  return (
    <div>
      {includesGraph && (
        <p className="px-4 pt-3 eg-panel-note">
          This link includes the built-in pangenome comparison and selected haplotypes.
          {!shareGraph && " Custom graph signals stay in this tab."}
        </p>
      )}
      {omittedLocalTracks && (
        <p className="px-4 pt-3 eg-panel-note">Tracks that use local files are omitted.</p>
      )}
      <TabView tabs={tabs} />
    </div>
  );
}
