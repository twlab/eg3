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
import type { ITrackModel } from "wuepgg3-track";
import { useState, useMemo } from "react";

import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";

// A local file cannot be reopened from a link. Omit the entire composite
// when one of its children depends on a local file.
function usesLocalFile(track: ITrackModel): boolean {
  const files = track.files;
  if (track.fileObj || (Array.isArray(files) ? files.length > 0 : files)) return true;
  return Array.isArray(track.tracks) && track.tracks.some(usesLocalFile);
}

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

  const [shorteningFailed, setShorteningFailed] = useState(false);
  const { fullUrl, omittedLocalTracks } = useMemo(() => {
    // Share a copy of this view. A bundle ID can also grant access to other
    // saved sessions, and the track pool can include tracks outside this view.
    const tracks = (session?.tracks ?? []).filter((track) => !usesLocalFile(track));
    const view = { ...session, tracks, bundleId: null, customTracksPool: undefined };
    const url = new URL(window.location.pathname, window.location.origin);
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    url.searchParams.set("blob", encodeView(JSON.stringify(view)));
    return {
      fullUrl: url.href,
      omittedLocalTracks: tracks.length !== (session?.tracks.length ?? 0),
    };
  }, [session]);

  // TinyURL's /create endpoint rejects non-public origins (localhost / private
  // network IPs) with a 422, and a short link pointing at such an origin would
  // be useless to share anyway. Detect those and skip the request.
  const isShareableOrigin = (() => {
    const host = window.location.hostname;
    return !(
      host === "localhost" ||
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
    if (!isShareableOrigin) {
      // Nothing to shorten for a local/private origin; the UI falls back to the
      // full URL via `linkToShare`.
      return;
    }

    setShorteningFailed(false);
    setIsGenerating(true);

    try {
      const response = await fetch("https://api.tinyurl.com/create", {
        method: "POST",
        headers: {
          accept: "application/json",
          authorization: `Bearer 2nLQGpsuegHP8l8J0Uq1TsVkCzP3un3T23uQ5YovVf5lvvGOucGmFOYRVj6L`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          url: fullUrl,
          domain: "tiny.one",
        }),
      });

      if (!response.ok) throw new Error("Shortening failed");
      const data = await response.json();
      const shortUrl = new URL(data.data.tiny_url);
      if (shortUrl.protocol !== "https:") throw new Error("Invalid short link");
      dispatch(setShortLink({ shortLink: shortUrl.href, fullUrl }));
    } catch {
      setShorteningFailed(true);
    } finally {
      setIsGenerating(false);
    }
  };

  // A pinned Share panel can outlive a region change or a pending request.
  const currentShortLink = storedFullUrl === fullUrl ? shortLink : "";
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
    "flex-1 px-3 py-1.5 text-base border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-dark-surface text-primary dark:text-dark-primary focus:outline-none font-mono";
  const sectionHeading =
    "text-sm font-semibold text-primary dark:text-dark-primary uppercase tracking-wider";

  const UrlTab = () => (
    <div className="flex flex-col gap-5 p-4">
      {isShareableOrigin && (
        <div className="flex flex-col gap-2">
          <p className={sectionHeading}>Shortened link</p>
          {currentShortLink ? (
            <div className="flex items-center gap-2">
              <input
                aria-label="Shortened link"
                value={currentShortLink}
                readOnly
                className={inputCls}
              />
              <Button
                onClick={() =>
                  copyToClipboard(currentShortLink, setCopiedShortLink)
                }
              >
                {copiedShortLink ? "✓ Copied" : "Copy"}
              </Button>
            </div>
          ) : (
            <>
              <p className="text-sm text-primary dark:text-dark-primary">
                Creating a short link sends the full view, including track URLs,
                to TinyURL. Only shorten views with public data.
              </p>
              <div>
                <Button
                  onClick={generateShortLink}
                  disabled={isGenerating}
                  outlined
                >
                  {isGenerating ? "Creating…" : "Create TinyURL"}
                </Button>
              </div>
              {shorteningFailed && (
                <p
                  role="alert"
                  className="text-sm text-red-600 dark:text-red-300"
                >
                  TinyURL could not create a link. Copy the full link below or
                  try again.
                </p>
              )}
            </>
          )}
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

  // Maximum byte capacity at QR level L. Larger links throw in QRCodeSVG.
  const QRTab = () =>
    new TextEncoder().encode(linkToShare).length > 2953 ? (
      <p className="p-4 text-primary dark:text-dark-primary">
        This link is too long for a QR code.{" "}
        {isShareableOrigin
          ? "For public data, create a TinyURL in the URL tab first."
          : "Copy the full link from the URL tab instead."}
      </p>
    ) : (
      <div className="flex flex-col items-center gap-4 p-6">
        <div className="p-4 bg-white dark:bg-white rounded-xl shadow-sm border border-gray-200">
          <QRCodeSVG value={linkToShare} size={220} />
        </div>
        <p className="text-sm text-primary/60 dark:text-dark-primary/60">
          Scan to open the current view
        </p>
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
