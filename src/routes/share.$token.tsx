import { createFileRoute } from "@tanstack/react-router";
import { Share } from "@/mitigo/pages/Share.jsx";

export const Route = createFileRoute("/share/$token")({
  head: () => ({
    meta: [{ title: "Shared finding | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Page,
});

function Page() {
  const { token } = Route.useParams();
  return <Share param={token ?? ""} />;
}
