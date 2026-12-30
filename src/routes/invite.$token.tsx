import { createFileRoute } from "@tanstack/react-router";
import { Invite } from "@/mitigo/pages/Auth.jsx";

export const Route = createFileRoute("/invite/$token")({
  ssr: false,
  head: () => ({ meta: [{ title: "Invite | Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { token } = Route.useParams();
  return <Invite param={token} />;
}
