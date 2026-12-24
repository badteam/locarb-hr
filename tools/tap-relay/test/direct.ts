// Preloaded: calls the function makes straight to Tap reach the stand-in, marked as "not from our server".
const real = globalThis.fetch;
globalThis.fetch = (u: any, i: any = {}) => {
  const url = String(u?.url || u);
  if (!url.startsWith("https://api.tap.company")) return real(u, i);
  return real(url.replace("https://api.tap.company", "https://localhost:19443"), { ...i, headers: { ...i.headers, "x-mock-direct": "1" } });
};
const serve = Deno.serve; (Deno as any).serve = (h: any) => serve({ port: Number(Deno.env.get("FN_PORT")), hostname: "127.0.0.1" }, h);
