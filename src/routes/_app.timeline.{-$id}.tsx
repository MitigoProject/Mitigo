import { createFileRoute } from "@tanstack/react-router";
import { TrackerTimeline } from "@/mitigo/tracker-viz.jsx";

export const Route = createFileRoute("/_app/timeline/{-$id}")({
  head: () => ({
    meta: [{ title: "Finding timeline | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <TrackerTimeline param={id ?? ""} />;
}
