import { createFileRoute } from "@tanstack/react-router";
import { Explore } from "@/mitigo/pages/Explore.jsx";

export const Route = createFileRoute("/_app/explore")({
  head: () => ({ meta: [{ title: "Explore | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Explore,
});
