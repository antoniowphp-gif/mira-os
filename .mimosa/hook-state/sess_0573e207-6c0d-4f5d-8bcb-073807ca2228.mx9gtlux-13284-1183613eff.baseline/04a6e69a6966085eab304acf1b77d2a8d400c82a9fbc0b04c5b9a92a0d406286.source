import { useEffect, useState } from "react";

const BROWSER_GLOW_PREVIEW_EVENT = "miraos:browser-glow-preview-change";

declare global {
  interface Window {
    __miraosBrowserGlowPreviewEnabled?: boolean;
    __miraosDevBrowserGlowPreview?: {
      on: () => void;
      off: () => void;
      toggle: () => void;
      set: (next: boolean) => void;
      get: () => boolean;
    };
  }
}

function setBrowserGlowPreviewEnabled(next: boolean) {
  window.__miraosBrowserGlowPreviewEnabled = next;
  window.dispatchEvent(
    new CustomEvent(BROWSER_GLOW_PREVIEW_EVENT, {
      detail: next,
    }),
  );
}

export function useBrowserGlowPreview() {
  const [enabled, setEnabled] = useState(
    () => window.__miraosBrowserGlowPreviewEnabled === true,
  );

  useEffect(() => {
    const applyCurrentState = () => {
      setEnabled(window.__miraosBrowserGlowPreviewEnabled === true);
    };

    const handlePreviewChange = () => {
      applyCurrentState();
    };

    applyCurrentState();
    window.addEventListener(
      BROWSER_GLOW_PREVIEW_EVENT,
      handlePreviewChange as EventListener,
    );
    window.__miraosDevBrowserGlowPreview = {
      on: () => setBrowserGlowPreviewEnabled(true),
      off: () => setBrowserGlowPreviewEnabled(false),
      toggle: () =>
        setBrowserGlowPreviewEnabled(
          window.__miraosBrowserGlowPreviewEnabled !== true,
        ),
      set: (next: boolean) => setBrowserGlowPreviewEnabled(next),
      get: () => window.__miraosBrowserGlowPreviewEnabled === true,
    };

    return () => {
      window.removeEventListener(
        BROWSER_GLOW_PREVIEW_EVENT,
        handlePreviewChange as EventListener,
      );
    };
  }, []);

  return enabled;
}
