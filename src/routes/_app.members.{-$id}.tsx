import { createFileRoute } from "@tanstack/react-router";
import { Members } from "@/mitigo/pages/People.jsx";

export const Route = createFileRoute("/_app/members/{-$id}")({
  head: () => ({ meta: [{ title: "Members — Mitigo" }, { name: "robots", content: "noindex" }] }),
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  return <Members param={id ?? ""} />;
}
