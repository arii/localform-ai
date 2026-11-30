// Auto-Fill makes one model request per essay field. A failed field must not
// throw away the drafts that already came back, but a cancel must stop the run.
export async function runFieldDraft(run, signal) {
  try {
    return { text: await run() };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { error: err };
  }
}
