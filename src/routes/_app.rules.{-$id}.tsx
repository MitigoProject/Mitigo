import { createFileRoute } from "@tanstack/react-router";
import { Rules } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/rules/{-$id}")({
  head: () => ({ meta: [{ title: "Rules | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Rules param={id ?? ""} />;
}
