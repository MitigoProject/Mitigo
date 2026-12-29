import { createFileRoute } from "@tanstack/react-router";
import { AppGate } from "@/mitigo/shell.jsx";

// Session lives in the browser, so these pages render client-side.
export const Route = createFileRoute("/_app")({
  ssr: false,
  component: AppGate,
});
