import { describe, expect, it, vi } from "vitest";
import { DurableObject } from "cloudflare:workers";
import { calculateChecksum, createSyncEnvelope } from "../src/lib/syncModel.js";
import worker, { SherllyUserData } from "../cloudflare/worker.js";

vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));

const defaultUserDataReader = async () => ({
  schemaVersion: 1,
  revision: 0,
  updatedAt: "2026-07-28T00:00:00.000Z",
  deviceId: "test-device",
  checksum: "sha256:test",
  data: {
    tasks: [],
    candidates: [],
    logs: [],
    vaultItems: [],
    tools: [],
    habits: [],
    vaultCandidates: [],
    tombstones: [],
    settings: { soundEnabled: true, externalConnections: [] },
  },
});

function createWorkerEnv({ apiToken = "configured-api-token", readUserData = defaultUserDataReader } = {}) {
  const userDataStub = {
    read: vi.fn(readUserData),
  };

  const authStub = {
    fetch: vi.fn(async (input, init = {}) => {
      const url = new URL(input);
      const headers = new Headers(init.headers || {});

      if (url.pathname === "/session") {
        if (headers.get("Authorization") === "Bearer valid-session-token") {
          return new Response(JSON.stringify({
            session: { id: "session-1", userId: "user-1" },
            user: { id: "user-1", username: "tester" },
          }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }

        return new Response(JSON.stringify({ message: "请先登录" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({
        session: { id: "session-1", userId: "user-1" },
        user: { id: "user-1", username: "tester" },
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  };

  return {
    SHERLLY_API_TOKEN: apiToken,
    SHERLLY_AUTH_STORE: {
      idFromName: vi.fn(() => "auth-id"),
      get: vi.fn(() => authStub),
    },
    SHERLLY_USER_DATA: {
      getByName: vi.fn(() => userDataStub),
    },
    AI: {
      run: vi.fn(async () => ({ response: "AI response" })),
    },
    WORKERS_AI_MODEL: "test-model",
    CORS_ORIGIN: "http://localhost:5188",
    __authStub: authStub,
    __userDataStub: userDataStub,
  };
}

describe("Cloudflare Worker routing", () => {
  it("exports the user data store as an RPC-capable Durable Object", () => {
    expect(SherllyUserData.prototype).toBeInstanceOf(DurableObject);
  });

  it("routes a valid AI POST before the data endpoint guard", async () => {
    const env = createWorkerEnv();
    const response = await worker.fetch(new Request("https://worker.example/api/ai", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-session-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prompt: "整理任务" }),
    }), env);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      model: "test-model",
      answer: "AI response",
    });
    expect(env.AI.run).toHaveBeenCalledOnce();
  });

  it.each([
    ["GET", "/api/ai"],
    ["PUT", "/api/attachments"],
  ])("returns 405 for unsupported %s %s without falling through to data", async (method, pathname) => {
    const env = createWorkerEnv();
    const response = await worker.fetch(new Request(`https://worker.example${pathname}`, {
      method,
      headers: { Authorization: "Bearer valid-session-token" },
    }), env);

    expect(response.status).toBe(405);
    expect(await response.json()).toMatchObject({
      ok: false,
      message: "Method not allowed",
    });
    expect(env.AI.run).not.toHaveBeenCalled();
  });

  it("allows login without the configured API token", async () => {
    const env = createWorkerEnv({ apiToken: "server-only-token" });
    const response = await worker.fetch(new Request("https://worker.example/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "tester", password: "password" }),
    }), env);

    expect(response.status).toBe(200);
    expect(env.__authStub.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/login"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("allows an authenticated data request without the API token", async () => {
    const env = createWorkerEnv({ apiToken: "server-only-token" });
    const response = await worker.fetch(new Request("https://worker.example/api/data", {
      method: "GET",
      headers: { Authorization: "Bearer valid-session-token" },
    }), env);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revision: 0 });
    expect(env.__userDataStub.read).toHaveBeenCalledOnce();
    expect(response.headers.get("Server-Timing")).toMatch(/auth;dur=\d+, snapshot;dur=\d+, json;dur=\d+/);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it.each([
    ["nonzero revision", { revision: 1, data: {} }],
    ["revision zero with a task", { revision: 0, data: { tasks: [{ id: "task" }] } }],
    ["revision zero with a reminder", { revision: 0, data: { reminders: [{ id: "reminder" }] } }],
    ["revision zero with a tombstone", { revision: 0, data: { tombstones: [{ entityId: "deleted" }] } }],
  ])("does not read legacy KV for %s", async (_description, current) => {
    const env = createWorkerEnv({ readUserData: async () => current });
    env.SHERLLY_DATA = { get: vi.fn(() => { throw new Error("unexpected KV read"); }) };
    const response = await worker.fetch(new Request("https://worker.example/api/data", {
      headers: { Authorization: "Bearer valid-session-token" },
    }), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(current);
    expect(env.SHERLLY_DATA.get).not.toHaveBeenCalled();
  });

  it("recovers legacy data for an untouched empty snapshot", async () => {
    const current = await defaultUserDataReader();
    const env = createWorkerEnv({ readUserData: async () => current });
    env.SHERLLY_DATA = { get: vi.fn(async () => JSON.stringify({ tasks: [{ id: "legacy" }] })) };
    env.__userDataStub.migrateLegacy = vi.fn(async (data) => ({ ...current, data }));
    const response = await worker.fetch(new Request("https://worker.example/api/data", {
      headers: { Authorization: "Bearer valid-session-token" },
    }), env);
    expect(response.status).toBe(200);
    expect((await response.json()).data.tasks).toEqual([{ id: "legacy" }]);
    expect(env.SHERLLY_DATA.get).toHaveBeenCalledWith("appData:user-1");
    expect(env.__userDataStub.migrateLegacy).toHaveBeenCalledOnce();
  });

  it("initializes an absent snapshot from legacy KV", async () => {
    const env = createWorkerEnv({ readUserData: async () => null });
    env.SHERLLY_DATA = { get: vi.fn(async () => JSON.stringify({ tasks: [{ id: "legacy" }] })) };
    env.__userDataStub.initializeLegacy = vi.fn(async (data) => ({ revision: 0, data }));
    const response = await worker.fetch(new Request("https://worker.example/api/data", {
      headers: { Authorization: "Bearer valid-session-token" },
    }), env);
    expect((await response.json()).data.tasks).toEqual([{ id: "legacy" }]);
    expect(env.__userDataStub.initializeLegacy).toHaveBeenCalledOnce();
  });

  it("logs the underlying error while returning a safe 500 response", async () => {
    const error = new Error("SQLite read failed");
    const env = createWorkerEnv({ readUserData: async () => { throw error; } });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await worker.fetch(new Request("https://worker.example/api/data", {
        headers: { Authorization: "Bearer valid-session-token" },
      }), env);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ ok: false, message: "服务暂时不可用，请稍后重试" });
      expect(consoleError).toHaveBeenCalledWith("Worker request failed", expect.objectContaining({
        method: "GET",
        pathname: "/api/data",
        status: 500,
        message: "SQLite read failed",
      }));
    } finally {
      consoleError.mockRestore();
    }
  });

  it("rejects a data request without a valid session", async () => {
    const env = createWorkerEnv({ apiToken: "server-only-token" });
    const response = await worker.fetch(new Request("https://worker.example/api/data", {
      method: "GET",
    }), env);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      ok: false,
      message: "请先登录",
    });
    expect(env.__userDataStub.read).not.toHaveBeenCalled();
  });

  it("does not access user data when the session is invalid, even with an API token", async () => {
    const env = createWorkerEnv({ apiToken: "server-only-token" });
    const response = await worker.fetch(new Request("https://worker.example/api/data", {
      method: "GET",
      headers: {
        Authorization: "Bearer expired-session-token",
        "X-Sherlly-Token": "server-only-token",
      },
    }), env);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      ok: false,
      message: "请先登录",
    });
    expect(env.__userDataStub.read).not.toHaveBeenCalled();
  });
});


describe("Durable Object snapshot writes", () => {
  async function setup() {
    const envelope = await defaultUserDataReader();
    envelope.data.tasks = [{ id: "restored" }];
    const store = { readCurrent: () => envelope, saveBackup: vi.fn(), saveCurrent: vi.fn() };
    const payload = { schemaVersion: 3, deviceId: "old-client", baseRevision: 0, data: { ...envelope.data, tasks: [] } };
    return { store, payload, write: () => SherllyUserData.prototype.write.call(store, payload) };
  }
  it("rejects a blank or partial upload from an old client even with the correct revision", async () => {
    const { store, payload, write } = await setup();
    expect(await write()).toMatchObject({ status: 422, code: "UNCONFIRMED_DELETION" });
    payload.data = {};
    expect(await write()).toMatchObject({ status: 422, code: "INVALID_SNAPSHOT" });
    expect(store.saveBackup).not.toHaveBeenCalled();
    expect(store.saveCurrent).not.toHaveBeenCalled();
  });
  it("keeps a restored record when the submitted deletion predates its latest edit", async () => {
    const { store, payload, write } = await setup();
    store.readCurrent().data.tasks[0].updatedAt = "2026-12-07T10:00:00Z";
    payload.data.tombstones = [{ entityType: "tasks", entityId: "restored", deletedAt: "2026-12-06T10:00:00Z" }];
    expect(await write()).toMatchObject({ code: "UNCONFIRMED_DELETION" });
    expect(store.saveCurrent).not.toHaveBeenCalled();
  });
  it("keeps the revision and backup history on a repeated identical save", async () => {
    const { store, payload, write } = await setup();
    const current = store.readCurrent();
    current.checksum = await calculateChecksum(current.data);
    payload.data = current.data;
    expect(await write()).toEqual({ ok: true, envelope: current });
    expect(store.saveBackup).not.toHaveBeenCalled();
    expect(store.saveCurrent).not.toHaveBeenCalled();
  });
  it("backs up and saves an intentional deletion of the last record", async () => {
    const { store, payload, write } = await setup();
    payload.data.tombstones = [{ entityType: "tasks", entityId: "restored", deletedAt: new Date().toISOString() }];
    expect(await write()).toMatchObject({ ok: true, envelope: { revision: 1, data: { tasks: [] } } });
    expect(store.saveBackup).toHaveBeenCalledOnce();
    expect(store.saveCurrent).toHaveBeenCalledOnce();
  });
});

describe("Durable Object snapshot reads", () => {
  it("trims legacy log history and refreshes its checksum without changing revision", async () => {
    const logs = Array.from({ length: 25 }, (_, index) => ({ id: `log-${index + 1}` }));
    const current = await defaultUserDataReader();
    current.revision = 7;
    current.checksum = "sha256:legacy-full-history";
    current.data.logs = logs;
    const store = { readCurrent: () => current, saveCurrent: vi.fn() };

    const result = await SherllyUserData.prototype.read.call(store);

    expect(result.revision).toBe(7);
    expect(result.data.logs.map((log) => log.id)).toEqual(logs.slice(-20).map((log) => log.id));
    expect(result.checksum).toBe(await calculateChecksum(result.data));
    expect(store.saveCurrent).toHaveBeenCalledExactlyOnceWith(result);
  });
});

describe("Durable Object collection compatibility", () => {
  it("preserves reminders when a schema v3 client saves a snapshot without the field", async () => {
    const current = await createSyncEnvelope({
      reminders: [{
        id: "reminder-1",
        title: "日报",
        time: "18:00",
        days: [1, 2, 3, 4, 5],
        enabled: true,
        updatedAt: "2026-12-07T03:00:00.000Z",
      }],
    }, { revision: 7, deviceId: "new-client" });
    const store = {
      readCurrent: vi.fn(() => current),
      saveBackup: vi.fn(),
      saveCurrent: vi.fn(),
    };

    const result = await SherllyUserData.prototype.write.call(store, {
      schemaVersion: 3,
      baseRevision: 7,
      deviceId: "old-client",
      data: {
        tasks: [{ id: "task-1" }],
        candidates: [],
        logs: [],
        vaultItems: [],
        tools: [],
        habits: [],
        vaultCandidates: [],
        tombstones: [],
        settings: {},
      },
    });

    expect(result).toMatchObject({
      ok: true,
      envelope: {
        revision: 8,
        data: { reminders: current.data.reminders },
      },
    });
    expect(store.saveCurrent).toHaveBeenCalledWith(result.envelope);
  });

  it("preserves notes when a schema v4 client saves a snapshot without the field", async () => {
    const current = await createSyncEnvelope({
      notes: [{ id: "note-1", title: "接口记录", content: "<p>示例</p>", attachments: [], updatedAt: "2026-12-07T03:00:00.000Z" }],
    }, { revision: 9, deviceId: "new-client" });
    const store = { readCurrent: vi.fn(() => current), saveBackup: vi.fn(), saveCurrent: vi.fn() };
    const result = await SherllyUserData.prototype.write.call(store, {
      schemaVersion: 4,
      baseRevision: 9,
      deviceId: "old-client",
      data: { ...Object.fromEntries(Object.entries(current.data).filter(([key]) => key !== "notes")), tasks: [{ id: "task-new" }] },
    });

    expect(result).toMatchObject({ ok: true, envelope: { revision: 10, data: { notes: current.data.notes } } });
  });
});
