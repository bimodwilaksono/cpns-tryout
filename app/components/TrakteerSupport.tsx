import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { MouseEvent } from "react";

// Official Trakteer overlay script (supplied by the provider). It is loaded
// only when this component is mounted, never on the exam routes.
const SCRIPT_URL =
  "https://edge-cdn.trakteer.id/js/trbtn-overlay.min.js?v=14-05-2025";
const EMBED_URL = "https://trakteer.id/v1/bimolaksono/tip/embed/modal";
const ICON_URL =
  "https://edge-cdn.trakteer.id/images/embed/trbtn-icon.png?v=14-05-2025";
// Native provider page used by the plain link and when the script cannot load.
const DIRECT_URL = "https://trakteer.id/bimolaksono/tip";
const TRIGGER_LABEL = "Dukung Kami";
const TRIGGER_COLOR = "#BE1E2D";
const WIDGET_RETRY_DELAY_MS = 160;
const OVERLAY_CLOSE_RESTORE_MS = 220;

// Minimal typing of the provider's official overlay API (see the script
// source: init stores a config and returns an id, draw mounts the button before
// `document.querySelectorAll("script.troverlay")[id]` and wires the click that
// creates the full-screen iframe overlay).
type TrakteerOverlayApi = {
  init: (
    text: string,
    color: string,
    url: string,
    src: string,
    size?: number,
    position?: string
  ) => number;
  draw: (id: number) => void;
};

declare global {
  interface Window {
    trbtnOverlay?: TrakteerOverlayApi;
  }
}

type Widget = {
  open: () => void;
  isOpen: () => boolean;
  close: () => void;
  iframe: () => HTMLIFrameElement | null;
  destroy: () => void;
};

let scriptPromise: Promise<TrakteerOverlayApi | null> | null = null;

/**
 * Loads the provider script once per document. A failed load clears the cache
 * so a later mount can retry; callers fall back to the direct link meanwhile.
 */
function loadScript(): Promise<TrakteerOverlayApi | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.trbtnOverlay) return Promise.resolve(window.trbtnOverlay);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.dataset.trakteerOverlayLoader = "";
    script.onload = () => {
      if (window.trbtnOverlay) {
        resolve(window.trbtnOverlay);
      } else {
        scriptPromise = null;
        resolve(null);
      }
    };
    script.onerror = () => {
      script.remove();
      scriptPromise = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

/** Builds one provider widget in an off-screen host and returns its lifecycle. */
function buildWidget(api: TrakteerOverlayApi): Widget | null {
  const host = document.createElement("div");
  host.dataset.trakteerSupportHost = "";
  host.setAttribute("aria-hidden", "true");
  // Rendered (not display:none) so the provider can measure/attach its click
  // listener, but out of view and non-interactive; our own link is the target.
  host.style.cssText =
    "position:fixed;left:-10000px;top:0;width:auto;height:auto;pointer-events:none;";
  document.body.appendChild(host);

  let addedHead: Element[] = [];
  let destroyed = false;
  let retryTimer: number | undefined;
  let id: number;
  let anchor: HTMLAnchorElement | null = null;

  try {
    id = api.init(
      TRIGGER_LABEL,
      TRIGGER_COLOR,
      EMBED_URL,
      ICON_URL,
      40,
      "inline"
    );

    // `draw(id)` mounts before the id-th `script.troverlay` element. Create one
    // placeholder per id so a remounted widget still has a valid mount point
    // even though the provider's global id counter keeps increasing.
    for (let index = 0; index <= id; index += 1) {
      const placeholder = document.createElement("script");
      placeholder.className = "troverlay";
      placeholder.type = "text/plain";
      host.appendChild(placeholder);
    }

    const headBefore = new Set<Element>(Array.from(document.head.children));
    api.draw(id);
    addedHead = Array.from(document.head.children).filter(
      (element) => !headBefore.has(element)
    );
    anchor = host.querySelector<HTMLAnchorElement>("a.trbtn");
  } catch {
    host.remove();
    for (const element of addedHead) element.remove();
    return null;
  }

  if (!anchor) {
    host.remove();
    for (const element of addedHead) element.remove();
    return null;
  }

  anchor.tabIndex = -1;
  const overlay = () => document.getElementById(`trbtn-overlay-${id}`);

  const focusOverlay = () => {
    const element = overlay();
    if (!element || element.style.display === "none") return false;
    element.querySelector<HTMLIFrameElement>("iframe")?.focus({
      preventScroll: true,
    });
    return true;
  };

  const isOpen = () => {
    const element = overlay();
    return Boolean(element && element.style.display !== "none");
  };

  const widget: Widget = {
    open: () => {
      if (destroyed) return;
      window.clearTimeout(retryTimer);
      anchor.click();
      if (focusOverlay()) return;
      // The provider attaches its click listener asynchronously (it polls for
      // the button's size). If the user clicked before that, retry once.
      retryTimer = window.setTimeout(() => {
        if (destroyed) return;
        if (!isOpen()) anchor.click();
        focusOverlay();
      }, WIDGET_RETRY_DELAY_MS);
    },
    isOpen,
    close: () => {
      const element = overlay();
      if (element) element.style.display = "none";
    },
    iframe: () => overlay()?.querySelector<HTMLIFrameElement>("iframe") ?? null,
    destroy: () => {
      destroyed = true;
      window.clearTimeout(retryTimer);
      overlay()?.remove();
      host.remove();
      for (const element of addedHead) element.remove();
    },
  };

  return widget;
}

export type TrakteerSupportHandle = {
  /** Opens the provider overlay, or the direct page if the script failed. */
  open: () => void;
};

export const TrakteerSupport = forwardRef<TrakteerSupportHandle>(
  function TrakteerSupport(_props, ref) {
    const triggerRef = useRef<HTMLAnchorElement>(null);
    const widgetRef = useRef<Widget | null>(null);
    const [scriptFailed, setScriptFailed] = useState(false);

    useEffect(() => {
      let active = true;
      let restoreTimer: number | undefined;

      void loadScript().then((api) => {
        if (!active) return;
        const widget = api ? buildWidget(api) : null;
        widgetRef.current = widget;
        setScriptFailed(!widget);
      });

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        const widget = widgetRef.current;
        // Only while focus is still in the app document; keys pressed inside
        // the provider iframe are handled by the provider.
        if (!widget?.isOpen()) return;
        widget.close();
        triggerRef.current?.focus({ preventScroll: true });
      };

      const onMessage = (event: MessageEvent) => {
        if (event.origin !== "https://trakteer.id" || event.data?.type !== "embed.modalClosed") return;
        const widget = widgetRef.current;
        if (!widget?.isOpen()) return;
        const iframe = widget.iframe();
        if (!iframe || event.source !== iframe.contentWindow) {
          return;
        }
        // The provider hides the overlay 200ms after this message.
        window.clearTimeout(restoreTimer);
        restoreTimer = window.setTimeout(() => {
          if (!active) return;
          triggerRef.current?.focus({ preventScroll: true });
        }, OVERLAY_CLOSE_RESTORE_MS);
      };

      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("message", onMessage);

      return () => {
        active = false;
        window.clearTimeout(restoreTimer);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("message", onMessage);
        widgetRef.current?.destroy();
        widgetRef.current = null;
      };
    }, []);

    const open = useCallback(() => {
      const widget = widgetRef.current;
      if (widget) {
        widget.open();
        return;
      }
      // Preserve the user gesture instead of waiting for a stalled script.
      window.open(DIRECT_URL, "_blank", "noopener,noreferrer");
    }, []);

    useImperativeHandle(ref, () => ({ open }), [open]);

    const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
      // When the provider script has not mounted (failed, blocked, or the
      // document has no JS yet) the link keeps its native direct destination.
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !widgetRef.current) return;
      event.preventDefault();
      open();
    };

    return (
      <section
        aria-label="Dukungan pengembangan"
        className="border-t border-[var(--border-default)] pt-6"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--ink-primary)] sm:text-base">
              Latihan ini membantu? Kamu bisa mendukung pengembangan TryoutCPNS.
            </p>
            <p className="text-sm text-[var(--ink-secondary)]">
              Dukungan bersifat sukarela.
            </p>
            {scriptFailed && (
              <a
                href={DIRECT_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-block text-sm text-[var(--brand-primary)] underline underline-offset-2"
              >
                Buka langsung di Trakteer
              </a>
            )}
          </div>
          <a
            ref={triggerRef}
            href={DIRECT_URL}
            target="_blank"
            rel="noreferrer"
            onClick={handleClick}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-[#BE1E2D] px-6 text-sm font-semibold text-white transition hover:bg-[#9E1722]"
          >
            Dukung Kami
          </a>
          <noscript>
            <a href={DIRECT_URL} className="text-[var(--brand-primary)] underline">
              Dukung lewat Trakteer
            </a>
          </noscript>
        </div>
      </section>
    );
  }
);
