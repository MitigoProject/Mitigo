import { createFileRoute } from "@tanstack/react-router";
import { PublicProjects } from "@/mitigo/pages/Public.jsx";

export const Route = createFileRoute("/public")({
  head: () => ({
    meta: [
      { title: "Public projects | Mitigo" },
      {
        name: "description",
        content:
          "Vulnerability projects teams chose to share read-only. Summaries only - evidence stays private.",
      },
    ],
  }),
  component: PublicProjects,
});
