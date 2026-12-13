import path from "node:path";

export const NATIVE_COURSEWARE_FORMATS = new Set([
  "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "csv", "tsv",
  "txt", "md", "markdown", "json", "xml", "html", "htm", "rtf", "epub",
  "png", "jpg", "jpeg", "webp", "bmp", "gif", "tif", "tiff",
]);

export const TEXT_COURSEWARE_FORMATS = new Set([
  "txt", "md", "markdown", "json", "jsonl", "xml", "html", "htm", "css",
  "csv", "tsv", "log", "tex", "yaml", "yml", "toml", "ini", "cfg", "sql",
  "py", "js", "mjs", "cjs", "ts", "tsx", "jsx", "java", "c", "h", "cpp",
  "hpp", "cs", "go", "rs", "php", "rb", "swift", "kt", "sh", "bash",
  "bat", "ps1", "r", "m", "scala", "lua", "pl", "vue", "svelte",
]);

export const IMAGE_COURSEWARE_FORMATS = new Set([
  "png", "jpg", "jpeg", "webp", "bmp", "gif", "tif", "tiff",
]);

export const OFFICE_VISUAL_FORMATS = new Set([
  "doc", "docx", "ppt", "pptx", "xls", "xlsx", "rtf", "odt", "ods", "odp",
]);

const BLOCKED_BINARY_FORMATS = new Set([
  "exe", "dll", "com", "msi", "dmg", "pkg", "app", "so", "dylib", "bin",
  "zip", "rar", "7z", "gz", "tar", "iso", "apk", "ipa", "jar",
]);

export function coursewareExtension(name) {
  return path.extname(String(name || "")).slice(1).toLowerCase() || "unknown";
}

export function coursewareKind(name) {
  const format = coursewareExtension(name);
  if (BLOCKED_BINARY_FORMATS.has(format)) return "blocked";
  if (IMAGE_COURSEWARE_FORMATS.has(format)) return "image";
  if (OFFICE_VISUAL_FORMATS.has(format) || format === "pdf") return "paged";
  if (NATIVE_COURSEWARE_FORMATS.has(format)) return "document";
  if (TEXT_COURSEWARE_FORMATS.has(format)) return "text";
  return "unknown";
}

// The picker is intentionally unrestricted. Unknown formats are inspected as UTF-8
// text after streaming; binary/executable/archive formats are rejected without execution.
export function coursewareAccept(name) {
  return coursewareKind(name) !== "blocked";
}

export function isNativeCourseware(name) {
  return NATIVE_COURSEWARE_FORMATS.has(coursewareExtension(name));
}

export function isImageCourseware(name) {
  return IMAGE_COURSEWARE_FORMATS.has(coursewareExtension(name));
}

export function needsTextNormalization(name) {
  return !isNativeCourseware(name) && coursewareAccept(name);
}

export function coursewareFormatLabel(name) {
  const format = coursewareExtension(name);
  return format === "unknown" ? "未知格式" : format.toUpperCase();
}
