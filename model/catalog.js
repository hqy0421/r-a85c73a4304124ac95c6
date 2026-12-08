const ID = /^[a-z][a-z0-9-]{0,31}$/;

function field(value, context) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('缺少 ' + context);
  }
  return value.trim();
}

function identifier(value, context) {
  if (!ID.test(field(value, context))) {
    throw new Error(context + ' 的标识不符合路线格式');
  }
  return value;
}

function unique(items, key, context) {
  const keys = items.map(key);
  if (new Set(keys).size !== keys.length) {
    throw new Error(context + ' 含重复标识');
  }
  return items;
}

function list(items, context) {
  if (!Array.isArray(items) || !items.length) {
    throw new Error(context + ' 至少应有一项');
  }
  return items;
}

function integer(value, min, max, context) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(context + ' 超出范围');
  }
  return value;
}

function choicesFor(raw) {
  const choices = list(raw.choices, raw.id).map(item => {
    const choice = {
      id: identifier(item.id, '选项标识'),
      label: field(item.label, '选项名称')
    };
    if (raw.kind === 'grade') {
      choice.level = integer(item.level, 0, 2, '现场等级');
    }
    return choice;
  });
  return unique(choices, item => item.id, raw.id);
}

function readArea(raw) {
  const area = {
    id: identifier(raw.id, '区域标识'),
    kind: raw.kind,
    title: field(raw.title, '区域标题'),
    room: field(raw.room, '位置'),
    note: field(raw.note, '现场说明'),
    required: raw.required
  };
  if (typeof area.required !== 'boolean') {
    throw new Error('应明确区域是否为本轮必巡');
  }
  if (area.kind === 'count') {
    area.unit = field(raw.unit, '计量单位');
    area.max = integer(raw.max, 1, 10000, '计量上限');
    area.threshold = integer(raw.threshold, 1, area.max, '分流线');
    area.initial = integer(raw.initial, 0, area.max, '起始读数');
    if (raw.transferTo != null) {
      area.transferTo = identifier(raw.transferTo, '移交目标');
    }
    return area;
  }
  if (area.kind !== 'grade' && area.kind !== 'check') {
    throw new Error('未配置的记录类型 ' + area.kind);
  }
  area.choices = choicesFor(raw);
  const allowed = new Set(area.choices.map(choice => choice.id));
  if (area.kind === 'grade') {
    if (!allowed.has(raw.initial)) {
      throw new Error('指示等级不在对照表内');
    }
    area.initial = raw.initial;
    return area;
  }
  if (!Array.isArray(raw.initial) || raw.initial.some(id => !allowed.has(id))) {
    throw new Error('通道清点初值有误');
  }
  area.initial = unique([...raw.initial], id => id, '已清点项目');
  return area;
}

export class RoundCatalog {
  constructor(raw) {
    const areas = unique(list(raw.areas, '巡检点').map(readArea), area => area.id, '巡检点');
    const byId = new Map(areas.map(area => [area.id, area]));
    const routes = list(raw.routes, '路线').map(route => {
      const ids = unique(list(route.areas, '路线区域'), id => id, '路线区域');
      const sections = ids.map(id => {
        if (!byId.has(id)) throw new Error('找不到路线区域 ' + id);
        return byId.get(id);
      });
      const inRoute = new Set(sections.map(area => area.id));
      for (const area of sections) {
        if (area.transferTo) {
          if (!inRoute.has(area.transferTo)) {
            throw new Error('移交目标 ' + area.transferTo + ' 不在路线 ' + route.id + ' 内');
          }
          const target = byId.get(area.transferTo);
          if (target.kind !== 'count') {
            throw new Error('移交目标 ' + area.transferTo + ' 必须也是人数区');
          }
        }
      }
      if (!sections.some(area => area.required)) {
        throw new Error('路线必须包含一处必巡点');
      }
      return {
        id: identifier(route.id, '路线标识'),
        title: field(route.title, '路线名称'),
        subtitle: field(route.subtitle, '路线说明'),
        sections
      };
    });
    unique(routes, route => route.id, '路线');
    this.routes = new Map(routes.map(route => [route.id, route]));
  }

  listing() {
    return [...this.routes.values()].map(route => ({
      id: route.id,
      title: route.title,
      subtitle: route.subtitle,
      stops: route.sections.length,
      required: route.sections.filter(area => area.required).length
    }));
  }

  open(id) {
    const route = this.routes.get(id);
    return route ? structuredClone(route) : null;
  }
}
