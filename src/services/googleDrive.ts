export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

function escapeDriveQuery(input: string): string {
  return input.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export async function listDriveFiles(
  accessToken: string,
  query = "",
  maxResults = 8
): Promise<{ files: DriveFileSummary[] }> {
  const limit = Math.max(1, Math.min(20, Math.round(maxResults || 8)));
  const cleanQuery = query.trim();

  const qParts = ["trashed = false"];
  if (cleanQuery) {
    qParts.push(`name contains '${escapeDriveQuery(cleanQuery)}'`);
  }

  const params = new URLSearchParams({
    q: qParts.join(" and "),
    pageSize: String(limit),
    orderBy: "modifiedTime desc",
    fields: "files(id,name,mimeType,modifiedTime,webViewLink,size)",
  });

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Drive API error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { files?: DriveFileSummary[] };
  return { files: data.files ?? [] };
}

export async function readDriveFileContent(
  accessToken: string,
  fileId: string
): Promise<{ name: string; mimeType: string; content: string; webViewLink?: string }> {
  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,webViewLink`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!metaRes.ok) {
    throw new Error(`Unable to read Drive file metadata (${metaRes.status}).`);
  }

  const meta = (await metaRes.json()) as DriveFileSummary;

  let contentUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  if (meta.mimeType === "application/vnd.google-apps.document") {
    contentUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`;
  } else if (meta.mimeType === "application/vnd.google-apps.spreadsheet") {
    contentUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/csv`;
  } else if (meta.mimeType === "application/vnd.google-apps.presentation") {
    contentUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`;
  }

  const contentRes = await fetch(contentUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!contentRes.ok) {
    throw new Error(`Unable to read Drive file content (${contentRes.status}).`);
  }

  const rawText = await contentRes.text();
  const truncated =
    rawText.length > 6000
      ? `${rawText.slice(0, 6000)}\n...[truncated]`
      : rawText;

  return {
    name: meta.name,
    mimeType: meta.mimeType,
    content: truncated,
    webViewLink: meta.webViewLink,
  };
}

export async function createDriveTextFile(
  accessToken: string,
  title: string,
  content: string
): Promise<DriveFileSummary> {
  const metadata = {
    name: title.trim() || "Zoya Note.txt",
    mimeType: "text/plain",
  };

  const boundary = `zoya_boundary_${Date.now()}`;
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(metadata),
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "",
    content,
    `--${boundary}--`,
  ].join("\r\n");

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to create Drive file (${res.status}): ${errText}`);
  }

  return (await res.json()) as DriveFileSummary;
}

export async function updateDriveTextFile(
  accessToken: string,
  fileId: string,
  content: string
): Promise<DriveFileSummary> {
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,webViewLink`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "text/plain; charset=UTF-8",
      },
      body: content,
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to update Drive file (${res.status}): ${errText}`);
  }

  return (await res.json()) as DriveFileSummary;
}

export async function deleteDriveFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to delete Drive file (${res.status}): ${errText}`);
  }
}
