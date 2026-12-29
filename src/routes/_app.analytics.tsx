import { createFileRoute } from "@tanstack/react-router";
import { Analytics } from "@/mitigo/pages/Dash.jsx";

export const Route = createFileRoute("/_app/analytics")({
  head: () => ({ meta: [{ title: "Analytics — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Analytics,
});
