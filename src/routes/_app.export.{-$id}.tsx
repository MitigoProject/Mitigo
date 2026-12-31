import { createFileRoute } from "@tanstack/react-router";
import { Export } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/export/{-$id}")({
  head: () => ({
    meta: [{ title: "Project report | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Export param={id ?? ""} />;
}
