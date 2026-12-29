import { createFileRoute } from "@tanstack/react-router";

// Every endpoint checks the caller's access token inside handleApi.
const handle = async ({ request }: { request: Request }) => {
  const { handleApi } = await import("@/mitigo/api.server.js");
  return handleApi(request);
};

export const Route = createFileRoute("/api/$")({
  server: { handlers: { GET: handle, POST: handle, PATCH: handle, DELETE: handle } },
});
