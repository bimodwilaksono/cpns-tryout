import { redirect } from "react-router";
import type { Route } from "./+types/_index";
import { getOptionalSession } from "~/lib/session.server";

export async function loader({ request }: Route.LoaderArgs) {
  const session = await getOptionalSession(request);
  if (session) {
    throw redirect("/paket");
  }
  throw redirect("/masuk");
}

export default function Index() {
  return null;
}
