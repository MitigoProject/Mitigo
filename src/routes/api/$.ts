import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  try {
    const { handleApi } = await import("@/mitigo/api.server.js");
    return await handleApi(request);
  } catch (error) {
    // handleApi already turns its own failures into a JSON response; this is
    // the last line of defence for a failure while loading the module itself
    // (for example a broken environment at cold start). Answer a JSON error
    // with the same shape as the API instead of letting the framework render
    // an HTML error page that breaks every client and monitor.
    console.error("API entry failed", error instanceof Error ? error.message : error);
    return Response.json(
      { error: "Server error - please try again" },
      {
        status: 500,
        headers: {
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
  }
};

export const Route = createFileRoute("/api/$")({
  server: { handlers: { GET: handle, POST: handle, PATCH: handle, DELETE: handle } },
});
