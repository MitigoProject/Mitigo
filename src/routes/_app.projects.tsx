import { createFileRoute } from "@tanstack/react-router";
import { Projects } from "@/mitigo/pages/Work.jsx";

export const Route = createFileRoute("/_app/projects")({
  head: () => ({ meta: [{ title: "Projects — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Projects,
});
