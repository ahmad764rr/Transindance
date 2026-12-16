// Shows LaTeX. KaTeX draws the equations. We turn sections and theorem-like blocks into HTML ourselves.
import renderMathInElement from "katex/contrib/auto-render";
import { useEffect, useRef } from "react";
import { download } from "./api.js";

export const EXAMPLE = String.raw`\section*{Claim}
For every positive integer \(n\),
\[\sum_{k=1}^{n} k = \frac{n(n+1)}{2}.\]

\begin{proof}
Write the sum forwards and backwards, then add the two copies.
\end{proof}`;

const BLOCKS = ["abstract", "theorem", "lemma", "definition", "remark", "example", "proof"];
const PATTERN = new RegExp(String.raw`\\(?:sub)?section\*?\{([^{}]+)\}|\\begin\{(${BLOCKS.join("|")})\}(?:\[([^\]]*)\])?([\s\S]*?)\\end\{\2\}`, "g");
const ENVIRONMENTS = ["align*", "align", "gather*", "gather", "equation*", "equation"];
const OPTIONS = {
  throwOnError: false, errorCallback: () => {}, strict: "ignore", maxExpand: 300, maxSize: 20,
  delimiters: [
    { left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true },
    { left: "\\(", right: "\\)", display: false }, { left: "$", right: "$", display: false },
    ...ENVIRONMENTS.map((name) => ({ left: `\\begin{${name}}`, right: `\\end{${name}}`, display: true })),
  ],
};

function add(parent, tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text;       // textContent never runs HTML, so a record cannot inject a script
  node.className = className;
  parent.append(node);
  return node;
}

function addText(parent, source) {
  const addPlain = (text) => {
    const cleaned = text.replace(/^[ \t]*%.*$/gm, "").replace(/\\maketitle/g, "").trim();
    if (cleaned) add(parent, "div", cleaned, "prose");
  };
  let position = 0;
  for (const match of source.matchAll(PATTERN)) {
    const [whole, heading, block, name, content] = match;
    addPlain(source.slice(position, match.index));
    if (heading) add(parent, "h3", heading, "h5 mt-3");
    else {
      const box = add(parent, "section", "", "statement");
      add(box, "h4", block[0].toUpperCase() + block.slice(1) + (name ? ` · ${name}` : ""), "h6");
      addText(box, content);
    }
    position = match.index + whole.length;
  }
  addPlain(source.slice(position));
}

export default function Latex({ source }) {
  const box = useRef(null);
  useEffect(() => {
    const body = /\\begin\{document\}([\s\S]*)\\end\{document\}/.exec(source);
    box.current.replaceChildren();
    addText(box.current, body ? body[1] : source);
    renderMathInElement(box.current, OPTIONS);
  }, [source]);
  return <div className="paper" ref={box} />;
}

export function downloadTex(record) {
  const complete = record.latex.includes("\\begin{document}");
  const theorems = BLOCKS.slice(1, -1).map((name) => `\\newtheorem{${name}}{${name[0].toUpperCase()}${name.slice(1)}}`).join("\n");
  const source = complete ? record.latex
    : `\\documentclass{article}\n\\usepackage{amsmath,amssymb,amsthm}\n${theorems}\n\\begin{document}\n${record.latex}\n\\end{document}\n`;
  download(`${record.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.tex`, "text/plain", source);
}
