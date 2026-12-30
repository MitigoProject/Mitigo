import { createFileRoute } from "@tanstack/react-router";
import { Assets } from "@/mitigo/pages/Work.jsx";

export const Route = createFileRoute("/_app/assets/{-$id}")({
  head: () => ({ meta: [{ title: "Assets | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Assets param={id ?? ""} />;
}
