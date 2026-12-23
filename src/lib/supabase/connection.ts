import { createClient, type SupabaseClient, type SupabaseClientOptions } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
/** Set only when this site runs on the shared GrayEagle Labs project. */
const clinic = process.env.NEXT_PUBLIC_NOVA_CLINIC || "";

/** This site's logins are separate from Labs logins, so sign-in has its own service there. */
export const authRoute = (address: string) => address.replace(`${url}/auth/v1/`, `${url}/functions/v1/nova-auth/`);

/**
 * One place decides which database the site uses. On its own project nothing
 * changes. On the shared project the same calls reach Nova's own tables, files
 * and sign-in service.
 */
export function connect(auth?: SupabaseClientOptions<"public">["auth"]): SupabaseClient {
  if (!clinic) return auth ? createClient(url, key, { auth }) : createClient(url, key);
  const client = createClient(url, key, {
    auth,
    db: { schema: `clinic_${clinic}` },
    global: {
      fetch: (input, init) =>
        input instanceof Request ? fetch(new Request(authRoute(input.url), input), init) : fetch(authRoute(String(input)), init),
    },
  }) as unknown as SupabaseClient;
  const from = client.storage.from.bind(client.storage);
  client.storage.from = (bucket: string) => from(`${clinic}-${bucket}`);
  return client;
}
