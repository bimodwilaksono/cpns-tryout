export interface TabLockOptions {
  userId: string;
  attemptId: string;
  onLeadershipChange: (isLeader: boolean) => void;
}

export interface TabLockHandle {
  readonly supported: boolean;
  isLeader: () => boolean;
  claim: () => void;
  release: () => void;
}

type TabLockMessage =
  | { type: "HELLO"; tabId: string; sentAt: number }
  | { type: "HEARTBEAT"; tabId: string; leaderSince: number; sentAt: number }
  | { type: "CLAIM"; tabId: string; sentAt: number }
  | { type: "RELEASE"; tabId: string; sentAt: number };

const HEARTBEAT_INTERVAL_MS = 2000;
const STALE_LEADER_MS = 5500;

function generateTabId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createTabLock(options: TabLockOptions): TabLockHandle {
  const { userId, attemptId, onLeadershipChange } = options;

  if (
    typeof window === "undefined" ||
    typeof BroadcastChannel === "undefined"
  ) {
    return {
      supported: false,
      isLeader: () => true,
      claim: () => {},
      release: () => {},
    };
  }

  const tabId = generateTabId();
  const channelName = `tryoutcpns:tablock:v1:${userId}:${attemptId}`;
  const channel = new BroadcastChannel(channelName);

  let currentLeader = true;
  let leaderSince = Date.now();
  let lastExternalHeartbeatAt = 0;
  let disposed = false;

  const setLeader = (next: boolean) => {
    if (currentLeader !== next) {
      currentLeader = next;
      if (next) {
        leaderSince = Date.now();
      }
      onLeadershipChange(next);
    }
  };

  const post = (msg: TabLockMessage) => {
    if (disposed) return;
    try {
      channel.postMessage(msg);
    } catch {
      // Channel might be closing
    }
  };

  channel.onmessage = (event: MessageEvent<TabLockMessage>) => {
    const msg = event.data;
    if (!msg || msg.tabId === tabId) return;

    const now = Date.now();
    switch (msg.type) {
      case "HELLO": {
        if (currentLeader) {
          post({
            type: "HEARTBEAT",
            tabId,
            leaderSince,
            sentAt: now,
          });
        }
        break;
      }
      case "HEARTBEAT": {
        lastExternalHeartbeatAt = now;
        // If another tab was already leader earlier, yield to it.
        if (currentLeader && msg.leaderSince <= leaderSince) {
          setLeader(false);
        }
        break;
      }
      case "CLAIM": {
        lastExternalHeartbeatAt = now;
        setLeader(false);
        break;
      }
      case "RELEASE": {
        lastExternalHeartbeatAt = 0;
        break;
      }
    }
  };

  // Announce presence; if an existing leader replies within heartbeat window, we yield.
  post({ type: "HELLO", tabId, sentAt: Date.now() });

  const heartbeatTimer = window.setInterval(() => {
    if (disposed) return;
    const now = Date.now();
    if (currentLeader) {
      post({
        type: "HEARTBEAT",
        tabId,
        leaderSince,
        sentAt: now,
      });
    } else if (
      lastExternalHeartbeatAt > 0 &&
      now - lastExternalHeartbeatAt > STALE_LEADER_MS
    ) {
      // Previous leader went away without explicit RELEASE; reclaim automatically.
      lastExternalHeartbeatAt = 0;
      setLeader(true);
      post({
        type: "HEARTBEAT",
        tabId,
        leaderSince,
        sentAt: now,
      });
    }
  }, HEARTBEAT_INTERVAL_MS);

  const handleBeforeUnload = () => {
    if (currentLeader) {
      post({ type: "RELEASE", tabId, sentAt: Date.now() });
    }
  };
  window.addEventListener("beforeunload", handleBeforeUnload);

  return {
    supported: true,
    isLeader: () => currentLeader,
    claim: () => {
      if (disposed) return;
      lastExternalHeartbeatAt = 0;
      setLeader(true);
      post({ type: "CLAIM", tabId, sentAt: Date.now() });
    },
    release: () => {
      if (disposed) return;
      disposed = true;
      window.clearInterval(heartbeatTimer);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      if (currentLeader) {
        post({ type: "RELEASE", tabId, sentAt: Date.now() });
      }
      try {
        channel.close();
      } catch {
        // Ignore
      }
    },
  };
}
