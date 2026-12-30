import { createFileRoute } from "@tanstack/react-router";
import { Report } from "@/mitigo/pages/Work.jsx";

export const Route = createFileRoute("/_app/report/$ref")({
  head: () => ({ meta: [{ title: "Report | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { ref } = Route.useParams();
  return <Report param={ref ?? ""} />;
}
