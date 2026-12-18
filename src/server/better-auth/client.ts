import { createAuthClient } from "better-auth/react";
import { adminClient, twoFactorClient } from "better-auth/client/plugins";

// No baseURL: in the browser the client resolves to window.location.origin, so
// auth calls always target the domain the app is served from (Vercel production,
// preview deployments, or localhost) instead of a build-time constant.
export const authClient = createAuthClient({
  plugins: [adminClient(), twoFactorClient()],
});

export type Session = typeof authClient.$Infer.Session;
