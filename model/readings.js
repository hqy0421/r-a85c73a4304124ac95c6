export function sameReading(left, right) {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((id, index) => id === right[index]);
  }
  return left === right;
}

export function normalizeReading(area, reading) {
  if (area.kind === 'count') {
    if (!Number.isInteger(reading) || reading < 0 || reading > area.max) {
      throw new RangeError('人数应为范围内的整数');
    }
    return reading;
  }
  if (area.kind === 'grade') {
    if (!area.choices.some(choice => choice.id === reading)) {
      throw new RangeError('湿度指示读数无效');
    }
    return reading;
  }
  if (!Array.isArray(reading) || new Set(reading).size !== reading.length) {
    throw new RangeError('清点记录应逐项唯一');
  }
  const ids = area.choices.map(choice => choice.id);
  if (reading.some(id => !ids.includes(id))) {
    throw new RangeError('清点项目不属于本区');
  }
  return ids.filter(id => reading.includes(id));
}

export function initialReading(area) {
  return normalizeReading(area, area.initial);
}

export function applyAction(area, previous, action) {
  const reading = normalizeReading(area, previous);
  switch (area.kind) {
    case 'count': {
      if (action.verb !== 'step' || !['up', 'down'].includes(action.key)) {
        throw new Error('人数区只接收增减操作');
      }
      const next = reading + (action.key === 'up' ? 1 : -1);
      return Math.max(0, Math.min(area.max, next));
    }
    case 'grade': {
      if (action.verb !== 'select') throw new Error('请使用等级选项');
      return normalizeReading(area, action.key);
    }
    case 'check': {
      if (action.verb !== 'toggle' || !area.choices.some(item => item.id === action.key)) {
        throw new Error('清点操作无对应项目');
      }
      const toggled = new Set(reading);
      if (toggled.has(action.key)) toggled.delete(action.key);
      else toggled.add(action.key);
      return area.choices.filter(item => toggled.has(item.id)).map(item => item.id);
    }
    default:
      throw new Error('未识别的区域记录');
  }
}

export function formatReading(area, value) {
  const reading = normalizeReading(area, value);
  if (area.kind === 'count') return reading + ' ' + area.unit;
  if (area.kind === 'grade') return area.choices.find(item => item.id === reading).label;
  return reading.length + ' / ' + area.choices.length + ' 已核对';
}

export function gradeOf(area, reading) {
  if (area.kind === 'grade') {
    return area.choices.find(choice => choice.id === reading).level;
  }
  if (area.kind === 'count') {
    return reading >= area.threshold ? 1 : 0;
  }
  return reading.length === area.choices.length ? 0 : 1;
}
