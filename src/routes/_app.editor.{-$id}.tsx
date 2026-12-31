import { createFileRoute } from "@tanstack/react-router";
import { Editor } from "@/mitigo/pages/Work.jsx";

export const Route = createFileRoute("/_app/editor/{-$id}")({
  head: () => ({
    meta: [{ title: "Report editor | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Editor param={id ?? ""} />;
}
