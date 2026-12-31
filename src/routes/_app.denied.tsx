import { createFileRoute } from "@tanstack/react-router";
import { Denied } from "@/mitigo/pages/Work.jsx";

export const Route = createFileRoute("/_app/denied")({
  head: () => ({
    meta: [{ title: "Access denied | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Denied,
});
