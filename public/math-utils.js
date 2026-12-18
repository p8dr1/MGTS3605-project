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
  // Only infer math in quiz prose. Filenames, excerpts and student input stay untouched.
  function legacyExpression(raw) {
    const s = raw.replace(/[＝＋－＜＞]/g, c => c.normalize("NFKC")).replace(/−/g, "-");
    const latex = /\\(?:d?frac|sqrt|sum|int|left|alpha|beta|gamma|delta|Delta|theta|sigma|mu|pi|times|leq?|geq?|neq|infty|partial|hat|bar|log|ln|mathbf|mathrm)\b/.test(s);
    const variable = /[a-zA-Zα-ωΑ-Ω](?:[_^](?:\{[^{}]+\}|[a-zA-Z0-9]))(?![a-zA-Z_])/.test(s);
    const relation = /[=<>≤≥≠≈]/.test(s) && /[A-Za-zα-ωΑ-Ω]/.test(s);
    if (!latex && !variable && !relation) return null;
    if (!latex && (/[A-Za-z]{3,}/.test(s.replace(/\b(?:log|ln|sin|cos|tan|exp|max|min)\b/g,"")) || /[A-Za-z]{2,}_/.test(s))) return null;
    if (/[<>]/.test(s) && /^(<|.*>$)/.test(s)) return null;
    // Convert only an unambiguous grouped quotient. Never rewrite a chain like a/b/c.
    const fraction = side => {
      const m = /^(\(.+\)|\[.+\])\s*\/\s*([a-zA-Z](?:_\w)?|\d+)$/.exec(side.trim());
      if (!m || side.includes("\\") || side.indexOf("/")!==side.lastIndexOf("/")) return side;
      let depth=0;
      for (let i=0;i<m[1].length-1;i++) {
        if ("([".includes(m[1][i])) depth++;
        if (")]".includes(m[1][i])) depth--;
        if (depth<=0) return side;
      }
      return "\\frac{"+m[1].slice(1,-1)+"}{"+m[2]+"}";
    };
    return latex ? s : s.split("=").map(fraction).join("=");
  }

  function quizParts(value) {
    const text = String(value ?? "").replace(/\r\n?/g,"\n");
    const parts = [];
    const plain = s => { if (s) parts.push({text:s}); };
    const math = (source,tex,display) => parts.push({text:source,tex,display:display || tex.length>=34});
    const delimiters = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$])\$(?!\$)([^$\n]+?)\$(?!\$)/g;
    const numbered = /[（(]1[）)]/.test(text) && /[（(]2[）)]/.test(text);
    function prose(s) {
      if (numbered) s=s.replace(/([。！？：；，:;?!][\t ]*|[\u4e00-\u9fff][\t ]+)(?=[（(]\d{1,2}[）)])/g, mark=>mark.trim()+"\n");
      let cursor=0;
      // Read the entire expression before deciding whether it's mathematical.
      for (const match of s.matchAll(/(?:[A-Za-zα-ωΑ-Ω0-9{}()[\]\\_^+＋=＝<>＜＞≤≥≈≠*/|×÷·−－ \t-]|\.(?=\d))+/g)) {
        const chunk = match[0], raw=chunk.trim();
        if (!raw || raw.length>600 || /^\.[a-z]{2,5}\b/i.test(s.slice(match.index+chunk.length))) continue;
        const tex=legacyExpression(raw);
        if (!tex) continue;
        const start=match.index+chunk.indexOf(raw);
        plain(s.slice(cursor,start));
        math(raw,tex,false);
        cursor=start+raw.length;
      }
      plain(s.slice(cursor));
    }
    let cursor=0;
    for(const match of text.matchAll(delimiters)) {
      const raw=match.slice(1).find(x=>x!==undefined);
      if(match[4] && /^\s*\d[\d,.]*\s*[\u4e00-\u9fff]/.test(raw)) continue;
      prose(text.slice(cursor,match.index));
      const tex=raw.includes("\\begin{") ? raw.trim() : raw.trim().replace(/\\\\(?=[a-zA-Z]+)/g,"\\");
      math(match[0],tex,match[1]!==undefined || match[2]!==undefined);
      cursor=match.index+match[0].length;
    }
    prose(text.slice(cursor));
    return parts;
  }
  root.SJTUKnowMath = { normalizeFormula, quizParts };
  root.REAMath = root.SJTUKnowMath;
})(globalThis);
