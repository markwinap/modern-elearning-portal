import { TRPCError } from "@trpc/server";
import { expect } from "vitest";

import { appRouter } from "~/server/api/root";
import { createCallerFactory } from "~/server/api/trpc";
import { db } from "~/server/db";
import { createTestSession } from "../helpers";

const createCaller = createCallerFactory(appRouter);

export type TestUser = {
  id: string;
  name: string;
  email: string;
  role: "student" | "teacher" | "admin";
  /** Simulate a banned session — auth middlewares must reject it. */
  banned?: boolean | null;
};

/** Build an authenticated tRPC caller for the given (test) user. */
export function callerFor(user: TestUser) {
  return createCaller({
    db,
    session: createTestSession(user),
    headers: new Headers(),
  });
}

/** Build an unauthenticated tRPC caller (for publicProcedure coverage). */
export function anonymousCaller() {
  return createCaller({ db, session: null, headers: new Headers() });
}

/** Assert a tRPC promise rejects with the given error code. */
export async function expectTrpcError(promise: Promise<unknown>, code: string) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(TRPCError);
    if (error instanceof TRPCError) {
      expect(error.code).toBe(code);
    }
    return;
  }
  expect.unreachable("Expected the procedure to reject");
}
