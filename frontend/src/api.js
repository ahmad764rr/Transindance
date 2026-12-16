// Every request to the backend goes through this file.

const headers = { "Content-Type": "application/json", "X-LabTrace-Page": "1" };

function check(reply) {
  if (reply.error) throw Object.assign(new Error(reply.error), { status: reply.status });
  return reply;
}

export async function api(path, method = "GET", body) {
  const response = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
  return check(await response.json());
}

// fetch() cannot report upload progress, so saving a record uses XMLHttpRequest.
export function upload(path, method, body, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, path);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => onProgress(Math.round((100 * event.loaded) / event.total));
    request.onerror = () => reject(new Error("The connection was lost. Your text is still here, so try again."));
    request.onload = () => {
      try {
        resolve(check(JSON.parse(request.responseText)));
      } catch (error) {
        reject(error);
      }
    };
    request.send(JSON.stringify(body));
  });
}

export function download(name, type, text) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
