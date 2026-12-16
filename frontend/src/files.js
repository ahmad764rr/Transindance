// Check files in the browser before sending them. The backend repeats these checks.
import Papa from "papaparse";

const ALLOWED = /\.(jpe?g|png|webp|pdf|zip|docx|xlsx|odt|ods|txt|md|tex|bib|csv|tsv|json|py|js|css|html|c|cpp|h|m|log|ipynb)$/i;
const FIRST_BYTES = { jpg: "\xff\xd8\xff", jpeg: "\xff\xd8\xff", png: "\x89PNG", webp: "RIFF", pdf: "%PDF-", zip: "PK", docx: "PK", xlsx: "PK", odt: "PK", ods: "PK" };

export async function checkFiles(files) {
  if (files.length > 3) throw new Error("Choose up to 3 files.");
  for (const file of files) {
    if (!ALLOWED.test(file.name)) throw new Error(`${file.name} is not a supported file type.`);
    if (file.size > 5 * 1024 * 1024) throw new Error(`${file.name} is larger than 5 MiB.`);
    const expected = FIRST_BYTES[file.name.split(".").pop().toLowerCase()];
    const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 5).arrayBuffer()));
    if (expected && !start.startsWith(expected)) throw new Error(`${file.name} does not match its file format.`);
  }
}

export function encodeFile(file, caption = "") {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, caption, data: reader.result.split(",")[1] || "" });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

// Read a CSV attachment into { columns, rows }, where each row is an object.
export async function readCsv(file) {
  const response = await fetch(`/api/attachments/${file.id}`);
  const { data, meta } = Papa.parse((await response.text()).replace(/^﻿/, ""), { header: true, dynamicTyping: true, skipEmptyLines: true });
  return { columns: meta.fields, rows: data };
}

export const isCsv = (file) => /\.csv$/i.test(file.name);
export const hasPreview = (file) => /\.(pdf|txt|tex|md|json|tsv|log|bib)$/i.test(file.name);

// A file belongs to a revision if it was added by then and not yet removed.
export const filesAt = (record, revision) => record.attachments.filter((file) =>
  file.added_revision <= revision && (!file.removed_revision || revision < file.removed_revision));
