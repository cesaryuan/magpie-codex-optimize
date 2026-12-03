#!/usr/bin/env node
import process from "node:process";
import { createBundledCatalogProvider } from "../lib/codex-bundled.mjs";
import {
  DEFAULT_OPTIONS,
  normalizeOptions,
  patchCatalogFile,
} from "../lib/patch-catalog.mjs";
import { createCatalogController } from "../lib/watcher.mjs";

function parseArgs(argv) {
  const args = {
    catalogPaths: [],
    codexCommand: "",
    dryRun: false,
    watch: false,
    quiet: false,
    verbose: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      args.help = true;
    } else if (token === "--dry-run" || token === "-n") {
      args.dryRun = true;
    } else if (token === "--watch" || token === "-w") {
      args.watch = true;
    } else if (token === "--quiet" || token === "-q") {
      args.quiet = true;
    } else if (token === "--verbose" || token === "-v") {
      args.verbose = true;
    } else if (token === "--path" || token === "-p") {
      const next = argv[i + 1];
      if (!next) throw new Error(`Missing value after ${token}`);
      args.catalogPaths.push(next);
      i += 1;
    } else if (token.startsWith("--path=")) {
      args.catalogPaths.push(token.slice("--path=".length));
    } else if (token === "--codex") {
      const next = argv[i + 1];
      if (!next) throw new Error("Missing value after --codex");
      args.codexCommand = next;
      i += 1;
    } else if (token.startsWith("--codex=")) {
      args.codexCommand = token.slice("--codex=".length);
    } else {
      args.catalogPaths.push(token);
    }
  }
  return args;
}

function printHelp() {
  console.log(`magpie-codex-optimize

Usage:
  node ./bin/patch.mjs [options] [catalogPath...]

Options:
  -p, --path <file>   Path to magpie-models.json (defaults to $CODEX_HOME/magpie-models.json or ~/.codex/magpie-models.json)
      --codex <cmd>   Path or command name for codex CLI (defaults to "codex")
  -n, --dry-run       Show which GPT models and fields would be updated without modifying the file
  -v, --verbose       Print per-model synced field lists
  -w, --watch         Keep running and automatically re-patch whenever Magpie rewrites the file
  -q, --quiet         Suppress non-error output
  -h, --help          Show this help message
`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const rawOptions = {
    ...DEFAULT_OPTIONS,
    catalogPaths: args.catalogPaths,
    ...(args.codexCommand ? { codexCommand: args.codexCommand } : {}),
    watch: args.watch,
  };
  const config = normalizeOptions(rawOptions);

  if (args.watch) {
    if (args.dryRun) {
      throw new Error("--dry-run cannot be combined with --watch");
    }
    const controller = createCatalogController({
      defaultOptions: rawOptions,
      logger: args.quiet ? () => {} : (line) => console.log(line),
    });
    controller.start();
    if (!args.quiet) {
      console.log(`[magpie-codex-optimize] watching: ${config.catalogPaths.join(", ")}`);
    }
    const keepAlive = setInterval(() => {}, 60_000);
    const stop = () => {
      clearInterval(keepAlive);
      controller.close();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    return;
  }

  const bundledProvider = createBundledCatalogProvider({
    logger: args.quiet ? null : (line) => console.error(line),
  });
  const bundledModels = bundledProvider.get(config, { force: true });

  if (!args.quiet) {
    if (bundledModels.ok) {
      const origin = bundledModels.fromDiskCache
        ? `disk snapshot ${bundledModels.snapshotPath}`
        : `"${config.codexCommand} ${config.codexArgs.join(" ")}"`;
      console.log(
        `[magpie-codex-optimize] loaded ${bundledModels.count} native model(s) from ${origin}`,
      );
    } else if (config.useFallbackPatch) {
      console.log("[magpie-codex-optimize] codex bundled catalog unavailable; using fallbackPatch");
    } else {
      console.log("[magpie-codex-optimize] codex bundled catalog unavailable and no disk snapshot found; skipping (fail-safe)");
    }
  }

  let hasError = false;
  for (const filePath of config.catalogPaths) {
    const res = patchCatalogFile(filePath, config, null, {
      dryRun: args.dryRun,
      force: true,
      bundledModels,
    });
    if (res.status === "error" || res.status === "invalid") {
      hasError = true;
      console.error(`[magpie-codex-optimize] ${res.status} (${filePath}): ${res.error?.message ?? res.error}`);
    } else if (!args.quiet) {
      if (res.status === "patched" || res.status === "would-patch") {
        const verb = res.status === "patched" ? "patched" : "would patch";
        console.log(
          `[magpie-codex-optimize] ${verb} ${res.updatedCount}/${res.totalModels} model(s) in ${filePath}:`,
        );
        for (const item of res.details) {
          if (args.verbose || args.dryRun) {
            console.log(`  - ${item.slug} [${item.source}] (${item.fields.length} fields): ${item.fields.join(", ")}`);
          } else {
            console.log(`  - ${item.slug} [${item.source}] (${item.fields.length} fields)`);
          }
        }
      } else {
        console.log(`[magpie-codex-optimize] ${res.status}: ${filePath}`);
      }
    }
  }

  if (hasError) {
    process.exitCode = 1;
  }
}

try {
  main();
} catch (err) {
  console.error(`[magpie-codex-optimize] ${err?.message ?? err}`);
  process.exitCode = 1;
}
