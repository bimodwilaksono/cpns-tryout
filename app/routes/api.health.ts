import type { Route } from "./+types/api.health";

export async function loader({}: Route.LoaderArgs) {
  return Response.json(
    {
      status: "ok",
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store",
      },
    }
  );
}
