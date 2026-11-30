import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
  // cookies() is async in Next.js 16
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        // Required: read all cookies from the incoming request
        getAll() {
          return cookieStore.getAll();
        },

        // Required: write refreshed session cookies back to the response.
        // The second argument `headers` from @supabase/ssr carries
        // Cache-Control directives alongside auth cookies — these cannot be
        // set via the cookie store API, so they are intentionally not applied
        // here. This is acceptable for Route Handler use where we only read
        // auth state and do not modify the session.
        // Wrapped in try/catch because Next.js throws if cookies are set
        // after the response stream has already been committed.
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Silently ignore write failures in Route Handler context.
            // This occurs when a token refresh completes after the response
            // has already been committed. The session remains valid for the
            // current request; the next request will refresh again if needed.
          }
        },
      },
    }
  );
}
