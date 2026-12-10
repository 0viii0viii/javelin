import assert from 'node:assert/strict';

export function todoPage(rows, params, serverLimit = Infinity) {
  const completed = params.get('done') === 'eq.true';
  const dateField = completed ? 'completed_at' : 'created_at';
  let page = rows.filter((row) => row.done === completed);
  for (const bound of params.getAll('completed_at')) {
    if (bound.startsWith('gte.')) page = page.filter((row) => row.completed_at >= bound.slice(4));
    if (bound.startsWith('lt.')) page = page.filter((row) => row.completed_at < bound.slice(3));
  }
  const id = params.get('id');
  if (id?.startsWith('gt.')) page = page.filter((row) => row.id > id.slice(3));
  const cursor = params.get('or');
  if (cursor) {
    const fields = cursor.match(/^\((\w+)\.gt\.([^,]+),and\(\1\.eq\.\2,id\.gt\.([^)]+)\)\)$/);
    assert.ok(fields && fields[1] === dateField, `Unexpected todo cursor: ${cursor}`);
    const [, , date, id] = fields;
    page = page.filter((row) => row[dateField] > date || (row[dateField] === date && row.id > id));
  }
  const order = params.get('order') ?? '';
  if (order.startsWith('sort_order')) {
    page.sort((a, b) => a.sort_order - b.sort_order);
    if (order.startsWith('sort_order.desc')) page.reverse();
  } else if (order.startsWith('id')) {
    page.sort((a, b) => a.id.localeCompare(b.id));
  } else {
    page.sort((a, b) => (a[dateField] ?? '').localeCompare(b[dateField] ?? '') || a.id.localeCompare(b.id));
  }
  return page.slice(0, Math.min(Number(params.get('limit') ?? Infinity), serverLimit));
}
