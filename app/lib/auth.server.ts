import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "~/db";
import * as schema from "~/db/schema";

export function isDevLoginEnabled(): boolean {
  return (
    process.env.NODE_ENV === "test" || process.env.ALLOW_DEV_LOGIN === "true"
  );
}

export const auth = betterAuth({
  database: drizzleAdapter(getDb(), {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  secret:
    process.env.BETTER_AUTH_SECRET ||
    "dev-only-secret-change-in-production-32chars",
  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:5173",
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID || "dev-google-client-id",
      clientSecret:
        process.env.GOOGLE_CLIENT_SECRET || "dev-google-client-secret",
    },
  },
  emailAndPassword: {
    enabled: isDevLoginEnabled(),
  },
});
