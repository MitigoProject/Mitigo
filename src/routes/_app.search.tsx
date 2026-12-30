import { createFileRoute } from "@tanstack/react-router";
import { Search } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/search")({
  head: () => ({ meta: [{ title: "Search | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Search,
});
