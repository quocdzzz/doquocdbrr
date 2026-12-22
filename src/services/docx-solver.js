import path from "node:path";
import JSZip from "jszip";
import { askGeminiMultimodalJson, HOMEWORK_GEMINI_MODELS } from "./gemini.js";

const IMAGE_MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export function encodeXmlEntities(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Parses word/_rels/document.xml.rels -> Map<rId, "word/media/..."> */
export function parseRels(relsXml) {
  const map = new Map();
  if (!relsXml) return map;
  const relRegex = /<Relationship\b([^>]*?)\/?>/g;
  let m;
  while ((m = relRegex.exec(relsXml)) !== null) {
    const attrs = m[1];
    const id = /\bId="([^"]+)"/.exec(attrs)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(attrs)?.[1];
    if (!id || !target) continue;
    const clean = target.replace(/^\/+/, "").replace(/^\.\.\//, "");
    const normalized = clean.startsWith("word/") ? clean : `word/${clean}`;
    map.set(id, normalized);
  }
  return map;
}

/** Finds outermost <w:p>...</w:p> blocks in document.xml in exact document order. */
export function findParagraphRanges(documentXml) {
  const ranges = [];
  const tagRegex = /<(\/?)w:p(?=[\s>/])[^>]*(\/?)>/g;
  let depth = 0;
  let start = -1;
  let m;
  while ((m = tagRegex.exec(documentXml)) !== null) {
    const isClosing = m[1] === "/";
    const isSelfClosing = m[2] === "/";
    if (isSelfClosing) {
      if (depth === 0) {
        ranges.push({ start: m.index, end: m.index + m[0].length });
      }
      continue;
    }
    if (!isClosing) {
      if (depth === 0) start = m.index;
      depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) {
        ranges.push({ start, end: m.index + m[0].length });
        start = -1;
      }
    }
  }
  return ranges;
}

/** Computes table row/col metadata for each paragraph range if inside <w:tbl>. */
function computeTableContext(documentXml, ranges) {
  const rowRanges = [];
  const trRegex = /<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g;
  let tr;
  let rowIdx = 0;
  while ((tr = trRegex.exec(documentXml)) !== null) {
    const trStart = tr.index;
    const trEnd = trStart + tr[0].length;
    const cells = [];
    const tcRegex = /<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g;
    let tc;
    let colIdx = 0;
    while ((tc = tcRegex.exec(tr[0])) !== null) {
      cells.push({
        colIdx: colIdx++,
        start: trStart + tc.index,
        end: trStart + tc.index + tc[0].length,
      });
    }
    rowRanges.push({ rowIdx: rowIdx++, start: trStart, end: trEnd, cells });
  }

  let rPtr = 0;
  return ranges.map((r) => {
    while (rPtr < rowRanges.length && rowRanges[rPtr].end <= r.start) rPtr++;
    const row = rowRanges[rPtr];
    if (!row || r.start < row.start || r.end > row.end) return null;
    const cell = row.cells.find((c) => r.start >= c.start && r.end <= c.end);
    return cell ? { rowIdx: row.rowIdx, colIdx: cell.colIdx } : null;
  });
}

/** Extracts readable math text from an Office Math (<m:oMath>) XML fragment. */
export function ommlToText(ommlXml) {
  let xml = String(ommlXml || "");
  if (!xml) return "";

  const extractTagInner = (str, tag) => {
    const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(str);
    return m ? m[1] : "";
  };

  // Iteratively collapse innermost structured math nodes from inside out
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;

    // Fractions: <m:f>...<m:num>A</m:num><m:den>B</m:den></m:f> -> (A)/(B)
    xml = xml.replace(/<m:f\b[^>]*>((?:(?!<m:f\b)[\s\S])*?)<\/m:f>/g, (_, inner) => {
      changed = true;
      const num = ommlToPlain(extractTagInner(inner, "m:num"));
      const den = ommlToPlain(extractTagInner(inner, "m:den"));
      return `<m:t>(${num})/(${den})</m:t>`;
    });

    // Radicals: <m:rad>...<m:deg>n</m:deg><m:e>x</m:e></m:rad> -> √(x) or căn bậc n(x)
    xml = xml.replace(/<m:rad\b[^>]*>((?:(?!<m:rad\b)[\s\S])*?)<\/m:rad>/g, (_, inner) => {
      changed = true;
      const deg = ommlToPlain(extractTagInner(inner, "m:deg")).trim();
      const base = ommlToPlain(extractTagInner(inner, "m:e"));
      return `<m:t>${deg && deg !== "2" ? `căn[${deg}](${base})` : `√(${base})`}</m:t>`;
    });

    // Sub-superscripts: <m:sSubSup>
    xml = xml.replace(/<m:sSubSup\b[^>]*>((?:(?!<m:sSubSup\b)[\s\S])*?)<\/m:sSubSup>/g, (_, inner) => {
      changed = true;
      const base = ommlToPlain(extractTagInner(inner, "m:e"));
      const sub = ommlToPlain(extractTagInner(inner, "m:sub"));
      const sup = ommlToPlain(extractTagInner(inner, "m:sup"));
      return `<m:t>${base}_(${sub})^(${sup})</m:t>`;
    });

    // Superscripts: <m:sSup>
    xml = xml.replace(/<m:sSup\b[^>]*>((?:(?!<m:sSup\b)[\s\S])*?)<\/m:sSup>/g, (_, inner) => {
      changed = true;
      const base = ommlToPlain(extractTagInner(inner, "m:e"));
      const sup = ommlToPlain(extractTagInner(inner, "m:sup"));
      return `<m:t>${base}^(${sup})</m:t>`;
    });

    // Subscripts: <m:sSub>
    xml = xml.replace(/<m:sSub\b[^>]*>((?:(?!<m:sSub\b)[\s\S])*?)<\/m:sSub>/g, (_, inner) => {
      changed = true;
      const base = ommlToPlain(extractTagInner(inner, "m:e"));
      const sub = ommlToPlain(extractTagInner(inner, "m:sub"));
      return `<m:t>${base}_(${sub})</m:t>`;
    });

    // N-ary (integrals, sums, products): <m:nary>
    xml = xml.replace(/<m:nary\b[^>]*>((?:(?!<m:nary\b)[\s\S])*?)<\/m:nary>/g, (_, inner) => {
      changed = true;
      const chr = /<m:chr\b[^>]*m:val="([^"]+)"/.exec(inner)?.[1] || "∑";
      const sub = ommlToPlain(extractTagInner(inner, "m:sub"));
      const sup = ommlToPlain(extractTagInner(inner, "m:sup"));
      const e = ommlToPlain(extractTagInner(inner, "m:e"));
      const bounds = sub || sup ? `[${sub}→${sup}]` : "";
      return `<m:t>${chr}${bounds}(${e})</m:t>`;
    });

    if (!changed) break;
  }

  return ommlToPlain(xml);
}

function ommlToPlain(fragment) {
  let out = "";
  const re = /<m:t(?:\s+[^>]*)?>([\s\S]*?)<\/m:t>|<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/g;
  let m;
  while ((m = re.exec(fragment)) !== null) {
    out += decodeXmlEntities(m[1] !== undefined ? m[1] : m[2]);
  }
  return out;
}

/** Extracts plain text and image rIds from a single <w:p>...</w:p> XML string. */
export function extractParagraphContent(pXml) {
  // Pre-convert <m:oMath>...</m:oMath> blocks so fractions, powers, roots are preserved accurately
  const normalizedXml = String(pXml || "").replace(/<m:oMath\b[^>]*>[\s\S]*?<\/m:oMath>/g, (omml) => {
    const mathText = ommlToText(omml);
    return mathText ? `<w:t xml:space="preserve">${encodeXmlEntities(mathText)}</w:t>` : "";
  });

  let text = "";
  const tokenRegex = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<m:t(?:\s+[^>]*)?>([\s\S]*?)<\/m:t>|<w:tab\s*\/>|<w:br\b[^>]*\/>/g;
  let m;
  while ((m = tokenRegex.exec(normalizedXml)) !== null) {
    if (m[1] !== undefined) text += decodeXmlEntities(m[1]);
    else if (m[2] !== undefined) text += decodeXmlEntities(m[2]);
    else if (m[0].startsWith("<w:tab")) text += "\t";
    else text += "\n";
  }

  const rIds = [];
  const imgRegex = /(?:<a:blip\b[^>]*\br:embed="([^"]+)"|<v:imagedata\b[^>]*\br:id="([^"]+)")/g;
  let im;
  while ((im = imgRegex.exec(normalizedXml)) !== null) {
    const rId = im[1] || im[2];
    if (rId && !rIds.includes(rId)) rIds.push(rId);
  }
  return { text: text.replace(/\u00A0/g, " "), rIds };
}

/** Adds or sets <w:highlight w:val="yellow"/> inside a single <w:r>...</w:r> XML string. */
export function highlightRunXml(rXml) {
  if (!/<(?:w|m):t[\s>]/.test(rXml)) return rXml;
  const rPrMatch = /<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/.exec(rXml);
  if (rPrMatch) {
    const inner = rPrMatch[1];
    let updatedInner;
    if (/<w:highlight\b[^>]*\/?>/.test(inner)) {
      updatedInner = inner.replace(/<w:highlight\b[^>]*\/?>/, '<w:highlight w:val="yellow"/>');
    } else {
      updatedInner = `${inner}<w:highlight w:val="yellow"/>`;
    }
    return rXml.slice(0, rPrMatch.index) + `<w:rPr>${updatedInner}</w:rPr>` + rXml.slice(rPrMatch.index + rPrMatch[0].length);
  }
  if (/<w:rPr\s*\/>/.test(rXml)) {
    return rXml.replace(/<w:rPr\s*\/>/, '<w:rPr><w:highlight w:val="yellow"/></w:rPr>');
  }
  return rXml.replace(/^<w:r(?:\s+[^>]*)?>/, (open) => `${open}<w:rPr><w:highlight w:val="yellow"/></w:rPr>`);
}

function buildRunWithText(openTag, rPrXml, text, highlight) {
  const baseRPr = rPrXml || "";
  let finalRPr = baseRPr;
  if (highlight) {
    if (finalRPr) {
      if (/<w:highlight\b[^>]*\/?>/.test(finalRPr)) {
        finalRPr = finalRPr.replace(/<w:highlight\b[^>]*\/?>/, '<w:highlight w:val="yellow"/>');
      } else if (/<w:rPr\s*\/>/.test(finalRPr)) {
        finalRPr = '<w:rPr><w:highlight w:val="yellow"/></w:rPr>';
      } else {
        finalRPr = finalRPr.replace(/<\/w:rPr>$/, '<w:highlight w:val="yellow"/></w:rPr>');
      }
    } else {
      finalRPr = '<w:rPr><w:highlight w:val="yellow"/></w:rPr>';
    }
  }
  const spaceAttr = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : "";
  return `${openTag}${finalRPr}<w:t${spaceAttr}>${encodeXmlEntities(text)}</w:t></w:r>`;
}

/** Highlights all text runs inside a <w:p>...</w:p>. */
export function highlightFullParagraph(pXml) {
  return pXml.replace(/<w:r(?:\s+[^>]*)?>[\s\S]*?<\/w:r>/g, (rXml) => highlightRunXml(rXml));
}

/** Highlights a specific [targetStart, targetEnd) character range inside a <w:p>...</w:p>. */
export function highlightSpanInParagraph(pXml, targetStart, targetEnd) {
  if (targetStart < 0 || targetEnd <= targetStart) return pXml;
  let pos = 0;
  return pXml.replace(/<w:r(?:\s+[^>]*)?>[\s\S]*?<\/w:r>/g, (rXml) => {
    const tMatch = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/.exec(rXml);
    const hasTabOrBr = /<w:tab\s*\/>|<w:br\b[^>]*\/>/.test(rXml);
    const mMatch = /<m:t(?:\s+[^>]*)?>([\s\S]*?)<\/m:t>/.exec(rXml);

    if (!tMatch && !hasTabOrBr && !mMatch) return rXml;

    // For simple single-<w:t> runs, we can split cleanly at exact character offsets
    const tMatches = rXml.match(/<w:t(?:\s+[^>]*)?>[\s\S]*?<\/w:t>/g);
    if (tMatch && tMatches?.length === 1 && !hasTabOrBr) {
      const decoded = decodeXmlEntities(tMatch[1]).replace(/\u00A0/g, " ");
      const runStart = pos;
      const runEnd = pos + decoded.length;
      pos = runEnd;

      if (runEnd <= targetStart || runStart >= targetEnd) return rXml;
      if (runStart >= targetStart && runEnd <= targetEnd) return highlightRunXml(rXml);

      const openTag = /^<w:r(?:\s+[^>]*)?>/.exec(rXml)[0];
      const rPrXml = /<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>|<w:rPr\s*\/>/.exec(rXml)?.[0] || "";
      const localStart = Math.max(0, targetStart - runStart);
      const localEnd = Math.min(decoded.length, targetEnd - runStart);

      const parts = [];
      if (localStart > 0) parts.push(buildRunWithText(openTag, rPrXml, decoded.slice(0, localStart), false));
      parts.push(buildRunWithText(openTag, rPrXml, decoded.slice(localStart, localEnd), true));
      if (localEnd < decoded.length) parts.push(buildRunWithText(openTag, rPrXml, decoded.slice(localEnd), false));
      return parts.join("");
    }

    // Fallback for complex runs (multiple <w:t>, <m:t>, <w:tab/>)
    const { text: runText } = extractParagraphContent(rXml);
    const runStart = pos;
    const runEnd = pos + runText.length;
    pos = runEnd;
    if (runEnd > targetStart && runStart < targetEnd) return highlightRunXml(rXml);
    return rXml;
  });
}

/** Appends a yellow-highlighted text run at the end of a <w:p>...</w:p>. */
export function appendHighlightedTextToParagraph(pXml, text) {
  const runs = buildFormattedRuns(latexToReadableText(text), '<w:highlight w:val="yellow"/>');
  if (/<\/w:p>$/.test(pXml)) return pXml.replace(/<\/w:p>$/, `${runs}</w:p>`);
  return pXml;
}

/** Converts raw LaTeX math/text expressions ($...$, $$...$$, \frac, \sqrt, \vec, \text, etc.) into clean Unicode math text. */
export function latexToReadableText(input) {
  let s = String(input || "");
  if (!s) return "";

  const SUP_MAP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "n": "ⁿ" };
  const SUB_MAP = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉" };

  const convertFragment = (expr) => {
    let t = String(expr || "");

    // Environments: cases, matrices (before spacing cleanup so \\ linebreaks stay intact)
    t = t.replace(/\\begin\{cases\}([\s\S]*?)\\end\{cases\}/g, (_, body) =>
      `{ ${body.replace(/\\\\/g, " ; ").replace(/&/g, " ").trim()} }`,
    );
    t = t.replace(/\\begin\{(?:p|b|v)?matrix\}([\s\S]*?)\\end\{(?:p|b|v)?matrix\}/g, (_, body) =>
      `[ ${body.replace(/\\\\/g, " ; ").replace(/&/g, ", ").trim()} ]`,
    );

    // Spacing & delimiter sizing commands
    t = t.replace(/\\(?:left|right|big|Big|bigg|Bigg)\s*([()[\]|.]|\\\{|\\\})?/g, (_, d) => {
      if (!d || d === ".") return "";
      if (d === "\\{") return "{";
      if (d === "\\}") return "}";
      return d;
    });
    t = t.replace(/\\(?:quad|qquad|,|;|!|:|\s)/g, " ");

    // Text wrappers & blackboard bold sets
    t = t.replace(/\\mathbb\s*\{([RNZQC])\}/g, (_, ch) => ({ R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ" }[ch] || ch));
    for (let i = 0; i < 4; i++) {
      t = t.replace(/\\(?:text|mathrm|mathbf|mathit|mathsf|mathcal|textbf|textit|operatorname)\s*\{([^{}]*)\}/g, "$1");
    }

    // Vectors, hats, bars, dots, abs
    t = t.replace(/\\vec\s*\{([^{}]+)\}/g, (_, v) => `${v.trim()}\u20D7`);
    t = t.replace(/\\widehat\s*\{([^{}]+)\}/g, (_, v) => `∠${v.trim()}`);
    t = t.replace(/\\(?:overline|bar|tilde|hat|dot|ddot)\s*\{([^{}]+)\}/g, "$1");
    t = t.replace(/\\binom\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "C($1, $2)");

    // Fractions & roots from innermost out
    const wrapIfComplex = (part) => {
      const p = part.trim();
      if (!p) return "0";
      return /[+\-*/\s]/.test(p) ? `(${p})` : p;
    };
    for (let i = 0; i < 6; i++) {
      const prev = t;
      t = t.replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, (_, num, den) => `${wrapIfComplex(num)}/${wrapIfComplex(den)}`);
      t = t.replace(/\\sqrt\s*\[([^\]]+)\]\s*\{([^{}]+)\}/g, (_, deg, body) => `căn[${deg.trim()}](${body.trim()})`);
      t = t.replace(/\\sqrt\s*\{([^{}]+)\}/g, (_, body) => `√(${body.trim()})`);
      if (t === prev) break;
    }

    // Greek letters, operators & symbols
    const symbols = [
      [/\\Delta\b/g, "Δ"], [/\\alpha\b/g, "α"], [/\\beta\b/g, "β"], [/\\gamma\b/g, "γ"],
      [/\\theta\b/g, "θ"], [/\\varphi\b/g, "φ"], [/\\phi\b/g, "φ"], [/\\omega\b/g, "ω"],
      [/\\Omega\b/g, "Ω"], [/\\pi\b/g, "π"], [/\\mu\b/g, "μ"], [/\\lambda\b/g, "λ"],
      [/\\rho\b/g, "ρ"], [/\\sigma\b/g, "σ"], [/\\tau\b/g, "τ"], [/\\varepsilon\b/g, "ε"],
      [/\\epsilon\b/g, "ε"], [/\\eta\b/g, "η"], [/\\nu\b/g, "ν"],
      [/\\sum\b/g, "∑"], [/\\prod\b/g, "∏"], [/\\int\b/g, "∫"], [/\\infty\b/g, "∞"], [/\\partial\b/g, "∂"],
      [/\\cdot\b/g, "·"], [/\\times\b/g, "×"], [/\\div\b/g, "÷"], [/\\pm\b/g, "±"], [/\\mp\b/g, "∓"],
      [/\\leq?\b/g, "≤"], [/\\geq?\b/g, "≥"], [/\\neq?\b/g, "≠"], [/\\approx\b/g, "≈"], [/\\equiv\b/g, "≡"], [/\\sim\b/g, "∼"],
      [/\\implies\b|\\Rightarrow\b/g, "⇒"], [/\\iff\b|\\Leftrightarrow\b/g, "⇔"],
      [/\\to\b|\\rightarrow\b/g, "→"], [/\\leftarrow\b/g, "←"],
      [/\\in\b/g, "∈"], [/\\notin\b/g, "∉"], [/\\subset\b/g, "⊂"], [/\\cup\b/g, "∪"], [/\\cap\b/g, "∩"],
      [/\\forall\b/g, "∀"], [/\\exists\b/g, "∃"], [/\\emptyset\b/g, "∅"],
      [/\\therefore\b/g, "∴"], [/\\because\b/g, "∵"], [/\\propto\b/g, "∝"],
      [/\\cong\b/g, "≅"], [/\\simeq\b/g, "≃"], [/\\rightleftharpoons\b/g, "⇌"],
      [/\\uparrow\b/g, "↑"], [/\\downarrow\b/g, "↓"],
      [/\\(?:l|c|v|d)?dots\b/g, "..."], [/\\degree\b/g, "°"], [/\\hbar\b/g, "ℏ"],
      [/\\xrightarrow\s*\{([^{}]*)\}/g, "→($1)"], [/\\xleftarrow\s*\{([^{}]*)\}/g, "←($1)"],
      [/\\pmod\s*\{([^{}]*)\}/g, "(mod $1)"], [/\\bmod\b/g, "mod"],
      [/\^\\circ\b|\\circ\b/g, "°"], [/\\angle\b/g, "∠"], [/\\perp\b/g, "⊥"], [/\\parallel\b/g, "∥"], [/\\triangle\b/g, "Δ"],
      [/\\(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|log|ln|lg|lim|max|min|exp|det|gcd)\b/g, "$1"],
      [/\\%/g, "%"],
    ];
    for (const [re, rep] of symbols) t = t.replace(re, rep);

    // Superscripts ^{...} or ^x
    t = t.replace(/\^\{([^{}]+)\}/g, (_, exp) => {
      const e = exp.trim();
      if (/^[0-9+-n]+$/.test(e)) return [...e].map((c) => SUP_MAP[c] || c).join("");
      return `^(${e})`;
    });
    t = t.replace(/\^([0-9n])/g, (_, ch) => SUP_MAP[ch] || `^${ch}`);

    // Subscripts _{...} or _x
    t = t.replace(/_\{([^{}]+)\}/g, (_, sub) => {
      const sb = sub.trim();
      if (/^[0-9]+$/.test(sb)) return [...sb].map((c) => SUB_MAP[c] || c).join("");
      return /\s/.test(sb) ? `_(${sb})` : `_${sb}`;
    });
    t = t.replace(/_([0-9])/g, (_, ch) => SUB_MAP[ch] || `_${ch}`);

    // Remove stray grouping braces around simple tokens
    for (let i = 0; i < 3; i++) {
      t = t.replace(/\{([^{}]*)\}/g, "$1");
    }

    return t.replace(/[ \t]{2,}/g, " ").trim();
  };

  // Convert $$...$$, \[...\], \(...\), and $...$ math blocks
  s = s.replace(/\$\$([\s\S]*?)\$\$/g, (_, inner) => convertFragment(inner));
  s = s.replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => convertFragment(inner));
  s = s.replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => convertFragment(inner));
  s = s.replace(/\$([^$\n]+?)\$/g, (_, inner) => convertFragment(inner));

  // Catch any un-delimited LaTeX commands if AI forgot $...$
  if (/\\(?:frac|dfrac|tfrac|sqrt|vec|text|mathrm|mathbf|mathbb|begin|binom|Delta|implies|cdot|times|leq|geq|neq|sum|int|lim|sin|cos|tan|log|ln|rightleftharpoons)\b/.test(s)) {
    s = convertFragment(s);
  }

  return s;
}

/**
 * Splits a text line into Word <w:r> runs, converting math subscripts (a_M, f_ms1, a_(tương đối))
 * and superscripts (x^2, 10^(-3)) into native Word <w:vertAlign w:val="subscript|superscript"/>.
 */
export function buildFormattedRuns(text, baseRPrInner = "") {
  const s = String(text || "");
  if (!s) return "";

  const makeRun = (chunk, vertAlign = "") => {
    if (!chunk) return "";
    const alignXml = vertAlign ? `<w:vertAlign w:val="${vertAlign}"/>` : "";
    const rPr = baseRPrInner || alignXml ? `<w:rPr>${baseRPrInner}${alignXml}</w:rPr>` : "";
    const spaceAttr = /^\s|\s$/.test(chunk) ? ' xml:space="preserve"' : "";
    return `<w:r>${rPr}<w:t${spaceAttr}>${encodeXmlEntities(chunk)}</w:t></w:r>`;
  };

  // Match math sub/superscripts while avoiding URLs
  const mathScriptRegex =
    /(https?:\/\/[^\s]+)|_\(([^)]+)\)|([A-Za-zÀ-ỹΔαβγθφωμρσΩπ0-9])_([A-Za-zÀ-ỹ0-9]{1,8})(?![A-Za-z0-9_])|\^\(([^)]+)\)|\^([0-9+-]{1,4}|[A-Za-z])(?![A-Za-z0-9])/g;

  const runs = [];
  let lastIdx = 0;
  let m;
  while ((m = mathScriptRegex.exec(s)) !== null) {
    if (m.index > lastIdx) {
      runs.push(makeRun(s.slice(lastIdx, m.index)));
    }
    if (m[1]) {
      runs.push(makeRun(m[1]));
    } else if (m[2] !== undefined) {
      runs.push(makeRun(m[2], "subscript"));
    } else if (m[3] && m[4] !== undefined) {
      runs.push(makeRun(m[3]));
      runs.push(makeRun(m[4], "subscript"));
    } else if (m[5] !== undefined) {
      runs.push(makeRun(m[5], "superscript"));
    } else if (m[6] !== undefined) {
      runs.push(makeRun(m[6], "superscript"));
    }
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < s.length) {
    runs.push(makeRun(s.slice(lastIdx)));
  }
  return runs.join("");
}

/** Creates a standalone yellow-highlighted <w:p>...</w:p>. */
export function createHighlightedParagraph(text) {
  return `<w:p>${buildFormattedRuns(latexToReadableText(text), '<w:highlight w:val="yellow"/>')}</w:p>`;
}

/** Creates clean, readable explanation <w:p> block(s) with distinct styling (no yellow highlight). */
export function createExplanationParagraphs(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => latexToReadableText(l).trimEnd())
    .filter((l) => l.trim().length > 0 && !/^-{3,}$/.test(l.trim()));
  if (!lines.length) return "";
  return lines
    .map((line, idx) => {
      const normalized = line.replace(/^\*\s+/, "• ");
      const isHeader =
        idx === 0 ||
        /^(?:Đáp án(?:\s+chi tiết|\s+ngắn gọn đầy đủ)?:|Giải thích:|Hướng dẫn giải:|💡|📝|✍️|🔍|📌|✅|•\s*(?:Phân tích|Hướng dẫn|Lời giải|Kết luận|Ý\s+[a-dA-D]))/i.test(
          normalized.trim(),
        );
      const color = idx === 0 ? "1F4E79" : "2B2B2B";
      const boldXml = isHeader ? "<w:b/>" : "";
      const spaceAfter = idx === lines.length - 1 ? "100" : "40";
      const spaceBefore = idx === 0 ? "60" : "20";
      return `<w:p><w:pPr><w:ind w:left="240"/><w:spacing w:before="${spaceBefore}" w:after="${spaceAfter}"/></w:pPr>${buildFormattedRuns(normalized, `${boldXml}<w:color w:val="${color}"/>`)}</w:p>`;
    })
    .join("");
}

/** Finds [start, end) of an option like "B. ..." or "b) ..." inside a multi-option paragraph. */
export function findOptionSpan(paragraphText, optionLetter) {
  const letter = String(optionLetter || "").trim().toUpperCase();
  if (!/^[A-Z]$/.test(letter)) return null;
  const optRegex = new RegExp(`(?:^|[\\s\\t])(${letter}[.)])\\s*`, "i");
  const m = optRegex.exec(paragraphText);
  if (!m) return null;
  const start = m.index + (m[0].length - m[1].length - (m[0].length - m[0].trimStart().length >= 0 ? 0 : 0));
  const labelPos = paragraphText.indexOf(m[1], m.index);
  const afterLabel = labelPos + m[1].length;
  const nextOptRegex = /(?:[\s\t]+)([A-Da-d][.)])\s*/g;
  nextOptRegex.lastIndex = afterLabel;
  const next = nextOptRegex.exec(paragraphText);
  const end = next ? next.index : paragraphText.length;
  const cleanEnd = paragraphText.slice(labelPos, end).trimEnd().length + labelPos;
  return cleanEnd > labelPos ? [labelPos, cleanEnd] : [start, end];
}

/** Finds [start, end) of a target substring (e.g. "Đúng", "Sai", "Đ", "S") in paragraphText. */
export function findTextSpan(paragraphText, needle) {
  const target = String(needle || "").trim();
  if (!target) return null;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wordRegex = new RegExp(`(?:^|[^\\p{L}\\p{N}])(${escaped})(?=$|[^\\p{L}\\p{N}])`, "iu");
  const m = wordRegex.exec(paragraphText);
  if (m) {
    const idx = paragraphText.toLowerCase().indexOf(m[1].toLowerCase(), m.index);
    if (idx >= 0) return [idx, idx + m[1].length];
  }
  const plainIdx = paragraphText.toLowerCase().indexOf(target.toLowerCase());
  return plainIdx >= 0 ? [plainIdx, plainIdx + target.length] : null;
}

/** Checks if a paragraph contains multiple options on the same line (e.g. A. ... B. ...). */
function hasMultipleOptions(text) {
  const matches = text.match(/(?:^|[\s\t])[A-Da-d][.)]\s*/g);
  return (matches?.length || 0) >= 2;
}

/** Groups paragraphs into chunks for Gemini without splitting questions mid-way. */
function buildChunks(blocks, { maxChars = 5000, maxImages = 6, maxBlocks = 45 } = {}) {
  const chunks = [];
  let current = [];
  let chars = 0;
  let imgs = 0;

  for (const b of blocks) {
    const bChars = b.text.length + 24;
    const bImgs = b.images.length;
    const looksLikeNewQuestion = /^(?:Câu|Bài|Question|Part|Phần)\s*\d+/i.test(b.text.trim());
    const softLimitReached = current.length >= 28 || chars >= 3200 || (imgs >= 4 && bImgs > 0);
    const hardLimitReached = current.length >= maxBlocks || chars + bChars > maxChars * 1.3 || imgs + bImgs > maxImages;

    if (current.length > 0 && ((looksLikeNewQuestion && softLimitReached) || hardLimitReached)) {
      chunks.push(current);
      current = [];
      chars = 0;
      imgs = 0;
    }
    current.push(b);
    chars += bChars;
    imgs += bImgs;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export const HOMEWORK_EXPLANATION_RULES = `Yêu cầu CHUẨN XÁC 100%, PHÂN TÍCH SÂU & GIẢI THÍCH CỤ THỂ DỄ HIỂU cho TẤT CẢ các dạng bài:
- Quy trình kiểm tra chéo 2 lần (bắt buộc trước khi chốt đáp án):
  1. Đọc kỹ từng từ khóa bẫy trong đề ("không đúng", "ngoại trừ", "sai", điều kiện xác định, đơn vị đo km/h vs m/s, gam vs mol, làm tròn).
  2. Tự tính toán lại từng bước hoặc thử lại nghiệm/đáp án vào đề gốc để đảm bảo CHÍNH XÁC 100%, tuyệt đối không đoán mò.
  3. Nếu đề bài có ảnh/bảng/công thức bị mờ hoặc thiếu dữ kiện, chỉ ra rõ phần nào đọc được và giải chính xác theo dữ kiện hiện có.
- Nhận diện chính xác 4 dạng câu hỏi:
  1. Trắc nghiệm nhiều lựa chọn (A, B, C, D)
  2. Trắc nghiệm Đúng / Sai (dạng 4 ý a, b, c, d hoặc bảng Đúng/Sai, Đ/S, True/False)
  3. Trả lời ngắn (điền khuyết, tính ra số/kết quả ngắn gọn)
  4. Tự luận (chứng minh, giải toán, lập trình, đọc hiểu, viết đoạn văn, lập luận)
- Phân tích kỹ dữ kiện đề bài, nêu rõ công thức / định lý / định luật / kiến thức nền tảng áp dụng.
- Trình bày các bước giải mạch lạc, từng bước rõ ràng (Bước 1, Bước 2...), giải thích vì sao có bước đó để học sinh hiểu bản chất.
- Với Trắc nghiệm A/B/C/D: giải thích súc tích, đúng trọng tâm (2–4 dòng: nêu công thức/kiến thức, phép tính chính và lý do chọn, không viết lan man).
- Với Đúng/Sai: giải thích ngắn gọn từng ý a, b, c, d vì sao Đúng hoặc Sai (chỉ rõ chỗ sai nếu Sai).
- Với Trả lời ngắn: giải chi tiết từng bước ra đáp số, ghi rõ đơn vị và quy tắc làm tròn (nếu đề yêu cầu).
- Với Tự luận: trình bày đầy đủ theo bố cục: Phân tích đề & hướng giải -> Lời giải chi tiết từng bước -> Kết luận / Đáp số (với Ngữ văn/Sử/Địa: nêu dàn ý, luận điểm, dẫn chứng cụ thể; với Tin học/Lập trình: giải thích thuật toán, độ phức tạp và code mẫu chuẩn).
- Dùng ký hiệu toán học Unicode dễ đọc (x², √, π, Δ, ≤, ≥, ≠, ≈, →, ⇒, ∈, °, ×, ÷, ∫, ∑), KHÔNG dùng cú pháp LaTeX thô như $...$ hay \\frac{a}{b} (hãy viết (a)/(b) hoặc a/b).`;

const SOLVER_SYSTEM_PROMPT = `Bạn là giáo viên / chuyên gia giải bài tập mọi môn học (Toán, Lý, Hóa, Sinh, Sử, Địa, Văn, Anh, Tin, GDCD...).
Nhiệm vụ: Đọc các đoạn văn bản [P<index>] và hình ảnh [IMG at P<index>] trích từ file Word (.docx), nhận diện đúng dạng bài và giải CHÍNH XÁC, PHÂN TÍCH SÂU, GIẢI THÍCH CỤ THỂ DỄ HIỂU tất cả câu hỏi.

${HOMEWORK_EXPLANATION_RULES}

Trả về JSON đúng cấu trúc:
{
  "answers": [
    {
      "type": "mcq",
      "questionRef": "Câu 1",
      "highlightParagraphs": [3],
      "highlightOption": "B",
      "explainAfterParagraph": 5,
      "explanation": "Đáp án chi tiết: B\nGiải thích: Chọn B vì ...\nHướng dẫn giải:\n• Bước 1: ...\n• Bước 2: ...\nĐáp án ngắn gọn đầy đủ: B (kết quả tóm tắt)"
    },
    {
      "type": "tf_group",
      "questionRef": "Câu 2",
      "explainAfterParagraph": 10,
      "items": [
        { "paragraphIndex": 8, "result": "Đúng", "highlightText": "Đúng", "reason": "Đúng vì ..." },
        { "paragraphIndex": 9, "result": "Sai", "highlightText": "", "reason": "Sai vì ..." }
      ],
      "explanation": "Đáp án chi tiết: a) Đúng | b) Sai\nGiải thích: Ý a đúng do ..., ý b sai do ...\nHướng dẫn giải:\n• Ý a: ...\n• Ý b: ...\nĐáp án ngắn gọn đầy đủ: a-Đ, b-S"
    },
    {
      "type": "short_answer",
      "questionRef": "Câu 3",
      "insertAfterParagraph": 12,
      "answerText": "Đáp án: 12,5",
      "explanation": "Đáp án chi tiết: 12,5\nGiải thích: Áp dụng công thức ...\nHướng dẫn giải:\n• Bước 1: ...\n• Bước 2: ...\nĐáp án ngắn gọn đầy đủ: 12,5"
    },
    {
      "type": "essay",
      "questionRef": "Câu 4 (Tự luận)",
      "insertAfterParagraph": 15,
      "answerText": "✍️ Lời giải Tự luận (Câu 4) — Kết luận: x = 2",
      "explanation": "Đáp án chi tiết: x = 2\nGiải thích: Phân tích đề & kiến thức áp dụng...\nHướng dẫn giải:\n• Bước 1: ...\n• Bước 2: ...\nĐáp án ngắn gọn đầy đủ: Vậy x = 2"
    },
    {
      "type": "insert_answer",
      "questionRef": "Câu 5 / Ảnh",
      "insertAfterParagraph": 18,
      "answerText": "Đáp án: C",
      "explanation": "Đáp án chi tiết: C\nGiải thích: ...\nHướng dẫn giải: ...\nĐáp án ngắn gọn đầy đủ: C"
    }
  ]
}

Quy tắc ánh xạ đoạn văn [Px]:
1. Trắc nghiệm chọn 1 đáp án ("mcq"):
   - Nếu mỗi đáp án ở 1 đoạn [Px] riêng: highlightParagraphs = [x], highlightOption = "A"|"B"|"C"|"D", explainAfterParagraph = chỉ số đoạn của đáp án cuối cùng (thường là D) của câu đó.
   - Nếu nhiều đáp án nằm chung 1 đoạn [Px] (vd: A. ... B. ... C. ... D. ...): highlightParagraphs = [x], highlightOption = chữ cái đáp án đúng, explainAfterParagraph = x.
2. Trắc nghiệm Đúng / Sai ("tf_group"):
   - Với mỗi ý: đặt "result" là "Đúng" hoặc "Sai" và ghi "reason" giải thích ngắn gọn rõ ràng.
   - Nếu trong đoạn [Px] hoặc ô bảng tương ứng có sẵn chữ "Đúng"/"Sai" hoặc "Đ"/"S" hoặc "True"/"False": đặt paragraphIndex = chỉ số đoạn chứa chữ cần bôi vàng, highlightText = chữ cần bôi vàng ("Đúng", "Sai", "Đ", hoặc "S").
   - Nếu đoạn [Px] chỉ có nội dung mệnh đề (không có chữ Đúng/Sai): đặt paragraphIndex = chỉ số đoạn mệnh đề, highlightText = "".
   - Đặt explainAfterParagraph = chỉ số đoạn cuối cùng của câu Đúng/Sai (ưu tiên đoạn nằm ngoài bảng nếu có).
   - Điền "explanation" tổng hợp phân tích sâu từng ý a, b, c, d để người dùng đọc liền mạch, dễ hiểu.
3. Trả lời ngắn / Điền khuyết ("short_answer"):
   - Dùng cho câu hỏi điền khuyết (..., ____), câu hỏi trả lời ngắn dạng nhập số/từ/cụm từ.
   - insertAfterParagraph = chỉ số đoạn chứa câu hỏi (hoặc ảnh của câu hỏi), answerText = "Đáp án: <kết quả chính xác>", explanation = phân tích và giải từng bước chi tiết.
4. Tự luận ("essay"):
   - Dùng cho mọi câu hỏi tự luận (toán chứng minh, giải phương trình, bài tập tự luận Lý/Hóa/Sinh/Tin, câu hỏi đọc hiểu/viết đoạn văn Ngữ văn, Sử, Địa, GDCD, viết lại câu Tiếng Anh...).
   - insertAfterParagraph = chỉ số đoạn cuối của câu tự luận, answerText = tiêu đề/kết luận tóm tắt ngắn gọn, explanation = bài giải chi tiết đầy đủ, rõ ràng từng bước.
5. Câu hỏi nằm hoàn toàn trong HÌNH ẢNH mà không thuộc 4 dạng trên hoặc cần chèn đáp án sau ảnh: dùng "mcq" / "tf_group" / "short_answer" / "essay" tương ứng với insertAfterParagraph là đoạn chứa ảnh (hoặc "insert_answer" nếu là ảnh hỗn hợp).
6. Chỉ trả về JSON hợp lệ, mọi giải thích nằm trong các trường JSON ("explanation", "reason").`;

/**
 * Solves a .docx file buffer using Gemini (text + embedded images) and returns
 * { buffer, stats: { mcq, tf, inserted, total } }.
 */
export async function solveDocxBuffer(inputBuffer, { solveChunkFn = defaultSolveChunk } = {}) {
  const zip = await JSZip.loadAsync(inputBuffer);
  const docFile = zip.file("word/document.xml");
  if (!docFile) throw new Error("File không hợp lệ: thiếu word/document.xml (hãy dùng file .docx).");

  const documentXml = await docFile.async("string");
  const relsXml = await zip.file("word/_rels/document.xml.rels")?.async("string").catch(() => "");
  const relsMap = parseRels(relsXml);

  const ranges = findParagraphRanges(documentXml);
  if (!ranges.length) throw new Error("Không tìm thấy nội dung văn bản trong file Word.");
  const tableCtx = computeTableContext(documentXml, ranges);

  const blocks = [];
  for (let i = 0; i < ranges.length; i++) {
    const pXml = documentXml.slice(ranges[i].start, ranges[i].end);
    const { text, rIds } = extractParagraphContent(pXml);
    const images = [];
    for (const rId of rIds) {
      const mediaPath = relsMap.get(rId);
      if (!mediaPath) continue;
      const ext = path.extname(mediaPath).toLowerCase();
      const mimeType = IMAGE_MIME_BY_EXT[ext];
      if (!mimeType) continue;
      const mediaFile = zip.file(mediaPath);
      if (!mediaFile) continue;
      const base64 = await mediaFile.async("base64");
      images.push({ rId, mediaPath, mimeType, base64 });
    }
    blocks.push({
      index: i,
      text: text.trim(),
      rawText: text,
      images,
      table: tableCtx[i],
    });
  }

  const nonEmptyBlocks = blocks.filter((b) => b.text.length > 0 || b.images.length > 0);
  if (!nonEmptyBlocks.length) throw new Error("File Word trống, không có chữ hoặc hình ảnh để giải.");

  const chunks = buildChunks(nonEmptyBlocks);
  const chunkResults = new Array(chunks.length);
  const concurrency = Math.min(3, chunks.length);
  let nextChunkIdx = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (nextChunkIdx < chunks.length) {
        const idx = nextChunkIdx++;
        chunkResults[idx] = await solveChunkFn(chunks[idx]);
      }
    }),
  );
  const allAnswers = [];
  for (const res of chunkResults) {
    if (Array.isArray(res?.answers)) allAnswers.push(...res.answers);
  }

  // Apply edits per paragraph index
  const pEdits = new Map(); // index -> { fullHighlight, spans: [[s,e]], appendTexts: [], insertAfterItems: [] }
  const ensureEdit = (idx) => {
    if (!pEdits.has(idx)) {
      pEdits.set(idx, { fullHighlight: false, spans: [], appendTexts: [], insertAfterItems: [] });
    }
    return pEdits.get(idx);
  };

  /** Picks a safe paragraph index for inserting explanations (prefers col 0 if inside a table). */
  const resolveExplainIdx = (preferredIdx, fallbackIdx) => {
    const candidate = Number.isInteger(preferredIdx) && blocks[preferredIdx] ? preferredIdx : fallbackIdx;
    const block = blocks[candidate];
    if (!block) return nonEmptyBlocks[nonEmptyBlocks.length - 1].index;
    if (block.table && block.table.colIdx > 0) {
      const col0 = blocks.find((b) => b.table && b.table.rowIdx === block.table.rowIdx && b.table.colIdx === 0);
      if (col0) return col0.index;
    }
    return block.index;
  };

  let mcqCount = 0;
  let tfCount = 0;
  let shortAnswerCount = 0;
  let essayCount = 0;
  let insertedCount = 0;
  let explainedCount = 0;

  for (const ans of allAnswers) {
    if (!ans || typeof ans !== "object") continue;
    const explanationText = String(ans.explanation || "").trim();

    if (ans.type === "mcq") {
      const pIdxs = Array.isArray(ans.highlightParagraphs) ? ans.highlightParagraphs : [];
      let applied = false;
      let maxIdx = -1;
      for (const idx of pIdxs) {
        const block = blocks[idx];
        if (!block) continue;
        if (idx > maxIdx) maxIdx = idx;
        const edit = ensureEdit(idx);
        if (ans.highlightOption && hasMultipleOptions(block.rawText)) {
          const span = findOptionSpan(block.rawText, ans.highlightOption);
          if (span) {
            edit.spans.push(span);
            applied = true;
            continue;
          }
        }
        edit.fullHighlight = true;
        applied = true;
      }
      if (applied) {
        mcqCount++;
        if (explanationText) {
          const targetIdx = resolveExplainIdx(ans.explainAfterParagraph, maxIdx);
          ensureEdit(targetIdx).insertAfterItems.push({ kind: "explain", text: explanationText });
          explainedCount++;
        }
      }
    } else if (ans.type === "tf_group" && Array.isArray(ans.items)) {
      let maxIdx = -1;
      const itemReasons = [];
      for (const item of ans.items) {
        const block = blocks[item?.paragraphIndex];
        if (!block) continue;
        if (block.index > maxIdx) maxIdx = block.index;
        const resultLabel = /^đ/i.test(String(item.result || "").trim()) ? "Đúng" : "Sai";
        const reason = String(item.reason || "").trim();
        if (reason) itemReasons.push(`• ${resultLabel}: ${reason}`);

        const edit = ensureEdit(block.index);
        const needle = String(item.highlightText || "").trim();
        if (needle) {
          const span = findTextSpan(block.rawText, needle);
          if (span) {
            edit.spans.push(span);
            tfCount++;
            continue;
          }
        }
        const autoSpan = findTextSpan(block.rawText, resultLabel);
        if (autoSpan && block.rawText.trim().length <= 16) {
          edit.spans.push(autoSpan);
        } else {
          edit.appendTexts.push(` → ${resultLabel}`);
        }
        tfCount++;
      }
      const combinedExplain = explanationText || (itemReasons.length ? `💡 Giải thích chi tiết (${ans.questionRef || "Đúng/Sai"}):\n${itemReasons.join("\n")}` : "");
      if (combinedExplain && maxIdx >= 0) {
        const targetIdx = resolveExplainIdx(ans.explainAfterParagraph, maxIdx);
        ensureEdit(targetIdx).insertAfterItems.push({ kind: "explain", text: combinedExplain });
        explainedCount++;
      }
    } else if (ans.type === "short_answer" || ans.type === "essay" || ans.type === "insert_answer") {
      const answerText = String(ans.answerText || "").trim();
      if (!answerText && !explanationText) continue;
      const idx = Number.isInteger(ans.insertAfterParagraph) ? ans.insertAfterParagraph : -1;
      const targetIdx = blocks[idx] ? idx : nonEmptyBlocks[nonEmptyBlocks.length - 1].index;
      const edit = ensureEdit(targetIdx);
      if (answerText) edit.insertAfterItems.push({ kind: "highlight", text: answerText });
      if (explanationText) {
        edit.insertAfterItems.push({ kind: "explain", text: explanationText });
        explainedCount++;
      }
      if (ans.type === "short_answer") shortAnswerCount++;
      else if (ans.type === "essay") essayCount++;
      else insertedCount++;
    }
  }

  // Rebuild document.xml from segments
  const pieces = [];
  let cursor = 0;
  for (let i = 0; i < ranges.length; i++) {
    const { start, end } = ranges[i];
    pieces.push(documentXml.slice(cursor, start));
    let pXml = documentXml.slice(start, end);
    const edit = pEdits.get(i);
    if (edit) {
      if (edit.fullHighlight) {
        pXml = highlightFullParagraph(pXml);
      } else if (edit.spans.length) {
        const sorted = [...edit.spans].sort((a, b) => a[0] - b[0]);
        for (const [s, e] of sorted) {
          pXml = highlightSpanInParagraph(pXml, s, e);
        }
      }
      for (const app of edit.appendTexts) {
        pXml = appendHighlightedTextToParagraph(pXml, app);
      }
      pieces.push(pXml);
      for (const ins of edit.insertAfterItems) {
        pieces.push(ins.kind === "explain" ? createExplanationParagraphs(ins.text) : createHighlightedParagraph(ins.text));
      }
    } else {
      pieces.push(pXml);
    }
    cursor = end;
  }
  pieces.push(documentXml.slice(cursor));

  zip.file("word/document.xml", pieces.join(""));
  const outBuffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });

  return {
    buffer: outBuffer,
    stats: {
      mcq: mcqCount,
      tf: tfCount,
      shortAnswer: shortAnswerCount,
      essay: essayCount,
      inserted: insertedCount,
      explained: explainedCount,
      total: mcqCount + tfCount + shortAnswerCount + essayCount + insertedCount,
    },
  };
}

/**
 * Builds a clean, formatted .docx Buffer from solved homework text
 * (used when the input was PDF, image, Excel, PowerPoint, text, audio, etc.).
 */
export async function buildSolvedDocxFromText(answerText, { title = "BÀI GIẢI CHI TIẾT", sourceName = "" } = {}) {
  const cleanLine = (s) =>
    latexToReadableText(
      String(s || "")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/^#{1,6}\s+/, ""),
    )
      .replace(/^\s*\*\s+/, "• ")
      .trimEnd();

  const headerTitle = sourceName ? `${title} — ${sourceName}` : title;
  const bodyParagraphs = [
    `<w:p><w:pPr><w:spacing w:before="60" w:after="160"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">${encodeXmlEntities(headerTitle)}</w:t></w:r></w:p>`,
  ];

  const lines = String(answerText || "").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    const trimmed = line.trim();
    if (!trimmed || /^-{3,}$/.test(trimmed)) continue;

    if (/^(?:📌|Câu\s+\d+|Bài\s+\d+)/i.test(trimmed)) {
      bodyParagraphs.push(
        `<w:p><w:pPr><w:spacing w:before="160" w:after="60"/></w:pPr>${buildFormattedRuns(trimmed, '<w:b/><w:color w:val="0F3C66"/><w:sz w:val="24"/>')}</w:p>`,
      );
    } else if (/^✅/.test(trimmed) || /^Đáp án(?:\s+chi tiết|\s+chốt|\s+ngắn gọn đầy đủ)?:/i.test(trimmed)) {
      bodyParagraphs.push(
        `<w:p><w:pPr><w:ind w:left="180"/><w:spacing w:before="40" w:after="60"/></w:pPr>${buildFormattedRuns(trimmed, '<w:b/><w:highlight w:val="yellow"/>')}</w:p>`,
      );
    } else if (/^(?:Giải thích:|Hướng dẫn giải:|🔍|📝|💡|✍️)/i.test(trimmed)) {
      bodyParagraphs.push(
        `<w:p><w:pPr><w:ind w:left="180"/><w:spacing w:before="60" w:after="30"/></w:pPr>${buildFormattedRuns(trimmed, '<w:b/><w:color w:val="1F4E79"/>')}</w:p>`,
      );
    } else {
      bodyParagraphs.push(
        `<w:p><w:pPr><w:ind w:left="300"/><w:spacing w:before="20" w:after="30"/></w:pPr>${buildFormattedRuns(trimmed, '<w:color w:val="222222"/>')}</w:p>`,
      );
    }
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParagraphs.join("\n    ")}
    <w:sectPr/>
  </w:body>
</w:document>`;

  const zip = new JSZip();
  zip.file("[Content_Types].xml", contentTypesXml);
  zip.file("_rels/.rels", rootRelsXml);
  zip.file("word/document.xml", documentXml);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

async function defaultSolveChunk(chunk) {
  const parts = [];
  const textLines = [];
  for (const b of chunk) {
    const tableTag = b.table ? ` [Table R${b.table.rowIdx}C${b.table.colIdx}]` : "";
    const imgTags = b.images.map((_, idx) => `[IMG_${b.index}_${idx}]`).join(" ");
    textLines.push(`[P${b.index}]${tableTag} ${b.text}${imgTags ? ` ${imgTags}` : ""}`.trim());
    for (const img of b.images) {
      parts.push({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
    }
  }
  parts.unshift({ text: textLines.join("\n") });
  return askGeminiMultimodalJson(SOLVER_SYSTEM_PROMPT, parts, {
    timeoutMs: 120_000,
    maxOutputTokens: 16384,
    models: HOMEWORK_GEMINI_MODELS,
  });
}
