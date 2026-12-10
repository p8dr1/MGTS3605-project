// Keep research evidence traceable without leaking session-local markers into lesson prose.
(function (root) {
  function cleanResearchNarration(value) {
    return String(value ?? "")
      .replace(/\[(?:E|R)\d+\]/gi, "")
      .replace(/[ \t]+([。，；：！？、])/g, "$1")
      .replace(/([。，；：！？、])[ \t]+/g, "$1")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  root.SJTUKnowContent = { cleanResearchNarration };
  root.REAContent = root.SJTUKnowContent;
})(globalThis);
