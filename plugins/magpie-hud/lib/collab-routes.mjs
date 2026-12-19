// 鹊楼工作区协作、多 Bot 群聊、会话全流程、多主机控制与 magpie-hubd 网关 HTTP 路由模块。
//
// 独立于 pageservice.mjs 主体，保持所有响应格式、错误兜底与 SSE 广播集中在一处，杜绝重复代码。
import {
  abortRoomMessage,
  addGroupMember,
  addRemoteHost,
  clearRoomMessages,
  createBot,
  createGroup,
  createManagedSession,
  deleteBot,
  deleteGroup,
  deleteManagedSession,
  forkManagedSession,
  getCollabState,
  getOrCreateDmGroup,
  listWorkspaceTree,
  probeRemoteHost,
  removeGroupMember,
  removeRemoteHost,
  restoreHiddenSessions,
  saveWorkspaceAttachment,
  sendRoomMessage,
  updateBot,
  updateGroup,
} from "./collab-hub.mjs";
import {
  probeHubdStatus,
  requestHubdPairOffer,
  revokeHubdDevice,
  startHubdDaemon,
  stopHubdDaemon,
} from "./hub-bridge.mjs";

const JSON_TYPE = "application/json; charset=utf-8";
const MAX_UPLOAD_BODY_BYTES = 3 * 1024 * 1024;

export const COLLAB_POST_PATHS = Object.freeze([
  "/api/collab/bots",
  "/api/collab/groups",
  "/api/collab/messages",
  "/api/collab/upload",
  "/api/collab/sessions",
  "/api/collab/hosts",
  "/api/remote-hub/pair",
  "/api/remote-hub/revoke",
  "/api/remote-hub/start",
  "/api/remote-hub/stop",
]);

function runJson(send, fn, { failStatus = 400, onOk = null } = {}) {
  (async () => {
    try {
      const out = await fn();
      if (onOk) onOk(out);
      const ok = out?.ok !== false;
      send(ok ? 200 : failStatus, JSON_TYPE, JSON.stringify(out));
    } catch (error) {
      send(failStatus, JSON_TYPE, JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
    }
  })();
}

function runWithBody(req, readBody, send, fn, { limit = 64 * 1024, failStatus = 400, onOk = null } = {}) {
  (async () => {
    const body = await readBody(req, limit);
    if (body.error) {
      send(body.code, JSON_TYPE, JSON.stringify({ ok: false, error: body.error }));
      return;
    }
    try {
      const out = await fn(body.value ?? {});
      if (onOk) onOk(out);
      const ok = out?.ok !== false;
      send(ok ? 200 : failStatus, JSON_TYPE, JSON.stringify(out));
    } catch (error) {
      send(failStatus, JSON_TYPE, JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
    }
  })();
}

function handleBotAction(v) {
  const action = String(v.action || "create").toLowerCase();
  if (action === "update") return { ok: true, bot: updateBot(v.id, v) };
  if (action === "delete") return deleteBot(v.id);
  return { ok: true, bot: createBot(v) };
}

function handleGroupAction(v) {
  const action = String(v.action || "create").toLowerCase();
  if (action === "update") return { ok: true, group: updateGroup(v.id, v) };
  if (action === "delete") return deleteGroup(v.id);
  if (action === "add-member") return { ok: true, group: addGroupMember(v.groupId ?? v.id, v.botId) };
  if (action === "remove-member") return { ok: true, group: removeGroupMember(v.groupId ?? v.id, v.botId) };
  if (action === "dm") return { ok: true, group: getOrCreateDmGroup(v.botId) };
  return { ok: true, group: createGroup(v) };
}

function handleMessageAction(v, notify) {
  const action = String(v.action || "send").toLowerCase();
  if (action === "abort") return abortRoomMessage(v.groupId, v.messageId, process.env, notify);
  if (action === "clear") return clearRoomMessages(v.groupId);
  return sendRoomMessage({
    groupId: v.groupId,
    text: v.text,
    modelOverride: v.modelOverride,
    attachments: v.attachments,
    onUpdate: notify,
  });
}

function handleSessionAction(v) {
  const action = String(v.action || "create").toLowerCase();
  if (action === "fork") return forkManagedSession(v);
  if (action === "delete") return deleteManagedSession(v.sessionId ?? v.id);
  if (action === "restore") return restoreHiddenSessions(v.sessionId ?? null);
  return createManagedSession(v);
}

function handleHostAction(v) {
  const action = String(v.action || "add").toLowerCase();
  if (action === "remove" || action === "delete") return removeRemoteHost(v.id);
  if (action === "probe") return probeRemoteHost(v.id);
  return { ok: true, host: addRemoteHost(v) };
}

export function handleCollabAndRemoteRoute({ req, path, query, send, readBody, broadcastEvent }) {
  const notify = (payload = {}) => broadcastEvent?.("collab", payload);

  if (path === "/api/collab/state" && req.method === "GET") {
    runJson(send, () => getCollabState());
    return true;
  }
  if (path === "/api/collab/workspace" && req.method === "GET") {
    runJson(send, () => listWorkspaceTree(query.get("root") || "", query.get("dir") || "."));
    return true;
  }
  if (path === "/api/collab/bots" && req.method === "POST") {
    runWithBody(req, readBody, send, handleBotAction, { onOk: () => notify({ kind: "bots" }) });
    return true;
  }
  if (path === "/api/collab/groups" && req.method === "POST") {
    runWithBody(req, readBody, send, handleGroupAction, { onOk: () => notify({ kind: "groups" }) });
    return true;
  }
  if (path === "/api/collab/messages" && req.method === "POST") {
    runWithBody(req, readBody, send, (v) => handleMessageAction(v, notify), { onOk: () => notify({ kind: "messages" }) });
    return true;
  }
  if (path === "/api/collab/upload" && req.method === "POST") {
    runWithBody(req, readBody, send, saveWorkspaceAttachment, { limit: MAX_UPLOAD_BODY_BYTES });
    return true;
  }
  if (path === "/api/collab/sessions" && req.method === "POST") {
    runWithBody(req, readBody, send, handleSessionAction, { onOk: () => notify({ kind: "sessions" }) });
    return true;
  }
  if (path === "/api/collab/hosts" && req.method === "POST") {
    runWithBody(req, readBody, send, handleHostAction, { onOk: () => notify({ kind: "hosts" }) });
    return true;
  }
  if (path === "/api/remote-hub" && req.method === "GET") {
    runJson(send, () => probeHubdStatus(), { failStatus: 500 });
    return true;
  }
  if (path === "/api/remote-hub/pair" && req.method === "POST") {
    runJson(send, () => requestHubdPairOffer());
    return true;
  }
  if (path === "/api/remote-hub/revoke" && req.method === "POST") {
    runWithBody(req, readBody, send, (v) => revokeHubdDevice(v.deviceId));
    return true;
  }
  if (path === "/api/remote-hub/start" && req.method === "POST") {
    runJson(send, () => startHubdDaemon());
    return true;
  }
  if (path === "/api/remote-hub/stop" && req.method === "POST") {
    runJson(send, () => stopHubdDaemon());
    return true;
  }
  return false;
}
