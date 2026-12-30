import { createFileRoute } from "@tanstack/react-router";
import { Status } from "@/mitigo/pages/Status.jsx";

export const Route = createFileRoute("/status")({
  head: () => ({ meta: [{ title: "Service status | Mitigo" }] }),
  component: Status,
});
