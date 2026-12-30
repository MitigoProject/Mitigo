import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "@/mitigo/pages/Dash.jsx";

export const Route = createFileRoute("/_app/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Dashboard,
});
