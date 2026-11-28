import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "@/lib/supabaseEnv";
import { COOKIE_NAME } from "@/lib/authCookie";

export async function POST(req: Request) {
  const { env, error } = readSupabaseEnv();
  if (!env) {
    return NextResponse.json({ error: error ?? "Supabase saknas." }, { status: 500 });
  }

  let accessToken = "";
  try {
    const body = (await req.json()) as { access_token?: string };
    accessToken = (body.access_token ?? "").trim();
  } catch {
    return NextResponse.json({ error: "Ogiltig begäran." }, { status: 400 });
  }

  if (!accessToken) {
    return NextResponse.json({ error: "Saknar sessionstoken." }, { status: 400 });
  }

  const sb = createClient(env.url, env.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error: userErr } = await sb.auth.getUser(accessToken);
  if (userErr || !data.user) {
    return NextResponse.json({ error: "Ogiltig eller utgången session." }, { status: 401 });
  }

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, accessToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 7,
  });

  return NextResponse.json({ ok: true, user: { id: data.user.id, email: data.user.email } });
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
  return NextResponse.json({ ok: true });
}
