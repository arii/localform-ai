// Drive picker request state (#45).
//
// Results, the continuation cursor and the empty state belong to the
// committed (submitted) query, never to whatever happens to be in the
// search box later. Every load is tagged with a generation: a new search
// bumps it, and a response that arrives for an older generation is
// discarded whole — it cannot render rows, move the cursor, or clear the
// progress line of the newer request. Load-more is serialized: while any
// request is in flight (or there is no cursor) it is ignored, so duplicate
// clicks cannot append a page twice.

export function createDrivePicker({ send }) {
  let committedQuery = "";
  let pageToken = "";
  let generation = 0;
  let pendingGeneration = 0;

  async function load(query, append) {
    const gen = generation;
    pendingGeneration = gen;
    try {
      const res = await send({
        search: query,
        pageToken: append ? pageToken : undefined,
      });
      if (gen !== generation) return { stale: true };
      if (!res || res.error) {
        return { error: res?.error || "No response from service worker" };
      }
      pageToken = res.nextPageToken || "";
      return {
        files: res.files || [],
        append,
        hasMore: Boolean(pageToken),
        query: committedQuery,
      };
    } finally {
      if (pendingGeneration === gen) pendingGeneration = 0;
    }
  }

  return {
    /** Commit a new search: reset cursor and supersede any in-flight load. */
    search(query) {
      committedQuery = query;
      pageToken = "";
      generation += 1;
      return load(committedQuery, false);
    },
    /** Append the next page of the committed search, if one is available. */
    loadMore() {
      if (pendingGeneration !== 0 || !pageToken) return Promise.resolve({ ignored: true });
      return load(committedQuery, true);
    },
    get state() {
      return {
        query: committedQuery,
        hasMore: Boolean(pageToken),
        inFlight: pendingGeneration !== 0,
      };
    },
  };
}
