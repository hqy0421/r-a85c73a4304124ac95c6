import { formatReading, gradeOf, initialReading } from './readings.js';

const DUTIES = ['例行巡视', '增派复核', '暂停开放'];
const TEAMS = { count: '客流引导', grade: '藏品维护', check: '通道值守' };

function instruction(area, reading) {
  if (area.kind === 'count') {
    return reading >= area.threshold
      ? '在' + area.room + '安排分流，当前' + formatReading(area, reading)
      : '维持常规引导';
  }
  if (area.kind === 'grade') {
    const level = gradeOf(area, reading);
    return ['继续定时读卡', '安排维护员复读指示卡', '暂缓开放并通知维护员'][level];
  }
  const pending = area.choices.filter(item => !reading.includes(item.id));
  return pending.length ? '到场复核：' + pending.map(item => item.label).join('、') : '按原路线开放';
}

export function buildDispatch(route, records) {
  const duties = [];
  const missing = [];
  const skipped = [];
  let severity = 0;
  let reviewed = 0;
  let occupants = 0;
  for (const area of route.sections) {
    const record = records[area.id];
    if (!record?.confirmed) {
      if (area.required) missing.push(area.id);
      else skipped.push(area.id);
      continue;
    }
    reviewed++;
    if (area.kind === 'count') occupants += record.value;
    const level = gradeOf(area, record.value);
    severity = Math.max(level, severity);
    duties.push({
      area: area.id,
      room: area.room,
      title: area.title,
      team: TEAMS[area.kind],
      reading: formatReading(area, record.value),
      level,
      instruction: instruction(area, record.value)
    });
  }
  return {
    route: route.id,
    reviewed,
    missing,
    skipped,
    ready: missing.length === 0,
    status: DUTIES[severity],
    severity,
    occupants,
    duties
  };
}

export function blankRecords(route) {
  return Object.fromEntries(route.sections.map(area => [
    area.id,
    {
      value: initialReading(area),
      confirmed: false,
      revision: 0,
      replayed: 0,
      actions: 0
    }
  ]));
}

export function nextRequired(route, records) {
  return route.sections.find(area => area.required && !records[area.id]?.confirmed) ?? null;
}

export function dispatchSummary(dispatch) {
  if (!dispatch.reviewed) return '尚无已接管区域';
  const parts = [dispatch.status, '已巡 ' + dispatch.reviewed + ' 区', '人数合计 ' + dispatch.occupants];
  if (dispatch.missing.length) parts.push('待接管 ' + dispatch.missing.length + ' 区');
  return parts.join(' · ');
}
