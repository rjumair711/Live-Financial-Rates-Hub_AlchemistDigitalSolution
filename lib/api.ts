import { NextResponse } from "next/server"

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Cron-Secret",
  "Access-Control-Max-Age": "86400",
}

/** JSON response with CORS + CDN caching (s-maxage) suitable for public read endpoints. */
export function json(data: unknown, init: { status?: number; maxAge?: number } = {}) {
  const { status = 200, maxAge = 60 } = init
  return NextResponse.json(data, {
    status,
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": maxAge > 0 ? `public, max-age=${Math.min(maxAge, 30)}, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 5}` : "no-store",
    },
  })
}

export function preflight() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

export function errorJson(message: string, status = 500) {
  return json({ error: message }, { status, maxAge: 0 })
}

export async function handle(fn: () => Promise<Response>) {
  try {
    return await fn()
  } catch (e) {
    console.error("[api]", e)
    return errorJson(e instanceof Error ? e.message : "Internal error")
  }
}
