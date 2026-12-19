import { ShieldCheckIcon } from "@heroicons/react/24/outline";
import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "../../lib/redux/hooks";
import { setCookieConsentStatus, selectCookieConsentStatus } from "../../lib/redux/slices/settingsSlice";

declare global {
  interface Window {
    gtag: (...args: unknown[]) => void;
    dataLayer: unknown[];
  }
}

const analyticsOrigin = "https://epigenomegateway.wustl.edu";

function startAnalytics() {
  const id = "G-KSVNDZFZSM";
  // Returning from a workspace can remount the standalone browser.
  if (document.getElementById("eg3-analytics")) return;
  window.dataLayer = window.dataLayer || [];
  // eslint-disable-next-line prefer-rest-params -- gtag queues Arguments objects.
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag("consent", "default", { analytics_storage: "granted" });
  window.gtag("js", new Date());
  window.gtag("config", id);
  const script = document.createElement("script");
  script.id = "eg3-analytics";
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
  document.head.appendChild(script);
}

export default function GoogleAnalytics() {
  const dispatch = useAppDispatch();
  const status = useAppSelector(selectCookieConsentStatus);
  const enabled = typeof window !== "undefined" && window.location.origin === analyticsOrigin;

  useEffect(() => {
    if (enabled && status === "granted") startAnalytics();
  }, [enabled, status]);

  if (!enabled || status === "granted" || status === "denied") return null;

  return (
    <section className="consent-bar" aria-label="Analytics cookies">
      <div className="consent-question">
        <ShieldCheckIcon width={19} aria-hidden="true" />
        <p>Allow Google Analytics cookies<span> to help us improve the browser</span>?</p>
      </div>
      <div className="consent-choices">
        <button type="button" onClick={() => dispatch(setCookieConsentStatus("denied"))}>Decline</button>
        <button type="button" onClick={() => dispatch(setCookieConsentStatus("granted"))}>Accept</button>
      </div>
    </section>
  );
}
