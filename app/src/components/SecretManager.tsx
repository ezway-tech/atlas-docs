'use client';
import React, { useEffect, useRef, useState } from 'react';
import {
  KeyRound,
  Lock,
  Copy,
  Eye,
  EyeOff,
  Plus,
  X,
  Search,
  Pencil,
  Trash2,
  Download,
  Ellipsis,
  Shapes,
  List,
  Link2,
  ShieldCheck,
} from 'lucide-react';
import { atlasFetch } from '@/lib/atlas-client';
import { useLocale } from './LocaleProvider';
import { Dialog, ConfirmDialog } from './ui/dialog';
import { Button, Input, Textarea, IconButton } from './ui/controls';
import { LibraryFilters } from './LibraryFilters';
import { FilterOptions } from './ui/filter-options';
import { Select } from './ui/select';
import { DropdownMenu, MenuItem, MenuSeparator } from './ui/patterns';
import { Tooltip } from './Tooltip';
import './secrets.css';

function Action({ label, ...props }: React.ComponentProps<typeof IconButton>) {
  return (
    <Tooltip content={label}>
      <IconButton label={label} {...props} />
    </Tooltip>
  );
}

type EntrySummary = { id: string; revision?: string; key: string; category: string; tags: string };
type Entry = EntrySummary & { value: string };
type RequestView = { reference?: string; insert?: (text: string) => void };
const tagsOf = (tags: string) =>
  tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
function TagPreview({ tags }: { tags: string }) {
  const labels = [...new Set(tagsOf(tags))];
  return (
    <>
      {labels.slice(0, 3).map(label => <small key={label}>{label}</small>)}
      {labels.length > 3 && <small>+{labels.length - 3}</small>}
    </>
  );
}

export function openSecrets(detail: RequestView = {}) {
  window.dispatchEvent(new CustomEvent('atlas:secrets', { detail }));
}
export function SecretButton({ reference, insert }: RequestView) {
  const { t } = useLocale();
  return (
    <Button size="sm" className="vault-link" onClick={() => openSecrets({ reference, insert })}>
      <KeyRound size={14} />
      {t(insert ? 'vault.insert' : 'vault.title')}
    </Button>
  );
}

export default function SecretManager({ page }: { page: boolean }) {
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
  return page || view ? (
    <VaultDialog
      key={page ? 'page' : 'picker'}
      page={page}
      view={view ?? {}}
      token={token}
      last={last}
      close={() => setView(null)}
    />
  ) : null;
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
  page,
  view,
  token,
  last,
  close,
}: {
  page: boolean;
  view: RequestView;
  token: React.MutableRefObject<string>;
  last: React.MutableRefObject<number>;
  close: () => void;
}) {
  const { t, compareText, lowerText } = useLocale(),
    v = (key: string) => t('vault.' + key);
  const [mode, setMode] = useState('loading'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [items, setItems] = useState<EntrySummary[]>([]),
    [draft, setDraft] = useState<Entry | null>(null);
  const [category, setCategory] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState('asc');
  function clearSelections() {
    setCategory('');
    setTags([]);
  }
  function clearFilters() {
    setQuery('');
    clearSelections();
  }
  const [query, setQuery] = useState(''),
    [visible, setVisible] = useState(false),
    [confirm, setConfirm] = useState<EntrySummary | null>(null);
  const [readonly, setReadonly] = useState(false);
  const [backupFailed, setBackupFailed] = useState(false);
  const [archive, setArchive] = useState<File | null>(null);
  const [password, setPassword] = useState(''),
    [repeat, setRepeat] = useState(''),
    [old, setOld] = useState('');
  const activity = useRef(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const dialogHeading = useRef<HTMLHeadingElement>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    window.addEventListener('atlas:disconnected', reset);
    window.addEventListener('pagehide', reset);
    return () => {
      window.removeEventListener('atlas:disconnected', reset);
      window.removeEventListener('pagehide', reset);
      active.current = false;
    };
  }, []);
  function reset() {
    token.current = '';
    setDraft(null);
    setArchive(null);
    setItems([]);
    setVisible(false);
    setError('');
    setNotice('');
    clearFilters();
    setConfirm(null);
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
    if (typeof result?.backupFailed === 'boolean') setBackupFailed(result.backupFailed);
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
  async function show(id: string, edit = false) {
    const item: Entry = await api('get', { id });
    setDraft(item);
    setMode(edit ? 'edit' : 'view');
    setVisible(false);
  }
  async function start() {
    if (view.reference) {
      try {
        await show(view.reference);
        return;
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'missing') throw error;
        setError(v('missing'));
      }
    }
    await refresh();
    setMode('list');
  }
  useEffect(() => {
    let ended = false;
    void run(async () => {
      const status = await api('status');
      if (ended) return;
      setReadonly(status.readOnly);
      if (status.unlocked) {
        if (!view.reference) await api('touch');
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
          const rows: EntrySummary[] = await api('list');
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
    if (mode === 'password') {
      reset();
      return;
    }
    token.current = data.token;
    try {
      await start();
    } finally {
      clearPasswords();
    }
  }
  function back() {
    setMode('list');
    setDraft(null);
    setVisible(false);
    setError('');
    setNotice('');
    clearPasswords();
  }
  function returnToList() {
    if (!view.reference) return back();
    void run(async () => {
      await refresh();
      back();
    });
  }
  function add() {
    setDraft({
      id: crypto.randomUUID(),
      key: '',
      value: '',
      category,
      tags: tags.join(', ').length <= 256 ? tags.join(', ') : '',
    });
    setNotice('');
    setMode('edit');
    setError('');
    setVisible(false);
  }
  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    setNotice(v('copied'));
  }
  function reference() {
    const text = '[[secret:' + draft!.id + ']]';
    if (view.insert) {
      view.insert(text);
      close();
    } else void run(() => copy(text));
  }
  function change(patch: Partial<Entry>) {
    setDraft((prev) => prev && { ...prev, ...patch });
  }
  async function save() {
    if (!draft) return;
    await api('save', { record: draft });
    await refresh();
    back();
    clearFilters();
  }
  async function download() {
    const data = await api('backup');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = 'atlas-vault.backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const categories = Array.from(new Set(items.map((r) => r.category).filter(Boolean))).sort(compareText);
  const tagOptions = Array.from(new Set(items.flatMap((r) => tagsOf(r.tags)))).sort(compareText);
  const filterCount = Number(!!category) + tags.length;
  const needle = lowerText(query.trim());
  const filtered = !!(needle || filterCount);
  const rows = items
    .filter((r) => {
      if (category && r.category !== category) return false;
      if (tags.length) {
        const values = tagsOf(r.tags);
        if (!tags.every((tag) => values.includes(tag))) return false;
      }
      return !needle || lowerText([r.key, r.category, r.tags].join(' ')).includes(needle);
    })
    .sort((a, b) => (sort === 'desc' ? compareText(b.key, a.key) : compareText(a.key, b.key)));
  const passwords = ['init', 'restore', 'unlock', 'password'].includes(mode);
  const unlockingReference = view.reference && mode === 'unlock';

  const inline = page && mode !== 'edit' && mode !== 'view' && mode !== 'password';
  const title =
    mode === 'edit'
      ? draft?.revision
        ? t('common.edit')
        : v('add')
      : mode === 'view'
        ? draft!.key
        : v('title');
  function lock() {
    void run(async () => {
      await api('lock');
      reset();
    });
  }
  const actions =
    mode === 'view' && draft ? (
      <DropdownMenu
        align="end"
        trigger={
          <IconButton label={v('entryOptions')} disabled={busy}>
            <Ellipsis size={19} />
          </IconButton>
        }
      >
        {!view.insert && (
          <MenuItem onSelect={reference}>
            <Link2 size={16} />
            {v('reference')}
          </MenuItem>
        )}
        {!page && !view.insert && (
          <MenuItem onSelect={returnToList}>
            <List size={16} />
            {v('back')}
          </MenuItem>
        )}
        {!readonly && (
          <MenuItem
            onSelect={() => {
              setVisible(false);
              setMode('edit');
            }}
          >
            <Pencil size={16} />
            {t('common.edit')}
          </MenuItem>
        )}
        <MenuItem onSelect={lock}>
          <Lock size={16} />
          {v('lock')}
        </MenuItem>
        {!readonly && (
          <>
            <MenuSeparator />
            <MenuItem onSelect={() => setConfirm(draft)}>
              <Trash2 size={16} />
              {t('common.delete')}
            </MenuItem>
          </>
        )}
      </DropdownMenu>
    ) : (
      <>
        {mode === 'list' && (
          <>
            <DropdownMenu
              align="end"
              trigger={
                <IconButton label={v('options')}>
                  <Ellipsis size={19} />
                </IconButton>
              }
            >
              <MenuItem onSelect={() => void run(download)}>
                <Download size={16} />
                {v('backup')}
              </MenuItem>
              {!readonly && (
                <MenuItem onSelect={() => setMode('password')}>
                  <KeyRound size={16} />
                  {v('password')}
                </MenuItem>
              )}
            </DropdownMenu>
          </>
        )}
        {token.current && (!passwords || mode === 'password') && (
          <Button variant="secondary" disabled={busy} onClick={lock}>
            <Lock size={14} />
            {v('lock')}
          </Button>
        )}

        {mode === 'list' && !readonly && (
          <Button variant="primary" onClick={add}>
            <Plus size={16} />
            {v('add')}
          </Button>
        )}
      </>
    );
  const dismiss = page ? back : close;
  const content = (background = false) => (
    <div
      className={
        inline || background
          ? 'resource-library atlas-vault vault-page'
          : 'modal atlas-vault' +
            (unlockingReference
              ? ' vault-unlock'
              : passwords
                ? ' vault-auth'
                : mode === 'view'
                  ? ' vault-detail'
                  : '')
      }
      data-ui-block-shortcuts=""
      onKeyDown={() => (activity.current = true)}
      onPointerDown={() => (activity.current = true)}
    >
      {inline || background ? (
        <div className="resource-header">
          <div>
            <span className="resource-eyebrow">{t('utilities.menu.label').toUpperCase()}</span>
            <h1>{v('title')}</h1>
            <p>{v('description')}</p>
          </div>
          {mode === 'list' && (
            <fieldset disabled={busy} className="resource-header-actions">
              {actions}
            </fieldset>
          )}
        </div>
      ) : (
        <header>
          <KeyRound size={20} />
          <h2 ref={dialogHeading} tabIndex={-1}>
            {title}
          </h2>
          <fieldset className="vault-actions" disabled={busy}>
            {actions}
          </fieldset>
          <Action label={t('common.close')} disabled={busy} onClick={dismiss}>
            <X size={17} />
          </Action>
        </header>
      )}
      {!background && error && <p role="alert">{error}</p>}
      {!background && backupFailed && <p role="alert">{v('backupFailed')}</p>}
      {!background && notice && <small role="status">{notice}</small>}
      <fieldset disabled={busy}>
        {!background &&
          passwords &&
          (readonly && mode === 'init' ? (
            <p>{v('readonly')}</p>
          ) : (
            <form
              className="vault-passwords"
              onSubmit={(e) => {
                e.preventDefault();
                void run(submit);
              }}
            >
              {!unlockingReference && <h3>{v(mode)}</h3>}
              {mode === 'restore' && (
                <Input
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
                  ref={passwordInput}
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

        {mode === 'loading' && !error && <p role="status">{t('common.loading')}</p>}
        {(background || mode === 'list') && (
          <>
            <div className="resource-summary">
              <span>
                {v('back')} <strong>{items.length}</strong>
              </span>
              <span>
                {v('categories')} <strong>{categories.length}</strong>
              </span>
              <span>
                {v('tags')} <strong>{tagOptions.length}</strong>
              </span>
              {filtered && (
                <span role="status">{t('terms.summary.matches', { count: rows.length })}</span>
              )}
            </div>
            <div className="resource-toolbar">
              <label className="resource-search">
                <Search size={17} />
                <Input
                  aria-label={t('common.search')}
                  placeholder={v('search')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <Action label={v('clear')} onClick={() => setQuery('')}>
                    <X size={15} />
                  </Action>
                )}
              </label>
              <LibraryFilters
                label={t('resources.filter.title')}
                count={filterCount}
                onClear={clearSelections}
              >
                <FilterOptions
                  label={v('category')}
                  options={categories}
                  selected={category ? [category] : []}
                  onChange={(values) => setCategory(values[0] ?? '')}
                  empty={v('noOptions')}
                />
                <FilterOptions
                  label={v('tags')}
                  options={tagOptions}
                  selected={tags}
                  multiple
                  onChange={setTags}
                  empty={v('noOptions')}
                />
              </LibraryFilters>
              <Select
                label={v('sort')}
                value={sort}
                onValueChange={setSort}
                options={[
                  { value: 'asc', label: 'A–Z' },
                  { value: 'desc', label: 'Z–A' },
                ]}
              />
            </div>
            {filterCount > 0 && (
              <div className="resource-active-filters" aria-label={t('resources.filter.title')}>
                {category && (
                  <Button
                    aria-label={[t('common.remove'), v('category'), category].join(' ')}
                    onClick={() => setCategory('')}
                  >
                    <Shapes size={14} />
                    {category}
                    <X size={14} />
                  </Button>
                )}
                {tags.map((tag) => (
                  <Button
                    key={tag}
                    aria-label={[t('common.remove'), v('tags'), tag].join(' ')}
                    onClick={() => setTags(tags.filter((item) => item !== tag))}
                  >
                    {tag}
                    <X size={14} />
                  </Button>
                ))}
                <Button className="resource-clear-filters" onClick={clearSelections}>
                  {t('resources.filter.clear')}
                </Button>
              </div>
            )}
            {!rows.length && (
              <div className="resource-empty" role="status">
                <span className="vault-symbol">
                  {filtered ? <Search size={25} /> : <ShieldCheck size={28} />}
                </span>
                <h3>{filtered ? v('empty') : v('new')}</h3>
                {filtered ? (
                  <Button variant="secondary" onClick={clearFilters}>
                    {v('clear')}
                  </Button>
                ) : (
                  !readonly && <p>{v('start')}</p>
                )}
              </div>
            )}
            <section className="dictionary-list">
              {rows.map((r) => (
                <article key={r.id} className="dictionary-card">
                  <div className="dictionary-card-head">
                    <Button className="vault-item" onClick={() => void run(() => show(r.id))}>
                      <span className="vault-symbol">
                        <KeyRound size={18} />
                      </span>
                      <span>
                        <strong>{r.key}</strong>
                      </span>
                    </Button>
                    {!readonly && !view.insert && (
                      <div className="dictionary-card-actions">
                        <Action label={t('common.edit')} onClick={() => void run(() => show(r.id, true))}>
                          <Pencil size={15} />
                        </Action>
                        <Action
                          label={t('common.delete')}
                          className="resource-delete"
                          onClick={() => setConfirm(r)}
                        >
                          <Trash2 size={15} />
                        </Action>
                      </div>
                    )}
                  </div>
                  {(r.category || r.tags) && (
                    <div className="vault-meta">
                      {r.category && (
                        <span>
                          <Shapes size={14} />
                          {r.category}
                        </span>
                      )}
                      <TagPreview tags={r.tags} />
                    </div>
                  )}
                </article>
              ))}
            </section>
          </>
        )}
        {!background && draft && mode === 'view' && (
          <>
            {(draft.category || draft.tags) && (
              <div className="vault-meta">
                {draft.category && (
                  <span>
                    <Shapes size={14} />
                    {draft.category}
                  </span>
                )}
                {tagsOf(draft.tags).map((tag, i) => (
                  <small key={i}>{tag}</small>
                ))}
              </div>
            )}
            <div className="vault-row">
              <strong>{v('value')}</strong>
              <code>{visible ? draft.value : '••••••••'}</code>
              <Action label={v(visible ? 'hide' : 'show')} onClick={() => setVisible(!visible)}>
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </Action>
              <Action label={t('common.copy')} onClick={() => void run(() => copy(draft.value))}>
                <Copy size={16} />
              </Action>
            </div>
            {view.insert && (
              <footer>
                <Button onClick={back}>{v('back')}</Button>
                <Button variant="primary" onClick={reference}>
                  {v('insert')}
                </Button>
              </footer>
            )}
          </>
        )}
        {!background && draft && mode === 'edit' && (
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => save());
            }}
          >
            <label>
              {v('key')}
              <Input
                required
                maxLength={256}
                spellCheck={false}
                value={draft.key}
                onChange={(e) => change({ key: e.target.value })}
              />
            </label>
            <label>
              {v('value')}
              <Textarea
                className="vault-value"
                rows={7}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                value={draft.value}
                onChange={(e) => change({ value: e.target.value })}
              />
            </label>
            <div className="vault-row">
              <label>
                {v('category')}
                <Input
                  maxLength={256}
                  value={draft.category}
                  onChange={(e) => change({ category: e.target.value })}
                />
              </label>
              <label>
                {v('tags')}
                <Input
                  maxLength={256}
                  placeholder={v('tagHint')}
                  value={draft.tags}
                  onChange={(e) => change({ tags: e.target.value })}
                />
              </label>
            </div>
            <footer>
              <Button onClick={returnToList}>{t('common.cancel')}</Button>
              <Button type="submit" variant="primary">
                {t('common.save')}
              </Button>
            </footer>
          </form>
        )}
      </fieldset>
      {!background && confirm && (
        <ConfirmDialog
          title={t('common.delete')}
          danger
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() =>
            void run(async () => {
              await api('delete', { record: { id: confirm.id, revision: confirm.revision } });
              setConfirm(null);
              await refresh();
              back();
            })
          }
        >
          {confirm.key} · {v('deleting')}
        </ConfirmDialog>
      )}
    </div>
  );
  return (
    <>
      {page && <div className="scroll">{content(!inline)}</div>}
      {!inline && (mode !== 'loading' || error) && (
        <Dialog
          overlayClassName="vault-overlay"
          initialFocus={unlockingReference ? passwordInput : mode === 'view' ? dialogHeading : undefined}
          title={title}
          busy={busy}
          priority={550}
          onOpenChange={(open) => {
            if (!open) dismiss();
          }}
        >
          {content()}
        </Dialog>
      )}
    </>
  );
}
