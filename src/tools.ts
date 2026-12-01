import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  BY_ID,
  CATALOG,
  CATEGORIES,
  CATEGORY_SYNONYMS,
  MATERIALS,
  PERIODS,
  STYLES,
  WOODS,
  type Category,
  type Material,
  type Period,
  type Piece,
  type Style,
} from "./catalog.js";

// ---------- helpers ----------

// Compact JSON: responses are read by a model, not a person.
const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });
const fail = (message: string) => ({ isError: true, content: [{ type: "text" as const, text: message }] });

const norm = (s: string) => s.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");

const STYLE_ALIASES: Record<string, Style> = {
  "mid century": "mid_century",
  midcentury: "mid_century",
  "mid century modern": "mid_century",
  mcm: "mid_century",
  scandi: "scandinavian",
  danish: "scandinavian",
  "danish modern": "scandinavian",
  "art deco": "art_deco",
  deco: "art_deco",
  "post modern": "postmodern",
  memphis: "postmodern",
  modern: "contemporary",
  farmhouse: "rustic",
};

function resolveStyle(raw: string): Style | undefined {
  const k = norm(raw);
  const snake = k.replace(/ /g, "_");
  if ((STYLES as readonly string[]).includes(snake)) return snake as Style;
  return STYLE_ALIASES[k];
}

function resolvePeriod(raw: string): Period | undefined {
  const k = norm(raw).replace(/['’]/g, "");
  if ((PERIODS as readonly string[]).includes(k)) return k as Period;
  if (["new", "current", "modern", "today"].includes(k)) return "contemporary";
  const m = k.match(/^(?:19)?([3-9])0s$/); // "60s", "1960s"
  if (m) {
    const p = `19${m[1]}0s`;
    return (PERIODS as readonly string[]).includes(p) ? (p as Period) : undefined;
  }
  return undefined;
}

// Accepts "credenza", "Credenzas", "mid-century credenzas" (style words are peeled off and returned).
function resolveCategory(raw: string): { category?: Category; style?: Style } {
  let k = norm(raw);
  let style: Style | undefined;
  for (const alias of [...Object.keys(STYLE_ALIASES), ...STYLES.map((s) => s.replace(/_/g, " "))].sort((a, b) => b.length - a.length)) {
    if (k.startsWith(alias + " ")) {
      style = resolveStyle(alias);
      k = k.slice(alias.length + 1);
      break;
    }
  }
  const tryOne = (s: string): Category | undefined => {
    const snake = s.replace(/ /g, "_");
    if ((CATEGORIES as readonly string[]).includes(snake)) return snake as Category;
    return CATEGORY_SYNONYMS[s];
  };
  const category = tryOne(k) ?? (k.endsWith("es") ? tryOne(k.slice(0, -2)) : undefined) ?? (k.endsWith("s") ? tryOne(k.slice(0, -1)) : undefined);
  return { category, style };
}

// Materials may carry construction: "solid walnut", "walnut veneer".
function resolveMaterial(raw: string): { material?: Material; construction?: "solid" | "veneer" } {
  let k = norm(raw).replace("bouclé", "boucle");
  let construction: "solid" | "veneer" | undefined;
  if (/^solid /.test(k)) {
    construction = "solid";
    k = k.slice(6);
  } else if (/ veneer(ed)?$/.test(k) || /^veneer(ed)? /.test(k)) {
    construction = "veneer";
    k = k.replace(/ veneer(ed)?$/, "").replace(/^veneer(ed)? /, "");
  }
  const alias: Record<string, Material> = { jacaranda: "rosewood", chrome: "steel", "stainless steel": "steel", "white oak": "oak" };
  const material = (MATERIALS as readonly string[]).includes(k) ? (k as Material) : alias[k];
  if (construction && material && !WOODS.includes(material)) return { material };
  return { material, construction };
}

const dims = (p: Piece) => (p.dims_cm.h != null ? `${p.dims_cm.w}×${p.dims_cm.d}×${p.dims_cm.h}` : `${p.dims_cm.w}×${p.dims_cm.d}`);

const summary = (p: Piece) => ({
  id: p.id,
  title: p.title,
  maker: p.maker,
  dims_cm: dims(p),
  materials: p.wood_construction ? `${p.materials.join("+")} (${p.wood_construction})` : p.materials.join("+"),
  price_usd: p.price_usd,
  availability: p.lead_time_weeks ? `made_to_order (${p.lead_time_weeks} wk)` : p.availability,
  gallery: `${p.gallery}, ${p.location}`,
  thumb_url: p.images[0].replace("1600x1200", "400x300"),
});

function locationMatches(pieceLoc: string, q: string): boolean {
  const query = norm(q);
  const tokens = pieceLoc.split(",").map((t) => norm(t));
  // Short codes (CA, NY, UK) must equal a whole token; longer names may match a whole token or the city.
  if (query.length <= 3) return tokens.includes(query);
  return tokens.some((t) => t === query || t.startsWith(query)) || norm(pieceLoc).includes(query + ",");
}

interface Filters {
  category?: Category;
  materials: Material[];
  wood_construction?: "solid" | "veneer";
  style?: Style;
  period?: Period;
  maker?: string;
  max_width_cm?: number;
  min_width_cm?: number;
  max_depth_cm?: number;
  max_height_cm?: number;
  max_price_usd?: number;
  min_price_usd?: number;
  location?: string;
  in_stock_only: boolean;
}

type Check = { key: string; label: string; test: (p: Piece) => boolean; overshoot?: (p: Piece) => number };

function checks(f: Filters): Check[] {
  const c: Check[] = [];
  if (f.category) c.push({ key: "category", label: "category", test: (p) => p.category === f.category });
  if (f.materials.length)
    c.push({ key: "materials", label: "material", test: (p) => f.materials.every((m) => p.materials.includes(m)) });
  if (f.wood_construction)
    c.push({ key: "wood_construction", label: `${f.wood_construction}-wood requirement`, test: (p) => p.wood_construction === f.wood_construction });
  if (f.style) c.push({ key: "style", label: "style", test: (p) => p.style === f.style });
  if (f.period) c.push({ key: "period", label: "period", test: (p) => p.period === f.period });
  if (f.maker) {
    const m = norm(f.maker);
    c.push({ key: "maker", label: "maker", test: (p) => norm(p.maker).includes(m) });
  }
  if (f.max_width_cm != null)
    c.push({ key: "max_width_cm", label: "width limit", test: (p) => p.dims_cm.w <= f.max_width_cm!, overshoot: (p) => Math.max(0, p.dims_cm.w / f.max_width_cm! - 1) });
  if (f.min_width_cm != null) c.push({ key: "min_width_cm", label: "minimum width", test: (p) => p.dims_cm.w >= f.min_width_cm! });
  if (f.max_depth_cm != null)
    c.push({ key: "max_depth_cm", label: "depth limit", test: (p) => p.dims_cm.d <= f.max_depth_cm!, overshoot: (p) => Math.max(0, p.dims_cm.d / f.max_depth_cm! - 1) });
  if (f.max_height_cm != null)
    c.push({ key: "max_height_cm", label: "height limit", test: (p) => (p.dims_cm.h ?? 0) <= f.max_height_cm!, overshoot: (p) => Math.max(0, (p.dims_cm.h ?? 0) / f.max_height_cm! - 1) });
  if (f.max_price_usd != null)
    c.push({ key: "max_price_usd", label: "price limit", test: (p) => p.price_usd <= f.max_price_usd!, overshoot: (p) => Math.max(0, p.price_usd / f.max_price_usd! - 1) });
  if (f.min_price_usd != null) c.push({ key: "min_price_usd", label: "minimum price", test: (p) => p.price_usd >= f.min_price_usd! });
  if (f.location) c.push({ key: "location", label: "location", test: (p) => locationMatches(p.location, f.location!) });
  if (f.in_stock_only) c.push({ key: "in_stock_only", label: "in-stock filter", test: (p) => p.availability === "in_stock" });
  else c.push({ key: "not_sold", label: "", test: (p) => p.availability !== "sold" });
  return c;
}

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

function relaxDetail(dropped: Check[], hits: Piece[]): string {
  const parts: string[] = [];
  for (const d of dropped) {
    if (d.key === "max_price_usd") parts.push(`cheapest is ${usd(Math.min(...hits.map((p) => p.price_usd)))}`);
    else if (d.key === "max_width_cm") parts.push(`narrowest is ${Math.min(...hits.map((p) => p.dims_cm.w))} cm wide`);
    else if (d.key === "max_depth_cm") parts.push(`shallowest is ${Math.min(...hits.map((p) => p.dims_cm.d))} cm deep`);
    else if (d.key === "max_height_cm") parts.push(`lowest is ${Math.min(...hits.map((p) => p.dims_cm.h ?? 0))} cm tall`);
    else if (d.key === "in_stock_only") parts.push(`shortest lead time is ${Math.min(...hits.map((p) => p.lead_time_weeks ?? 99))} weeks`);
  }
  return parts.length ? `, ${parts.join(", ")}` : "";
}

// Empty result: relax one constraint, then two, never the category. If still nothing, show the closest pieces.
function nearestMisses(all: Check[]): { notes: string[]; closest?: ReturnType<typeof summary>[] } {
  const relaxable = all.filter((c) => c.key !== "category" && c.key !== "not_sold");
  const notes: { n: number; text: string }[] = [];
  const run = (drop: Check[]) => {
    const rest = all.filter((c) => !drop.includes(c));
    const hits = CATALOG.filter((p) => rest.every((c) => c.test(p)));
    if (!hits.length) return;
    const what = drop.map((d) => d.label).join(" and the ");
    notes.push({ n: hits.length, text: `Without the ${what}: ${hits.length} ${hits.length === 1 ? "match" : "matches"}${relaxDetail(drop, hits)}.` });
  };
  for (const d of relaxable) run([d]);
  if (!notes.length)
    for (let i = 0; i < relaxable.length; i++) for (let j = i + 1; j < relaxable.length; j++) run([relaxable[i], relaxable[j]]);
  const out = notes.sort((a, b) => a.n - b.n).slice(0, 3).map((x) => x.text);
  if (out.length) return { notes: out };

  // Still nothing: same category (and not sold), ranked by how far they overshoot the numeric limits.
  const cat = all.find((c) => c.key === "category");
  const numeric = all.filter((c) => c.overshoot);
  const pool = CATALOG.filter((p) => p.availability !== "sold" && (!cat || cat.test(p)));
  const scored = pool
    .map((p) => ({ p, s: numeric.reduce((s, c) => s + c.overshoot!(p), 0) + all.filter((c) => !c.overshoot && c.key !== "category" && !c.test(p)).length }))
    .sort((a, b) => a.s - b.s)
    .slice(0, 3);
  return { notes: ["Nothing meets two or more of these limits at once; the closest pieces are listed in closest."], closest: scored.map((x) => summary(x.p)) };
}

// ---------- in-memory projects (shared demo; reset on restart) ----------

interface Project {
  id: string;
  name: string;
  room?: string;
  budget_usd?: number;
  piece_ids: string[];
  created_at: string;
}
const projects = new Map<string, Project>();
const MAX_PROJECTS = 500;

function projectView(p: Project) {
  const pieces = p.piece_ids.map((id) => BY_ID.get(id)!).filter(Boolean);
  const total = pieces.reduce((s, x) => s + x.price_usd, 0);
  return {
    id: p.id,
    name: p.name,
    room: p.room,
    budget_usd: p.budget_usd,
    total_usd: total,
    ...(p.budget_usd != null ? { remaining_usd: p.budget_usd - total, over_budget: total > p.budget_usd } : {}),
    pieces: pieces.map(summary),
  };
}

const unknownIds = (ids: string[]) => ids.filter((id) => !BY_ID.has(id));

// ---------- server ----------

export function buildServer() {
  const server = new McpServer(
    { name: "furniture-sourcing-demo", version: "0.2.0" },
    {
      instructions:
        "Demo MCP server for sourcing furniture and design pieces from independent galleries (mock catalog of 1,120 pieces, placeholder images). " +
        "Typical flow: find_pieces with the brief's constraints -> get_piece_details for the few the user cares about -> create_project / save_to_project -> project_summary for costs. " +
        "All dimensions are centimetres (W×D×H) and all prices USD: convert inches (x2.54) and other currencies before calling.",
    },
  );

  server.registerTool(
    "find_pieces",
    {
      title: "Find pieces",
      description:
        "Search the catalog with a designer's constraints and get a short shortlist. Use this first for any sourcing request. " +
        `category: one of ${CATEGORIES.join(", ")}; everyday words (credenza, buffet, couch, nightstand, bookcase) and a leading style ("mid-century credenza") are understood. ` +
        `materials: any of ${MATERIALS.join(", ")}; a piece must contain all listed. "solid walnut" / "walnut veneer" also set wood_construction. ` +
        `style: ${STYLES.join(", ")} (mid-century, scandi, deco also accepted). period: ${PERIODS.join(", ")} ("60s" accepted). ` +
        "Dimensions in cm, prices in USD. Results are ordered in-stock first, then pieces made only of the requested materials, then price low to high. " +
        "Returns summaries; call get_piece_details for full specs and images. " +
        "If nothing matches, the result is not an error: nearest_misses says which limit is binding (and closest lists near pieces) so you can offer the user a trade-off.",
      inputSchema: z
        .object({
          category: z.string().optional().describe("Category or everyday word, e.g. 'sideboard' or 'credenza'"),
          materials: z.array(z.string()).optional().describe("e.g. ['walnut'] or ['solid walnut']"),
          wood_construction: z.enum(["solid", "veneer"]).optional().describe("Only for wood pieces"),
          style: z.string().optional(),
          period: z.string().optional(),
          maker: z.string().optional().describe("Maker or studio name, partial match"),
          max_width_cm: z.number().positive().optional(),
          min_width_cm: z.number().positive().optional(),
          max_depth_cm: z.number().positive().optional(),
          max_height_cm: z.number().positive().optional(),
          max_price_usd: z.number().positive().optional(),
          min_price_usd: z.number().nonnegative().optional(),
          location: z.string().optional().describe("City, state/country code or country, e.g. 'CA', 'Paris', 'UK'"),
          in_stock_only: z.boolean().default(true).describe("false also includes made-to-order pieces"),
          sort: z.enum(["best_match", "price_asc", "price_desc"]).default("best_match"),
          limit: z.number().int().min(1).max(20).default(8),
          cursor: z.string().optional().describe("next_cursor from a previous call"),
        })
        .strict(),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      let category: Category | undefined;
      let style: Style | undefined;
      if (args.category) {
        const r = resolveCategory(args.category);
        if (!r.category) return fail(`Unknown category '${args.category}'. Use one of: ${CATEGORIES.join(", ")}.`);
        category = r.category;
        style = r.style;
      }
      if (args.style) {
        style = resolveStyle(args.style);
        if (!style) return fail(`Unknown style '${args.style}'. Use one of: ${STYLES.join(", ")}.`);
      }
      let period: Period | undefined;
      if (args.period) {
        period = resolvePeriod(args.period);
        if (!period) return fail(`Unknown period '${args.period}'. Use one of: ${PERIODS.join(", ")}.`);
      }
      const materials: Material[] = [];
      let construction = args.wood_construction;
      for (const m of args.materials ?? []) {
        const r = resolveMaterial(m);
        if (!r.material) return fail(`Unknown material '${m}'. Use any of: ${MATERIALS.join(", ")}.`);
        materials.push(r.material);
        if (r.construction) construction = r.construction;
      }
      let offset = 0;
      if (args.cursor != null) {
        if (!/^\d+$/.test(args.cursor)) return fail(`Invalid cursor '${args.cursor}'. Pass next_cursor from a previous result unchanged.`);
        offset = Number(args.cursor);
      }

      const f: Filters = {
        category,
        materials,
        wood_construction: construction,
        style,
        period,
        maker: args.maker,
        max_width_cm: args.max_width_cm,
        min_width_cm: args.min_width_cm,
        max_depth_cm: args.max_depth_cm,
        max_height_cm: args.max_height_cm,
        max_price_usd: args.max_price_usd,
        min_price_usd: args.min_price_usd,
        location: args.location,
        in_stock_only: args.in_stock_only ?? true,
      };
      const all = checks(f);
      const hits = CATALOG.filter((p) => all.every((c) => c.test(p)));

      if (args.sort === "price_asc") hits.sort((a, b) => a.price_usd - b.price_usd);
      else if (args.sort === "price_desc") hits.sort((a, b) => b.price_usd - a.price_usd);
      else {
        const pure = (p: Piece) => (materials.length && p.materials.every((m) => materials.includes(m)) ? 0 : 1);
        const stock = (p: Piece) => (p.availability === "in_stock" ? 0 : 1);
        hits.sort((a, b) => stock(a) - stock(b) || pure(a) - pure(b) || a.price_usd - b.price_usd);
      }

      const limit = args.limit ?? 8;
      const page = hits.slice(offset, offset + limit);
      const applied = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)));
      const misses = hits.length === 0 ? nearestMisses(all) : undefined;
      return json({
        total: hits.length,
        applied,
        items: page.map(summary),
        next_cursor: offset + limit < hits.length ? String(offset + limit) : null,
        ...(misses ? { nearest_misses: misses.notes, ...(misses.closest ? { closest: misses.closest } : {}) } : {}),
      });
    },
  );

  server.registerTool(
    "get_piece_details",
    {
      title: "Get piece details",
      description: "Full specs, description, condition and image URLs (placeholders in this demo) for 1-5 pieces. Use after find_pieces, e.g. for mood boards.",
      inputSchema: z.object({ piece_ids: z.array(z.string()).min(1).max(5) }).strict(),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ piece_ids }) => {
      const bad = unknownIds(piece_ids);
      if (bad.length) return fail(`Unknown piece id(s): ${bad.join(", ")}. Ids come from find_pieces results.`);
      return json(piece_ids.map((id) => BY_ID.get(id)));
    },
  );

  server.registerTool(
    "compare_pieces",
    {
      title: "Compare pieces",
      description: "Side-by-side comparison of 2-5 pieces: price, size, materials and construction, style, period, availability, lead time.",
      inputSchema: z.object({ piece_ids: z.array(z.string()).min(2).max(5) }).strict(),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ piece_ids }) => {
      const bad = unknownIds(piece_ids);
      if (bad.length) return fail(`Unknown piece id(s): ${bad.join(", ")}. Ids come from find_pieces results.`);
      return json(
        piece_ids.map((id) => {
          const p = BY_ID.get(id)!;
          return { ...summary(p), style: p.style, period: p.period, condition: p.condition };
        }),
      );
    },
  );

  server.registerTool(
    "create_project",
    {
      title: "Create project",
      description:
        "Start a project (a room or a client job) to collect pieces; optional budget enables over/under-budget tracking. " +
        "Demo note: there is no sign-in here, so projects are anonymous, kept in memory and cleared on restart. Keep the returned id.",
      inputSchema: z
        .object({
          name: z.string().min(1).max(80),
          room: z.string().max(80).optional().describe("e.g. 'living room'"),
          budget_usd: z.number().positive().optional(),
        })
        .strict(),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ name, room, budget_usd }) => {
      if (projects.size >= MAX_PROJECTS) projects.delete(projects.keys().next().value!);
      const id = `prj_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
      const p: Project = { id, name, room, budget_usd, piece_ids: [], created_at: new Date().toISOString() };
      projects.set(id, p);
      return json(projectView(p));
    },
  );

  server.registerTool(
    "save_to_project",
    {
      title: "Add / remove / swap pieces",
      description: "Add pieces to a project, remove them, or swap (remove one and add another in the same call). Returns the updated project with totals.",
      inputSchema: z
        .object({
          project_id: z.string(),
          add: z.array(z.string()).optional(),
          remove: z.array(z.string()).optional(),
        })
        .strict(),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ project_id, add = [], remove = [] }) => {
      const p = projects.get(project_id);
      if (!p) return fail(`No project '${project_id}'. Create one with create_project (demo projects are cleared when the server restarts).`);
      if (!add.length && !remove.length) return fail("Nothing to do: pass piece ids in add and/or remove.");
      const bad = unknownIds(add);
      if (bad.length) return fail(`Unknown piece id(s): ${bad.join(", ")}.`);
      const notIn = remove.filter((id) => !p.piece_ids.includes(id));
      if (notIn.length) return fail(`Not in this project, nothing removed: ${notIn.join(", ")}. Current pieces: ${p.piece_ids.join(", ") || "none"}.`);
      p.piece_ids = p.piece_ids.filter((id) => !remove.includes(id));
      for (const id of add) if (!p.piece_ids.includes(id)) p.piece_ids.push(id);
      return json(projectView(p));
    },
  );

  server.registerTool(
    "project_summary",
    {
      title: "Project cost summary",
      description: "Cost summary for a project: total, remaining budget, and each piece. Use for 'what does this room cost' questions.",
      inputSchema: z.object({ project_id: z.string() }).strict(),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ project_id }) => {
      const p = projects.get(project_id);
      if (!p) return fail(`No project '${project_id}'.`);
      return json(projectView(p));
    },
  );

  return server;
}
