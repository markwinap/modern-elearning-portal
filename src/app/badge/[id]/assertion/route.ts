import { NextResponse } from "next/server";

import { api } from "~/trpc/server";

interface Props {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: Props) {
  const { id } = await params;
  try {
    // baseUrl is resolved server-side from NEXT_PUBLIC_APP_URL inside the
    // procedure — callers cannot influence the assertion's origin.
    const json = await api.certificate.badgeJson({ uid: id });
    return NextResponse.json(json);
  } catch {
    return NextResponse.json({ error: "Badge not found" }, { status: 404 });
  }
}
