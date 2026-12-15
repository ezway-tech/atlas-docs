'use client';
import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, Copy, Eye, EyeOff, Plus, ArrowUp, ArrowDown, X } from 'lucide-react';
import { atlasFetch } from '@/lib/atlas-client';
import { useLocale } from './LocaleProvider';
import { Dialog, ConfirmDialog } from './ui/dialog';
import { Button, Input, Textarea, IconButton } from './ui/controls';
import './secrets.css';

type Field = { key: string; label: string; type: string; value: string };
type Entry = {
  id: string;
  revision?: string;
  name: string;
  folder: string;
  tags: string;
  notes: string;
  template: boolean;
  fields: Field[];
};
type RequestView = { reference?: string; insert?: (text: string) => void };
const types = ['text', 'password', 'number', 'url', 'email', 'date', 'multiline'];
const samples: Record<string, string> = {
  blank: '',
  login: 'username password:password url:url',
  database: 'host port:number database username password:password',
  api: 'url:url client_id client_secret:password api_key:password',
  ssh: 'host port:number username private_key:multiline passphrase:password',
  certificate: 'domain certificate:multiline private_key:multiline expires:date',
};
export function openSecrets(detail: RequestView = {}) {
  window.dispatchEvent(new CustomEvent('atlas:secrets', { detail }));
}
export function SecretButton({ reference, insert }: RequestView) {
  const { t } = useLocale();
  return (
    <Button size="sm" className="vault-link" onClick={() => openSecrets({ reference, insert })}>
      <KeyRound size={14} />
      {t(insert ? 'vault.insert' : 'vault.title')}
      {reference?.includes('.') ? ' · ' + reference.split('.')[1] : ''}
    </Button>
  );
}

export default function SecretManager() {
  const [view, setView] = useState<RequestView | null>(null);
  const token = useRef(''),
    last = useRef(0);
  useEffect(() => {
    const open = (e: Event) => setView((v) => v ?? (e as CustomEvent).detail);
    function clear() {
      token.current = '';
      setView(null);
    }
    function leave() {
      if (token.current) void requestVault(token.current, 'lock', {}).catch(() => {});
      clear();
    }
    window.addEventListener('atlas:secrets', open);
    window.addEventListener('atlas:disconnected', clear);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('atlas:secrets', open);
      window.removeEventListener('atlas:disconnected', clear);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);
  return view ? <VaultDialog view={view} token={token} last={last} close={() => setView(null)} /> : null;
}
async function requestVault(token: string, op: string, body: object) {
  const response = await atlasFetch('/api/secrets', {
    method: 'POST',
    headers: { 'x-atlas-vault': '1', 'x-vault-token': token },
    body: JSON.stringify({ ...body, op }),
    keepalive: op === 'lock',
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'invalid');
  return result;
}
function VaultDialog({
  view,
  token,
  last,
  close,
}: {
  view: RequestView;
  token: React.MutableRefObject<string>;
  last: React.MutableRefObject<number>;
  close: () => void;
}) {
  const { t } = useLocale(),
    v = (key: string) => t('vault.' + key);
  const [mode, setMode] = useState('loading'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [items, setItems] = useState<Entry[]>([]),
    [draft, setDraft] = useState<Entry | null>(null);
  const [query, setQuery] = useState(''),
    [visible, setVisible] = useState(''),
    [confirm, setConfirm] = useState(false);
  const [sample, setSample] = useState('blank'),
    [readonly, setReadonly] = useState(false);
  const [focused, setFocused] = useState(''),
    [archive, setArchive] = useState<File | null>(null);
  const [password, setPassword] = useState(''),
    [repeat, setRepeat] = useState(''),
    [old, setOld] = useState('');
  const [refId, refField] = view.reference?.split('.') || [];
  const activity = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function reset() {
    token.current = '';
    setDraft(null);
    setItems([]);
    setVisible('');
    setError('');
    setNotice('');
    setQuery('');
    setConfirm(false);
    clearPasswords();
    setMode('unlock');
  }
  function clearPasswords() {
    setPassword('');
    setRepeat('');
    setOld('');
  }
  async function api(op: string, body: object = {}) {
    const key = token.current;
    const result = await requestVault(key, op, body);
    if (!active.current || key !== token.current) {
      if (result?.token) void requestVault(result.token, 'lock', {}).catch(() => {});
      throw Error('locked');
    }
    if (op !== 'list' && op !== 'status') last.current = Date.now();
    return result;
  }
  function report(e: unknown) {
    const code = e instanceof Error ? e.message : 'invalid';
    if (code === 'locked') reset();
    setError(
      v(['locked', 'missing', 'auth', 'conflict', 'readonly', 'invalid'].includes(code) ? code : 'invalid'),
    );
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setItems(await api('list'));
  }
  async function show(id: string, field = '') {
    const item: Entry = await api('get', { id });
    if (field && !item.fields.some((f) => f.key === field)) throw Error('missing');
    setFocused(field);
    setDraft(item);
    setMode('view');
    setVisible('');
  }
  async function start() {
    setMode('list');
    await refresh();
    if (refId) await show(refId, refField);
  }
  useEffect(() => {
    let ended = false;
    void run(async () => {
      const status = await api('status');
      if (ended) return;
      setReadonly(status.readOnly);
      if (status.unlocked) {
        await api('touch');
        await start();
      } else {
        token.current = '';
        setMode(status.exists ? 'unlock' : 'init');
      }
    });
    return () => {
      ended = true;
    };
  }, []);
  useEffect(() => {
    let pending = false;
    const timer = setInterval(async () => {
      if (!token.current || pending || busy) return;
      pending = true;
      try {
        if (Date.now() - last.current >= 900000) {
          await api('lock');
          reset();
          return;
        }
        if (activity.current) {
          activity.current = false;
          await api('touch');
        }
        if (mode === 'list' || mode === 'view' || mode === 'edit') {
          const rows: Entry[] = await api('list');
          setItems(rows);
          if (draft?.revision && rows.find((r) => r.id === draft.id)?.revision !== draft.revision) {
            if (mode === 'view') {
              setDraft(null);
              setMode('list');
            }
            setError(v('conflict'));
          }
        }
      } catch (e) {
        report(e);
      } finally {
        pending = false;
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [mode, busy, draft?.id, draft?.revision]);
  async function submit() {
    if (mode !== 'unlock' && mode !== 'restore' && (password !== repeat || password.length < 12))
      throw Error('invalid');
    const data = await api(mode, {
      password,
      oldPassword: old,
      ...(mode === 'restore' ? { archive: JSON.parse(await archive!.text()) } : {}),
    });
    clearPasswords();
    if (mode === 'password') {
      reset();
      return;
    }
    token.current = data.token;
    await start();
  }
  function back() {
    setMode('list');
    setDraft(null);
    setVisible('');
    setError('');
    setNotice('');
    clearPasswords();
  }
  function add() {
    const fields =
      sample in samples
        ? samples[sample]
            .split(' ')
            .filter(Boolean)
            .map((pair) => {
              const [key, type = 'text'] = pair.split(':');
              return { key, label: key.replaceAll('_', ' '), type, value: '' };
            })
        : items.find((r) => r.id === sample)?.fields.map((f) => ({ ...f, value: '' })) || [];
    setDraft({ id: crypto.randomUUID(), name: '', folder: '', tags: '', notes: '', template: false, fields });
    setMode('edit');
    setError('');
    setVisible('');
  }
  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    setNotice(v('copied'));
  }
  function reference(key?: string) {
    const text = '[[secret:' + draft!.id + (key ? '.' + key : '') + ']]';
    if (view.insert) {
      view.insert(text);
      close();
    } else void run(() => copy(text));
  }
  function change(patch: Partial<Entry>) {
    setDraft((prev) => prev && { ...prev, ...patch });
  }
  function update(i: number, patch: Partial<Field>) {
    change({ fields: draft!.fields.map((f, j) => (i === j ? { ...f, ...patch } : f)) });
  }
  function move(i: number, d: number) {
    const fields = [...draft!.fields];
    fields.splice(i + d, 0, ...fields.splice(i, 1));
    change({ fields });
  }
  async function save(template = false) {
    if (!draft) return;
    const record = template
      ? {
          ...draft,
          template: true,
          id: crypto.randomUUID(),
          revision: undefined,
          notes: '',
          fields: draft.fields.map((f) => ({ ...f, value: '' })),
        }
      : draft;
    await api('save', { record });
    if (template) {
      await refresh();
      setNotice(v('templateSaved'));
      return;
    }
    back();
    await refresh();
  }
  async function download() {
    const data = await api('backup');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = 'atlas-vault.backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const rows = items
    .filter((r) => [r.name, r.folder, r.tags].join(' ').toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.folder + '/' + a.name).localeCompare(b.folder + '/' + b.name));
  const passwords = ['init', 'restore', 'unlock', 'password'].includes(mode);
  return (
    <Dialog
      title={v('title')}
      busy={busy}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      priority={550}
    >
      <div
        className="modal atlas-vault"
        data-ui-block-shortcuts=""
        onKeyDown={() => (activity.current = true)}
        onPointerDown={() => (activity.current = true)}
      >
        <header>
          <KeyRound size={20} />
          <h2>{v('title')}</h2>
          {token.current && (
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api('lock');
                  reset();
                })
              }
            >
              <Lock size={14} />
              {v('lock')}
            </Button>
          )}
          <IconButton label={t('common.close')} disabled={busy} onClick={close}>
            <X size={17} />
          </IconButton>
        </header>
        {error && <p role="alert">{error}</p>}
        {notice && <small role="status">{notice}</small>}
        <fieldset disabled={busy}>
          {passwords &&
            (readonly && mode === 'init' ? (
              <p>{v('readonly')}</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(submit);
                }}
              >
                <h3>{v(mode)}</h3>
                {mode === 'restore' && (
                  <input
                    type="file"
                    required
                    accept=".json"
                    onChange={(e) => setArchive(e.target.files?.[0] || null)}
                  />
                )}
                {mode === 'password' && (
                  <label>
                    {v('old')}
                    <Input
                      required
                      type="password"
                      autoComplete="current-password"
                      value={old}
                      onChange={(e) => setOld(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  {v('master')}
                  <Input
                    required
                    type="password"
                    autoComplete={mode === 'unlock' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                {(mode === 'init' || mode === 'password') && (
                  <>
                    <label>
                      {v('repeat')}
                      <Input
                        type="password"
                        required
                        autoComplete="new-password"
                        value={repeat}
                        onChange={(e) => setRepeat(e.target.value)}
                      />
                    </label>
                    <small>{v('warning')}</small>
                  </>
                )}
                <footer>
                  <Button type="submit" variant="primary">
                    {v(mode)}
                  </Button>
                  {['init', 'restore'].includes(mode) && (
                    <Button
                      onClick={() => {
                        clearPasswords();
                        setMode(mode === 'init' ? 'restore' : 'init');
                      }}
                    >
                      {v(mode === 'init' ? 'restore' : 'init')}
                    </Button>
                  )}
                  {mode === 'password' && <Button onClick={back}>{t('common.cancel')}</Button>}
                </footer>
              </form>
            ))}
          {mode === 'list' && (
            <>
              <div className="vault-row">
                <Input
                  type="search"
                  aria-label={t('common.search')}
                  placeholder={t('common.search')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {!readonly && (
                  <>
                    <select
                      aria-label={v('template')}
                      value={sample}
                      onChange={(e) => setSample(e.target.value)}
                    >
                      {Object.keys(samples).map((k) => (
                        <option key={k} value={k}>
                          {v(k)}
                        </option>
                      ))}
                      {items
                        .filter((r) => r.template)
                        .map((r) => (
                          <option value={r.id} key={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                    <Button variant="primary" onClick={add}>
                      <Plus size={15} />
                      {v('add')}
                    </Button>
                  </>
                )}
              </div>
              <section>
                {!rows.length && <p>{v('empty')}</p>}
                {rows.map((r) => (
                  <Button key={r.id} className="vault-item" onClick={() => void run(() => show(r.id))}>
                    <KeyRound size={15} />
                    <span>
                      {r.folder && r.folder + ' / '}
                      <strong>{r.name}</strong>
                    </span>
                    <small>{r.template ? v('template') : r.tags}</small>
                  </Button>
                ))}
              </section>
              <footer>
                <Button onClick={() => void run(download)}>{v('backup')}</Button>
                {!readonly && <Button onClick={() => setMode('password')}>{v('password')}</Button>}
              </footer>
            </>
          )}
          {draft && mode === 'view' && (
            <>
              <h3>{draft.name}</h3>
              <small>
                {draft.folder} {draft.tags}
              </small>
              <p>{draft.notes}</p>
              {draft.fields
                .filter((f) => !focused || focused === f.key)
                .map((f) => (
                  <div className="vault-row" key={f.key}>
                    <strong>{f.label}</strong>
                    <code>{draft.template ? f.type : visible === f.key ? f.value : '••••••••'}</code>
                    {!draft.template && (
                      <>
                        <IconButton
                          label={v(visible === f.key ? 'hide' : 'show')}
                          onClick={() => setVisible(visible === f.key ? '' : f.key)}
                        >
                          {visible === f.key ? <EyeOff size={16} /> : <Eye size={16} />}
                        </IconButton>
                        <IconButton label={t('common.copy')} onClick={() => void run(() => copy(f.value))}>
                          <Copy size={16} />
                        </IconButton>
                        <Button size="sm" onClick={() => reference(f.key)}>
                          {v(view.insert ? 'insert' : 'reference')}
                        </Button>
                      </>
                    )}
                  </div>
                ))}
              <footer>
                <Button onClick={back}>{v('back')}</Button>
                {!draft.template && (
                  <Button variant="primary" onClick={() => reference()}>
                    {v(view.insert ? 'insertAll' : 'referenceAll')}
                  </Button>
                )}
                {!readonly && (
                  <>
                    <Button
                      onClick={() => {
                        setVisible('');
                        setMode('edit');
                      }}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button variant="danger" onClick={() => setConfirm(true)}>
                      {t('common.delete')}
                    </Button>
                  </>
                )}
              </footer>
            </>
          )}
          {draft && mode === 'edit' && (
            <form
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => save());
              }}
            >
              <div className="vault-row">
                {(['name', 'folder', 'tags'] as const).map((k) => (
                  <label key={k}>
                    {v(k)}
                    <Input
                      required={k === 'name'}
                      value={draft[k]}
                      onChange={(e) => change({ [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <label>
                {v('notes')}
                <Textarea
                  spellCheck={false}
                  value={draft.notes}
                  onChange={(e) => change({ notes: e.target.value })}
                />
              </label>
              {draft.fields.map((f, i) => (
                <div className="vault-field" key={f.key}>
                  <div className="vault-row">
                    <Input
                      required
                      placeholder={v('label')}
                      aria-label={v('label')}
                      value={f.label}
                      onChange={(e) => update(i, { label: e.target.value })}
                    />
                    <select
                      aria-label={v('type')}
                      value={f.type}
                      onChange={(e) => update(i, { type: e.target.value })}
                    >
                      {types.map((k) => (
                        <option key={k} value={k}>
                          {v('type.' + k)}
                        </option>
                      ))}
                    </select>
                    <IconButton disabled={!i} label={v('up')} onClick={() => move(i, -1)}>
                      <ArrowUp size={14} />
                    </IconButton>
                    <IconButton
                      disabled={i === draft.fields.length - 1}
                      label={v('down')}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown size={14} />
                    </IconButton>
                    <IconButton
                      label={t('common.delete')}
                      onClick={() => change({ fields: draft.fields.filter((_, j) => j !== i) })}
                    >
                      <X size={14} />
                    </IconButton>
                  </div>
                  {!draft.template &&
                    (f.type === 'multiline' ? (
                      <Textarea
                        spellCheck={false}
                        aria-label={f.label || v('label')}
                        value={f.value}
                        onChange={(e) => update(i, { value: e.target.value })}
                      />
                    ) : (
                      <Input
                        type={f.type}
                        autoComplete="new-password"
                        spellCheck={false}
                        aria-label={f.label || v('label')}
                        value={f.value}
                        onChange={(e) => update(i, { value: e.target.value })}
                      />
                    ))}
                </div>
              ))}
              <Button
                onClick={() =>
                  change({
                    fields: [
                      ...draft.fields,
                      { label: '', type: 'password', value: '', key: crypto.randomUUID() },
                    ],
                  })
                }
              >
                + {v('field')}
              </Button>
              <footer>
                <Button onClick={back}>{t('common.cancel')}</Button>
                {!draft.template && (
                  <Button onClick={() => void run(() => save(true))}>{v('asTemplate')}</Button>
                )}
                <Button type="submit" variant="primary">
                  {t('common.save')}
                </Button>
              </footer>
            </form>
          )}
        </fieldset>
        {confirm && draft && (
          <ConfirmDialog
            title={t('common.delete')}
            danger
            busy={busy}
            onCancel={() => setConfirm(false)}
            onConfirm={() =>
              void run(async () => {
                await api('delete', { record: { id: draft.id, revision: draft.revision } });
                setConfirm(false);
                back();
                await refresh();
              })
            }
          >
            {draft.name} · {v('deleting')}
          </ConfirmDialog>
        )}
      </div>
    </Dialog>
  );
}
