import { createFileRoute } from "@tanstack/react-router";
import { Notifications } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/notifications")({
  head: () => ({ meta: [{ title: "Inbox | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Notifications,
});
