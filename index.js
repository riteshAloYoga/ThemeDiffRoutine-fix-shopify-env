// index.js
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import axios from "axios";
import * as XLSX from "xlsx";

dotenv.config();

// Get environment from env variable or default to 'prod'
const ENV = (process.env.SHOPIFY_ENV || "prod").toLowerCase();

// Shop is environment-specific: SHOPIFY_SHOP_DEV, SHOPIFY_SHOP_QA, SHOPIFY_SHOP_PROD
const SHOP =
  process.env[`SHOPIFY_SHOP_${ENV.toUpperCase()}`] ||
  process.env.SHOPIFY_SHOP ||
  "alo-yoga.myshopify.com";

// Token is environment-specific: SHOPIFY_TOKEN_DEV, SHOPIFY_TOKEN_QA, SHOPIFY_TOKEN_PROD
// Fallback to direct SHOPIFY_TOKEN if set. No hard-coded secret values in code.
const TOKEN =
  process.env[`SHOPIFY_TOKEN_${ENV.toUpperCase()}`] ||
  process.env.SHOPIFY_TOKEN ||
  '';

const API_VERSION = "2025-10";
const ORDER = (process.env.ORDER || "DESC").toUpperCase(); // ASC or DESC
const GRAPHQL_ENDPOINT = `https://${SHOP}/admin/api/${API_VERSION}/graphql.json`;

/**
 * Minimal GraphQL client using axios.
 */
async function gql(query, variables = {}) {
  try {
    const res = await axios({
      url: GRAPHQL_ENDPOINT,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": TOKEN,
      },
      data: { query, variables },
    });
    if (res.data.errors) {
      throw new Error(JSON.stringify(res.data.errors, null, 2));
    }
    return res.data.data;
  } catch (error) {
    console.error("GraphQL Error:", error.message);
    if (error.response) {
      console.error("Response data:", error.response.data);
    }
    throw error;
  }
}

/**
 * Fetch all themes (id, name, role, createdAt, updatedAt).
 * Uses Admin GraphQL 'themes' query.
 */
async function fetchThemes() {
  // Paginate if needed; for simplicity, first: 50
  const query = /* GraphQL */ `
    query ListThemes($first: Int!, $roles: [ThemeRole!]) {
      themes(first: $first, roles: $roles, reverse: true) {
        nodes {
          id
          name
          role
          createdAt
          updatedAt
        }
      }
    }
  `;
  const data = await gql(query, { first: 100 });
  return data.themes.nodes.map((t) => ({
    id: t.id,
    name: t.name,
    role: t.role,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  }));
}

/**
 * Fetch a single file (settings_data.json) from a theme.
 * Uses Admin GraphQL 'theme { files }' query with filenames filter.
 */
async function fetchSettingsDataForTheme(themeId) {
  const query = /* GraphQL */ `
    query ThemeSettings($id: ID!, $filenames: [String!]!) {
      theme(id: $id) {
        id
        name
        files(filenames: $filenames, first: 1) {
          nodes {
            filename
            updatedAt
            body {
              ... on OnlineStoreThemeFileBodyText {
                content
              }
            }
          }
        }
      }
    }
  `;
  const variables = {
    id: themeId,
    filenames: ["config/settings_data.json"],
  };

  const data = await gql(query, variables);

  const fileNode = data.theme.files.nodes[0];
  if (!fileNode || !fileNode.body || !fileNode.body.content) {
    return {
      themeId: data.theme.id,
      themeName: data.theme.name,
      settingsCurrent: null,
      fileUpdatedAt: null,
    };
  }

  let json;
  try {
    json = safeParseSettingsData(fileNode.body.content, data.theme.name);
  } catch (e) {
    throw new Error(
      `Failed to parse settings_data.json for theme ${data.theme.name}: ${e.message}`,
    );
  }

  const current = json.current || {};
  return {
    themeId: data.theme.id,
    themeName: data.theme.name,
    settingsCurrent: current,
    fileUpdatedAt: fileNode.updatedAt || null,
  };
}

/**
 * Make a Shopify settings_data.json string safe for JSON.parse().
 * - Removes UTF-8 BOM
 * - Strips // line comments and /* block comments * /
 * - Removes trailing commas before } or ]
 */
function sanitizeJsonString(input) {
  if (!input || typeof input !== "string") return "";
  let s = input;
  if (s.charCodeAt(0) === 0xfeff) {
    s = s.slice(1);
  }
  s = s.replace(/\/\*[\s\S]*?\*\//g, "");
  s = s.replace(/(^|[^:])\/\/.*$/gm, "$1");
  s = s.replace(/,\s*([}\]])/g, "$1");
  s = s.trim();

  return s;
}

function safeParseSettingsData(content, themeName = "") {
  const sanitized = sanitizeJsonString(content);
  try {
    const json = JSON.parse(sanitized);
    // Return the full parsed JSON (so callers can use json.current)
    return json;
  } catch (e) {
    // Keep your existing warning format, but include a short snippet to help debug
    const snippet = (content || "").slice(0, 120).replace(/\s+/g, " ");
    throw new Error(
      `Failed to parse settings_data.json for theme ${themeName}: ${e.message} | first 120 chars: "${snippet}"`,
    );
  }
}

/**
 * Compute shallow diffs between old and new 'current' settings.
 * Returns list of { key, oldValue, newValue }.
 */
function diffSettings(oldCurrent = {}, newCurrent = {}) {
  const keys = new Set([
    ...Object.keys(oldCurrent),
    ...Object.keys(newCurrent),
  ]);
  const changes = [];
  for (const key of keys) {
    const oldVal = oldCurrent[key];
    const newVal = newCurrent[key];
    // Only report when value actually changed (strict inequality)
    if (!isEqual(oldVal, newVal)) {
      changes.push({
        key,
        oldValue: serialize(oldVal),
        newValue: serialize(newVal),
      });
    }
  }
  return changes;
}

/**
 * Deep-ish equality helper for primitives & JSON-like objects.
 */
function isEqual(a, b) {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
}
function serialize(v) {
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/**
 * Filter themes to only include those from the past N months
 */
function filterThemesByDateRange(themes, months = 1) {
  // Calculate cutoff date relative to now
  const cutoffDate = new Date();
  cutoffDate.setMonth(cutoffDate.getMonth() - months);
  return themes.filter((theme) => {
    const themeDate = new Date(theme.updatedAt);
    return themeDate >= cutoffDate;
  });
}

/**
 * Determine whether a theme should be ignored by naming convention.
 * - Ignores themes that contain the literal '%theme%' (case-insensitive).
 * - Ignores themes whose name contains the token 'theme' (e.g., 'Store theme', 'store-theme', or ends with 'theme').
 */
function shouldIgnoreThemeName(name) {
  if (!name) return false;
  const n = name.trim().toLowerCase();
  // literal %theme% pattern (keeps the original special-case)
  if (/%theme%/i.test(name)) return true;
  // Match any occurrence of the substring 'theme' (case-insensitive)
  // This covers cases like 'Store theme', 'store-theme', 'sometheme', 'themepark', etc.
  if (n.includes('theme')) return true;
  return false;
}

function filterIgnoredThemes(themes) {
  return themes.filter((t) => !shouldIgnoreThemeName(t.name));
}

/**
 * Main: fetch themes, fetch settings per theme, sort, diff.
 */
async function main() {
  if (!SHOP || !TOKEN) {
    console.error(
      `Missing shop or token for environment "${ENV}". Expected SHOPIFY_SHOP_${ENV.toUpperCase()} or SHOPIFY_SHOP, and SHOPIFY_TOKEN_${ENV.toUpperCase()} or SHOPIFY_TOKEN.`,
    );
    process.exit(1);
  }

  // Get months filter from environment variable or default to 1
  const MONTHS_FILTER = parseInt(process.env.MONTHS_FILTER || "1", 10);

  console.log("Fetching themes…");
  let themes = await fetchThemes();
  // Filter themes to only include those from the past N months
  themes = filterThemesByDateRange(themes, MONTHS_FILTER);

  // Filter out themes by naming convention (e.g., those containing 'theme' or literal '%theme%')
  const beforeCount = themes.length;
  const filteredOutList = themes.filter((t) => shouldIgnoreThemeName(t.name)).map((t) => t.name);
  themes = themes.filter((t) => !shouldIgnoreThemeName(t.name));
  if (filteredOutList.length) {
    console.log(
      `Filtered out ${filteredOutList.length} ignored theme(s): ${filteredOutList.join(', ')}`,
    );
  }
  // Sort by updatedAt (or createdAt if needed)
  themes = themes.sort((a, b) => {
    const aDate = new Date(a.updatedAt).getTime();
    const bDate = new Date(b.updatedAt).getTime();
    return ORDER === "ASC" ? aDate - bDate : bDate - aDate;
  });

  const snapshots = [];
  for (const t of themes) {
    try {
      const s = await fetchSettingsDataForTheme(t.id);
      snapshots.push({
        themeId: t.id,
        themeName: t.name,
        themeRole: t.role,
        themeUpdatedAt: t.updatedAt,
        settingsCurrent: s.settingsCurrent,
        settingsFileUpdatedAt: s.fileUpdatedAt,
      });
    } catch (e) {
      console.warn(`⚠️ ${t.name}: ${e.message}`);
    }
  }

  // Identify current theme (main role, or most recent if no main)
  const currentTheme =
    snapshots.find((s) => s.themeRole.toLowerCase() === "main") || snapshots[0];

  // snapshots is already sorted by Date DESC (Newest to Oldest) if ORDER=DESC (default)
  // Find index of the current theme (Main)
  const mainThemeIndex = snapshots.findIndex(
    (s) => s.themeId === currentTheme.themeId,
  );

  let effectiveSnapshots = snapshots;
  if (mainThemeIndex > 0) {
    effectiveSnapshots = snapshots.slice(mainThemeIndex);
  }

  // Diff consecutive snapshots (Chain)
  const transitions = [];
  for (let i = 1; i < effectiveSnapshots.length; i++) {
    const newer = effectiveSnapshots[i - 1];
    const older = effectiveSnapshots[i];

    const changes = diffSettings(older.settingsCurrent, newer.settingsCurrent);
    if (changes.length > 0) {
      transitions.push({
        fromTheme: {
          id: older.themeId,
          name: older.themeName,
          role: older.themeRole,
          updatedAt: older.themeUpdatedAt,
        },
        toTheme: {
          id: newer.themeId,
          name: newer.themeName,
          role: newer.themeRole,
          updatedAt: newer.themeUpdatedAt,
        },
        changes,
      });
    }
  }

  // Write Excel Report (Summary + Details)
  const outDir = path.resolve(process.cwd(), "out");
  fs.mkdirSync(outDir, { recursive: true });
  const xlsxPath = path.join(outDir, `theme-history-report-${ENV}.xlsx`);

  // 1. Prepare Summary Data
  const summaryHeader = [
    "Sequence",
    "Newer Theme",
    "Older Theme",
    "Total Changes",
    "Changed Keys (Sample)",
  ];
  const summaryData = [summaryHeader];

  transitions.forEach((t, idx) => {
    const changesCount = t.changes.length;
    const sampleKeys =
      t.changes
        .slice(0, 5)
        .map((c) => c.key)
        .join(", ") + (changesCount > 5 ? ", ..." : "");
    summaryData.push([
      idx + 1,
      t.toTheme.name,
      t.fromTheme.name,
      changesCount,
      sampleKeys,
    ]);
  });

  // 2. Prepare Detailed Comparison Data
  const detailsHeader = [
    "Sequence Index",
    "Newer Theme (Current)",
    "Newer Role",
    "Newer UpdatedAt",
    "Older Theme (Previous)",
    "Older Role",
    "Older UpdatedAt",
    "Setting Key",
    "New Value",
    "Old Value",
  ];
  const detailsData = [detailsHeader];

  const CELL_LIMIT = 32000;
  transitions.forEach((t, idx) => {
    for (const c of t.changes) {
      let newVal = String(c.newValue);
      let oldVal = String(c.oldValue);

      if (newVal.length > CELL_LIMIT) {
        newVal = newVal.substring(0, CELL_LIMIT) + "... [TRUNCATED]";
      }
      if (oldVal.length > CELL_LIMIT) {
        oldVal = oldVal.substring(0, CELL_LIMIT) + "... [TRUNCATED]";
      }

      detailsData.push([
        idx + 1,
        t.toTheme.name,
        t.toTheme.role,
        t.toTheme.updatedAt,
        t.fromTheme.name,
        t.fromTheme.role,
        t.fromTheme.updatedAt,
        c.key,
        newVal,
        oldVal,
      ]);
    }
  });

  // Create Workbook and Sheets
  const workbook = XLSX.utils.book_new();

  // Add Comparison Details Sheet (First, as requested "one with comparison details...")
  const detailsSheet = XLSX.utils.aoa_to_sheet(detailsData);
  XLSX.utils.book_append_sheet(workbook, detailsSheet, "Comparison Details");

  // Add Summary Sheet
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Summary");

  // Write File
  XLSX.writeFile(workbook, xlsxPath);

  console.log("\nReport written:");
  console.log(`- ${xlsxPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
