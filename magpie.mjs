import { callModel } from "./model-client.mjs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

// Magpie uses this public loopback client ID for attribution in its usage log.
const clientId = "magpie-sjtuknow";
const subscriptionPrefixes = new Set(["codex", "claude", "copilot", "gemini", "antigravity"]);

function validModel(id) {
  return typeof id === "string" && id.length <= 200 && /^[^/\s\x00-\x1f]+\/[^\s\x00-\x1f]+$/u.test(id)
    && subscriptionPrefixes.has(id.split("/")[0]);
}

function validPort(port) {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

// Magpie uses ~/.config on Windows too. Only suggest a port, never change a saved selection.
export async function suggestedMagpiePort() {
  const fallback = 3425;
  try {
    const root = process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config");
    if (!path.isAbsolute(root) || /^[\\/]{2}/.test(root)) return fallback;
    const file = path.join(root, "magpie", "settings.json");
    const settings = JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));
    const port = settings?.port;
    const number = typeof port === "string" && /^\d{1,5}$/.test(port) ? Number(port) : port;
    return validPort(number) ? number : fallback;
  } catch {
    return fallback;
  }
}

function origin(port) {
  if (!validPort(port)) throw new Error("请填写 1 到 65535 之间的 Magpie 端口。");
  return `http://127.0.0.1:${port}`;
}

function gatewayConfig(port, model) {
  if (!validModel(model)) throw new Error("请选择 Magpie 中已启用的订阅模型。");
  return {
    magpie: true, port, protocol: "chat-completions", base: origin(port) + "/v1", key: clientId,
    model, models: { planner: model, writer: model, extractor: model },
  };
}

async function readGateway(url, headers) {
  let response;
  try {
    response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(4000) });
  } catch {
    throw new Error("连接不到本机 Magpie。请打开 Magpie，确认网关端口后重新检测。");
  }
  if (!response.ok) throw new Error(`本机网关返回 HTTP ${response.status}，请检查 Magpie 的端口和访问设置。`);
  try { return await response.json(); }
  catch { throw new Error("网关没有返回有效的 Magpie 数据，请检查端口。"); }
}

export async function verifyGateway(port) {
  const hello = await readGateway(origin(port) + "/api/hello");
  if (hello?.name !== "magpie") throw new Error("此端口运行的是其他服务，请核对 Magpie 网关端口。");
}

export async function subscriptionModels(port) {
  await verifyGateway(port);
  const result = await readGateway(origin(port) + "/v1/models", { Authorization: "Bearer " + clientId });
  if (!Array.isArray(result?.data)) throw new Error("Magpie 模型清单格式异常，请更新网关后重试。");
  const models = result.data.filter(item => (!item?.kind || item.kind === "chat") && validModel(item?.id));
  return [...new Set(models.map(item => item.id))];
}

export function createMagpie(db) {
  db.exec("CREATE TABLE IF NOT EXISTS magpie_selection (id INTEGER PRIMARY KEY CHECK(id=1), port INTEGER NOT NULL, model TEXT NOT NULL)");
  const saved = db.prepare("SELECT port, model FROM magpie_selection WHERE id=1").get();
  let active = saved ? gatewayConfig(saved.port, saved.model) : null;
  let revision = 0;

  function selection() {
    return active ? { port: active.port, model: active.model } : null;
  }

  async function handle(input) {
    const { action, port, model } = input || {};
    if (action === "disable") {
      db.prepare("DELETE FROM magpie_selection WHERE id=1").run();
      active = null;
      revision++;
      return { selection: null };
    }
    if (!["detect", "test", "enable"].includes(action)) throw new Error("未知的 Magpie 操作。");
    const before = revision;
    const models = await subscriptionModels(port);
    if (action === "detect") return { models };
    if (!models.includes(model)) throw new Error("该订阅模型当前不可用，请重新检测后选择。");
    const config = gatewayConfig(port, model);
    if (action === "test") {
      await callModel(config, [{ role: "user", content: "Reply with OK only." }]);
      return { ok: true };
    }
    if (before !== revision) throw new Error("其他页面已切换模型，请重新打开设置。");
    db.prepare("INSERT OR REPLACE INTO magpie_selection(id,port,model) VALUES(1,?,?)").run(port, model);
    active = config;
    revision++;
    return { selection: selection() };
  }

  return { current: () => active, selection, handle };
}
