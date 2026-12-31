import { createFileRoute } from "@tanstack/react-router";
import { EmptyState } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/empty")({
  head: () => ({
    meta: [{ title: "No projects | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: EmptyState,
});
