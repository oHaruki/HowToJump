import { NextResponse, type NextRequest } from "next/server";
import { isOwnImageRequest } from "@/lib/ranks";

/** Serves the rank icons to the site's own pages only. */
export function middleware(req: NextRequest) {
  if (!isOwnImageRequest(req.headers)) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.next();
}

export const config = { matcher: "/ranks/:path*" };
