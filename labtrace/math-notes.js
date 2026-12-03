"use strict";

const latexSource = $("#latex-source");
const mathKinds = new Set(["Math paper", "Proof", "Derivation", "Theorem", "Lemma", "Math notes"]);
const latexStarter = [
  "\\section*{Claim}",
  "For every positive integer \\(n\\),",
  "\\[\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}.\\]",
  "",
  "\\section*{Proof}",
  "The case \\(n=1\\) is immediate. Assume the identity holds at \\(n\\). Then",
  "\\[\\frac{n(n+1)}{2} + (n+1) = \\frac{(n+1)(n+2)}{2}.\\]",
  "",
  "\\section*{Check}",
  "At \\(n=3\\), both sides equal \\(6\\).",
].join("\n");

function refreshMathEditor() {
  const math = mathKinds.has(kindControl.value);
  const usesSource = math && Boolean(latexSource.value.trim());
  experimentForm.elements.problem.required = !usesSource;
  experimentForm.elements.method.required = !usesSource;
  experimentForm.elements.results.required = !usesSource;
  $("#record-date-label").textContent = math ? "Note date" : "Date performed";
  $("#problem-label").textContent = math ? "Question or abstract (optional with LaTeX)" : "Problem or question";
  $("#method-label").textContent = math ? "Approach" + (usesSource ? " (optional)" : "") : "What you did";
  $("#results-label").textContent = math ? "Conclusion" + (usesSource ? " (optional)" : "") : "Observed results";
  experimentForm.elements.method.placeholder = math ? "Summarize your argument or assumptions." : "Describe the steps a teammate would need to repeat.";
  experimentForm.elements.results.placeholder = math ? "State what the proof establishes." : "What did you observe? Include units where relevant.";
  if (math || latexSource.value) $("#math-editor").open = true;
  const errors = renderMathSource($("#latex-preview"), latexSource.value);
  $("#latex-error").textContent = errors[0] || "";
}

let previewTimer;
latexSource.addEventListener("input", () => {
  clearTimeout(previewTimer);
  const usesSource = mathKinds.has(kindControl.value) && Boolean(latexSource.value.trim());
  experimentForm.elements.problem.required = !usesSource;
  experimentForm.elements.method.required = !usesSource;
  experimentForm.elements.results.required = !usesSource;
  previewTimer = setTimeout(refreshMathEditor, 120);
});
experimentForm.addEventListener("invalid", event => {
  if ($("#math-metadata").contains(event.target)) $("#math-metadata").open = true;
}, true);

const latexSnippets = {
  "Section": "\\section{Title}\n",
  "Definition": "\\begin{definition}\nState the definition here.\n\\end{definition}\n",
  "Theorem": "\\begin{theorem}\nState the theorem here.\n\\end{theorem}\n",
  "Proof": "\\begin{proof}\nWrite the proof here.\n\\end{proof}\n",
  "Display equation": "\\[\n  a^2+b^2=c^2\n\\]\n",
  "Aligned equations": "\\begin{align*}\n  A &= B \\\\\n    &= C.\n\\end{align*}\n",
};
const snippetSelector = $("#latex-snippet");
snippetSelector.add(new Option("Choose a snippet", ""));
for (const name of Object.keys(latexSnippets)) snippetSelector.add(new Option(name,name));
snippetSelector.onchange = () => {
  const snippet = latexSnippets[snippetSelector.value];
  if (!snippet) return;
  const start = latexSource.selectionStart;
  const end = latexSource.selectionEnd;
  if (latexSource.value.length - (end-start) + snippet.length <= latexSource.maxLength) {
    latexSource.setRangeText(snippet,start,end,"end");
    latexSource.dispatchEvent(new Event("input",{bubbles:true}));
    latexSource.focus();
  }
  snippetSelector.value = "";
};
$("#latex-starter").onclick = () => {
  const insertion = (latexSource.value ? "\n\n" : "") + latexStarter;
  if (latexSource.value.length + insertion.length > latexSource.maxLength) return;
  latexSource.value += insertion;
  latexSource.dispatchEvent(new Event("input", {bubbles:true}));
  refreshMathEditor();
  latexSource.focus();
};
function beginMathRecord(kind, project) {
  openExperimentForm();
  kindControl.value = kind;
  experimentForm.elements.project.value = project || experimentForm.elements.project.value || "Mathematics";
  $("#math-metadata").open = false;
  updateTemplate();
  experimentForm.elements.title.focus();
}

let mathCatalog = [];
let mathDependencyChanges = [];
let mathSelection;
let mathLibraryRequest = 0;
const mathView = $("#math-library-view");
const mathReader = $("#math-reader");
const mathType = $("#math-type");
mathType.add(new Option("All mathematical writing", ""));
for (const kind of mathKinds) mathType.add(new Option(kind,kind));
mathType.add(new Option("Supporting mathematical notes", "support"));

function showNotebookView() {
  mathLibraryRequest++;
  mathView.hidden = true;
  $("#notebook-content").hidden = false;
  $("#notebook-view").setAttribute("aria-pressed","true");
  $("#mathematics-view").setAttribute("aria-pressed","false");
}

async function openMathematicsView(preferredId) {
  const request = ++mathLibraryRequest;
  const workspace = state.workspace?.id;
  if (!workspace) return;
  const switching = mathView.hidden;
  mathView.hidden = false;
  $("#notebook-content").hidden = true;
  $("#notebook-view").setAttribute("aria-pressed","false");
  $("#mathematics-view").setAttribute("aria-pressed","true");
  if (switching) {
    $("#math-search").value = "";
    mathType.value = "";
    $("#math-list").replaceChildren();
    mathReader.textContent = "Loading mathematical writing…";
  }
  try {
    const data = await api(researchRoute());
    if (request !== mathLibraryRequest || workspace !== state.workspace?.id) return;
    mathCatalog = data.records;
    mathDependencyChanges = data.dependency_changes || [];
    const open = mathDependencyChanges.filter(change => !change.review).length;
    $("#math-dependency-reviews").textContent = open ? "Changes to review (" + open + ")" : "Changes to review";
    const current = mathCatalog.filter(item => item.current === item.revision && (mathKinds.has(item.kind) || item.latex?.trim()));
    const selection = current.find(item => item.id === preferredId) ||
      (!switching && current.find(item => item.id === mathSelection?.id)) ||
      current.find(item => item.kind === "Math paper") || current[0];
    selectMathWriting(selection);
  } catch (error) {
    if (request === mathLibraryRequest) mathReader.textContent = error.message;
  }
}

function refreshMathList() {
  const term = $("#math-search").value.trim().toLowerCase();
  const type = mathType.value;
  const records = mathCatalog.filter(item => {
    if (item.current !== item.revision || !(mathKinds.has(item.kind) || item.latex?.trim())) return false;
    if (type === "support" ? mathKinds.has(item.kind) : type && item.kind !== type) return false;
    return [item.title,item.project,item.author,item.problem,item.context,item.latex].some(value => (value || "").toLowerCase().includes(term));
  });
  const list = $("#math-list");
  list.replaceChildren();
  $("#math-count").textContent = records.length + (records.length === 1 ? " record" : " records");
  if (!records.length) list.append(element("p","No matching mathematical records.","hint"));
  for (const record of records) {
    const control = button(record.title,"math-list-item",() => {
      selectMathWriting(record);
      mathReader.focus();
    });
    control.append(element("small", (mathKinds.has(record.kind) ? record.kind : "Supporting note") + " · " + record.project));
    if (mathDependencyChanges.some(change => change.dependent === refOf(record) && !change.review)) {
      control.append(element("small","Needs review","dependency-status"));
    }
    control.setAttribute("aria-current",record.id === mathSelection?.id ? "true" : "false");
    list.append(control);
  }
}

function selectMathWriting(record) {
  mathSelection = record;
  refreshMathList();
  mathReader.replaceChildren();
  if (!record) {
    mathReader.append(element("h2","Start a mathematical record"),
      element("p","Create a paper, theorem, proof or derivation, or import an existing .tex file.","hint"));
    return;
  }
  const header = element("header",undefined,"math-reading-header");
  header.append(button("Back to writing list","plain math-back",() => $("#math-search").focus()));
  header.append(element("p",record.kind + " · " + record.project,"workspace-name"),element("h2",record.title),
    element("p",[record.author,showDate(record.performed_on)].filter(Boolean).join(" · "),"hint"));
  const tools = element("div",undefined,"workspace-review");
  const more = element("details",undefined,"tools-menu");
  more.append(element("summary","Writing tools"));
  const actions = element("div",undefined,"tools-options");
  more.append(actions);
  const versions = mathCatalog.filter(item => item.id === record.id);
  const version = select(tools,"Revision",versions.map(item => ["Revision " + item.revision + (item.current === item.revision ? " (current)" : ""),item.revision]),record.revision);
  version.onchange = () => {
    selectMathWriting(versions.find(item => item.revision === Number(version.value)));
    mathReader.querySelector("select").focus();
  };
  if (record.revision === record.current && state.workspace?.role !== "viewer") {
    const edit = taskButton(tools,"Edit writing",async () => {
      const full = await api("/api/experiments/" + record.id);
      openExperimentForm(full);
      if (full.revisions[0].snapshot.latex) $("#math-metadata").open = false;
    });
    edit.classList.add("primary");
    edit.classList.remove("secondary");
  }
  actions.append(button("Request a review","plain",() => { more.open = false; openMathReviews(record.id,record.revision).catch(notify); }));
  if (record.latex) actions.append(button("Download .tex","plain",() => { more.open = false; exportTex(record.title,record.latex); }));
  tools.append(more);
  header.append(tools);
  mathReader.append(header);
  const affected = mathDependencyChanges.filter(change => change.dependent === refOf(record) && !change.review);
  const citing = mathDependencyChanges.filter(change => change.latest === refOf(record) && !change.review);
  for (const [direction,changes,text] of [
    ["dependent",affected,"A cited input has a newer revision. Check whether the argument still holds."],
    ["latest",citing,"Other records cite earlier revisions of this work."],
  ]) {
    if (!changes.length) continue;
    const alert = element("aside",undefined,"dependency-alert");
    alert.append(element("p",text),button(direction === "latest" ? "See affected records" : "Review changed inputs",
      "secondary", () => openDependencyReviews(refOf(record), direction).catch(notify)));
    mathReader.append(alert);
  }
  if (record.latex?.trim()) {
    const paper = mathPaper(record.latex);
    const contents = element("nav",undefined,"math-contents");
    contents.setAttribute("aria-label","Paper contents");
    for (const heading of paper.querySelectorAll("h3,h4,h5")) {
      heading.tabIndex = -1;
      const jump = button(heading.textContent,"plain",() => {
        heading.focus({preventScroll:true});
        heading.scrollIntoView({block:"start"});
      });
      contents.append(jump);
    }
    if (contents.children.length) mathReader.append(contents);
    mathReader.append(paper);
    const source = element("details",undefined,"math-extra");
    source.append(element("summary","LaTeX source"),element("pre",record.latex,"math-line"));
    mathReader.append(source);
  } else {
    const paper = element("article",undefined,"math-paper");
    for (const [title,key] of [["Question","problem"],["Assumptions","context"],["Reasoning","method"],["Conclusion","results"]]) {
      if (record[key]) paper.append(detailSection(title,record[key]));
    }
    mathReader.append(paper);
  }
  const related = element("details",undefined,"math-extra");
  related.append(element("summary","References, attachments and record details"));
  const inputRefs = new Set(refsOf(record));
  const dependencies = mathCatalog.filter(item => inputRefs.has(refOf(item)));
  const downstream = mathCatalog.filter(item => item.current === item.revision && refsOf(item).includes(refOf(record)));
  for (const [label,entries] of [["Uses",dependencies],["Used by",downstream]]) {
    if (!entries.length) continue;
    related.append(element("h4",label));
    for (const item of entries) {
      const link = button(item.title + " · r" + item.revision,"plain",() => {
        if (mathKinds.has(item.kind) || item.latex) {
          selectMathWriting(item);
          mathReader.focus();
        }
        else showLibrary(item.id).catch(notify);
      });
      const row = element("div",undefined,"file-row");
      row.append(link);
      related.append(row);
    }
  }
  taskButton(related,"Open full record and discussion",() => openDetail(record.id));
  const files = element("div");
  related.append(files);
  related.addEventListener("toggle", async () => {
    if (!related.open || files.dataset.loaded) return;
    files.dataset.loaded = "true";
    try {
      const full = await api("/api/experiments/" + record.id);
      for (const file of full.attachments.filter(item => attachmentAvailable(item,record.revision))) {
        const link = element("a",file.name,"file-row");
        link.href = attachmentUrl({...file, asOf:record.revision});
        files.append(link);
      }
    } catch (error) { files.textContent = error.message; delete files.dataset.loaded; }
  });
  mathReader.append(related);
}

$("#mathematics-view").onclick = () => {
  localStorage.setItem("labtrace.view." + state.user.id + "." + state.workspace.id,"math");
  openMathematicsView();
};
$("#notebook-view").onclick = () => {
  localStorage.setItem("labtrace.view." + state.user.id + "." + state.workspace.id,"notebook");
  showNotebookView();
};
$("#math-dependency-reviews").onclick = () => openDependencyReviews().catch(notify);
$("#math-library-new").onclick = () => beginMathRecord("Math paper",mathSelection?.project);
$("#math-search").oninput = refreshMathList;
mathType.onchange = refreshMathList;

async function openDependencyReviews(reference, direction) {
  const workspace = state.workspace?.id;
  const data = await api(researchRoute());
  if (workspace !== state.workspace?.id) return;
  showReview(direction === "latest" ? "Affected records" : "Changes to review");
  const index = new Map(data.records.map(item => [refOf(item),item]));
  const matches = (data.dependency_changes || []).filter(change => !reference || change[direction] === reference);
  const filter = select(reviewContent,"Show input reviews",[["Needs review","open"],["Checked","checked"],["All","all"]]);
  const list = element("div",undefined,"detail-section");
  reviewContent.append(list);
  const fields = [["Title","title"],["Question","problem"],["Hypotheses and assumptions","context"],["Reasoning","method"],["Conclusion","results"],["LaTeX","latex"],["Linked inputs","inputs"],["Quality findings","quality"]];
  function render() {
    list.replaceChildren();
    const visible = matches.filter(change => filter.value === "all" || Boolean(change.review) === (filter.value === "checked"));
    if (!visible.length) list.append(element("p","No input changes in this view.","hint"));
    for (const change of visible) {
      const dependent = index.get(change.dependent);
      const before = index.get(change.source);
      const after = index.get(change.latest);
      const item = element("article",undefined,"experiment-card");
      item.append(element("h3",dependent.title + " · r" + dependent.revision),
        element("p",before.title + " · cited r" + before.revision + " → current r" + after.revision,"hint"));
      if (change.via.length) item.append(element("p","Via " + change.via.map(ref => index.get(ref).title).join(" → "),"hint"));
      const differences = fields.filter(([,key]) => (before[key] || "") !== (after[key] || ""));
      if (!differences.length) item.append(element("p","This revision changes none of the writing fields shown here. Check its record or attachments for context.","hint"));
      for (const [label,key] of differences) {
        const detail = element("details");
        detail.open = key === "context";
        detail.append(element("summary",label + " changed"));
        const columns = element("div",undefined,"compare-grid");
        for (const [name,revision] of [["Cited revision",before],["Current revision",after]]) {
          const side = element("section",undefined,"detail-section");
          side.append(element("h4",name + " · r" + revision.revision));
          if (key === "latex" && revision[key]) side.append(mathPaper(revision[key]));
          else side.append(element("p",revision[key] || "Empty","record-text"));
          columns.append(side);
        }
        detail.append(columns);
        item.append(detail);
      }
      item.append(button("Open affected record","secondary",() => {
        reviewDialog.close();
        if (mathKinds.has(dependent.kind) || dependent.latex?.trim()) openMathematicsView(dependent.id).catch(notify);
        else openDetail(dependent.id).catch(notify);
      }));
      if (change.review) item.append(detailSection("Checked by " + change.review.reviewer,change.review.note));
      else {
        const note = labeled(item,"What did you check?",element("textarea"));
        note.maxLength = 2000;
        taskButton(item,"Mark checked",async () => {
          await saveReview({kind:"dependency-review",dependent:change.dependent,source:change.source,latest:change.latest,note:note.value});
          if (!mathView.hidden) await openMathematicsView(mathSelection?.id);
          await openDependencyReviews(reference,direction);
        });
      }
      list.append(item);
    }
  }
  filter.onchange = render;
  render();
}

function exportTex(title, source) {
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "labtrace-note";
  const document = /\\begin\{document\}[\s\S]*?\\end\{document\}/.test(source)
    ? source : "\\documentclass{article}\n\\usepackage{amsmath,amssymb,amsthm}\n" +
    ["theorem","lemma","proposition","corollary","definition","remark","example"].map(name =>
      "\\newtheorem{" + name + "}{" + name[0].toUpperCase() + name.slice(1) + "}\n").join("") +
    "\\begin{document}\n\n" + source + "\n\n\\end{document}\n";
  download(name + ".tex", "text/plain;charset=utf-8", document);
}

$("#latex-import").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  const status = $("#latex-import-status");
  const editing = state.editing;
  const before = latexSource.value;
  try {
    if (!/\.tex$/i.test(file.name) || file.size > 192000) throw new Error("Choose a UTF-8 .tex file of up to 48,000 characters.");
    const source = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer());
    if (!source.trim() || source.length > latexSource.maxLength) throw new Error("The source must contain 1 to 48,000 characters.");
    if (!experimentDialog.open || state.editing !== editing || latexSource.value !== before) return;
    if (before.trim() && !window.confirm("Replace the source currently in the editor?")) return;
    latexSource.value = source;
    if (!mathKinds.has(kindControl.value)) kindControl.value = "Math notes";
    updateTemplate();
    latexSource.dispatchEvent(new Event("input", {bubbles:true}));
    status.textContent = file.name + " imported. Save the record to share it.";
  } catch (error) {
    status.textContent = error.message;
  } finally { event.target.value = ""; }
});

async function openMathReviews(id, currentRevision) {
  showReview(id ? "Review record revision" : "Revision reviews");
  const workspace = state.workspace.id;
  const [research, entries] = await Promise.all([api(researchRoute()), getReview()]);
  if (!reviewDialog.open || workspace !== state.workspace?.id) return;
  const notes = research.records;
  const index = new Map(notes.map(note => [refOf(note), note]));
  const people = new Map(research.members.map(member => [member.id, member.name]));
  const comparisons = entries.filter(item => item.kind === "comparison");
  const evidenceOptions = [["No linked evidence",""], ...notes.map(item => [recordLabel(item),"record:" + refOf(item)]),
    ...comparisons.map(item => ["Comparison · " + item.name,"comparison:" + item.id])];
  const scope = id ? null : select(reviewContent,"Show reviews",[["Assigned to me","assigned"],["Requested by me","requested"],["Everyone","all"]]);
  const threads = entries.filter(item => item.kind === "math-review" && index.has(item.record) &&
    (!id || index.get(item.record).id === id));
  const listing = element("section", undefined, "detail-section");
  listing.append(element("h3",id ? "Reviews across revisions" : "Review requests"));
  const empty = element("p","No review requests in this view.","hint");
  listing.append(empty);
  const cards = [];
  for (const thread of threads) {
    const note = index.get(thread.record);
    const responses = entries.filter(item => item.kind === "math-response" && item.request === thread.id);
    const status = responses.find(item => item.status !== "Comment")?.status || "Awaiting review";
    const card = element("article",undefined,"experiment-card");
    card.append(element("h4",note.title + " · Revision " + note.revision),
      element("p",status + " · " + people.get(thread.assignee),"hint"),
      element("p",thread.author + ": " + thread.note,"record-text"));
    if (thread.line && note.latex) card.append(element("pre","Line " + thread.line + "  " + note.latex.split("\n")[thread.line-1],"math-line"));
    if (thread.anchor) card.append(detailSection("Review focus",thread.anchor));
    const frozen = element("details");
    frozen.append(element("summary","Read the reviewed revision"));
    for (const [title,key] of [["Question","problem"],["Assumptions","context"],["Approach","method"],["Conclusion","results"]]) {
      if (note[key]) frozen.append(detailSection(title,note[key]));
    }
    if (note.latex) frozen.append(mathPaper(note.latex));
    card.append(frozen);
    for (const reply of responses.reverse()) {
      card.append(detailSection(reply.author + " · " + reply.status,reply.note));
      const label = evidenceOptions.find(([,value]) => value === reply.evidence)?.[0];
      if (!label) continue;
      const reference = element("details");
      reference.append(element("summary","Evidence · " + label));
      const linked = index.get(reply.evidence.slice(7));
      const saved = comparisons.find(item => reply.evidence === "comparison:" + item.id);
      if (linked) {
        reference.append(detailSection("Result",linked.results || linked.problem));
        if (linked.latex) reference.append(mathPaper(linked.latex));
      }
      if (saved) {
        const plot = element("div");
        reference.append(element("p",saved.interpretation || saved.name,"record-text"),plot);
        reference.addEventListener("toggle", () => {
          if (reference.open && !plot.hasChildNodes()) comparison(plot,index.get(saved.left),index.get(saved.right))
            .catch(error => { plot.textContent = error.message; });
        });
      }
      card.append(reference);
    }
    const choices = thread.assignee === state.user.id ? ["Comment","Request changes","Approve"] : ["Comment"];
    const choice = select(card, "Response", choices.map(status => [status,status]));
    const reply = labeled(card,"Review response",element("textarea"));
    const evidence = select(card,"Link follow-up evidence",evidenceOptions);
    reply.maxLength = 2000;
    taskButton(card, "Post review response", async () => {
      await saveReview({kind:"math-response",request:thread.id,status:choice.value,note:reply.value,evidence:evidence.value});
      await openMathReviews(id,currentRevision);
    });
    listing.append(card);
    cards.push({thread,card});
  }
  function filter() {
    for (const {thread,card} of cards) card.hidden = scope?.value === "assigned" ? thread.assignee !== state.user.id
      : scope?.value === "requested" ? thread.author_id !== state.user.id : false;
    empty.hidden = cards.some(({card}) => !card.hidden);
  }
  if (scope) scope.onchange = filter;
  filter();
  reviewContent.append(listing);
  const choices = id ? notes.filter(note => note.id === id) : notes.filter(note => note.current === note.revision);
  if (!choices.length) return;
  const form = element("section", undefined,"detail-section");
  form.append(element("h3","Request a review"));
  const record = select(form,"Revision to review",choices.map(note => [recordLabel(note),refOf(note)]),id ? id + "@" + currentRevision : undefined);
  if (record.selectedIndex < 0) record.selectedIndex = 0;
  const reviewer = select(form,"Reviewer",research.members.map(member => [member.name,member.id]));
  const anchor = select(form,"Source line",[]);
  const focus = input(form,"Equation, figure, photo or chart (optional)");
  focus.maxLength = 180;
  function lines() {
    anchor.replaceChildren(new Option("Whole revision","0"));
    (index.get(record.value).latex || "").split("\n").forEach((line, i) => {
      if (line.trim()) anchor.add(new Option((i + 1) + " · " + line.trim().slice(0,100), i + 1));
    });
  }
  record.onchange = lines;
  lines();
  const request = labeled(form,"What should the reviewer check?",element("textarea"));
  request.maxLength = 2000;
  taskButton(form, "Request review", async () => {
    const reference = record.value;
    await saveReview({kind:"math-review",record:reference,assignee:Number(reviewer.value),line:Number(anchor.value),
      note:request.value,anchor:focus.value});
    const note = index.get(reference);
    await openMathReviews(note.id,note.revision);
  });
  reviewContent.prepend(form);
}
