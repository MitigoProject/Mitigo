import { createFileRoute } from "@tanstack/react-router";
import { ApiCenter } from "@/mitigo/pages/ApiCenter.jsx";

export const Route = createFileRoute("/_app/api-center")({
  head: () => ({
    meta: [{ title: "API & health | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: ApiCenter,
});
