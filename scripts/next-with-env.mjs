// Starts Next.js after loading .env, so PORT can live in .env.
// Next.js itself cannot read PORT from .env (the server starts before env files are loaded).
// Usage: node scripts/next-with-env.mjs <dev|start>
import { existsSync } from "node:fs";

const command = process.argv[2];
if (command !== "dev" && command !== "start") {
  console.error("Usage: node scripts/next-with-env.mjs <dev|start>");
  process.exit(1);
}

if (existsSync(".env")) process.loadEnvFile(".env");

// Reject anything that is not a valid TCP port instead of silently falling back.
const port = process.env.PORT;
if (port !== undefined && !(/^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535)) {
  console.error(`Invalid PORT "${port}" in .env. Use a number from 1 to 65535.`);
  process.exit(1);
}

process.argv = [process.argv[0], process.argv[1], command];
await import("next/dist/bin/next");
