import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildServer } from "./tools.js";
import { CATALOG } from "./catalog.js";

const PORT = Number(process.env.PORT ?? 3000);
const app = express();
app.use(express.json({ limit: "256kb" }));

// Stateless Streamable HTTP: a fresh server + transport per request.
app.post("/mcp", async (req, res) => {
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error(err);
    if (!res.headersSent)
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
  }
});

const notAllowed = (_req: express.Request, res: express.Response) => {
  res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
};
app.get("/mcp", notAllowed);
app.delete("/mcp", notAllowed);

app.get("/", (_req, res) => {
  res.json({
    name: "furniture-sourcing-demo",
    about: "Demo remote MCP server (TypeScript, Streamable HTTP) over a mock catalog of independent-gallery furniture.",
    mcp_endpoint: "POST ./mcp",
    pieces: CATALOG.length,
    images: "placeholders",
    tools: ["find_pieces", "get_piece_details", "compare_pieces", "create_project", "save_to_project", "project_summary"],
    note: "No sign-in on this public demo; projects are in memory and reset on restart.",
  });
});

app.get("/healthz", (_req, res) => {
  res.send("ok");
});

app.listen(PORT, () => console.log(`MCP demo listening on :${PORT}`));
