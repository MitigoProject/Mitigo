import { createFileRoute } from "@tanstack/react-router";
import { Queue } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/queue/{-$id}")({
  head: () => ({
    meta: [{ title: "Retest queue | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Queue param={id ?? ""} />;
}
