import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import type { ReactNode } from "react";

import appCss from "../styles.css?url";
import StoreProvider from "../mitigo/store.jsx";
import { Shell } from "../mitigo/shell.jsx";

function NotFoundComponent() {
  return (
    <div className="empty-hero">
      <h1>Page not found</h1>
      <p className="m">This page does not exist or was removed.</p>
      <Link to="/">Go home</Link>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="empty-hero">
      <h1>This page didn't load</h1>
      <p className="m">Something went wrong. Try again or head back home.</p>
      <button
        onClick={() => {
          router.invalidate();
          reset();
        }}
      >
        Try again
      </button>{" "}
      <a href="/">Go home</a>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Mitigo | Vulnerability Tracker" },
      { name: "description", content: "Track every vulnerability from report to closure." },
      { property: "og:title", content: "Mitigo | Vulnerability Tracker" },
      { property: "og:description", content: "Track every vulnerability from report to closure." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#7c3aed" },
      // iOS "Add to Home Screen": open fullscreen in standalone mode, not in a
      // Safari tab, and match the dark app bar. Modern iOS reads the manifest,
      // but these two are still what older iPhones honour.
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "Mitigo" },
      { name: "mobile-web-app-capable", content: "yes" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// Runs in <head> before first paint. Mirrors src/mitigo/appearance.js so a
// returning visitor never sees the default accent flash; React re-applies the
// same values from the account once it boots.
const APPEARANCE_BOOTSTRAP =
  "(function(){try{" +
  "var a=JSON.parse(localStorage.getItem('mitigo-appearance')||'null')||{};" +
  "var A={violet:'#7c3aed',blue:'#2563eb',cyan:'#0891b2',teal:'#0d9488',lime:'#65a30d',amber:'#d97706',rose:'#e11d48',pink:'#db2777'};" +
  "var h=a.custom||A[a.accent]||'#7c3aed';" +
  "var F={nohemi:\"'Nohemi',system-ui,sans-serif\",inter:\"'Inter Variable',Inter,ui-sans-serif,system-ui,sans-serif\",system:'system-ui,-apple-system,sans-serif',serif:\"Georgia,serif\",mono:'ui-monospace,Menlo,Consolas,monospace'};" +
  "var S={small:'13px',default:'14px',large:'16px'};" +
  "var r=document.documentElement.style;r.setProperty('--pur',h);r.setProperty('--lil',h);" +
  "if(F[a.font])r.setProperty('--app-font',F[a.font]);" +
  "if(S[a.size])r.setProperty('--app-font-size',S[a.size]);" +
  "var t=a.theme;if(!t){try{t=localStorage.getItem('mitigo-theme')}catch(e){}}" +
  "var d=t==='Light'?'light':t==='System'?(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):'dark';" +
  "var apply=function(){var b=document.body;if(!b)return;b.dataset.theme=d;if(a.font)b.dataset.font=a.font;if(a.size)b.dataset.fontSize=a.size};" +
  "apply();document.addEventListener('DOMContentLoaded',apply);" +
  "}catch(e){}})();";

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        {/* Applies the saved accent, font and text size before first paint. Reads
            only this device's localStorage; no account data and no cookies. */}
        <script
          dangerouslySetInnerHTML={{
            __html: APPEARANCE_BOOTSTRAP,
          }}
        />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {}
      <StoreProvider>
        <Shell />
      </StoreProvider>
    </QueryClientProvider>
  );
}
