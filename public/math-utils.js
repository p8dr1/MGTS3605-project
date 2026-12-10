// Strip only matching outer math delimiters; preserve LaTeX within the expression.
(function (root) {
  function normalizeFormula(value) {
    let s = String(value ?? "").trim();
    const pairs = [
      ["$$", "$$"],
      ["\\[", "\\]"],
      ["\\(", "\\)"],
      ["$", "$"],
    ];
    for (let n = 0; n < 5; n++) {
      const pair = pairs.find(
        ([a, b]) =>
          s.length >= a.length + b.length && s.startsWith(a) && s.endsWith(b),
      );
      if (!pair) break;
      s = s.slice(pair[0].length, -pair[1].length).trim();
    }
    return s;
  }
  root.SJTUKnowMath = { normalizeFormula };
  root.REAMath = root.SJTUKnowMath;
})(globalThis);
