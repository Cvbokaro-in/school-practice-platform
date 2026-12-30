import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = new URL("../src/", import.meta.url);

export async function resolve(specifier, context, next) {
  // Next.js provides this marker; it only exists to stop browser code from importing server files.
  // Node needs the file extension that Next's bundler fills in.
  if (specifier === "next/server") return next("next/server.js", context);
  if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
  const base = specifier.startsWith("@/")
    ? new URL(specifier.slice(2), SRC)
    : specifier.startsWith(".") && context.parentURL
    ? new URL(specifier, context.parentURL)
    : null;
  if (base && !/\.(?:[cm]?[jt]sx?|json)$/.test(base.pathname)) {
    for (const ext of [".ts", ".tsx", ".mts", "/index.ts"]) {
      const file = fileURLToPath(base) + ext;
      if (existsSync(file)) return next(pathToFileURL(file).href, context);
    }
  }
  return next(specifier, context);
}
