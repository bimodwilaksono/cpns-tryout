import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  index("routes/_index.tsx"),
  route("masuk", "routes/masuk.tsx"),
  route("api/auth/*", "routes/api.auth.$.ts"),
  route("api/health", "routes/api.health.ts"),
  layout("routes/_app.tsx", []),
] satisfies RouteConfig;
