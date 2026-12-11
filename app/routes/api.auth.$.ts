import type { Route } from "./+types/api.auth.$";
import { auth } from "~/lib/auth.server";

function withNoStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function loader({ request }: Route.LoaderArgs) {
  const response = await auth.handler(request);
  return withNoStore(response);
}

export async function action({ request }: Route.ActionArgs) {
  const response = await auth.handler(request);
  return withNoStore(response);
}
