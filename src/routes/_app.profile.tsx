import { createFileRoute } from "@tanstack/react-router";
import { Profile } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/profile")({
  head: () => ({ meta: [{ title: "Profile — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Profile,
});
