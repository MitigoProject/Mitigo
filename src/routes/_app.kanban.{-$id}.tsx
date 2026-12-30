import { createFileRoute } from "@tanstack/react-router";
import { Kanban } from "@/mitigo/pages/Work.jsx";

export const Route = createFileRoute("/_app/kanban/{-$id}")({
  head: () => ({ meta: [{ title: "Board | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Kanban param={id ?? ""} />;
}
