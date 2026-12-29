import { createFileRoute } from "@tanstack/react-router";
import { Reports } from "@/mitigo/pages/Work.jsx";

export const Route = createFileRoute("/_app/reports/{-$id}")({
  head: () => ({ meta: [{ title: "Reports — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Reports param={id ?? ""} />;
}
