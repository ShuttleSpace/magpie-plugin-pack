// 工作区协作、多 Bot 群聊、会话全流程与穿透网关前端 API 客户端（独立于 shared/api.mjs，避免膨胀官网小票镜像）
import { getJSON, postJSON } from "../shared/api.mjs";

export const collabApi = {
  remoteHubStart: () => postJSON("/api/remote-hub/start", {}),
  remoteHubStop: () => postJSON("/api/remote-hub/stop", {}),
  collabState: () => getJSON("/api/collab/state").catch(() => null),
  collabBot: (payload) => postJSON("/api/collab/bots", payload),
  collabGroup: (payload) => postJSON("/api/collab/groups", payload),
  collabMessage: (payload) => postJSON("/api/collab/messages", payload),
  collabWorkspace: (root, dir = ".") =>
    getJSON(`/api/collab/workspace?root=${encodeURIComponent(root || "")}&dir=${encodeURIComponent(dir || ".")}`).catch(() => ({ ok: false, items: [] })),
  collabUpload: (payload) => postJSON("/api/collab/upload", payload),
  collabSession: (payload) => postJSON("/api/collab/sessions", payload),
  collabHost: (payload) => postJSON("/api/collab/hosts", payload),
};
