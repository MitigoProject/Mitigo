import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/mitigo/auth-ui.jsx";

export const Route = createFileRoute("/login")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { next?: string } =>
    typeof search["next"] === "string" ? { next: search["next"] } : {},
  head: () => ({ meta: [{ title: "Sign in — Mitigo" }] }),
  component: Page,
});

function Page() {
  const { next } = Route.useSearch();
  return <LoginPage next={next ?? ""} />;
}
