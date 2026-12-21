import { useEffect, useState } from 'react';
import { Copy, KeyRound, Search, Trash2, X } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import { Button, Input, Field, IconButton } from './ui/controls';
import { Select } from './ui/select';
import { ConfirmDialog } from './ui/dialog';

type Meta = { id: string; name: string; scope: string; expiresAt: string };
export function AccessTokens({ api, run, busy, onBack }: {
  api: (op: string, body?: object) => Promise<any>;
  run: (fn: () => Promise<void>) => Promise<void>;
  busy: boolean;
  onBack: () => void;
}) {
  const { t, locale, lowerText, compareText } = useLocale();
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
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const filtered = rows.filter(row => lowerText(row.name).includes(lowerText(query.trim())))
    .sort((a,b) => compareText(a.name,b.name));
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || busy || confirm ||
          document.querySelector('[data-ui-popup], [data-ui-dialog]')) return;
      if (issued) setIssued('');
      else onBack();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [busy, confirm, issued, onBack]);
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
      if (!ended) {
        setLoading(false);
        timer = setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => { ended = true; clearTimeout(timer); };
  }, [busy]);
  return (
    <div className="vault-tokens">
      {issued ? (
        <section className="token-panel">
          <p>{v('tokenOnce')}</p>
          <Input autoFocus aria-label="ATLAS_TOKEN" readOnly value={issued} onFocus={e => e.target.select()} />
          <footer className="utility-footer">
            <Button variant="secondary" onClick={() => setIssued('')}>{t('common.done')}</Button>
            <Button variant="primary" onClick={() => void run(async () => {
              await navigator.clipboard.writeText(issued);
              setCopied(true);
            })}><Copy size={16} />{copied ? v('copied') : t('common.copy')}</Button>
          </footer>
        </section>
      ) : (
        <form className="token-panel" onSubmit={e => {
          e.preventDefault();
          if (!name.trim() || !valid || busy) return;
          void run(async () => {
            const result = await api('tokenCreate', { name, scope, minutes });
            setIssued(result.value);
            setQuery('');
            setRows(old => [...old, result.meta]);
            setCopied(false);
            setName('');
            setScope('read');
          });
        }}>
          <div className="token-fields">
          <Field label={v('tokenName')}><Input autoFocus required maxLength={80} placeholder="Codex"
            autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></Field>
            <label>{v('tokenScope')}
              <Select disabled={busy} value={scope} label={v('tokenScope')} onValueChange={setScope}
                options={['read','full'].map(value => ({value, label:v('token' + value)}))} />
            </label>
            <label>{v('tokenDuration')}
              <Select disabled={busy} value={duration} label={v('tokenDuration')} onValueChange={setDuration}
                options={['60','1440','10080','43200','custom'].map(value => ({value, label:v('token' + value)}))} />
            </label>
          {duration === 'custom' && <Field label={v('tokenUntil')} error={custom && !valid ? v('tokenFuture') : undefined}>
            <Input type="datetime-local" required value={custom} onChange={e => setCustom(e.target.value)} />
          </Field>}
          </div>
          <footer className="utility-footer">
            <p>{v(scope === 'full' ? 'tokenWarning' : 'tokenHint')}</p>
            <Button type="submit" variant="primary" disabled={busy || !name.trim() || !valid}>
              <KeyRound size={16} />{v('tokenCreate')}
            </Button>
          </footer>
        </form>
      )}
      {failed && <p role="alert">{v('invalid')}</p>}
      <div className="token-list-heading">
        <h2>{v('tokenActive')} ({rows.length})</h2>
        <label className="resource-search">
          <Search size={16}/>
          <Input aria-label={t('common.search')} placeholder={t('common.search')} value={query} onChange={e=>setQuery(e.target.value)}/>
          {query && <IconButton label={v('clear')} onClick={()=>setQuery('')}><X size={14}/></IconButton>}
        </label>
      </div>
      <div className="token-table-wrap">
        <table aria-label={v('tokenActive')}>
          <thead><tr>
            <th scope="col">{v('tokenName')}</th><th scope="col">{v('tokenScope')}</th>
            <th scope="col">{v('tokenUntil')}</th><th scope="col">{v('tokenActions')}</th>
          </tr></thead>
          <tbody>
            {filtered.map(row => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <td><span className="token-scope">{v('token' + row.scope)}</span></td>
                <td><time dateTime={row.expiresAt}>{new Date(row.expiresAt).toLocaleString(locale)}</time></td>
                <td><Button size="sm" variant="secondary" onClick={() => setConfirm(row)}>
                  <Trash2 size={14} />{v('tokenRevoke')}
                </Button></td>
              </tr>
            ))}
            {!filtered.length&&!failed&&<tr><td colSpan={4} role="status">{loading?t('common.loading'):v(query?'empty':'tokenEmpty')}</td></tr>}
          </tbody>
        </table>
      </div>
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
