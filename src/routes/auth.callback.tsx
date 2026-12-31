import { createFileRoute } from "@tanstack/react-router";
import { CallbackPage } from "@/mitigo/auth-ui.jsx";

export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Signing in | Mitigo" }, { name: "robots", content: "noindex" }],
  }),
  component: CallbackPage,
});
