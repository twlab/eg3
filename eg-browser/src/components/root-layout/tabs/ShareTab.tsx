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
import { useState, useMemo } from "react";

import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";

// Keep the existing ?blob format. Avoid the function argument limit on large views.
function encodeView(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary)
    .replace(/\+/g, ".")
    .replace(/\//g, "_")
    .replace(/=/g, "-");
}

export default function ShareTab() {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const shortLink = useAppSelector(selectShortLink);
  const storedFullUrl = useAppSelector(selectFullUrlForShortLink);
  const dispatch = useAppDispatch();
  const [copiedShortLink, setCopiedShortLink] = useState(false);
  const [copiedFullLink, setCopiedFullLink] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const { fullUrl, omittedLocalTracks } = useMemo(() => {
    const view = session ? shareableView(session) : null;
    const url = new URL(window.location.origin + window.location.pathname);
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    url.searchParams.set("blob", encodeView(JSON.stringify(view)));
    return {
      fullUrl: url.href,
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

  const inputCls =
    "min-w-0 flex-1 px-3 py-1.5 text-base border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-dark-surface text-primary dark:text-dark-primary focus:outline-none font-mono";
  const sectionHeading =
    "text-sm font-semibold text-primary dark:text-dark-primary uppercase tracking-wider";

  // Shortening sends the view to TinyURL. Both tabs require an explicit
  // action and share the result for this exact view.
  const createLinkControls = (forQR: boolean) => (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-primary dark:text-dark-primary">
        {forQR ? "The QR code uses a short link. " : ""}
        Creating a short link sends the full view, including track URLs,
        through this site’s link service to TinyURL. Only shorten views
        with public data.
      </p>
      <button
        type="button"
        className="rounded bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-700"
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
        style={{ padding: "6px 10px" }}
        onClick={() => copyToClipboard(currentShortLink, setCopiedShortLink)}
      >
        {copiedShortLink ? "✓ Copied" : "Copy"}
      </Button>
    </div>
  );

  const UrlTab = () => (
    <div className="flex flex-col gap-5 p-4">
      {canShorten && (
        <div className="flex flex-col gap-2">
          <p className={sectionHeading}>Shortened link</p>
          {currentShortLink ? shortLinkRow : createLinkControls(false)}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <p className={sectionHeading}>Full link</p>
        <p className="text-sm text-primary dark:text-dark-primary">
          Anyone with this link can see the view and its track URLs.
        </p>
        <div className="flex items-center gap-2">
          <input
            type="text"
            aria-label="Full link"
            value={fullUrl}
            readOnly
            className={inputCls}
          />
          <Button onClick={() => copyToClipboard(fullUrl, setCopiedFullLink)}>
            {copiedFullLink ? "✓ Copied" : "Copy"}
          </Button>
        </div>
      </div>

      {/* Email */}
      <div className="flex flex-col gap-1">
        <p className={sectionHeading}>Email link</p>
        <p className="text-base text-primary dark:text-dark-primary">
          <a
            href={emailLink}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 underline underline-offset-2"
          >
            Click here
          </a>{" "}
          to email the current browser view.
        </p>
      </div>
    </div>
  );

  const EmbedTab = () => (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-2">
        <p className={sectionHeading}>Embed code</p>
        <textarea
          className="w-full h-32 px-3 py-2 text-base border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-dark-surface text-primary dark:text-dark-primary font-mono focus:outline-none resize-none"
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
        <p className="text-sm text-primary dark:text-dark-primary">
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

  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-dark-background">
      {(omittedLocalTracks || session?.customGenome) && (
        <p className="px-4 pt-3 text-sm text-primary dark:text-dark-primary">
          {omittedLocalTracks && "Tracks that use local files are omitted. "}
          {session?.customGenome && "Recipients need the same custom genome installed."}
        </p>
      )}
      <TabView tabs={tabs} />
    </div>
  );
}
