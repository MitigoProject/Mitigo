import { createFileRoute } from "@tanstack/react-router";
import { TrackerGraph } from "@/mitigo/tracker-viz.jsx";

export const Route = createFileRoute("/_app/graph/{-$id}")({
  head: () => ({
    meta: [{ title: "Finding graph | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <TrackerGraph param={id ?? ""} />;
}
