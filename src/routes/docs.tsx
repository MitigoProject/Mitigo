import { createFileRoute } from "@tanstack/react-router";
import { Docs } from "@/mitigo/pages/Info.jsx";

export const Route = createFileRoute("/docs")({
  head: () => ({
    meta: [
      { title: "Guide | Mitigo" },
      {
        name: "description",
        content:
          "Mitigo guide: reports in Markdown, CVSS calculator, CVE connectors, roles, backups, exports and API.",
      },
    ],
  }),
  component: Docs,
});
