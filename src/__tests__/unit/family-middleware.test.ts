import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const token=vi.hoisted(()=>vi.fn());
vi.mock("next-auth/jwt",()=>({getToken:token}));
import { middleware } from "@/middleware";
beforeEach(()=>{vi.resetAllMocks();process.env.NEXTAUTH_URL="https://family.test";});
describe("family request boundary",()=>{
 it("keeps sign-in reachable with stale or renamed-account cookies",async()=>{token.mockResolvedValue({role:"admin",email:"old-login"});expect((await middleware(new NextRequest("https://family.test/login"))).status).toBe(200);expect(token).not.toHaveBeenCalled();});
 it("rejects anonymous API access",async()=>{token.mockResolvedValue(null);expect((await middleware(new NextRequest("https://family.test/api/settings"))).status).toBe(401);});
 it("does not fail open if session verification throws",async()=>{token.mockRejectedValue(new Error("bad token"));expect((await middleware(new NextRequest("https://family.test/api/family"))).status).toBe(401);});
 it("blocks unused upstream routes even with a valid child session",async()=>{token.mockResolvedValue({role:"user"});expect((await middleware(new NextRequest("https://family.test/api/import"))).status).toBe(404);});
 it("blocks cross-site writes",async()=>{token.mockResolvedValue({role:"user"});expect((await middleware(new NextRequest("https://family.test/api/family",{method:"POST",headers:{origin:"https://attacker.test"}}))).status).toBe(403);});
 it("allows same-origin family writes",async()=>{token.mockResolvedValue({role:"user"});expect((await middleware(new NextRequest("https://family.test/api/family",{method:"POST",headers:{origin:"https://family.test"}}))).status).toBe(200);});
});
