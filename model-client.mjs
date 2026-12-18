import Anthropic from "@anthropic-ai/sdk";
import { validateBaseURL, protocols } from "./settings.mjs";

export function modelEndpoint(baseURL, protocol) {
  const base = validateBaseURL(baseURL);
  if (!protocols.includes(protocol)) throw new Error("不支持的模型协议");
  if (protocol === "anthropic-messages") return `${base}${/\/v1$/.test(base) ? "" : "/v1"}/messages`;
  return `${base}/${protocol === "responses" ? "responses" : "chat/completions"}`;
}
export function supportsNativeDeepSeek(config) {
  try {
    const url = new URL(config.base);
    return (!config.protocol || config.protocol === "chat-completions") && url.protocol === "https:" && url.host === "api.deepseek.com" && !url.username && !url.password && ["", "/", "/v1", "/v1/"].includes(url.pathname);
  } catch { return false; }
}
function contentText(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("模型返回内容为空或格式不受支持");
  return value;
}
function finish(content, json) {
  const text = contentText(content);
  if (!json) return text;
  try { return JSON.parse(text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "")); }
  catch { throw new Error("模型未返回有效 JSON，请重试或更换支持 JSON 输出的模型"); }
}
export async function callModel(config, messages, json = false, model = config.model, fetcher = fetch) {
  if (!config.key) throw new Error("请在右上角配置模型 LLM_API_KEY，保存并重启服务");
  const protocol = config.protocol || "chat-completions";
  const endpoint = modelEndpoint(config.base, protocol);
  const extra = json ? [{ role: "system", content: "只返回一个有效 JSON 值，不使用 Markdown 围栏或额外说明。" }] : [];
  const input = protocol === "chat-completions" && !config.magpie ? messages : [...extra, ...messages];
  const safeFetch = (url, options) => fetcher(url, { ...options, redirect: "error" });
  let value;
  try {
    if (protocol === "anthropic-messages") {
      const client = new Anthropic({ apiKey: config.key, baseURL: endpoint.slice(0, -"/v1/messages".length), defaultHeaders: { "x-api-key": config.key, Authorization: null, "anthropic-version": "2023-06-01" }, maxRetries: 0, timeout: Math.max(30000, Number(process.env.LLM_TIMEOUT_MS) || 600000), fetch: safeFetch });
      value = await client.messages.create({
        model, max_tokens: 16000,
        system: input.filter((m) => m.role === "system").map((m) => m.content).join("\n\n"),
        messages: input.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content })),
      });
      if (["refusal", "max_tokens", "tool_use", "pause_turn"].includes(value.stop_reason)) throw new Error("incomplete");
      const parts = value.content?.filter((part) => part.type === "text");
      if (!parts?.length || value.content.some((part) => !["text", "thinking", "redacted_thinking"].includes(part.type))) throw new Error("incomplete");
      return finish(parts.map((part) => part.text).join(""), json);
    }
    const request = protocol === "responses"
      ? { model, instructions: input.filter((m) => m.role === "system").map((m) => m.content).join("\n\n"), input: input.filter((m) => m.role !== "system"), max_output_tokens: 16000, ...(json ? { text: { format: { type: "json_object" } } } : {}) }
      : { model, messages: input, ...(config.magpie ? {} : { temperature: 0.4 }), ...(json ? { response_format: { type: "json_object" } } : {}) };
    const response = await safeFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.key}` }, body: JSON.stringify(request), signal: AbortSignal.timeout(Math.max(30000, Number(process.env.LLM_TIMEOUT_MS) || 600000)) });
    if (!response.ok) throw Object.assign(new Error("http"), { status: response.status });
    value = await response.json();
  } catch (error) {
    if (config.magpie) {
      if (error.status === 429) throw new Error("Magpie 订阅额度不足或请求过于频繁，请在 Magpie 的用量页查看。");
      if ([401, 403].includes(error.status)) throw new Error("Magpie 订阅授权失败，请在 Magpie 重新登录。");
      if (error.status === 404) throw new Error("Magpie 找不到该模型，请在设置里重新检测。");
      throw new Error("Magpie 模型请求失败，请检查本机网关和订阅状态。");
    }
    if (error instanceof Anthropic.APIError || Number.isInteger(error.status)) throw new Error(`模型服务（${protocol}）返回 HTTP ${error.status || "未知"}，请检查地址、协议、模型和额度`);
    if (error.message === "incomplete") throw new Error(`模型服务（${protocol}）拒绝回答、输出被截断或请求了不支持的工具，未保存结果`);
    const names = new Set(["TimeoutError", "AbortError"]);
    const codes = new Set(["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET"]);
    let retryable = false;
    for (let current = error, depth = 0; current && depth < 4; current = current.cause, depth++)
      if (names.has(current.name) || codes.has(current.code)) { retryable = true; break; }
    throw Object.assign(new Error(`模型服务（${protocol}）连接失败或响应无效，请检查地址、协议及网络`), { retryable });
  }
  if (protocol === "responses") {
    if (value.error || value.status !== "completed" || !Array.isArray(value.output)) throw new Error("模型 Responses 请求未完成或输出被截断，未保存结果");
    const output = value.output.filter((item) => item.type === "message");
    if (value.output.some((item) => !["message", "reasoning"].includes(item.type)) || output.some((item) => item.content?.some((p) => p.type !== "output_text"))) throw new Error("模型 Responses 返回拒绝回答或不支持的工具内容");
    return finish(output.flatMap((item) => item.content || []).map((p) => p.text).join(""), json);
  }
  const message = value.choices?.[0]?.message;
  if (!value.error && !message?.refusal && value.choices?.[0]?.finish_reason === "length")
    throw Object.assign(new Error("模型输出被截断"), {code:"OUTPUT_LENGTH"});
  if (value.error || message?.refusal || message?.tool_calls?.length || ["length", "content_filter", "tool_calls"].includes(value.choices?.[0]?.finish_reason)) throw new Error("模型拒绝回答、输出被截断或返回不支持的工具内容");
  return finish(message?.content, json);
}
