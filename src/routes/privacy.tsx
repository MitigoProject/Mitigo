import { createFileRoute } from "@tanstack/react-router";
import { Privacy } from "@/mitigo/pages/Info.jsx";

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [{ title: "Privacy — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Privacy,
});
