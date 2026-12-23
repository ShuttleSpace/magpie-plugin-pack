import { useEffect, useRef } from "react";
import { Badge, Banner, Markdown, PageHead, Select } from "../components/ui.jsx";
import { describeFallbackStatus, describeExecutionPath } from "../lib/ui/view-model.js";
import { finishReasonLabel, formatUsage, sessionTitle } from "../lib/ui/chat-view-model.js";
import { providerViewFor } from "../derive.js";

function ChatMessage({ message, messageKey, streaming, chat, store }) {
  const role = message.role === "user" ? "user" : "assistant";
  const path = message.provider ? describeExecutionPath(message.provider) : null;
  const providerLabel = path
    ? path.id === "fallback" ? `${path.label} · ${path.detail ?? ""}`.trim() : String(message.provider)
    : null;
  const content = typeof message.content === "string" ? message.content : "";
  const usageText = formatUsage(message.usage, message.usageUnavailable === true);
  const showFoot = Boolean(usageText) || message.status === "done" || Boolean(message.finishReason) || Boolean(content);

  return (
    <article
      className={`chat-message ${role}${message.status ? ` status-${message.status}` : ""}${streaming ? " streaming" : ""}`}
      data-message-key={messageKey}
      data-q-anchor={role === "user" ? "1" : undefined}
    >
      <div className="chat-message-head">
        <span className="chat-message-role">{role === "user" ? "我" : providerLabel ?? "助手"}</span>
        {path?.id === "fallback" ? (
          <Badge
            text={providerLabel}
            tone="warn"
            title={`执行路径：${path.label}${path.detail ? ` · ${path.detail}` : ""}`}
          />
        ) : null}
        {streaming ? <Badge text="生成中…" tone="warn" title="正在接收流式响应" /> : null}
        {message.status === "error" ? <Badge text="中断" tone="bad" title="响应在完成前中断；不会自动重试" /> : null}
        {message.status === "cancelled" ? <Badge text="已停止" tone="warn" title="用户停止了生成" /> : null}
        {message.pending ? <Badge text="发送中" tone="info" title="等待服务端接受" /> : null}
        {message.failed ? <Badge text="未接受" tone="bad" title="请求未被服务端接受" /> : null}
        {message.finishReason ? (
          <Badge text={finishReasonLabel(message.finishReason)} tone="good" title={`finish_reason=${message.finishReason}`} />
        ) : null}
      </div>

      <div className="chat-message-body">
        {role === "user" ? (
          <div className="chat-user-text">{message.content ?? ""}</div>
        ) : (
          <>
            {message.reasoning ? (
              <details
                className="chat-reasoning"
                open={streaming || chat.reasoningOpen.has(messageKey) ? true : undefined}
                onToggle={(event) => {
                  if (streaming) return;
                  const open = event.currentTarget.open;
                  if (open !== chat.reasoningOpen.has(messageKey)) store.toggleReasoning(messageKey, open);
                }}
              >
                <summary>
                  思考过程
                  <span className="chat-reasoning-hint">{streaming ? "（进行中…）" : "（点击展开）"}</span>
                </summary>
                <div className="chat-reasoning-body">
                  <Markdown text={message.reasoning} />
                </div>
              </details>
            ) : null}
            {content ? (
              <div className="chat-markdown">
                <Markdown text={content} />
              </div>
            ) : streaming ? (
              <div className="chat-typing" role="status" aria-label="正在生成回复">
                <span className="chat-spinner" aria-hidden="true" />
              </div>
            ) : message.toolCalls?.length ? (
              <div className="chat-typing">无文本内容</div>
            ) : null}
            {Array.isArray(message.toolCalls) && message.toolCalls.length > 0 ? (
              <div className="chat-tools">
                <div className="chat-tools-label">工具调用预览 · 仅展示，不执行</div>
                {message.toolCalls.map((call, index) => (
                  <div className="chat-tool-call" key={index}>
                    <div className="chat-tool-head">
                      <strong>{call.name || "未命名工具"}</strong>
                      {call.id ? <code className="chat-inline-code">{call.id}</code> : null}
                    </div>
                    <pre className="chat-tool-args">
                      {typeof call.arguments === "string" && call.arguments ? call.arguments : "（尚无参数）"}
                    </pre>
                  </div>
                ))}
              </div>
            ) : null}
            {message.status === "error" ? (
              <div className="chat-message-error" role="alert">
                {`已中断${message.error?.code ? ` · ${message.error.code}` : ""}：${message.error?.message ?? "响应失败"}`}
              </div>
            ) : message.status === "cancelled" ? (
              <div className="chat-message-note">已停止生成，保留已收到的内容。</div>
            ) : null}
            {showFoot ? (
              <div className="chat-message-foot">
                {usageText ? <span>{`用量：${usageText}`}</span> : null}
                {message.usageUnavailable ? <Badge text="用量不可用" tone="neutral" title="完成帧已到但用量结尾帧缺失" /> : null}
                {content ? (
                  <button className="chat-copy" type="button" onClick={() => store.copyChatText(content)}>
                    复制
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>

      {role === "user" && message.content ? (
        <div className="chat-message-foot">
          <button className="chat-copy" type="button" onClick={() => store.copyChatText(message.content)}>
            复制
          </button>
        </div>
      ) : null}
    </article>
  );
}

export default function Chat({ store }) {
  const state = store.state;
  const chat = state.chat;
  const bridge = store.getBridge();
  const built = providerViewFor(store.state.snapshot);
  const messagesRef = useRef(null);

  useEffect(() => {
    if (bridge) store.ensureChatSessions();
  }, [bridge]);

  const nestCatalog = Array.isArray(store.state.snapshot?.nestProviders) && store.state.snapshot.nestProviders.length > 0
    ? store.state.snapshot.nestProviders
    : built.providers.map((provider) => ({ id: provider.id, name: provider.name }));
  const nestIds = new Set(nestCatalog.map((provider) => provider.id));
  const providers = nestCatalog.map((provider) => provider.id);
  if (store.state.chatProvider && !providers.includes(store.state.chatProvider)) store.state.chatProvider = "";

  const modelMap = new Map();
  const qualifiedNest = (provider, rawId) => {
    if (!nestIds.has(provider) || typeof rawId !== "string" || !rawId) return null;
    return rawId.startsWith(`${provider}/`) ? rawId : `${provider}/${rawId}`;
  };
  for (const model of built.availableModels) {
    if (typeof model.id !== "string") continue;
    const sep = model.id.indexOf("/");
    if (sep > 0 && nestIds.has(model.id.slice(0, sep))) modelMap.set(model.id, model.displayName ?? null);
  }
  for (const account of built.accounts) {
    if (account.models?.state === "listed") {
      for (const rawId of account.models.ids ?? []) {
        const id = qualifiedNest(account.provider, rawId);
        if (id && !modelMap.has(id)) modelMap.set(id, null);
      }
    }
  }
  let modelIds = [...modelMap.keys()].sort((a, b) => a.localeCompare(b));
  if (store.state.chatProvider) modelIds = modelIds.filter((id) => id.startsWith(`${store.state.chatProvider}/`));
  if (store.state.chatModel && !modelIds.includes(store.state.chatModel)) store.state.chatModel = "";

  const eligibleAccounts = built.accounts.filter((account) => account.enabled?.state === "enabled"
    && (!store.state.chatProvider || account.provider === store.state.chatProvider));
  if (store.state.chatAccountRef && !eligibleAccounts.some((account) => account.accountRef === store.state.chatAccountRef)) {
    store.state.chatAccountRef = "";
  }

  const providerOptions = [
    { value: "", label: "全部 Nest 渠道" },
    ...nestCatalog.map((provider) => ({ value: provider.id, label: provider.name })),
  ];
  const providerNameLabel = state.chatProvider
    ? nestCatalog.find((provider) => provider.id === state.chatProvider)?.name ?? state.chatProvider
    : "全部 Nest 渠道";
  const modelOptions = [
    { value: "", label: modelIds.length ? "选择模型…" : "暂无可用模型" },
    ...modelIds.map((id) => ({ value: id, label: id })),
  ];
  const accountOptions = [
    { value: "", label: eligibleAccounts.length ? "选择已启用账号…" : "暂无已启用账号" },
    ...eligibleAccounts.map((account) => ({
      value: account.accountRef,
      label: `${account.title}${account.providerName ? ` · ${account.providerName}` : ""}`,
    })),
  ];

  const activeId = chat.activeId;
  const activeSession = activeId && chat.activeSession?.conversationId === activeId ? chat.activeSession : null;
  const activeStream = activeId ? chat.streams.get(activeId) : null;
  const busy = Boolean(activeStream);
  const fallbackView = describeFallbackStatus(state.snapshot?.fallback ?? null);
  const activePath = activeStream?.state?.provider ? describeExecutionPath(activeStream.state.provider) : null;
  const selectedPathLabel = { auto: "自动（主通道优先）", primary: "仅主通道", fallback: "仅备用引擎" }[store.state.chatPath] ?? "自动（主通道优先）";
  const currentPathText = activePath
    ? `${activePath.label}${activePath.detail ? ` · ${activePath.detail}` : ""}`
    : selectedPathLabel;
  const activeOverlay = activeId ? chat.overlays.get(activeId) ?? [] : [];
  const retryCandidate = activeId ? chat.retries.get(activeId) : null;

  const messageNodes = [];
  if (activeSession?.conversationId === activeId) {
    (activeSession.messages ?? []).forEach((message, index) => {
      const key = `${activeId}:m:${index}`;
      messageNodes.push(
        <ChatMessage key={key} message={message} messageKey={key} chat={chat} store={store} />,
      );
    });
  }
  activeOverlay.forEach((message, index) => {
    const key = `${activeId}:o:${index}`;
    messageNodes.push(
      <ChatMessage key={key} message={message} messageKey={key} chat={chat} store={store} />,
    );
  });
  if (activeStream) {
    const turnState = activeStream.state;
    const streaming = turnState.status === "idle" || turnState.status === "streaming";
    const key = `${activeId}:s`;
    messageNodes.push(
      <ChatMessage
        key={key}
        messageKey={key}
        chat={chat}
        store={store}
        streaming={streaming}
        message={{
          role: "assistant",
          content: turnState.text,
          reasoning: turnState.reasoning,
          toolCalls: turnState.toolCalls,
          usage: turnState.usage,
          usageUnavailable: turnState.usageUnavailable,
          finishReason: turnState.finishReason,
          provider: turnState.provider,
          status: turnState.status === "idle" ? null : turnState.status,
          error: turnState.error,
        }}
      />,
    );
  }

  const draftKey = activeId ?? "";
  const draft = chat.drafts.get(draftKey) ?? "";
  const streamingNow = busy && activeStream && (activeStream.state.status === "idle" || activeStream.state.status === "streaming");
  const hasSession = Boolean(activeSession);
  const canSend = Boolean(bridge) && !busy && store.canSend({ hasSession, draft, busy });
  const blockedReason = store.sendBlocked({ hasSession, draft, busy });

  const inputRef = useRef(null);
  const totalLen = (
    (activeSession?.messages ?? []).reduce((sum, m) => sum + (m.content?.length ?? 0) + (m.reasoning?.length ?? 0), 0)
    + activeOverlay.reduce((sum, m) => sum + (m.content?.length ?? 0) + (m.reasoning?.length ?? 0), 0)
    + (activeStream?.state ? (activeStream.state.text?.length ?? 0) + (activeStream.state.reasoning?.length ?? 0) : 0)
  );
  const sessionMessages = activeSession?.messages ?? null;
  const NEAR_BOTTOM_PX = 48;
  const ANCHOR_EPS = 24;
  const ANCHOR_PAD = 8;

  function scrollMessagesToBottom() {
    const box = messagesRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }
  function jumpTo(top) {
    const box = messagesRef.current;
    if (box) box.scrollTo({ top, behavior: "smooth" });
  }
  function anchorTops() {
    const box = messagesRef.current;
    if (!box) return [];
    const base = box.getBoundingClientRect().top - box.scrollTop;
    return Array.from(box.querySelectorAll("[data-q-anchor]")).map((node) => node.getBoundingClientRect().top - base);
  }
  function goTop() {
    jumpTo(0);
  }
  function goBottom() {
    const box = messagesRef.current;
    if (box) jumpTo(box.scrollHeight);
  }
  function goPrevQ() {
    const box = messagesRef.current;
    if (!box) return;
    const hit = anchorTops().filter((top) => top < box.scrollTop - ANCHOR_EPS).pop();
    jumpTo(hit == null ? 0 : hit - ANCHOR_PAD);
  }
  function goNextQ() {
    const box = messagesRef.current;
    if (!box) return;
    const hit = anchorTops().find((top) => top > box.scrollTop + ANCHOR_EPS);
    jumpTo(hit == null ? box.scrollHeight : hit - ANCHOR_PAD);
  }

  // 切换/刷新/新建会话或回填整段消息 → 重新贴底；流式增量只在贴底状态时跟随。
  useEffect(() => {
    if (!chat.autoScroll) store.setAutoScroll(true);
    scrollMessagesToBottom();
  }, [activeId, sessionMessages]);
  useEffect(() => {
    if (chat.autoScroll) scrollMessagesToBottom();
  }, [totalLen, chat.autoScroll]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  const searchValue = chat.search ?? "";
  const filteredSessions = chat.sessions.filter((session) => {
    if (!searchValue.trim()) return true;
    const needle = searchValue.trim().toLowerCase();
    return sessionTitle(session, "新对话").toLowerCase().includes(needle);
  });

  const toolbar = (
    <div className="chat-toolbar">
      <div className="chat-selects">
        <Select
          id="chat-mode"
          value={store.state.chatMode}
          options={[
            { value: "auto", label: "自动路由" },
            { value: "pinned", label: "置顶账号" },
          ]}
          onChange={(value) => store.setChatMode(value)}
          label="路由模式"
        />
        <Select
          id="chat-path"
          value={state.chatPath}
          options={[
            { value: "auto", label: "自动（主通道失败后降级）" },
            { value: "primary", label: "仅主通道" },
            { value: "fallback", label: "仅备用引擎" },
          ]}
          onChange={(value) => store.setChatPath(value)}
          label="执行路径"
        />
        <Select
          id="chat-provider"
          value={store.state.chatProvider}
          options={providerOptions}
          onChange={(value) => store.setChatProvider(value)}
          label="Chat Provider"
        />
        <Select
          id="chat-model"
          value={store.state.chatModel}
          options={modelOptions}
          onChange={(value) => store.setChatModel(value)}
          disabled={modelIds.length === 0}
          label="Chat 模型"
        />
        <Select
          id="chat-account"
          value={store.state.chatAccountRef}
          options={accountOptions}
          onChange={(value) => store.setChatAccountRef(value)}
          disabled={store.state.chatMode !== "pinned" || eligibleAccounts.length === 0}
          label="置顶账号"
        />
      </div>
    </div>
  );

  const history = (
    <aside className="chat-history">
      <div className="eyebrow">会话</div>
      <button className="button secondary" type="button" disabled={!bridge} onClick={() => store.createChatSession()}>
        ＋ 新建会话
      </button>
      <input
        id="chat-search"
        className="chat-search"
        type="search"
        placeholder="搜索会话标题…"
        aria-label="搜索会话"
        value={searchValue}
        onChange={(event) => store.setChatSearch(event.target.value)}
      />
      <div className="history-label">本地会话</div>
      {chat.sessionsState === "unavailable" && chat.sessionsError ? (
        <div className="chat-history-note">{`会话列表不可用：${chat.sessionsError}`}</div>
      ) : null}
      {filteredSessions.length === 0 ? (
        <div className="history-empty">{chat.sessions.length === 0 ? "暂无本地会话" : "没有匹配的会话"}</div>
      ) : (
        filteredSessions.map((session) => {
          const selected = session.conversationId === activeId;
          const renaming = chat.renameId === session.conversationId;
          const confirming = chat.deleteConfirmId === session.conversationId;
          const title = sessionTitle(session, "新对话");
          if (renaming) {
            return (
              <div className="history-item selected renaming" key={session.conversationId}>
                <input
                  id="chat-rename-input"
                  className="chat-rename-input"
                  type="text"
                  value={chat.renameValue ?? title}
                  aria-label="会话标题"
                  onChange={(event) => store.setRenameValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      store.submitChatRename(session.conversationId, chat.renameValue ?? title);
                    } else if (event.key === "Escape") {
                      store.cancelRename();
                    }
                  }}
                />
                <div className="history-item-actions">
                  <button
                    className="history-action"
                    type="button"
                    onClick={() => store.submitChatRename(session.conversationId, chat.renameValue ?? title)}
                  >
                    保存
                  </button>
                  <button className="history-action" type="button" onClick={() => store.cancelRename()}>
                    取消
                  </button>
                </div>
              </div>
            );
          }
          return (
            <div
              className={`history-item${selected ? " selected" : ""}`}
              key={session.conversationId}
              role="button"
              tabIndex={0}
              aria-current={selected ? "true" : undefined}
              onClick={() => store.selectChatSession(session.conversationId)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  store.selectChatSession(session.conversationId);
                }
              }}
            >
              <div className="history-item-title">{title}</div>
              <div className="history-item-meta">
                {`${session.messageCount ?? 0} 条消息${session.mode === "pinned" ? " · 置顶" : " · 自动"}`}
              </div>
              <div className="history-item-actions">
                <button
                  className="history-action"
                  type="button"
                  title="重命名会话"
                  onClick={(event) => {
                    event.stopPropagation();
                    store.startRename(session);
                  }}
                >
                  重命名
                </button>
                <button
                  className={`history-action${confirming ? " danger" : ""}`}
                  type="button"
                  title={confirming ? "再次点击确认删除" : "删除会话"}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (confirming) store.deleteChatSessionById(session.conversationId);
                    else store.requestDelete(session.conversationId);
                  }}
                >
                  {confirming ? "确认删除" : "删除"}
                </button>
              </div>
            </div>
          );
        })
      )}
      <div className="chat-history-note">会话保存在当前 Magpie 进程内存中，重启后清空。聊天内容不会写入浏览器存储。</div>
    </aside>
  );

  let body;
  if (chat.loadingSession && !activeSession) {
    body = (
      <div className="chat-body">
        <div className="chat-empty"><p>正在加载会话…</p></div>
      </div>
    );
  } else if (messageNodes.length === 0) {
    body = (
      <div className="chat-body">
        <div className="chat-empty">
          <div className="chat-emblem"><img src="./icon.svg" alt="" /></div>
          <h2>{activeSession ? "开始这段对话" : "开始新的对话"}</h2>
          <p>
            {activeSession
              ? "输入消息并选择模型；账号路由由会话自身的自动/置顶配置决定。"
              : "选择 Provider、模型与账号路由，先新建会话，再发送第一条消息。"}
          </p>
          <div className="chat-reuse">只读会话数据 · 不创建重复账号</div>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="chat-wrap">
        <div
          className="chat-messages"
          id="chat-messages"
          role="log"
          aria-live="polite"
          ref={messagesRef}
          onScroll={(event) => {
            const el = event.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
            if (atBottom !== chat.autoScroll) store.setAutoScroll(atBottom);
          }}
        >
          {messageNodes}
        </div>
        <div className="chat-nav" role="group" aria-label="消息导航">
          <button className="chat-nav-btn" type="button" title="回到顶端" aria-label="回到顶端" onClick={goTop}>«</button>
          <button className="chat-nav-btn" type="button" title="上一个问题" aria-label="上一个问题" onClick={goPrevQ}>‹</button>
          <button className="chat-nav-btn" type="button" title="下一个问题" aria-label="下一个问题" onClick={goNextQ}>›</button>
          <button className="chat-nav-btn" type="button" title="回到底部" aria-label="回到底部" onClick={goBottom}>»</button>
        </div>
      </div>
    );
  }

  const retryBanner = retryCandidate ? (
    <div className="chat-retry" role="alert">
      <div className="chat-retry-text">
        {`发送失败：${retryCandidate.error?.message ?? "请求未被接受"}（请求未被接受，可安全重试）`}
      </div>
      <button className="button secondary" type="button" onClick={() => store.sendChatMessage({ retry: true })}>
        重新发送
      </button>
    </div>
  ) : null;

  const composer = (
    <div className="chat-composer">
      {retryBanner}
      <div className="composer-box">
        <textarea
          id="chat-input"
          ref={inputRef}
          rows={2}
          disabled={!bridge}
          value={draft}
          placeholder={busy ? "正在生成回复…可先输入下一条消息" : "输入消息，Enter 发送（Shift+Enter 换行）"}
          aria-label="消息输入"
          onChange={(event) => store.setChatDraft(draftKey, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
              event.preventDefault();
              if (canSend) store.sendChatMessage();
            }
          }}
        />
        <div className="composer-foot">
          <span className="composer-hint">
            {busy ? "正在接收流式响应…" : blockedReason || "Enter 发送 · Shift+Enter 换行 · 账号选择由会话持有"}
          </span>
          <div className="composer-actions">
            {streamingNow ? (
              <button className="button secondary" type="button" onClick={() => store.cancelStream()}>
                停止生成
              </button>
            ) : null}
            <button className="button primary" type="button" disabled={!canSend} onClick={() => store.sendChatMessage()}>
              发送
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <PageHead
        eyebrow="CHAT"
        title="Chat"
        subtitle="复用 Magpie 账号与模型目录；Desktop 与 Web 共用同一 Chat Pipeline。"
        right={<Badge text="Chat" tone="info" title="会话保存在当前进程内存中，重启后清空" />}
      />
      {store.state.transportError ? <Banner text={`Host Bridge 不可用：${store.state.transportError}`} type="error" /> : null}
      {store.state.error ? (
        <Banner text={`刷新失败：${store.state.error}`} type="error" />
      ) : store.state.status === "stale" ? (
        <Banner text="最近一次刷新失败，当前显示上次成功读取的只读快照。" type="warn" />
      ) : null}
      <Banner text="真实 Host / Provider 端到端尚未验证（Stage 3.4.5）；页面不会展示未经确认的认证或计费状态。" type="info" />
      <div className="chat-shell">
        {history}
        <div className="chat-main">
          <div className="chat-session-head">
            <div className="chat-session-title">
              <strong>{activeSession ? sessionTitle(activeSession, "新对话") : "新对话"}</strong>
              <span className="chat-session-sub">{providerNameLabel}</span>
            </div>
            <div className="chat-session-actions">
              <button className="button secondary" type="button" disabled={!bridge} onClick={() => store.createChatSession()}>
                新建会话
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={!bridge || !activeSession || busy || chat.refreshingSession}
                title="重新拉取当前会话的消息"
                onClick={() => store.refreshChatSession()}
              >
                {chat.refreshingSession ? "刷新中…" : "刷新会话"}
              </button>
            </div>
          </div>
          <div className="chat-runtime-strip" id="chat-runtime-strip">
            <Badge
              text={`当前执行路径：${currentPathText}`}
              tone={activePath?.id === "fallback" ? "warn" : "info"}
              title="发送前为已选执行路径，收到首个事件后以实际响应为准"
            />
            <Badge text={fallbackView.label} tone={fallbackView.tone} title="备用引擎来自本地只读快照，不代表已验证真实浏览器引擎" />
            <span className="chat-runtime-detail">{fallbackView.detail}</span>
          </div>
          {toolbar}
          {body}
          {composer}
        </div>
      </div>
    </>
  );
}
