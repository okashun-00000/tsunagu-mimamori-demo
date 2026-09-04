import { mkdir, writeFile } from "node:fs/promises";

const workerUrl = new URL("../dist/server/index.js", import.meta.url);
workerUrl.searchParams.set("vercel-static-build", Date.now().toString());

const { default: worker } = await import(workerUrl.href);
const routes = ["/", "/records", "/profile", "/settings", "/login", "/auth/callback", "/demo", "/demo-part2", "/legacy"];
const environment = {
  ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
};
const executionContext = { waitUntil() {}, passThroughOnException() {} };

for (const route of routes) {
  const response = await worker.fetch(
    new Request(`https://tsunagu-mimamori.vercel.app${route}`, {
      headers: { accept: "text/html" },
    }),
    environment,
    executionContext,
  );

  if (!response.ok) {
    throw new Error(`Static HTML generation failed for ${route}: HTTP ${response.status}`);
  }

  const html = await response.text();
  const outputUrl = route === "/"
    ? new URL("../dist/client/index.html", import.meta.url)
    : new URL(`../dist/client${route}/index.html`, import.meta.url);

  await mkdir(new URL("./", outputUrl), { recursive: true });
  await writeFile(outputUrl, html, "utf8");
  console.log(`Generated ${route} (${Buffer.byteLength(html)} bytes)`);
}
