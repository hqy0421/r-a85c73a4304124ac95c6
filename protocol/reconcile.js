import { sameReading } from '../model/readings.js';

export function readState(session) {
  return structuredClone({
    round: session.id,
    sealed: Boolean(session.receipt),
    sequence: session.sequence,
    records: session.records
  });
}

function classify(local, remote) {
  if (!remote) return 'missing';
  if (remote.revision < local.revision) return 'waiting';
  if (remote.revision > local.revision) return 'remote';
  if (local.confirmed !== remote.confirmed
      || local.actions !== remote.actions
      || local.replayed !== remote.replayed
      || !sameReading(local.value, remote.value)) return 'diverged';
  return 'equal';
}

export function compareState(view, current, state) {
  if (state.round !== view.id) throw new Error('收到其他巡检单的同步状态');
  const areas = view.route.sections.map(section => {
    const local = current[section.id];
    const remote = state.records[section.id];
    return {
      id: section.id,
      title: section.title,
      local: local.revision,
      remote: remote?.revision ?? null,
      relation: classify(local, remote)
    };
  });
  return {
    areas,
    sealed: state.sealed,
    aligned: areas.every(area => area.relation === 'equal'),
    reload: state.sealed || areas.some(area => area.relation === 'remote' || area.relation === 'diverged'),
    pending: areas.some(area => area.relation === 'waiting')
  };
}

export async function requestState(id, signal) {
  const result = await fetch('/api/round/' + id + '/state', {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal
  });
  const body = await result.json();
  if (!result.ok) throw new Error(body.message || '本机服务暂不能检查读数');
  if (!body.records || typeof body.records !== 'object' || !Number.isInteger(body.sequence)) {
    throw new Error('本机服务没有返回完整读数');
  }
  return body;
}
