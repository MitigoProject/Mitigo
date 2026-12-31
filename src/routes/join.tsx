import { createFileRoute } from "@tanstack/react-router";
import { PublicProjects } from "@/mitigo/pages/Join.jsx";

export const Route = createFileRoute("/join")({
  ssr: false,
  head: () => ({ meta: [{ title: "Projects you can join | Mitigo" }] }),
  component: PublicProjects,
});
