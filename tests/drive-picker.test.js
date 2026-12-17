import { describe, it, expect, vi } from "vitest";
import { createDrivePicker } from "../extension/lib/drive-picker.js";

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("createDrivePicker", () => {
  it("binds the cursor to the committed query, not a later one", async () => {
    const send = vi.fn(async ({ pageToken }) =>
      pageToken
        ? { files: [{ id: "2", name: "b.txt" }], nextPageToken: "" }
        : { files: [{ id: "1", name: "a.txt" }], nextPageToken: "tok-1" },
    );
    const picker = createDrivePicker({ send });

    const first = await picker.search("alpha");
    expect(first).toMatchObject({ files: [{ id: "1" }], append: false, hasMore: true });
    const more = await picker.loadMore();
    expect(more).toMatchObject({ files: [{ id: "2" }], append: true, hasMore: false });
    expect(send).toHaveBeenNthCalledWith(1, { search: "alpha", pageToken: undefined });
    expect(send).toHaveBeenNthCalledWith(2, { search: "alpha", pageToken: "tok-1" });
  });

  it("discards a slow earlier search that resolves after a newer one", async () => {
    const slow = deferred();
    const send = vi.fn(({ search }) =>
      search === "alpha" ? slow.promise : Promise.resolve({ files: [{ id: "b" }], nextPageToken: "" }),
    );
    const picker = createDrivePicker({ send });

    const staleSearch = picker.search("alpha");
    const fresh = await picker.search("beta");
    expect(fresh).toMatchObject({ files: [{ id: "b" }], query: "beta" });

    slow.resolve({ files: [{ id: "a" }], nextPageToken: "tok-a" });
    await expect(staleSearch).resolves.toEqual({ stale: true });
    // The stale page token must not become the committed cursor.
    expect(picker.state).toMatchObject({ query: "beta", hasMore: false });
    await expect(picker.loadMore()).resolves.toEqual({ ignored: true });
  });

  it("serializes pagination: duplicate load-more clicks send one request", async () => {
    const gate = deferred();
    const send = vi.fn(({ pageToken }) =>
      pageToken ? gate.promise : Promise.resolve({ files: [{ id: "1" }], nextPageToken: "tok-1" }),
    );
    const picker = createDrivePicker({ send });
    await picker.search("alpha");

    const first = picker.loadMore();
    await expect(picker.loadMore()).resolves.toEqual({ ignored: true });
    gate.resolve({ files: [{ id: "2" }], nextPageToken: "" });
    await expect(first).resolves.toMatchObject({ files: [{ id: "2" }], append: true });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("keeps the cursor after an error so the same page can be retried", async () => {
    let failPageTwo = true;
    const send = vi.fn(async ({ pageToken }) => {
      if (!pageToken) return { files: [{ id: "1" }], nextPageToken: "tok-1" };
      if (failPageTwo) return { error: "HTTP 500" };
      return { files: [{ id: "2" }], nextPageToken: "" };
    });
    const picker = createDrivePicker({ send });
    await picker.search("alpha");

    await expect(picker.loadMore()).resolves.toEqual({ error: "HTTP 500" });
    expect(picker.state.hasMore).toBe(true);

    failPageTwo = false;
    await expect(picker.loadMore()).resolves.toMatchObject({ files: [{ id: "2" }] });
    expect(send).toHaveBeenLastCalledWith({ search: "alpha", pageToken: "tok-1" });
  });

  it("allows an empty first page to continue to a supported second page", async () => {
    const send = vi.fn(async ({ pageToken }) =>
      pageToken
        ? { files: [{ id: "9", name: "notes.md" }], nextPageToken: "" }
        : { files: [], nextPageToken: "tok-1" },
    );
    const picker = createDrivePicker({ send });

    await expect(picker.search("alpha")).resolves.toMatchObject({ files: [], hasMore: true });
    await expect(picker.loadMore()).resolves.toMatchObject({
      files: [{ id: "9", name: "notes.md" }],
      append: true,
    });
  });

  it("reports a missing worker response as an error, not a crash", async () => {
    const picker = createDrivePicker({ send: async () => undefined });
    await expect(picker.search("alpha")).resolves.toEqual({
      error: "No response from service worker",
    });
  });
});
