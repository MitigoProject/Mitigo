import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/settings")({
  head: () => ({ meta: [{ title: "Settings — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Settings,
});
