import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const settingFields = {
  LLM_BASE_URL: { fallback: "https://api.deepseek.com", kind: "url" },
  LLM_MODEL: { fallback: "deepseek-flash", kind: "model" },
  RESEARCH_PLANNER_MODEL: { fallback: "", kind: "model" },
  RESEARCH_WRITER_MODEL: { fallback: "", kind: "model" },
  CONTENT_EXTRACTOR_MODEL: { fallback: "", kind: "model" },
  SEARCH_PROVIDER: { fallback: "deepseek", kind: "provider" },
  COURSE_SEARCH_ENABLED: { fallback: true, kind: "boolean" },
  SEARCH_FETCH_PAGES: { fallback: true, kind: "boolean" },
  WORKSPACE_ID: { fallback: "", kind: "workspace" },
  BAILIAN_ENDPOINT: { fallback: "bailian.cn-beijing.aliyuncs.com", kind: "endpoint" },
};
export const secretFields = ["LLM_API_KEY", "DEEPSEEK_SEARCH_API_KEY", "TAVILY_API_KEY", "BRAVE_SEARCH_API_KEY", "ALIBABA_CLOUD_ACCESS_KEY_ID", "ALIBABA_CLOUD_ACCESS_KEY_SECRET"];
export const protocols = ["chat-completions", "responses", "anthropic-messages"];
const modelFields = ["LLM_BASE_URL", "LLM_MODEL", "RESEARCH_PLANNER_MODEL", "RESEARCH_WRITER_MODEL", "CONTENT_EXTRACTOR_MODEL", "LLM_API_KEY"];
const roleFields = { planner: "RESEARCH_PLANNER_MODEL", writer: "RESEARCH_WRITER_MODEL", extractor: "CONTENT_EXTRACTOR_MODEL" };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const object = (o) => o && typeof o === "object" && !Array.isArray(o);
const invalid = (message) => Object.assign(new Error(message), { status: 400 });

export function validateBaseURL(value) {
  if (typeof value !== "string" || value.length > 1000 || /[\u0000- \u007f]/.test(value)) throw invalid("API 地址格式不正确");
  let url;
  try { url = new URL(value); } catch { throw invalid("API 地址必须是有效的服务根地址"); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (url.protocol === "http:" && loopback)) || url.username || url.password || url.search || url.hash || /\/(?:chat\/completions|responses|messages)\/?$/i.test(url.pathname))
    throw invalid("API 地址须为 HTTPS（本机回环可用 HTTP），不能含凭据、查询参数、片段或完整请求端点");
  return url.href.replace(/\/$/, "");
}
function validateValue(key, value) {
  const field = settingFields[key];
  if (!field) throw invalid("包含不支持的配置项");
  if (field.kind === "boolean") {
    if (typeof value !== "boolean") throw invalid(`${key} 必须是布尔值`);
    return value;
  }
  if (typeof value !== "string" || value.length > 1000 || /[\u0000-\u001f\u007f]/.test(value)) throw invalid(`${key} 格式不正确`);
  value = value.trim();
  if (field.kind === "url") return validateBaseURL(value);
  if (field.kind === "provider" && !["auto", "deepseek", "tavily", "brave", "duckduckgo"].includes(value)) throw invalid("搜索服务不受支持");
  if (field.kind === "endpoint" && value !== "bailian.cn-beijing.aliyuncs.com") throw invalid("页面目前仅支持百炼北京区域");
  if (key === "LLM_MODEL" && !value) throw invalid("请填写默认模型名称");
  if (field.kind === "model" && value.length > 200) throw invalid(`${key} 过长`);
  if (field.kind === "workspace" && value && !/^[A-Za-z0-9_-]{1,200}$/.test(value)) throw invalid("业务空间 ID 格式不正确");
  return value;
}
function validateSecret(value) {
  if (typeof value !== "string" || value.length > 4000 || /[\u0000- \u007f]/.test(value)) throw invalid("密钥格式不正确，请勿填写空白符或占位符");
  if (value && (/^[*•●]+$/.test(value) || /已配置|留空保留/.test(value))) throw invalid("请填写实际密钥而非占位符");
  return value;
}
function validateOverrides(value) {
  if (!object(value)) throw invalid("本地配置格式不正确");
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, secretFields.includes(key) ? validateSecret(item) : validateValue(key, item)]));
}
function validateProfile(value) {
  if (!object(value) || Object.keys(value).some((k) => !["id", "name", "protocol", "baseURL", "apiKey", "model", "models"].includes(k))) throw invalid("供应商格式不正确");
  if (!/^[A-Za-z0-9-]{1,100}$/.test(value.id || "") || typeof value.name !== "string" || !value.name.trim() || value.name.length > 100 || /[\u0000-\u001f]/.test(value.name)) throw invalid("供应商名称或标识无效");
  if (!protocols.includes(value.protocol)) throw invalid("不支持的模型协议");
  const models = value.models || {};
  if (!object(models) || Object.keys(models).some((k) => !own(roleFields, k))) throw invalid("角色模型格式不正确");
  return { id: value.id, name: value.name.trim(), protocol: value.protocol, baseURL: validateBaseURL(value.baseURL), apiKey: validateSecret(value.apiKey ?? ""), model: validateValue("LLM_MODEL", value.model), models: Object.fromEntries(Object.entries(roleFields).map(([role, key]) => [role, validateValue(key, models[role] ?? "")])) };
}
function profileValues(p) {
  return { LLM_BASE_URL: p.baseURL, LLM_MODEL: p.model, LLM_API_KEY: p.apiKey, ...Object.fromEntries(Object.entries(roleFields).map(([role, key]) => [key, p.models[role]])) };
}
const publicProfile = ({ apiKey, ...p }) => ({ ...p, hasKey: Boolean(apiKey) });

// Only these fixed destinations and the server's startup endpoint can receive a key.
const apiPresets = [
  {id:"deepseek", name:"DeepSeek", base:"https://api.deepseek.com", protocol:"chat-completions", model:"deepseek-flash"},
  {id:"openai", name:"OpenAI", base:"https://api.openai.com/v1", protocol:"responses", model:"gpt-5-mini"},
  {id:"qwen", name:"通义千问", base:"https://dashscope.aliyuncs.com/compatible-mode/v1", protocol:"chat-completions", model:"qwen-plus"},
  {id:"anthropic", name:"Anthropic", base:"https://api.anthropic.com", protocol:"anthropic-messages", model:""}
];

export function createApiSession(startup) {
  const providers = apiPresets.slice();
  const match = providers.find(p=>p.base===startup.base && p.protocol===startup.protocol);
  if (!match) providers.unshift({id:"startup",name:"原有配置",base:startup.base,protocol:startup.protocol,model:startup.model});
  const original = {...startup, provider:match?.id || "startup", name:match?.name || "原有配置"};
  let current = original;
  function describe() {
    return {provider:current.provider, model:current.model, temporary:current!==original,
      providers:providers.map(({id,name,base,model})=>({
        id,name,domain:new URL(base).host,model:current.provider===id?current.model:original.provider===id?original.model:model,
        hasKey:Boolean((current.provider===id ? current : original.provider===id ? original : null)?.key)
      }))};
  }
  function activate(input) {
    if(input?.action==="restore"){current=original;return;}
    const preset=providers.find(p=>p.id===input?.provider);
    if(!preset) throw invalid("请选择有效的供应商");
    const model=validateValue("LLM_MODEL",input.model);
    const key=validateSecret(input.key ?? "") || (current.provider===preset.id ? current.key : original.provider===preset.id ? original.key : "");
    if(!key) throw invalid("请填写该供应商的 API Key");
    current={provider:preset.id,name:preset.name,protocol:preset.protocol,base:preset.base,key,model,
      models:{planner:model,writer:model,extractor:model}};
  }
  return {current:()=>current, describe, activate};
}

export function createSettings(data, env = process.env) {
  const filename = path.join(data, "settings.json");
  const inherited = { ...env };
  let state;
  try {
    const raw = JSON.parse(fs.readFileSync(filename, "utf8"));
    if (raw.version === 2) {
      if (Object.keys(raw).some((k) => !["version", "overrides", "profiles", "activeProfileId"].includes(k)) || !Array.isArray(raw.profiles) || !raw.profiles.length || raw.profiles.length > 30) throw invalid("供应商配置格式不正确");
      const profiles = raw.profiles.map(validateProfile);
      if (new Set(profiles.map((p) => p.id)).size !== profiles.length || !profiles.some((p) => p.id === raw.activeProfileId)) throw invalid("供应商标识或使用项无效");
      const overrides = validateOverrides(raw.overrides);
      if (Object.keys(overrides).some((k) => modelFields.includes(k))) throw invalid("模型配置应保存至供应商");
      state = { version: 2, overrides, profiles, activeProfileId: raw.activeProfileId };
    } else state = migrate(validateOverrides(raw));
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error("无法读取本地服务配置，请检查 data/settings.json 的格式和权限");
    state = migrate({});
  }
  function migrate(overrides) {
    const read = (key) => own(overrides, key) ? overrides[key] : inherited[key] ?? settingFields[key]?.fallback ?? "";
    const profile = validateProfile({ id: "default", name: "现有配置", protocol: "chat-completions", baseURL: read("LLM_BASE_URL") || settingFields.LLM_BASE_URL.fallback, apiKey: read("LLM_API_KEY"), model: read("LLM_MODEL") || settingFields.LLM_MODEL.fallback, models: Object.fromEntries(Object.entries(roleFields).map(([role, key]) => [role, read(key)])) });
    return { version: 2, overrides: Object.fromEntries(Object.entries(overrides).filter(([key]) => !modelFields.includes(key))), profiles: [profile], activeProfileId: profile.id };
  }
  const startup = JSON.stringify(state);
  const running = structuredClone(state.profiles.find((p) => p.id === state.activeProfileId));
  for (const [key, value] of Object.entries({ ...state.overrides, ...profileValues(running), LLM_PROTOCOL: running.protocol })) env[key] = String(value);
  if (own(state.overrides, "WORKSPACE_ID")) env.BAILIAN_WORKSPACE_ID = "";

  function snapshot() {
    const active = state.profiles.find((p) => p.id === state.activeProfileId);
    const selected = profileValues(active);
    const values = {}, secrets = {}, sources = {};
    for (const [key, field] of Object.entries(settingFields)) {
      const inheritedValue = key === "WORKSPACE_ID" ? inherited.WORKSPACE_ID || inherited.BAILIAN_WORKSPACE_ID : inherited[key];
      const value = own(selected, key) ? selected[key] : own(state.overrides, key) ? state.overrides[key] : inheritedValue === undefined ? field.fallback : inheritedValue;
      values[key] = field.kind === "boolean" ? value !== false && value !== "false" : String(value);
      sources[key] = own(selected, key) ? "profile" : own(state.overrides, key) ? "local" : inheritedValue === undefined ? "default" : "environment";
    }
    for (const key of secretFields) {
      secrets[key] = Boolean(own(selected, key) ? selected[key] : own(state.overrides, key) ? state.overrides[key] : inherited[key]);
      sources[key] = key === "LLM_API_KEY" ? "profile" : own(state.overrides, key) ? "local" : inherited[key] ? "environment" : "default";
    }
    return { values, secrets, sources, profiles: state.profiles.map(publicProfile), activeProfileId: state.activeProfileId, runningProfile: publicProfile(running), restartRequired: startup !== JSON.stringify(state) };
  }
  function save(payload) {
    if (!object(payload) || Object.keys(payload).some((k) => !["values", "secrets", "clearSecrets", "provider"].includes(k))) throw invalid("配置请求格式不正确");
    const { values = {}, secrets = {}, clearSecrets = [] } = payload;
    if (!object(values) || !object(secrets) || !Array.isArray(clearSecrets) || clearSecrets.some((key) => !secretFields.includes(key))) throw invalid("配置请求格式不正确");
    const next = structuredClone(state);
    const active = next.profiles.find((p) => p.id === next.activeProfileId);
    const selected = profileValues(active);
    if (own(values, "LLM_BASE_URL") && validateValue("LLM_BASE_URL", values.LLM_BASE_URL) !== active.baseURL && active.apiKey && !secrets.LLM_API_KEY && !clearSecrets.includes("LLM_API_KEY")) throw invalid("修改供应商地址时请重新填写密钥或明确清除，避免凭据发往错误地址");
    for (const [key, value] of Object.entries(values)) {
      const checked = validateValue(key, value);
      if (modelFields.includes(key)) selected[key] = checked; else next.overrides[key] = checked;
    }
    for (const [key, value] of Object.entries(secrets)) {
      if (!secretFields.includes(key)) throw invalid("包含不支持的密钥项");
      validateSecret(value);
      if (value && clearSecrets.includes(key)) throw invalid("同一密钥不能同时填写和清除");
      if (value) { if (key === "LLM_API_KEY") selected[key] = value; else next.overrides[key] = value; }
    }
    for (const key of clearSecrets) { if (key === "LLM_API_KEY") selected[key] = ""; else next.overrides[key] = ""; }
    Object.assign(active, { baseURL: selected.LLM_BASE_URL, model: selected.LLM_MODEL, apiKey: selected.LLM_API_KEY, models: Object.fromEntries(Object.entries(roleFields).map(([role, key]) => [role, selected[key]])) });
    if (payload.provider !== undefined) {
      if (Object.keys(values).some((k) => modelFields.includes(k)) || own(secrets, "LLM_API_KEY") || clearSecrets.includes("LLM_API_KEY")) throw invalid("供应商操作不能同时修改旧模型字段");
      const op = payload.provider;
      if (!object(op) || Object.keys(op).some((k) => !["action", "id", "profile", "clearKey"].includes(k))) throw invalid("供应商操作无效");
      if (op.action === "save") {
        if (!object(op.profile) || Object.keys(op.profile).some((k) => !["id", "name", "protocol", "baseURL", "apiKey", "model", "models"].includes(k)) || (op.clearKey !== undefined && typeof op.clearKey !== "boolean")) throw invalid("供应商格式不正确");
        const existing = op.profile.id ? next.profiles.find((p) => p.id === op.profile.id) : null;
        if (op.profile.id && !existing) throw invalid("供应商不存在");
        if (!existing && next.profiles.length >= 30) throw invalid("最多保存30个供应商");
        const inputKey = op.profile.apiKey ?? "";
        validateSecret(inputKey);
        if (inputKey && op.clearKey) throw invalid("不能同时填写和清除密钥");
        const saved = validateProfile({ ...op.profile, id: existing?.id || randomUUID(), apiKey: op.clearKey ? "" : inputKey || existing?.apiKey || "" });
        if (existing && existing.baseURL !== saved.baseURL && !inputKey && existing.apiKey && !op.clearKey) throw invalid("修改供应商地址时请重新填写密钥或明确清除，避免凭据发往错误地址");
        if (existing) next.profiles[next.profiles.indexOf(existing)] = saved; else next.profiles.push(saved);
      } else if (["select", "delete"].includes(op.action)) {
        const target = next.profiles.find((p) => p.id === op.id);
        if (!target) throw invalid("供应商不存在");
        if (op.action === "select") next.activeProfileId = target.id;
        else {
          if (next.profiles.length === 1 || next.activeProfileId === target.id) throw invalid("请先选用其他供应商，至少保留一项");
          next.profiles = next.profiles.filter((p) => p.id !== target.id);
        }
      } else throw invalid("供应商操作无效");
    }
    const temporary = path.join(data, `.settings-${randomUUID()}.tmp`);
    try {
      fs.writeFileSync(temporary, JSON.stringify(next, null, 2) + "\n", { mode: 0o600, flag: "wx" });
      fs.renameSync(temporary, filename);
    } catch {
      try { fs.rmSync(temporary, { force: true }); } catch {}
      throw Object.assign(new Error("本地配置保存失败，请检查数据目录权限；原配置未更改"), { status: 500 });
    }
    state = next;
    return snapshot();
  }
  return { snapshot, save };
}

export function checkSettingsRequest(req, port) {
  let host;
  try { host = new URL(`http://${req.headers.host}`); } catch { throw Object.assign(new Error("配置接口仅允许本机同源访问"), { status: 403 }); }
  const allowed = ["localhost", "127.0.0.1", "[::1]"].includes(host.hostname) && Number(host.port || 80) === Number(port) && !host.username && !host.password && host.pathname === "/" && !host.search && !host.hash;
  const site = req.headers["sec-fetch-site"];
  const origin = req.headers.origin;
  if (!allowed || (site && site !== "same-origin") || (origin && origin !== host.origin) || req.headers["x-hyperknow-settings"] !== "1" || (req.method === "POST" && !origin))
    throw Object.assign(new Error("配置接口仅允许本机同源访问"), { status: 403 });
  if (req.method === "POST" && !/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) throw Object.assign(new Error("配置接口需要 JSON 请求"), { status: 415 });
}
