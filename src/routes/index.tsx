import { createFileRoute } from "@tanstack/react-router";
import { Landing } from "@/mitigo/pages/Auth.jsx";

const title = "Mitigo | Vulnerability Tracker";
const description = "Track every vulnerability from report to closure.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});
