import { createFileRoute } from "@tanstack/react-router";
import { JoinProject } from "@/mitigo/pages/Join.jsx";

export const Route = createFileRoute("/join/$id")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Join a project | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <JoinProject param={id} />;
}
