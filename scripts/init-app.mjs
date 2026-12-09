#!/usr/bin/env node
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const TEMPLATE_DIR = path.join(REPO_ROOT, "templates", "starter-app");

function printUsage() {
  console.log(`Usage:
  node scripts/init-app.mjs <app-slug> [options]

Options:
  --name "<Display Name>"         Human-readable app title (default: Title Cased slug)
  --description "<Description>"   Concise description for Agent Card & llms.txt
  --price "<Pricing Summary>"     Pricing summary (default: "$49/mo starter · $149/mo pro")
  --out <path>                    Target directory (default: apps/<app-slug>)
  --force                         Overwrite if target directory already exists
  -h, --help                      Show this help message

Example:
  node scripts/init-app.mjs amos-field-dispatch \\
    --name "Field Service Dispatch Desk" \\
    --description "Governed dispatch & customer ETA updates for HVAC and plumbing teams." \\
    --price "$99/mo per branch"
`);
}

function titleCaseSlug(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => (part === "amos" ? "AMOS" : part[0].toUpperCase() + part.slice(1)))
    .join(" ");
}

function parseArgs(argv) {
  const args = argv.slice(2);
  let slug = "";
  let name = "";
  let description = "";
  let price = "$49/mo starter · $149/mo pro";
  let outDir = "";
  let force = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "-h" || arg === "--help") {
      printUsage();
      process.exit(0);
    } else if (arg === "--name") {
      name = args[++i] ?? "";
    } else if (arg === "--description") {
      description = args[++i] ?? "";
    } else if (arg === "--price") {
      price = args[++i] ?? "";
    } else if (arg === "--out") {
      outDir = args[++i] ?? "";
    } else if (arg === "--force") {
      force = true;
    } else if (!arg.startsWith("-") && !slug) {
      slug = arg;
    } else {
      console.error(`Unknown argument: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }

  return { slug, name, description, price, outDir, force };
}

function replaceInTree(dir, replacements) {
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      if (entry === "node_modules" || entry === ".next") continue;
      replaceInTree(fullPath, replacements);
    } else {
      let content = readFileSync(fullPath, "utf8");
      let changed = false;
      for (const [token, value] of Object.entries(replacements)) {
        if (content.includes(token)) {
          content = content.split(token).join(value);
          changed = true;
        }
      }
      if (changed) {
        writeFileSync(fullPath, content, "utf8");
      }
    }
  }
}

function main() {
  const { slug, name, description, price, outDir, force } = parseArgs(process.argv);

  if (!slug) {
    console.error("Error: <app-slug> is required.\n");
    printUsage();
    process.exit(1);
  }

  if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(slug)) {
    console.error(
      `Error: Invalid slug '${slug}'. Use lowercase letters, numbers, and hyphens (2-63 chars).`
    );
    process.exit(1);
  }

  if (!existsSync(TEMPLATE_DIR)) {
    console.error(`Error: Template directory not found at ${TEMPLATE_DIR}`);
    process.exit(1);
  }

  const targetDir = outDir
    ? path.resolve(outDir)
    : path.join(REPO_ROOT, "apps", slug);

  if (existsSync(targetDir) && !force) {
    console.error(
      `Error: Target directory already exists: ${targetDir}\nPass --force to overwrite.`
    );
    process.exit(1);
  }

  const displayName = name.trim() || titleCaseSlug(slug);
  const appDescription =
    description.trim() ||
    `Standalone multi-tenant AMOS app (${displayName}) with PostgreSQL FORCE RLS, JWKS/HS256 auth, OperationReceipt v2 audit ledger, Portfolio Inbox approvals, and authenticated JSON-RPC 2.0 MCP.`;

  cpSync(TEMPLATE_DIR, targetDir, { recursive: true, force: true });

  // Compute relative path from targetDir to packages/amos-app-sdk so external --out dirs also resolve cleanly!
  const relSdkPath = path
    .relative(targetDir, path.join(REPO_ROOT, "packages", "amos-app-sdk"))
    .split(path.sep)
    .join("/");

  replaceInTree(targetDir, {
    __APP_SLUG__: slug,
    __APP_NAME__: displayName,
    __APP_DESCRIPTION__: appDescription,
    __PRICE_SUMMARY__: price.trim(),
    "file:../../packages/amos-app-sdk": `file:${relSdkPath}`,
  });

  const relTarget = path.relative(process.cwd(), targetDir) || targetDir;
  console.log(`Scaffolded AMOS app '${displayName}' (${slug}) at ${relTarget}\n`);
  console.log("Next steps:");
  console.log("  1. Ensure SDK is built:");
  console.log("       (cd packages/amos-app-sdk && npm install && npm run build)");
  console.log("  2. Install & verify your new app:");
  console.log(`       cd ${relTarget}`);
  console.log("       npm install");
  console.log("       npm test");
  console.log("       npm run dev");
  console.log("  3. Deploy to AMOS Managed Platform from monorepo root:");
  console.log(`       # uses ${relTarget}/amos.yaml and ${relTarget}/Dockerfile`);
}

main();
