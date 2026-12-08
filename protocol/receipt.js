const teamNotes = new Map([
  ['客流引导', '按实际读数安排开馆引导和分流。'],
  ['藏品维护', '复读现场指示卡并核实开放条件。'],
  ['通道值守', '逐项复核派工单标出的通道设施。']
]);

const priorities = ['常规', '优先', '暂停开放'];

function compareDuties(left, right) {
  return right.level - left.level || left.room.localeCompare(right.room, 'zh-CN');
}

function toLine(duty) {
  return {
    area: duty.area,
    room: duty.room,
    title: duty.title,
    reading: duty.reading,
    level: duty.level,
    priority: priorities[duty.level],
    instruction: duty.instruction
  };
}

function groupDuties(duties) {
  const grouped = new Map();
  for (const duty of duties) {
    let bucket = grouped.get(duty.team);
    if (!bucket) {
      bucket = {
        team: duty.team,
        guidance: teamNotes.get(duty.team),
        level: 0,
        lines: []
      };
      grouped.set(duty.team, bucket);
    }
    bucket.level = Math.max(bucket.level, duty.level);
    bucket.lines.push(toLine(duty));
  }
  const groups = [...grouped.values()];
  for (const group of groups) group.lines.sort(compareDuties);
  return groups.sort((a, b) => b.level - a.level || a.team.localeCompare(b.team, 'zh-CN'));
}

export function makeReceipt({ id, title, sections, now, dispatch, revisions, sequence }) {
  const byId = new Map(sections.map(section => [section.id, section]));
  return {
    id,
    number: 'HL-' + id.slice(0, 8).toUpperCase(),
    title,
    at: new Date(now).toISOString(),
    dispatch,
    groups: groupDuties(dispatch.duties),
    skipped: dispatch.skipped.map(id => ({
      room: byId.get(id).room,
      title: byId.get(id).title
    })),
    revisions: { ...revisions },
    sequence
  };
}

function safeLine(value) {
  return String(value).replace(/[\r\n\t]/g, ' ').trim();
}

export function dutySheet(receipt) {
  const lines = [
    receipt.number + '  ' + safeLine(receipt.title),
    '交班时间 ' + receipt.at,
    '开放判断 ' + receipt.dispatch.status,
    '人员读数合计 ' + receipt.dispatch.occupants,
    ''
  ];
  for (const group of receipt.groups) {
    lines.push(group.team, group.guidance);
    for (const row of group.lines) {
      lines.push(
        safeLine(row.room) + ' | ' + safeLine(row.title) + ' | ' + row.priority,
        '  ' + safeLine(row.reading) + ' · ' + safeLine(row.instruction)
      );
    }
    lines.push('');
  }
  if (receipt.skipped.length) {
    lines.push('未收录的附加巡检');
    for (const area of receipt.skipped) {
      lines.push(safeLine(area.room) + ' | ' + safeLine(area.title));
    }
    lines.push('');
  }
  lines.push('封存序号 ' + receipt.sequence);
  return lines.join('\r\n') + '\r\n';
}

export function projectHistory(session) {
  const byId = new Map(session.route.sections.map(section => [section.id, section]));
  const rows = session.history.map(record => ({
    ...record,
    description: record.area ? byId.get(record.area).title : '确认交班',
    at: new Date(record.at).toISOString()
  }));
  return {
    first: rows[0]?.serial ?? null,
    last: rows.at(-1)?.serial ?? null,
    cropped: Boolean(rows.length && rows[0].serial > 1),
    rows
  };
}
