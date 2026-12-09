import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

import { env } from "~/env";
import { getSession } from "~/server/better-auth/server";

export async function POST(request: Request): Promise<NextResponse> {
  const body = (await request.json()) as HandleUploadBody;

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (_pathname) => {
        const session = await getSession();
        if (!session?.user) {
          throw new Error("Not authenticated");
        }

        return {
          allowedContentTypes: [
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif",
          ],
          maximumSizeInBytes: 5 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ userId: session.user.id }),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        // The blob URL is returned directly to the client from the upload call.
        // This callback is used for post-upload server-side work (e.g. DB writes).
        // In this flow the form itself saves coverImageUrl, so no DB write needed here.
        if (env.NODE_ENV === "development") {
          console.log("Cover image upload completed", blob.url, tokenPayload);
        }
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (error) {
    // Log details server-side; never leak internal error messages to clients.
    console.error("Cover image upload failed", error);
    return NextResponse.json({ error: "Upload failed" }, { status: 400 });
  }
}
