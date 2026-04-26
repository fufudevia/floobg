/**
 * Proxy Route Handler — /backend/:path* → BACKEND_URL/:path*
 *
 * Runs server-side at request time so BACKEND_URL is read from the runtime
 * environment (Docker Compose "environment:") rather than being baked at
 * build time like next.config.ts rewrites would be.
 *
 * Dev  : BACKEND_URL unset → falls back to http://localhost:8000
 * Docker: BACKEND_URL=http://api:8000 (service-name routing inside the network)
 */

import { NextRequest, NextResponse } from "next/server";

const BACKEND = (process.env.BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");

/* Methods that must not carry a body */
const NO_BODY = new Set(["GET", "HEAD", "OPTIONS"]);

type Ctx = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const { path } = await ctx.params;
  const search = request.nextUrl.searchParams.toString();
  const backendUrl = `${BACKEND}/${path.join("/")}${search ? `?${search}` : ""}`;

  try {
    /* Forward headers except `host` (would confuse the upstream) */
    const headers = new Headers(request.headers);
    headers.delete("host");

    const body = NO_BODY.has(request.method)
      ? undefined
      : await request.arrayBuffer();

    const upstream = await fetch(backendUrl, {
      method: request.method,
      headers,
      body,
    });

    /* Strip hop-by-hop headers that mustn't be forwarded */
    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.delete("transfer-encoding");
    responseHeaders.delete("connection");

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (err) {
    console.error("[Proxy] Failed to reach", backendUrl, err);
    return NextResponse.json(
      { error: "Backend unreachable", detail: String(err) },
      { status: 502 },
    );
  }
}

export const GET     = proxy;
export const POST    = proxy;
export const PUT     = proxy;
export const DELETE  = proxy;
export const PATCH   = proxy;
export const OPTIONS = proxy;
