import { createFileRoute } from "@tanstack/react-router";
import { Terms } from "@/mitigo/pages/Info.jsx";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [{ title: "Terms of use | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Terms,
});
