import { useEffect, useState } from 'react';
import { Folder, Terminal, ShieldCheck, ShieldOff } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import { Button } from './ui/controls';
import { Select } from './ui/select';

type Entry = { id: string; key: string; revision?: string; isFile?: boolean };
type RequestInfo = { id: string; file: string; args: string[]; cwd: string; names: string[] };
type Grant = RequestInfo & { bindings: { name: string; key: string }[] };
type State = { pending: RequestInfo[]; active: null | { expiresAt: string | null; permissions: { grants: Grant[] } } };

function Command({ request }: { request: RequestInfo }) {
  return (
    <code dir="ltr">
      <Terminal size={16} aria-hidden="true" />
      <span>{[request.file, ...request.args].map(arg => JSON.stringify(arg)).join(' ')}</span>
      <Folder size={16} aria-hidden="true" />
      <span>{request.cwd}</span>
    </code>
  );
}

export function AgentAccess({ items, api, run, busy }: {
  items: Entry[];
  api: (op: string, body?: object) => Promise<any>;
  run: (fn: () => Promise<void>) => Promise<void>;
  busy: boolean;
}) {
  const { t } = useLocale();
  const v = (key: string) => t('vault.' + key);
  const [state, setState] = useState<State>();
  const [hours, setHours] = useState('1');
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (busy) return;
    let ended = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const next = await api('agentState');
        if (!ended) {
          setState(next);
          setFailed(false);
        }
      } catch {
        if (!ended) setFailed(true);
      }
      if (!ended) timer = setTimeout(refresh, 3000);
    }
    void refresh();
    return () => { ended = true; clearTimeout(timer); };
  }, [busy]);

  if (failed) return <p role="alert">{v('invalid')}</p>;
  if (!state) return <p role="status">{t('common.loading')}</p>;
  const { active, pending } = state;
  const options = [
    { value: 'skip', label: v('agentSkip') },
    ...items.filter(r => !r.isFile).map(r => ({ value: 'id:' + r.id, label: r.key + ' · ' + r.id })),
  ];
  const selections = pending.map(r => ({
    id: r.id,
    entries: r.names.map((_, i) => items.find(item => !item.isFile && 'id:' + item.id === choices[r.id + i])),
  })).filter(r => r.entries.some(Boolean));
  return (
    <div className="vault-agent">
      {active ? (
        <>
          <strong role="status">{v('agentOn')} · {active.expiresAt
            ? new Date(active.expiresAt).toLocaleString() : v('agentManual')}</strong>
          {active.permissions.grants.map(g => (
            <div key={g.id}>
              <Command request={g} />
              {g.bindings.map(b => <p key={b.name}>{b.name} → {b.key}</p>)}
            </div>
          ))}
          <footer className="utility-footer">
            <Button variant="secondary" disabled={busy} onClick={() => void run(async () => {
              await api('agentStop');
              setChoices({});
              setState(await api('agentState'));
            })}><ShieldOff size={16} />{v('agentStop')}</Button>
          </footer>
        </>
      ) : !pending.length ? (
        <>
          <p>{v('agentEmpty')}</p>
          <code><Terminal size={16} aria-hidden="true" /><span>atlas-docs secret request --env GH_TOKEN -- gh repo list</span></code>
        </>
      ) : (
        <>
          <p>{v('agentHint')}</p>
          {pending.map(r => (
            <div key={r.id}>
              <Command request={r} />
              {r.names.map((name, i) => (
                <label key={name}>{name}
                  <Select label={name} disabled={busy} value={choices[r.id + i] ?? 'skip'}
                    options={options}
                    onValueChange={value => setChoices(prev => ({ ...prev, [r.id + i]: value }))} />
                </label>
              ))}
            </div>
          ))}
          <label>{v('agentDuration')}
            <Select label={v('agentDuration')} value={hours} onValueChange={setHours} disabled={busy}
              options={['1', '4', '0'].map(value => ({ value, label: v(value === '0' ? 'agentManual' : 'agent' + value) }))} />
          </label>
          <footer className="utility-footer">
            <Button variant="primary" disabled={busy || !selections.length || selections.some(s => s.entries.includes(undefined))}
              onClick={() => void run(async () => {
                const active = await api('agentGrant', { selections, hours: Number(hours) });
                setState({ active, pending: [] });
              })}><ShieldCheck size={16} />{v('agentGrant')}</Button>
          </footer>
        </>
      )}
    </div>
  );
}
