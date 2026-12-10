import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

import { env } from "~/env";
import { getSession } from "~/server/better-auth/server";

// Assignment attachments: documents learners hand in. Keep the type list
// conservative — anything executable is excluded.
const ALLOWED_CONTENT_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/csv",
  "image/jpeg",
  "image/png",
  "image/webp",
];

export async function POST(request: Request): Promise<NextResponse> {
  const body = (await request.json()) as HandleUploadBody;

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async () => {
        const session = await getSession();
        if (!session?.user) {
          throw new Error("Not authenticated");
        }

        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: 10 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ userId: session.user.id }),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        // The blob URL is returned to the client from the upload call; the
        // submit mutation persists it. Nothing to write here.
        if (env.NODE_ENV === "development") {
          console.log("Assignment upload completed", blob.url, tokenPayload);
        }
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (error) {
    // Log details server-side; never leak internal error messages to clients.
    console.error("Assignment upload failed", error);
    return NextResponse.json({ error: "Upload failed" }, { status: 400 });
  }
}
