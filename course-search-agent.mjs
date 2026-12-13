import dns from "node:dns/promises";
import net from "node:net";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (compatible; HyperKnowCourseResearch/1.0; +local-course-builder)";
const IMAGE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function integer(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? Math.max(min, Math.min(max, Math.trunc(parsed)))
    : fallback;
}

function officialDeepSeekBase(value) {
  try {
    const url = new URL(value || "https://api.deepseek.com");
    return (
      url.protocol === "https:" &&
      url.host === "api.deepseek.com" &&
      ["", "/", "/v1", "/v1/"].includes(url.pathname) &&
      !url.search && !url.hash &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function searchConfigFromEnv(env = process.env) {
  const requestedProvider = env.SEARCH_PROVIDER || "auto";
  const explicitDeepSeekKey = env.DEEPSEEK_SEARCH_API_KEY || "";
  // Only reuse the model key when its configured endpoint is DeepSeek itself.
  // A key for a third-party OpenAI-compatible gateway must never be sent to
  // api.deepseek.com merely because the DeepSeek search provider was selected.
  const reusableDeepSeekKey = (!env.LLM_PROTOCOL || env.LLM_PROTOCOL === "chat-completions") && officialDeepSeekBase(env.LLM_BASE_URL)
    ? env.LLM_API_KEY || ""
    : "";
  const deepseekKey = explicitDeepSeekKey || reusableDeepSeekKey;
  const provider =
    requestedProvider === "auto"
      ? explicitDeepSeekKey
        ? "deepseek"
        : env.TAVILY_API_KEY
          ? "tavily"
          : env.BRAVE_SEARCH_API_KEY
            ? "brave"
            : reusableDeepSeekKey
              ? "deepseek"
              : "duckduckgo"
      : requestedProvider;
  return {
    enabled: env.COURSE_SEARCH_ENABLED !== "false" && provider !== "none",
    provider,
    deepseekKey,
    deepseekBase:
      env.DEEPSEEK_SEARCH_BASE_URL || "https://api.deepseek.com",
    tavilyKey: env.TAVILY_API_KEY || "",
    braveKey: env.BRAVE_SEARCH_API_KEY || "",
    tavilyBase: env.TAVILY_BASE_URL || "https://api.tavily.com",
    braveBase:
      env.BRAVE_SEARCH_BASE_URL ||
      "https://api.search.brave.com/res/v1/web/search",
    duckDuckGoBase:
      env.DUCKDUCKGO_BASE_URL || "https://html.duckduckgo.com/html/",
    maxResults: integer(env.SEARCH_MAX_RESULTS, 5, 1, 10),
    maxSources: integer(env.SEARCH_MAX_SOURCES, 6, 2, 10),
    timeoutMs: integer(env.SEARCH_TIMEOUT_MS, 12000, 1000, 30000),
    fetchPages: env.SEARCH_FETCH_PAGES !== "false",
    allowPrivateUrls: env.SEARCH_ALLOW_PRIVATE_URLS === "true",
    excerptChars: integer(env.SEARCH_EXCERPT_CHARS, 6000, 500, 12000),
    webImages: env.WEB_SEARCH_IMAGES !== "false",
    webImageMaxBytes: integer(env.WEB_IMAGE_MAX_BYTES, 8_000_000, 100_000, 15_000_000),
    webImageCandidates: integer(env.WEB_IMAGE_CANDIDATES_PER_SOURCE, 6, 1, 10),
    webImageQualityCheck: env.WEB_IMAGE_QUALITY_CHECK !== "false",
    webImageMinWidth: integer(env.WEB_IMAGE_MIN_WIDTH, 640, 240, 2000),
    webImageMinHeight: integer(env.WEB_IMAGE_MIN_HEIGHT, 360, 160, 2000),
    webImageMinPixels: integer(env.WEB_IMAGE_MIN_PIXELS, 360000, 60000, 4000000),
    webImageMinLongEdge: integer(env.WEB_IMAGE_MIN_LONG_EDGE, 900, 400, 3000),
  };
}

export function searchQueryForProvider(query, provider) {
  const normalized = String(query || "").trim();
  // DeepSeek Search accepts at most 128 Unicode characters. Keep the actual
  // truncated query in research operations instead of hiding the rewrite.
  return provider === "deepseek"
    ? Array.from(normalized).slice(0, 128).join("").trim()
    : normalized;
}

export function buildResearchQueries(topic) {
  const subject = String(topic).trim().replace(/\s+/g, " ").slice(0, 160);
  return [
    {
      category: "direct",
      query: `"${subject}" introduction concepts principles`,
    },
    {
      category: "conditions",
      query: `${subject} 核心概念 原理 官方 教程`,
    },
    {
      category: "supplement",
      query: `${subject} applications case study examples`,
    },
    { category: "counterpoint", query: `${subject} 局限 争议 反例` },
  ];
}

function cleanText(value) {
  return String(value || "")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeEntities(value) {
  const entities = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"',
  };
  return String(value || "").replace(
    /&(#x[\da-f]+|#\d+|amp|apos|gt|lt|nbsp|quot);/gi,
    (match, entity) => {
      if (entity[0] === "#") {
        const hex = entity[1]?.toLowerCase() === "x";
        const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return entities[entity.toLowerCase()] ?? match;
    },
  );
}

export function htmlToText(html) {
  return cleanText(
    decodeEntities(
      String(html || "")
        .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
        .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
        .replace(/<(noscript|svg)\b[\s\S]*?<\/\1>/gi, " ")
        .replace(
          /<\/?(?:article|aside|br|div|h[1-6]|li|main|p|section|table|tr)\b[^>]*>/gi,
          "\n",
        )
        .replace(/<[^>]+>/g, " "),
    ),
  );
}

function attribute(attributes, name) {
  const match = attributes.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:["']([^"']+)["']|([^\\s>]+))`, "i"),
  );
  return match?.[1] || match?.[2];
}

function duckDuckGoUrl(raw) {
  try {
    const url = new URL(decodeEntities(raw), "https://duckduckgo.com");
    const target = url.searchParams.get("uddg");
    return target ? new URL(target).toString() : url.toString();
  } catch {
    return "";
  }
}

function parseDuckDuckGo(html, limit) {
  const results = [];
  const anchor =
    /<a\b([^>]*class=["'][^"']*result__a[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of String(html).matchAll(anchor)) {
    const url = duckDuckGoUrl(attribute(match[1], "href"));
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const rest = String(html).slice(match.index + match[0].length);
    const snippet = rest.match(
      /<(?:a|div)\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/i,
    )?.[1];
    results.push({
      title: htmlToText(match[2]),
      url,
      snippet: htmlToText(snippet),
    });
    if (results.length >= limit) break;
  }
  return results;
}

async function readLimited(response, maxBytes) {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("检索内容超过大小限制");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

async function responseError(response, service = "搜索服务") {
  await response.body?.cancel();
  throw new Error(`${service}返回 HTTP ${response.status}`);
}

async function directSourceError(response, kind = "网页源站") {
  await response.body?.cancel();
  const label = [401, 403].includes(response.status)
    ? `${kind}拒绝访问（HTTP ${response.status}），已跳过而不绕过访问控制`
    : `${kind}返回 HTTP ${response.status}`;
  throw new Error(label);
}

async function searchTavily(query, config) {
  const response = await fetch(
    config.tavilyBase.replace(/\/$/, "") + "/search",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.tavilyKey}`,
      },
      body: JSON.stringify({
        query,
        max_results: config.maxResults,
        search_depth: "advanced",
        include_answer: false,
        include_raw_content: false,
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
    },
  );
  if (!response.ok) return responseError(response);
  const data = await response.json();
  return (data.results || []).map((item) => ({
    title: cleanText(item.title),
    url: item.url,
    snippet: cleanText(item.content),
  }));
}

async function searchBrave(query, config) {
  const url = new URL(config.braveBase);
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(config.maxResults));
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "X-Subscription-Token": config.braveKey,
    },
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  if (!response.ok) return responseError(response);
  const data = await response.json();
  return (data.web?.results || []).map((item) => ({
    title: cleanText(item.title),
    url: item.url,
    snippet: cleanText(item.description),
  }));
}

function deepSeekEndpoint(config, path) {
  const base = config.deepseekBase
    .replace(/\/+$/, "")
    .replace(/\/v1$/i, "");
  return base + path;
}

function requireDeepSeekKey(config) {
  if (!config.deepseekKey)
    throw new Error(
      "未配置 DeepSeek 搜索密钥；请设置 DEEPSEEK_SEARCH_API_KEY，或使用官方 LLM_BASE_URL 与 LLM_API_KEY",
    );
}

async function searchDeepSeek(query, config) {
  requireDeepSeekKey(config);
  const normalizedQuery = searchQueryForProvider(query, "deepseek");
  if (!normalizedQuery) throw new Error("DeepSeek Search 检索式不能为空");
  const response = await fetch(
    deepSeekEndpoint(config, "/v1/tools/search"),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.deepseekKey}`,
      },
      body: JSON.stringify({
        query: normalizedQuery,
        count: config.maxResults,
        need_content: false,
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
    },
  );
  if (!response.ok) return responseError(response, "DeepSeek Search ");
  const data = await response.json();
  if (!Array.isArray(data.results))
    throw new Error("DeepSeek Search 响应缺少 results 数组");
  return data.results.map((item) => ({
    title: cleanText(item.title),
    url: item.url,
    snippet: cleanText(item.summary || item.snippet),
  }));
}

async function searchDuckDuckGo(query, config) {
  const url = new URL(config.duckDuckGoBase);
  url.searchParams.set("q", query);
  const response = await fetch(url, {
    headers: { "User-Agent": DEFAULT_USER_AGENT },
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  if (!response.ok) return responseError(response);
  const html = (await readLimited(response, 2_000_000)).toString("utf8");
  return parseDuckDuckGo(html, config.maxResults);
}

export async function searchWeb(query, config) {
  if (config.provider === "deepseek") return searchDeepSeek(query, config);
  if (config.provider === "tavily") {
    if (!config.tavilyKey) throw new Error("未配置 TAVILY_API_KEY");
    return searchTavily(query, config);
  }
  if (config.provider === "brave") {
    if (!config.braveKey) throw new Error("未配置 BRAVE_SEARCH_API_KEY");
    return searchBrave(query, config);
  }
  if (config.provider === "duckduckgo") return searchDuckDuckGo(query, config);
  throw new Error(`不支持的搜索服务：${config.provider}`);
}

function normalizedUrl(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()])
      if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return "";
  }
}

function sourceScore(source) {
  const text = `${source.title} ${source.snippet}`.toLowerCase();
  let score = Math.min(source.snippet.length, 500) / 500;
  if (/official|docs|documentation|官方|指南|教程|原理|综述|案例|应用|review|guide|tutorial|case study/.test(text))
    score += 2;
  if (/\.edu(?:\/|$)|\.ac\.|\.gov(?:\/|$)|opencourseware|ocw\./i.test(source.url))
    score += 1;
  if (/\.pdf(?:$|\?)/i.test(source.url)) score += 0.5;
  return score;
}

function selectSources(results, limit) {
  const unique = new Map();
  for (const result of results) {
    const url = normalizedUrl(result.url);
    if (!url || !result.title) continue;
    const previous = unique.get(url);
    const candidate = { ...result, url, score: sourceScore(result) };
    if (!previous || candidate.score > previous.score) unique.set(url, candidate);
  }
  const selected = [...unique.values()].sort((a, b) => b.score - a.score);
  return selected.slice(0, limit).map((item, index) => ({
    id: `S${index + 1}`,
    category: item.category,
    title: item.title.slice(0, 300),
    url: item.url,
    snippet: item.snippet.slice(0, 1500),
    content: "",
  }));
}

function privateIp(address) {
  let ip = address.toLowerCase().split("%")[0];
  if (ip.startsWith("::ffff:") && ip.includes(".")) ip = ip.slice(7);
  if (ip.includes(":"))
    return (
      ip === "::" ||
      ip === "::1" ||
      ip.startsWith("fc") ||
      ip.startsWith("fd") ||
      ip.startsWith("fe8") ||
      ip.startsWith("fe9") ||
      ip.startsWith("fea") ||
      ip.startsWith("feb") ||
      ip.startsWith("::ffff:127.") ||
      ip.startsWith("::ffff:10.") ||
      ip.startsWith("::ffff:192.168.")
    );
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part)))
    return true;
  return (
    parts[0] === 0 ||
    parts[0] === 10 ||
    parts[0] === 127 ||
    (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && [0, 168].includes(parts[1])) ||
    (parts[0] === 198 && [18, 19].includes(parts[1])) ||
    parts[0] >= 224
  );
}

async function publicUrl(value, allowPrivate) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("不允许的 URL 协议");
  if (url.username || url.password) throw new Error("不允许读取携带凭据的 URL");
  if (allowPrivate) return url;
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (["localhost", "localhost.localdomain"].includes(hostname.toLowerCase()))
    throw new Error("不允许读取本机地址");
  const addresses = net.isIP(hostname)
    ? [{ address: hostname }]
    : await dns.lookup(hostname, { all: true, verbatim: true });
  const blocked = addresses.filter((item) => privateIp(item.address));
  if (!addresses.length || blocked.length) {
    const resolved = addresses.map((item) => item.address).slice(0, 4).join(", ") || "无 DNS 结果";
    throw new Error(`不允许读取内网地址：${hostname} 解析为 ${resolved}；请检查代理 Fake-IP、VPN、hosts 或 DNS，不要关闭 SSRF 防护`);
  }
  return url;
}

async function fetchPublicDocument(url, config, accept = "text/html,application/pdf", options = {}) {
  let current = url;
  const isImage = options.kind === "image";
  for (let redirects = 0; redirects < 4; redirects++) {
    current = await publicUrl(current, config.allowPrivateUrls);
    const headers = {
      "User-Agent": isImage ? IMAGE_USER_AGENT : DEFAULT_USER_AGENT,
      Accept: accept,
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
    };
    // A normal referring-page header prevents false hotlink rejections. No credential,
    // proxy, paywall or access-control bypass is attempted.
    if (isImage && options.referer) headers.Referer = options.referer;
    const response = await fetch(current, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("网页重定向缺少地址");
      current = new URL(location, current).toString();
      continue;
    }
    if (!response.ok) return directSourceError(response, isImage ? "图片源站" : "网页源站");
    return response;
  }
  throw new Error("网页重定向次数过多");
}

async function pdfToText(buffer, maxPages = 12) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
  }).promise;
  try {
    let text = "";
    for (let page = 1; page <= Math.min(document.numPages, maxPages); page++) {
      const current = await document.getPage(page);
      const content = await current.getTextContent();
      text += `\n[第 ${page} 页]\n${content.items.map((item) => item.str || "").join(" ")}`;
    }
    return cleanText(text);
  } finally {
    await document.destroy();
  }
}

function pdfUrl(value) {
  try {
    return new URL(value).pathname.toLowerCase().endsWith(".pdf");
  } catch {
    return false;
  }
}

async function readDeepSeekSource(source, config) {
  requireDeepSeekKey(config);
  const url = await publicUrl(source.url, config.allowPrivateUrls);
  if (url.username || url.password)
    throw new Error("DeepSeek Fetch 不允许携带用户名或密码的 URL");
  if (url.toString().length > 8192)
    throw new Error("DeepSeek Fetch 的 URL 超过 8192 字符限制");
  const response = await fetch(deepSeekEndpoint(config, "/v1/tools/fetch"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.deepseekKey}`,
    },
    body: JSON.stringify({ url: url.toString() }),
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  if (!response.ok) return responseError(response, "DeepSeek Fetch ");
  const data = await response.json();
  if (typeof data.content !== "string")
    throw new Error("DeepSeek Fetch 响应缺少 content 正文");
  const text = cleanText(data.content);
  if (!text) throw new Error("DeepSeek Fetch 未返回网页正文");
  return text.slice(0, config.excerptChars);
}

export async function readSource(source, config) {
  // DeepSeek Fetch extracts HTML into Markdown. PDFs keep the original direct
  // download and local page parser, so PDF evidence and size limits are retained.
  if (config.provider === "deepseek" && !pdfUrl(source.url))
    return readDeepSeekSource(source, config);
  const response = await fetchPublicDocument(source.url, config);
  const contentType = response.headers.get("content-type") || "";
  const isPdf = contentType.includes("application/pdf") || pdfUrl(source.url);
  const buffer = await readLimited(response, isPdf ? 6_000_000 : 2_000_000);
  const text = isPdf
    ? await pdfToText(buffer)
    : htmlToText(buffer.toString("utf8"));
  return text.slice(0, config.excerptChars);
}

function imageCandidateUrl(raw, pageUrl) {
  try {
    const value = decodeEntities(String(raw || "")).trim();
    if (!value || /^(?:data|blob|javascript):/i.test(value)) return "";
    const url = new URL(value, pageUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

function usableImageUrl(value) {
  return !/\.(?:svg|ico)(?:$|\?)/i.test(value) &&
    !/(?:^|[\/_-])(?:logo|icon|sprite|avatar|qrcode|qr-code|tracking|pixel|spinner)(?:[\/_.-]|$)/i.test(value);
}

function imageCandidate(pageUrl, pageTitle, rawUrl, alt = "", caption = "", kind = "html") {
  const url = imageCandidateUrl(rawUrl, pageUrl);
  if (!url || !usableImageUrl(url)) return null;
  const cleanAlt = cleanText(alt).slice(0, 400);
  const cleanCaption = cleanText(caption).slice(0, 600);
  const descriptive = `${cleanAlt} ${cleanCaption}`;
  if (/(?:logo|图标|二维码|头像|广告|tracking pixel|spacer)/i.test(descriptive)) return null;
  return {
    url,
    pageUrl,
    pageTitle: cleanText(pageTitle).slice(0, 300),
    alt: cleanAlt,
    caption: cleanCaption,
    kind,
    score: (cleanCaption ? 3 : 0) + (cleanAlt ? 2 : 0) +
      (kind === "og:image" ? 1 : 0) + (kind === "original" ? 5 : 0),
  };
}

function highestResolutionSrcset(value) {
  const entries = String(value || "").split(",").map((item) => {
    const parts = item.trim().split(/\s+/);
    const descriptor = parts[1] || "1x";
    const size = Number.parseFloat(descriptor) || 1;
    const weight = /w$/i.test(descriptor) ? size : size * 1000;
    return { url: parts[0], weight };
  }).filter((item) => item.url);
  return entries.sort((a, b) => b.weight - a.weight)[0]?.url || "";
}

function mergeImageCandidates(target, candidate) {
  if (!candidate || target.some((item) => item.url === candidate.url)) return;
  target.push(candidate);
}

export function extractWebImageCandidates(html, pageUrl, limit = 8) {
  const input = String(html || "");
  const title = htmlToText(input.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const candidates = [];
  for (const match of input.matchAll(/<meta\b([^>]+)>/gi)) {
    const attributes = match[1];
    const property = attribute(attributes, "property") || attribute(attributes, "name") || "";
    if (!/^(?:og:image(?::url)?|twitter:image)$/i.test(property)) continue;
    mergeImageCandidates(candidates, imageCandidate(pageUrl, title, attribute(attributes, "content"), title, title, "og:image"));
  }
  const figureCaptions = new Map();
  for (const figure of input.matchAll(/<figure\b[^>]*>([\s\S]*?)<\/figure>/gi)) {
    const image = figure[1].match(/<img\b[^>]+>/i);
    const caption = figure[1].match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1] || "";
    if (image && caption) figureCaptions.set(figure.index + figure[0].indexOf(image[0]), htmlToText(caption));
  }
  for (const match of input.matchAll(/<a\b([^>]*)>(?:(?!<\/a>)[\s\S])*?<img\b([^>]*)>[\s\S]*?<\/a>/gi)) {
    const link = attribute(match[1], "href");
    if (!/\.(?:png|jpe?g|webp|bmp|gif)(?:$|[?#])/i.test(link || "")) continue;
    mergeImageCandidates(candidates, imageCandidate(
      pageUrl, title, link,
      attribute(match[2], "alt") || attribute(match[2], "title"), "", "original",
    ));
  }
  for (const match of input.matchAll(/<img\b([^>]+)>/gi)) {
    const attributes = match[1];
    const srcset = attribute(attributes, "srcset") || attribute(attributes, "data-srcset") || "";
    const srcsetUrl = highestResolutionSrcset(srcset);
    const rawUrl = attribute(attributes, "data-original") || attribute(attributes, "data-full") ||
      attribute(attributes, "data-large") || attribute(attributes, "data-highres") ||
      attribute(attributes, "data-zoom-image") || srcsetUrl || attribute(attributes, "data-src") ||
      attribute(attributes, "src");
    mergeImageCandidates(candidates, imageCandidate(
      pageUrl,
      title,
      rawUrl,
      attribute(attributes, "alt") || attribute(attributes, "title"),
      figureCaptions.get(match.index) || "",
      srcsetUrl || attribute(attributes, "data-original") ? "original" : "html",
    ));
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, Math.max(1, limit));
}

export function extractMarkdownImageCandidates(markdown, pageUrl, pageTitle = "", limit = 8) {
  const candidates = [];
  for (const match of String(markdown || "").matchAll(/!\[([^\]]*)\]\((?:<([^>]+)>|([^\s)]+))(?:\s+["']([^"']*)["'])?\)/g)) {
    mergeImageCandidates(candidates, imageCandidate(pageUrl, pageTitle, match[2] || match[3], match[1], match[4], "markdown"));
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, Math.max(1, limit));
}

export async function readWebImageCandidates(source, config) {
  if (config.webImages === false || !source?.url) return [];
  const candidates = extractMarkdownImageCandidates(
    source.content || source.text || "",
    source.url,
    source.title || "",
    config.webImageCandidates || 4,
  );
  try {
    const response = await fetchPublicDocument(source.url, config);
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (/^image\//.test(contentType)) {
      mergeImageCandidates(candidates, imageCandidate(source.url, source.title, response.url || source.url, source.title, source.title, "direct-image"));
    } else if (!contentType || contentType.includes("text/html") || contentType.includes("application/xhtml")) {
      const html = (await readLimited(response, 2_000_000)).toString("utf8");
      for (const candidate of extractWebImageCandidates(html, response.url || source.url, config.webImageCandidates || 8))
        mergeImageCandidates(candidates, candidate);
    } else {
      await response.body?.cancel();
    }
  } catch (error) {
    if (!candidates.length) throw error;
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, config.webImageCandidates || 4);
}

export async function downloadWebImage(candidate, config) {
  const response = await fetchPublicDocument(
    candidate.url,
    config,
    "image/webp,image/png,image/jpeg,image/gif,image/bmp,*/*;q=0.8",
    { kind: "image", referer: candidate.pageUrl || "" },
  );
  const mime = (response.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  if (!["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif", "image/bmp"].includes(mime)) {
    await response.body?.cancel();
    throw new Error("网页图片响应不是受支持的位图格式");
  }
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > (config.webImageMaxBytes || 5_000_000)) {
    await response.body?.cancel();
    throw new Error("网页图片超过大小限制");
  }
  const buffer = await readLimited(response, config.webImageMaxBytes || 5_000_000);
  if (!buffer.length) throw new Error("网页图片内容为空");
  return { buffer, mime, url: response.url || candidate.url };
}

function errorMessage(error) {
  if (error?.name === "TimeoutError") return "请求超时";
  return String(error?.message || error || "未知错误").slice(0, 240);
}

export async function researchCourse(topic, config, dependencies = {}) {
  const startedAt = new Date().toISOString();
  if (!config.enabled)
    return {
      status: "disabled",
      topic,
      startedAt,
      queries: [],
      sources: [],
      warnings: [],
      prompt: "未进行外部检索。",
    };
  const queries = buildResearchQueries(topic).map((item) => ({
    ...item,
    query: searchQueryForProvider(item.query, config.provider),
  }));
  const search = dependencies.search || ((query) => searchWeb(query, config));
  const reader = dependencies.read || ((source) => readSource(source, config));
  const settled = await Promise.allSettled(
    queries.map(async (item) => ({
      ...item,
      results: await search(item.query),
    })),
  );
  const warnings = [];
  const candidates = [];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") {
      for (const item of result.value.results || [])
        candidates.push({
          category: queries[index].category,
          query: queries[index].query,
          title: cleanText(item.title),
          url: item.url,
          snippet: cleanText(item.snippet),
        });
    } else {
      warnings.push(`${queries[index].category} 检索失败：${errorMessage(result.reason)}`);
    }
  });
  const sources = selectSources(candidates, config.maxSources);
  if (config.fetchPages) {
    await Promise.all(
      sources.map(async (source) => {
        try {
          source.content = cleanText(await reader(source));
        } catch (error) {
          warnings.push(`${source.id} 正文读取失败：${errorMessage(error)}`);
        }
      }),
    );
  }
  const prompt = sources.length
    ? sources
        .map(
          (source) =>
            `[${source.id}] 调研方向：${source.category || "direct"}\n` +
            `标题：${source.title}\nURL：${source.url}\n搜索摘要：${source.snippet || "无"}\n` +
            `正文节选：${source.content || "未读取，仅使用搜索摘要"}`,
        )
        .join("\n\n")
    : "没有获得可用的检索结果；不要虚构网页、资料或来源。";
  return {
    status: !sources.length ? "unavailable" : warnings.length ? "partial" : "ok",
    topic,
    startedAt,
    finishedAt: new Date().toISOString(),
    queries,
    sources,
    warnings: warnings.slice(0, 12),
    prompt,
  };
}
