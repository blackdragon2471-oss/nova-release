/* 개인 구글 드라이브의 0.NOVA 폴더(폰 앱이 자동 백업을 올리는 그 폴더)를 읽고 쓴다.
   회사 계정이 아니라 사용자 개인 계정 전용. 이 파일은 구글 로그인 토큰만 다루고, 그 외에는 아무 것도 저장하지 않는다. */
const Drive = (() => {
  let tokenClient = null;
  let accessToken = null;

  function init(clientId, onToken) {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: "https://www.googleapis.com/auth/drive",
      callback: (resp) => {
        if (resp.error) { onToken(null, resp); return; }
        accessToken = resp.access_token;
        onToken(accessToken, null);
      },
    });
  }

  function signIn() {
    if (!tokenClient) throw new Error("구글 클라이언트가 아직 준비되지 않음");
    tokenClient.requestAccessToken({ prompt: "" });
  }

  function signOut() {
    if (accessToken) google.accounts.oauth2.revoke(accessToken, () => {});
    accessToken = null;
  }

  function token() { return accessToken; }

  async function api(path, opts = {}) {
    const res = await fetch("https://www.googleapis.com/drive/v3/" + path, {
      ...opts,
      headers: { Authorization: "Bearer " + accessToken, ...(opts.headers || {}) },
    });
    if (!res.ok) throw new Error("드라이브 호출 실패 " + res.status);
    return res;
  }

  /** 이름으로 파일을 찾는다. trashed=false. 여러 개면 가장 최근 것. */
  async function findByName(name, parentId) {
    let q = `name='${name.replace(/'/g, "\\'")}' and trashed=false`;
    if (parentId) q += ` and '${parentId}' in parents`;
    const res = await api("files?q=" + encodeURIComponent(q) + "&fields=" + encodeURIComponent("files(id,name,parents,modifiedTime)") + "&orderBy=modifiedTime desc&pageSize=5");
    const json = await res.json();
    return (json.files && json.files[0]) || null;
  }

  async function downloadBytes(fileId) {
    const res = await api(`files/${fileId}?alt=media`);
    return await res.arrayBuffer();
  }

  async function downloadText(fileId) {
    const res = await api(`files/${fileId}?alt=media`);
    return await res.text();
  }

  /** parentId 폴더 안에 name 파일을 만들거나(없으면) 덮어쓴다(있으면). */
  async function upload(name, parentId, text, mime, existingId) {
    const boundary = "novaboundary" + Date.now();
    const meta = existingId ? {} : { name, parents: parentId ? [parentId] : undefined };
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n${text}\r\n--${boundary}--`;
    const url = existingId
      ? `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart`
      : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;
    const res = await fetch(url, {
      method: existingId ? "PATCH" : "POST",
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    if (!res.ok) throw new Error("드라이브 올리기 실패 " + res.status);
    return await res.json();
  }

  async function remove(fileId) {
    await api(`files/${fileId}`, { method: "DELETE" });
  }

  return { init, signIn, signOut, token, findByName, downloadBytes, downloadText, upload, remove };
})();
