// One run: up to 20 rounds of 500 photos. A photo's line in punch_selfies loses its path only after the file is really gone.
// deno-lint-ignore no-explicit-any
export async function clean(admin: any, rounds = 20): Promise<{ deleted: number; error?: string }> {
  let deleted = 0;
  for (let i = 0; i < rounds; i++) {
    const { data, error } = await admin.rpc("selfies_expired", { p_limit: 500 });
    if (error) return { deleted, error: error.message };
    if (!data?.length) break;
    const r = await admin.storage.from("punch-selfies").remove(data);
    if (r.error) return { deleted, error: r.error.message };
    const u = await admin.rpc("selfies_deleted", { p_paths: data });
    if (u.error) return { deleted, error: u.error.message };
    deleted += data.length;
    if (data.length < 500) break;
  }
  return { deleted };
}
