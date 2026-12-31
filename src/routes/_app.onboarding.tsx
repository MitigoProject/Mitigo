import { createFileRoute } from "@tanstack/react-router";
import { Onboarding } from "@/mitigo/pages/Auth.jsx";

export const Route = createFileRoute("/_app/onboarding")({
  head: () => ({
    meta: [{ title: "Set up your profile | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: Onboarding,
});
