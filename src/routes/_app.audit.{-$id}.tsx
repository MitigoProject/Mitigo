import { createFileRoute } from "@tanstack/react-router";
import { Audit } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/audit/{-$id}")({
  head: () => ({ meta: [{ title: "Audit log — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Audit param={id ?? ""} />;
}
