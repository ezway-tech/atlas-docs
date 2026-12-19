import { useEffect, useState } from 'react';
import { Copy, KeyRound, Trash2 } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import { Button, Input, Field } from './ui/controls';
import { Select } from './ui/select';
import { ConfirmDialog } from './ui/dialog';

type Meta = { id: string; name: string; scope: string; expiresAt: string };
export function AccessTokens({ api, run, busy }: {
  api: (op: string, body?: object) => Promise<any>;
  run: (fn: () => Promise<void>) => Promise<void>;
  busy: boolean;
}) {
  const { t, locale } = useLocale();
  const v = (key: string) => t('vault.' + key);
  const [rows, setRows] = useState<Meta[]>([]);
  const [name, setName] = useState('');
  const [duration, setDuration] = useState('1440');
  const [custom, setCustom] = useState('');
  const [scope, setScope] = useState('read');
  const [issued, setIssued] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<Meta | null>(null);
  const [failed, setFailed] = useState(false);
  const minutes = duration === 'custom' ? Math.floor((Date.parse(custom) - Date.now()) / 60000) : Number(duration);
  const valid = Number.isSafeInteger(minutes) && minutes > 0;
  useEffect(() => {
    if (busy) return;
    let ended = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const next = await api('tokens');
        if (!ended) { setRows(next); setFailed(false); }
      } catch {
        if (!ended) setFailed(true);
      }
      if (!ended) timer = setTimeout(refresh, 5000);
    }
    void refresh();
    return () => { ended = true; clearTimeout(timer); };
  }, [busy]);
  return (
    <div className="vault-tokens">
      {issued ? (
        <>
          <p>{v('tokenOnce')}</p>
          <Input aria-label="ATLAS_TOKEN" readOnly value={issued} onFocus={e => e.target.select()} />
          <footer className="utility-footer">
            <Button variant="secondary" onClick={() => setIssued('')}>{t('common.done')}</Button>
            <Button variant="primary" onClick={() => void run(async () => {
              await navigator.clipboard.writeText(issued);
              setCopied(true);
            })}><Copy size={16} />{copied ? v('copied') : t('common.copy')}</Button>
          </footer>
        </>
      ) : (
        <form onSubmit={e => {
          e.preventDefault();
          if (!name.trim() || !valid || busy) return;
          void run(async () => {
            const result = await api('tokenCreate', { name, scope, minutes });
            setIssued(result.value);
            setRows(old => [...old, result.meta]);
            setCopied(false);
            setName('');
            setScope('read');
          });
        }}>
          <Field label={v('tokenName')}><Input required maxLength={80} placeholder="Codex"
            autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></Field>
          <div className="vault-row">
            <label>{v('tokenScope')}
              <Select disabled={busy} value={scope} label={v('tokenScope')} onValueChange={setScope}
                options={['read','full'].map(value => ({value, label:v('token' + value)}))} />
            </label>
            <label>{v('tokenDuration')}
              <Select disabled={busy} value={duration} label={v('tokenDuration')} onValueChange={setDuration}
                options={['60','1440','10080','43200','custom'].map(value => ({value, label:v('token' + value)}))} />
            </label>
          </div>
          {duration === 'custom' && <Field label={v('tokenUntil')} error={custom && !valid ? v('tokenFuture') : undefined}>
            <Input type="datetime-local" required value={custom} onChange={e => setCustom(e.target.value)} />
          </Field>}
          <p>{v(scope === 'full' ? 'tokenWarning' : 'tokenHint')}</p>
          <footer className="utility-footer">
            <Button type="submit" variant="primary" disabled={busy || !name.trim() || !valid}>
              <KeyRound size={16} />{v('tokenCreate')}
            </Button>
          </footer>
        </form>
      )}
      {failed && <p role="alert">{v('invalid')}</p>}
      {rows.map(row => (
        <div className="vault-row" key={row.id}>
          <div><strong>{row.name}</strong><br />
            <small>{v('token' + row.scope)} · {v('tokenUntil')} {new Date(row.expiresAt).toLocaleString(locale)}</small>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setConfirm(row)}>
            <Trash2 size={14} />{v('tokenRevoke')}
          </Button>
        </div>
      ))}
      {confirm && <ConfirmDialog title={v('tokenRevoke')} confirmLabel={v('tokenRevoke')} busy={busy} danger
        onCancel={() => setConfirm(null)} onConfirm={() => void run(async () => {
          await api('tokenRevoke', { id: confirm.id });
          setRows(old => old.filter(r => r.id !== confirm.id));
          setConfirm(null);
          setIssued('');
        })}>{confirm.name}</ConfirmDialog>}
    </div>
  );
}
