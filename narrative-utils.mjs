export const COURSEWARE_FIGURE_MARKER = "[[COURSEWARE_FIGURE]]";

const VISUAL_ANALYSIS_HEADING = /#\s*图像内容分析|##\s*(?:物体描述|损坏细节|可能原因|建议处理)\b/i;
const GENERIC_VISUAL_TEMPLATE = /图像内容分析|物体描述|损坏细节|建议处理/;

/** Keep source text, but never pass a previous model's visual notes through as course evidence. */
export function cleanEvidenceText(value, limit = 6000) {
  let text = String(value ?? "").replace(/\r/g, "");
  const analysisStart = text.search(VISUAL_ANALYSIS_HEADING);
  if (analysisStart >= 0) text = text.slice(0, analysisStart);
  text = text.replace(/={3,}/g, " ");
  text = text.split("\n").map((line) => {
    const designators = line.match(/\b[A-Z]{1,4}\d{2,}[A-Z]?(?=\s|Figure|$)/gi) || [];
    return designators.length >= 3
      ? line.replace(/\b[A-Z]{1,4}\d{2,}[A-Z]?(?=\s|Figure|$)/gi, " ")
      : line;
  }).join("\n");
  return text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, limit);
}

export function cleanFigureTitle(value, limit = 180) {
  return cleanEvidenceText(value, 500)
    .replace(/^[-#\s]+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function figureNumber(value) {
  return String(value || "").replace(/[–—.]/g, "-");
}

/** A figure number is displayed only when both the model caption and real source text support it. */
export function verifiedFigureNumber(caption, evidence) {
  const title = cleanFigureTitle(caption);
  const captionNumbers = [...title.matchAll(/(?:图|Figure|Fig\.?)\s*(\d+(?:[-–—.]\d+)*)/gi)]
    .map((match) => figureNumber(match[1]));
  if (!captionNumbers.length) return "";
  const sourceText = (Array.isArray(evidence) ? evidence : [])
    .map((item) => cleanEvidenceText(item?.text ?? item, 12000)).join("\n");
  const sourceNumbers = new Set([...sourceText.matchAll(/(?:图|Figure|Fig\.?)\s*(\d+(?:[-–—.]\d+)*)/gi)]
    .map((match) => figureNumber(match[1])));
  return captionNumbers.find((number) => sourceNumbers.has(number)) || "";
}

export function figureSourceLabel({ fileName, pageNumber, caption, evidence }) {
  const name = cleanFigureTitle(fileName, 240) || "课程资料";
  const number = verifiedFigureNumber(caption, evidence);
  return number
    ? `《${name}》中的原图 ${number}`
    : `《${name}》第 ${Number(pageNumber) || 1} 页图片`;
}

export function validIntegratedNarration(value) {
  const narration = String(value ?? "").trim();
  const markers = narration.split(COURSEWARE_FIGURE_MARKER).length - 1;
  if (markers !== 1 || narration.length < 100 || narration.length > 12000) return "";
  if (VISUAL_ANALYSIS_HEADING.test(narration) || GENERIC_VISUAL_TEMPLATE.test(narration)) return "";
  if (/[\[【]\s*(?:S|P|E|R)\d+\s*[\]】]/m.test(narration)) return "";
  if (/(?:^|[\s，。；：、])(?:S|P|E)\d+\b/m.test(narration)) return "";
  // R1 is also a legitimate resistor designator. Reject it only in an explicit citation context.
  if (/(?:^|[\s，。；：、])R\d+\s*(?:认为|指出|给出|显示|表明|原文|资料|研究|来源|证据|提到|称|说明)/m.test(narration)) return "";
  if (!narration.split(COURSEWARE_FIGURE_MARKER).every((part) => part.trim().length >= 30)) return "";
  return narration;
}

export function narrationWithoutFigure(narration, label = "这幅课件原图") {
  return String(narration || "")
    // A marker on its own line only positions the figure; it is not a sentence.
    // Removing it avoids a duplicate "这幅课件原图" paragraph when the asset is deleted.
    .replace(new RegExp(`(^|\\n)[ \\t]*${COURSEWARE_FIGURE_MARKER.replace(/[[\]]/g, "\\$&")}[ \\t]*(?=\\n|$)`, "g"), "$1")
    .split(COURSEWARE_FIGURE_MARKER)
    .join(label)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const COURSEWARE_POINTER = /课件《[^》]{1,240}》第\s*\d+\s*页(?:\s*[（(]原文图\s*\d+(?:[-–—.]\d+)*[）)])?/g;
const VISUAL_DEICTIC = /图中|图里|图上|如图|见图|下图|上图|这幅图|这张图|该图|这幅课件原图|这幅网页资料原图|课件原图|网页资料原图|图所示|图可见|图中可|(?<!原文)图\s*\d+(?:[-–—.]\d+)*/i;

/** A precise course/page pointer is valid; an isolated “图中” or “图 2” is not. */
export function hasUnanchoredFigureReference(value) {
  const text = String(value || "").replace(COURSEWARE_POINTER, "");
  return VISUAL_DEICTIC.test(text);
}

function sourceFigureNumbers(evidence) {
  const text = (Array.isArray(evidence) ? evidence : [])
    .map((item) => cleanEvidenceText(item?.text || item?.content || item?.snippet, 12000)).join("\n");
  return [...new Set([...text.matchAll(/(?:图|Figure|Fig\.?)\s*(\d+(?:[-–—.]\d+)*)/gi)]
    .map((match) => figureNumber(match[1])))];
}

/** Use only real PDF/courseware evidence. A number is named only when the page has one unambiguous figure number. */
export function coursewareSourcePointer(evidence) {
  const entries = (Array.isArray(evidence) ? evidence : []).filter((item) =>
    item?.fileName && Number.isInteger(Number(item.pageNumber)) && Number(item.pageNumber) > 0 &&
    (!item.kind || item.kind === "pdf"));
  if (!entries.length) return "";
  const primary = entries.find((item) => item.evidenceRole === "primary") || entries[0];
  const samePage = entries.filter((item) => item.fileName === primary.fileName && Number(item.pageNumber) === Number(primary.pageNumber));
  const numbers = sourceFigureNumbers(samePage);
  const suffix = numbers.length === 1 ? `（原文图 ${numbers[0]}）` : "";
  return `课件《${cleanFigureTitle(primary.fileName, 240)}》第 ${Number(primary.pageNumber)} 页${suffix}`;
}

/** Deterministic safety net used when the writing model cannot repair a dangling visual reference. */
export function anchorFigureReferences(value, pointer = "") {
  let text = String(value || "").trim();
  if (!text) return text;
  if (pointer) {
    text = text
      .replace(/这幅(?:课件|网页资料)原图|(?:课件|网页资料)原图/g, pointer)
      .replace(/如(?:下|上)?图(?:所示|中)?/g, `如${pointer}所示`)
      .replace(/(?:参见|详见|见)图\s*\d*(?:[-–—.]\d+)*/g, `参见${pointer}`)
      .replace(/(?:这幅|这张|该|下|上)?图(?:中|里|上)/g, `${pointer}中`)
      .replace(/(?<!原文)图\s*\d+(?:[-–—.]\d+)*/g, pointer);
  } else {
    text = text
      .replace(/这幅(?:课件|网页资料)原图|(?:课件|网页资料)原图/g, "相关文字资料")
      .replace(/如(?:下|上)?图(?:所示|中)?/g, "按这一分析")
      .replace(/(?:参见|详见|见)图\s*\d*(?:[-–—.]\d+)*/g, "参见相关文字资料")
      .replace(/(?:这幅|这张|该|下|上)?图(?:中|里|上)/g, "这一分析中")
      .replace(/(?<!原文)图\s*\d+(?:[-–—.]\d+)*/g, "相关文字资料");
  }
  return text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export function validTextOnlyNarration(value) {
  const text = String(value || "").trim();
  if (text.length < 20 || text.length > 12000 || text.includes(COURSEWARE_FIGURE_MARKER)) return "";
  if (hasUnanchoredFigureReference(text)) return "";
  if (VISUAL_ANALYSIS_HEADING.test(text) || GENERIC_VISUAL_TEMPLATE.test(text)) return "";
  return text;
}
