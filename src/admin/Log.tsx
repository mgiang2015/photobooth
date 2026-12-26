import { useState } from 'react';
import { useCloud, useLoad, when } from './ui';

export function Log() {
  const cloud = useCloud();
  const [boothId, setBooth] = useState('');
  const [problemsOnly, setProblems] = useState(true);
  const booths = useLoad(() => cloud.listBooths(), [cloud]);
  const { data, error } = useLoad(() => cloud.listEvents({ boothId: boothId || undefined, problemsOnly }), [cloud, boothId, problemsOnly], 10_000);
  const name = (id: string) => booths.data?.find((b) => b.id === id)?.name ?? 'Booth';
  return (
    <>
      <h1>Log</h1>
      <p className="lead">What the tablets reported in the last 30 days, newest first. The support guide explains each code.</p>
      <div className="acts" style={{ marginBottom: 16 }}>
        <select aria-label="Booth" value={boothId} onChange={(e) => setBooth(e.target.value)} style={{ width: 'auto' }}>
          <option value="">All booths</option>
          {booths.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <label className="c"><input type="checkbox" checked={problemsOnly} onChange={(e) => setProblems(e.target.checked)} />Problems only</label>
      </div>
      {error && <p className="msg bad" role="alert">{error}</p>}
      <div className="card scroll">
        {data?.length ? (
          <table>
            <thead><tr><th>Time</th><th>Booth</th><th>Code</th><th>What happened</th></tr></thead>
            <tbody>{data.map((e) => (
              <tr key={e.id}><td style={{ whiteSpace: 'nowrap' }}>{when(e.at)}</td><td>{name(e.boothId)}</td><td className="code">{e.code}</td>
                <td>{e.message}{e.detail != null && <div className="hint">{JSON.stringify(e.detail)}</div>}</td></tr>
            ))}</tbody>
          </table>
        ) : data && <p style={{ margin: 0 }}>{problemsOnly ? 'No problems reported.' : 'Nothing reported yet.'}</p>}
      </div>
    </>
  );
}
