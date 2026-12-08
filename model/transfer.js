import { normalizeReading } from './readings.js';

function countArea(area, role) {
  if (!area || area.kind !== 'count') {
    throw new RangeError(role + '不是可移交的人数区');
  }
  return area;
}

// 一次移交的前置判断：来源必须有人，目标必须还能容纳一人。
// 任一条件不满足，两区都维持移交前读数。
export function canTransfer(source, target, sourceValue, targetValue) {
  countArea(source, '来源区域');
  countArea(target, '目标区域');
  const from = normalizeReading(source, sourceValue);
  const to = normalizeReading(target, targetValue);
  if (from <= 0) return { ok: false, reason: 'empty' };
  if (to >= target.max) return { ok: false, reason: 'full' };
  return { ok: true };
}

// 原子移交一人：来源减一、目标加一，作为一次派工同时生效。
// 来源无人或目标已满时抛出异常，调用方应保留移交前读数。
export function applyTransfer(source, target, sourceValue, targetValue) {
  const guard = canTransfer(source, target, sourceValue, targetValue);
  if (!guard.ok) {
    throw new RangeError(guard.reason === 'empty' ? '来源区域已无人，无法移交' : '目标区域已满，无法接管');
  }
  const from = normalizeReading(source, sourceValue);
  const to = normalizeReading(target, targetValue);
  return {
    source: from - 1,
    target: to + 1
  };
}

export function transferAreas(route) {
  const links = [];
  for (const area of route.sections) {
    if (area.kind === 'count' && area.transferTo) {
      const target = route.sections.find(section => section.id === area.transferTo);
      if (!target) throw new Error('移交目标 ' + area.transferTo + ' 不在本路线内');
      links.push({ source: area, target });
    }
  }
  return links;
}
