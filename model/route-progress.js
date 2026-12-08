import { formatReading, initialReading, sameReading } from './readings.js';

function completed(owner) {
  return owner.row.confirmed && owner.phase === 'live';
}

export function progressSnapshot(route, owners, journal) {
  let ready = 0;
  let required = 0;
  let optional = 0;
  let unseen = 0;
  const readings = [];
  for (const area of route.sections) {
    const owner = owners.get(area.id);
    const claimed = completed(owner);
    const pending = journal.count(area.id)
      + journal.pendingTransfersFor?.(area.id);
    if (area.required) {
      required++;
      if (claimed) ready++;
    } else if (claimed) {
      optional++;
    }
    if (owner.phase === 'readable') unseen++;
    const from = formatReading(area, initialReading(area));
    const to = formatReading(area, owner.row.value);
    readings.push({
      id: area.id,
      title: area.title,
      room: area.room,
      from,
      now: to,
      changed: !sameReading(initialReading(area), owner.row.value),
      required: area.required,
      phase: owner.phase,
      confirmed: claimed,
      pending
    });
  }
  return { ready, required, optional, unseen, readings };
}

export function progressLabel(progress) {
  const label = progress.ready + ' / ' + progress.required + ' 处必巡已接管';
  return progress.optional ? label + '，附加已接管 ' + progress.optional + ' 处' : label;
}
