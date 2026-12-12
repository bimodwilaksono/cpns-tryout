import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  index("routes/_index.tsx"),
  route("masuk", "routes/masuk.tsx"),
  route("privasi", "routes/privasi.tsx"),
  route("ketentuan", "routes/ketentuan.tsx"),
  route("api/auth/*", "routes/api.auth.$.ts"),
  route("api/guest/enter", "routes/api.guest.enter.ts"),
  route("api/guest/exit", "routes/api.guest.exit.ts"),
  route("api/guest/start", "routes/api.guest.start.ts"),
  route("api/guest/grade", "routes/api.guest.grade.ts"),
  route("api/guest/pdf", "routes/api.guest.pdf.ts"),
  route("api/health", "routes/api.health.ts"),
  route("api/packages", "routes/api.packages.ts"),
  route("api/attempts", "routes/api.attempts.ts"),
  route("api/attempts/active", "routes/api.attempts.active.ts"),
  route("api/attempts/:attemptId", "routes/api.attempts.$attemptId.ts"),
  route(
    "api/attempts/:attemptId/answers/:questionId",
    "routes/api.attempts.$attemptId.answers.$questionId.ts"
  ),
  route(
    "api/attempts/:attemptId/submit",
    "routes/api.attempts.$attemptId.submit.ts"
  ),
  route("api/results", "routes/api.results.ts"),
  route("api/results/:attemptId", "routes/api.results.$attemptId.ts"),
  route(
    "api/results/:attemptId/review",
    "routes/api.results.$attemptId.review.ts"
  ),
  route("api/results/:attemptId/pdf", "routes/api.results.$attemptId.pdf.ts"),
  route("api/assets/:assetId", "routes/api.assets.$assetId.ts"),
  route("api/admin/packages", "routes/api.admin.packages.ts"),
  route(
    "api/admin/packages/:packageVersionId",
    "routes/api.admin.packages.$packageVersionId.ts"
  ),
  route(
    "api/admin/packages/:packageVersionId/export",
    "routes/api.admin.packages.$packageVersionId.export.ts"
  ),
  route("tryout/tamu", "routes/tryout.tamu.tsx"),
  route("tryout/:attemptId", "routes/tryout.$attemptId.tsx"),
  route(
    "riwayat/:attemptId/pembahasan",
    "routes/riwayat.$attemptId.pembahasan.tsx"
  ),
  layout("routes/_app.tsx", [
    route("paket", "routes/_app.paket._index.tsx"),
    route("paket/:packageKey", "routes/_app.paket.$packageKey.tsx"),
    route("riwayat", "routes/_app.riwayat._index.tsx"),
    route("riwayat/:attemptId/hasil", "routes/_app.riwayat.$attemptId.hasil.tsx"),
    route("admin/paket", "routes/_app.admin.paket.tsx"),
  ]),
] satisfies RouteConfig;
