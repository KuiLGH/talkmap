// cardView replaces an entire annotation array. Reapply this editor's changes
// to the preceding successful write so two different marks can be edited in flight.
function rebase(original, submitted, latest) {
  const prior = new Map(original.map(a => [a.id, a]));
  const next = new Map(submitted.map(a => [a.id, a]));
  const merged = new Map(latest.map(a => [a.id, a]));
  for (const id of prior.keys()) if (!next.has(id)) merged.delete(id);
  for (const record of submitted) {
    const old = prior.get(record.id);
    if (old === record) continue; // untouched entries are shared by both editors
    if (!old) { merged.set(record.id, record); continue; }
    if (!merged.has(record.id)) throw Error('这处标记已删除，请保留笔记内容并刷新');
    const updated = {...merged.get(record.id)};
    for (const field of Object.keys(record)) {
      if (record[field] !== old[field] || field === 'note') updated[field] = record[field];
    }
    merged.set(record.id, updated);
  }
  return [...merged.values()];
}

// One renderer, one queue per project and source (including document page).
// Do not start the next HTTP request until the preceding disk-backed action settles.
// Compare only the attributes editable by the note/outline UI. Anchors and
// branch metadata are owned by the server and must survive a stale full array.
export const noteVersion = a => a ? [a.kind, a.note, a.caption || ''] : null;
function changes(before, after, uncertain) {
  const original = new Map(before.map(a=>[a.id,a]));
  const next = new Map(after.map(a=>[a.id,a]));
  const result = [];
  for (const id of new Set([...original.keys(), ...next.keys()])) {
    if (original.get(id) === next.get(id)) continue;
    result.push({id, expected:noteVersion(original.get(id)), possible:uncertain?.get(id)});
  }
  return result;
}
export function readingWriter(send) {
  const pending = new Map();
  const uncertain = new Map();
  return function write(project, source, params, original = []) {
    const key = JSON.stringify([project, source]);
    let lane = pending.get(key);
    if (!lane) {
      lane = {tail: Promise.resolve(), confirmed: null};
      pending.set(key, lane);
    }
    const job = lane.tail.then(async () => {
      const annotations = params.annotations && lane.confirmed
        ? rebase(original, params.annotations, lane.confirmed) : params.annotations;
      const annotationEdits = annotations && changes(lane.confirmed || original, annotations, uncertain.get(key));
      let result;
      try {
        result = await send('cardView', {...params, annotations, annotationEdits}, project);
      } catch (error) {
        // A dropped HTTP response can follow a committed write. A later
        // explicit retry may match that exact value, never an unrelated edit.
        if (annotationEdits && error instanceof TypeError) {
          const versions = new Map(annotations.map(a=>[a.id,noteVersion(a)]));
          uncertain.set(key,new Map(annotationEdits.map(e=>[e.id,versions.get(e.id) ?? null])));
          if (uncertain.size>12) uncertain.delete(uncertain.keys().next().value);
        }
        throw error;
      }
      if (annotations) uncertain.delete(key);
      if (annotations) lane.confirmed = annotations;
      return result;
    });
    // Propagate failures to their own editor. Keep the lane usable for retries.
    const tail = job.then(settled, settled);
    lane.tail = tail;
    function settled() {
      if (lane.tail === tail) pending.delete(key);
    }
    return job;
  };
}
