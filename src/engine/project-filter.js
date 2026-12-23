// Which Jira project a request belongs to. The browser and the server filter with the same code, so the preview and the
// published receipt cover the same requests.
export const projectOf = (request) => /^(.+)-\d+$/.exec(request?.key ?? '')?.[1] ?? null;

export const projectsOf = (requests) => [...new Set(requests.map(projectOf).filter(Boolean))].sort();
