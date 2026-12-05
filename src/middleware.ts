import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/api/auth/") || path === "/api/register") return NextResponse.next();
  if (path.startsWith("/api/openclaw/")) return NextResponse.json({message:"Disabled"}, {status:404});
  // Always allow sign-in so a stale/renamed-account cookie cannot create a redirect loop.
  if (path === "/login" || path === "/register") return NextResponse.next();
  let token;
  try { token = await getToken({req, secret:process.env.NEXTAUTH_SECRET, cookieName:"family.session-token"}); }
  catch { return NextResponse.json({message:"Session invalid"}, {status:401}); }
  if (!token) return path.startsWith("/api/")
    ? NextResponse.json({message:"Authentication required"}, {status:401})
    : NextResponse.redirect(new URL("/login", req.url));
  if ((path.startsWith("/api/admin/") || path.startsWith("/api/ai/") || path.startsWith("/admin")) && token.role !== "admin")
    return NextResponse.json({message:"Admin required"}, {status:403});
  // Only expose routes used by the family UI; upstream integrations are not part of this deployment.
  if (path.startsWith("/api/") && !(path === "/api/family" || path.startsWith("/api/family/") || path === "/api/settings" || path === "/api/user"))
    return NextResponse.json({message:"Disabled in family deployment"}, {status:404});
  if (path.startsWith("/api/") && !["GET","HEAD","OPTIONS"].includes(req.method)) {
    const origin = req.headers.get("origin");
    if (origin && origin !== new URL(process.env.NEXTAUTH_URL || req.url).origin)
      return NextResponse.json({message:"Invalid origin"}, {status:403});
  }
  if (path === "/api/practice/generate" || path === "/api/practice/record")
    return NextResponse.json({message:"请使用家庭练习页面"}, {status:410});
  return NextResponse.next();
}
export const config = {matcher:["/((?!_next/static|_next/image|favicon.ico|icons/|manifest).*)"]};
