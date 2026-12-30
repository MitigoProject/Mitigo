import { createFileRoute } from "@tanstack/react-router";
import { AppGate } from "@/mitigo/shell.jsx";


export const Route = createFileRoute("/_app")({
  ssr: false,
  component: AppGate,
});
