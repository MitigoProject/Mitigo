import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import StoreProvider from "../mitigo/store.jsx";
import { Shell } from "../mitigo/shell.jsx";
import { reportLovableError } from "../lib/lovable-error-reporting";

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
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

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
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Mitigo — Vulnerability Tracker" },
      { name: "description", content: "Track every vulnerability from report to closure." },
      { property: "og:title", content: "Mitigo — Vulnerability Tracker" },
      { property: "og:description", content: "Track every vulnerability from report to closure." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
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
      {/* Shell renders the <Outlet /> for all child routes. */}
      <StoreProvider>
        <Shell />
      </StoreProvider>
    </QueryClientProvider>
  );
}
