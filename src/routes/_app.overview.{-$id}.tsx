import { createFileRoute } from "@tanstack/react-router";
import { Overview } from "@/mitigo/pages/Work.jsx";

export const Route = createFileRoute("/_app/overview/{-$id}")({
  head: () => ({ meta: [{ title: "Project — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Overview param={id ?? ""} />;
}
