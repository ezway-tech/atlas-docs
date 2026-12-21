'use client';
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  KeyRound,
  FileText,
  Type,
  Lock,
  Check,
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
import { maxVaultFileBytes } from '@/library/vault-file.mjs';
import { AccessTokens } from './AccessTokens';
import { FilePicker } from './ui/file-picker';
import { UtilityHeader } from './ui/utility-header';
import { atlasFetch } from '@/lib/atlas-client';
import { useLocale } from './LocaleProvider';
import { Dialog, ConfirmDialog } from './ui/dialog';
import { Button, Input, Textarea, IconButton } from './ui/controls';
import { LibraryFilters } from './LibraryFilters';
import { FilterOptions } from './ui/filter-options';
import { Select } from './ui/select';
import { DropdownMenu, MenuItem, MenuSeparator, ToggleGroup } from './ui/patterns';
import { Tooltip } from './Tooltip';

function Action({ label, ...props }: React.ComponentProps<typeof IconButton>) {
  return (
    <Tooltip content={label}>
      <IconButton label={label} {...props} />
    </Tooltip>
  );
}

function PasswordField({ label, ...props }: React.ComponentPropsWithRef<'input'> & { label: string }) {
  const { t } = useLocale();
  const id = React.useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="vault-password-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <Input {...props} id={id} required type={shown ? 'text' : 'password'} spellCheck={false} autoCapitalize="none" />
        <Action label={t(shown ? 'vault.hide' : 'vault.show') + ' · ' + label}
          aria-controls={id} onMouseDown={e => e.preventDefault()} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff size={17} /> : <Eye size={17} />}
        </Action>
      </div>
    </div>
  );
}

type EntrySummary = { id: string; revision?: string; key: string; category: string; tags: string };
type Entry = EntrySummary & { value: string; file?: { name: string; type: string; size: number } };

function encodeFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',').pop()!);
    reader.readAsDataURL(file);
  });
}

function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function FileInfo({ file }: { file: NonNullable<Entry['file']> }) {
  return <code>{file.name} · {file.size.toLocaleString()} B{file.type && ' · ' + file.type}</code>;
}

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
  if (insert) {
    const label = t('vault.insert');
    return (
      <Tooltip content={label}>
        <Button className="icon" aria-label={label} onClick={() => openSecrets({ insert })}>
          <KeyRound size={16} />
        </Button>
      </Tooltip>
    );
  }
  const label = t('vault.title');
  return (
    <Tooltip content={label}>
      <Button size="sm" className="vault-link" aria-label={label} aria-haspopup="dialog"
        onClick={() => openSecrets({ reference })}>
        <KeyRound size={15} aria-hidden="true" />
        <span>{label}</span>
      </Button>
    </Tooltip>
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
      if (token.current) void requestVault(token.current, 'leave', {}).catch(() => {});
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
    keepalive: op === 'lock' || op === 'leave',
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
  const [pendingCategory, setPendingCategory] = useState('');
  const [pendingTags, setPendingTags] = useState<string[]>([]);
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
  const [backupWarning, setBackupWarning] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [password, setPassword] = useState(''),
    [repeat, setRepeat] = useState(''),
    [old, setOld] = useState('');
  const activity = useRef(false);
  const [newFile, setNewFile] = useState(false);
  const fileMode = draft?.revision ? !!draft.file : newFile;
  const [code, setCode] = useState('');
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(reset, 5 * 60_000);
    return () => clearTimeout(timer);
  }, [code]);
  const passwordInput = useRef<HTMLInputElement>(null);
  const optionsButton = useRef<HTMLButtonElement>(null);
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
    setSelectedFile(null);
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
    setCode('');
    setPassword('');
    setRepeat('');
    setOld('');
  }
  async function api(op: string, body: object = {}) {
    const key = token.current;
    const result = await requestVault(key, op, body);
    if (!active.current || key !== token.current) {
      if (result?.token) void requestVault(result.token, 'leave', {}).catch(() => {});
      throw Error('locked');
    }
    if (op !== 'list' && op !== 'status' && op !== 'tokens') last.current = Date.now();
    if (typeof result?.backupFailed === 'boolean')
      setBackupWarning(result.backupFailed ? (result.backupAccessDenied ? 'backupDenied' : 'backupFailed') : '');
    return result;
  }
  function report(e: unknown) {
    const code = e instanceof Error ? e.message : 'invalid';
    if (code === 'locked') reset();
    setError(
      v(['locked', 'missing', 'auth', 'conflict', 'readonly', 'invalid', 'fileLimit'].includes(code) ? code : 'invalid'),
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
          await api('leave');
          reset();
          return;
        }
        if (activity.current) {
          activity.current = false;
          await api('touch');
        }
        if (mode === 'list' || mode === 'view' || mode === 'edit' || mode === 'tokens') {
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
    if (['init', 'password', 'recover'].includes(mode) && (password !== repeat || password.length < 12))
      throw Error('invalid');
    const data = await api(mode, {
      password,
      oldPassword: mode === 'recover' ? old.trim() : old,
      ...(mode === 'restore' ? { archive: JSON.parse(await selectedFile!.text()) } : {}),
    });
    if (mode === 'password' || mode === 'recover' || mode === 'generate') {
      reset();
      if (mode === 'generate') {
        setCode(data.code);
        setMode('issued');
      } else if (mode === 'recover') setNotice(v('recovered'));
      return;
    }
    setSelectedFile(null);
    token.current = data.token;
    try {
      await start();
    } finally {
      clearPasswords();
    }
  }
  function back() {
    if (mode === 'tokens') requestAnimationFrame(() => optionsButton.current?.focus());
    setMode('list');
    setDraft(null);
    setSelectedFile(null);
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
    setSelectedFile(null);
    setNewFile(false);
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
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 2000);
    return () => window.clearTimeout(timer);
  }, [notice]);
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
    const file = selectedFile;
    let record = draft;
    if (fileMode && file) {
      if (file.size > maxVaultFileBytes) throw Error('fileLimit');
      const { name, type, size } = file;
      record = { ...draft, file: { name, type, size }, value: await encodeFile(file) };
    } else if (fileMode && !draft.file) throw Error('fileLimit');
    await api('save', { record });
    await refresh();
    back();
    clearFilters();
  }
  async function download() {
    const data = await api('backup');
    downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), 'atlas-vault.backup.json');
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
  const passwords = ['init', 'restore', 'unlock', 'password', 'generate', 'recover', 'issued'].includes(mode);
  const unlockingReference = view.reference && mode === 'unlock';

  const inline = page && mode !== 'edit' && mode !== 'view' && mode !== 'password' && mode !== 'generate';
  const tokenPage = page && mode === 'tokens';
  const title = mode === 'tokens' ? v('tokens') :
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
  const actions = (background = false) =>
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
        {tokenPage && <Button variant="secondary" onClick={back}><ArrowLeft size={16}/>{v('back')}</Button>}
        {(mode === 'list' || background) && (
          <>
            <DropdownMenu
              align="end"
              trigger={
                <IconButton ref={optionsButton} label={v('options')}>
                  <Ellipsis size={19} />
                </IconButton>
              }
            >
              {page && !readonly && (
                <MenuItem onSelect={() => setMode('tokens')}>
                  <ShieldCheck size={16} />
                  {v('tokens')}
                </MenuItem>
              )}
              <MenuItem onSelect={() => void run(download)}>
                <Download size={16} />
                {v('backup')}
              </MenuItem>
              {!readonly && (
                <MenuItem onSelect={() => setMode('generate')}>
                  <ShieldCheck size={16} />
                  {v('generate')}
                </MenuItem>
              )}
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

        {(mode === 'list' || background) && !readonly && (
          <Button variant="primary" onClick={add}>
            <Plus size={16} />
            {v('add')}
          </Button>
        )}
      </>
    );
  const dismiss = page ? back : close;
  const detailLabel = (
    <strong className="vault-detail-label">
      {v(draft?.file ? 'file' : 'value')}
      <span role="status">
        {notice && <Check size={13} aria-hidden="true" />}
        {notice}
      </span>
    </strong>
  );
  const content = (background = false) => (
    <div
      className={
        inline || background
          ? 'resource-library atlas-vault vault-page'
          : 'modal utility-modal atlas-vault' +
            (unlockingReference
              ? ' vault-unlock'
              : passwords
                ? ' utility-compact vault-auth'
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
            <span className="resource-eyebrow">{tokenPage ? v('title') : t('utilities.menu.label').toUpperCase()}</span>
            <h1>{tokenPage ? v('tokens') : v('title')}</h1>
            <p>{tokenPage ? v('tokenDescription') : v('description')}</p>
          </div>
          {(mode === 'list' || tokenPage) && (
            <fieldset disabled={busy} className="resource-header-actions">
              {actions(background)}
            </fieldset>
          )}
        </div>
      ) : (
        <UtilityHeader icon={KeyRound} title={title} headingRef={dialogHeading} busy={busy} onClose={dismiss}>
          <fieldset className="vault-actions" disabled={busy}>
            {actions()}
          </fieldset>
        </UtilityHeader>
      )}
      {!background && error && <p role="alert">{error}</p>}
      {!background && backupWarning && <p role="alert">{v(backupWarning)}</p>}
      <fieldset disabled={busy}>
        {!background && mode === 'tokens' && (
          <AccessTokens api={api} run={run} busy={busy} onBack={back} />
        )}
        {!background &&
          passwords &&
          (readonly && mode === 'init' ? (
            <p>{v('readonly')}</p>
          ) : (
            <form
              key={mode}
              className="vault-passwords"
              onSubmit={(e) => {
                e.preventDefault();
                if (mode === 'issued') reset();
                else void run(submit);
              }}
            >
              {!unlockingReference && <h3>{v(mode)}</h3>}
              {mode === 'restore' && (
                <FilePicker accept=".json" hint=".json" file={selectedFile} onChange={setSelectedFile} />
              )}
              {mode === 'issued' ? (
                <>
                  <small>{v('saveCode')}</small>
                  <PasswordField label={v('code')} value={code} readOnly autoComplete="off"
                    onFocus={e => e.target.select()} />
                </>
              ) : (
                <>
                  {mode === 'generate' && <small>{v('replaceCode')}</small>}
                  {mode === 'recover' && <small>{v('recoveryHelp')}</small>}
                  {(mode === 'password' || mode === 'recover') && (
                    <PasswordField label={v(mode === 'recover' ? 'code' : 'old')}
                      autoComplete={mode === 'recover' ? 'off' : 'current-password'}
                      value={old} onChange={e => setOld(e.target.value)} />
                  )}
                  <PasswordField label={v(mode === 'recover' ? 'newPassword' : 'master')} ref={passwordInput}
                    autoComplete={['init', 'password', 'recover'].includes(mode) ? 'new-password' : 'current-password'}
                    value={password} onChange={e => setPassword(e.target.value)} />
                  {['init', 'password', 'recover'].includes(mode) && (
                    <>
                      <PasswordField label={v('repeat')} autoComplete="new-password"
                        value={repeat} onChange={e => setRepeat(e.target.value)} />
                      <small>{v('warning')}</small>
                    </>
                  )}
                </>
              )}
              <footer>
                <Button type="submit" variant="primary" disabled={mode === 'restore' && !selectedFile}>
                  {mode === 'issued' ? t('common.close') : v(mode)}
                </Button>
                {['init', 'restore'].includes(mode) && (
                  <Button
                    onClick={() => {
                      setSelectedFile(null);
                      clearPasswords();
                      setMode(mode === 'init' ? 'restore' : 'init');
                    }}
                  >
                    {v(mode === 'init' ? 'restore' : 'init')}
                  </Button>
                )}
                {(mode === 'password' || mode === 'generate') && <Button onClick={back}>{t('common.cancel')}</Button>}
                {mode === 'recover' && <Button onClick={reset}>{t('common.cancel')}</Button>}
              </footer>
              {mode === 'unlock' && notice && <small role="status">{notice}</small>}
              {mode === 'unlock' && !readonly && (
                <Button className="vault-forgot" onClick={() => {
                  clearPasswords();
                  setError('');
                  setNotice('');
                  setMode('recover');
                }}>{v('forgot')}</Button>
              )}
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
                onOpen={() => {
                  setPendingCategory(category);
                  setPendingTags(tags);
                }}
                canClear={!!pendingCategory || pendingTags.length > 0}
                onClear={() => {
                  setPendingCategory('');
                  setPendingTags([]);
                }}
                onDone={() => {
                  setCategory(pendingCategory);
                  setTags(pendingTags);
                }}
              >
                <FilterOptions
                  label={v('category')}
                  options={categories}
                  selected={pendingCategory ? [pendingCategory] : []}
                  onChange={(values) => setPendingCategory(values[0] ?? '')}
                  empty={v('noOptions')}
                />
                <FilterOptions
                  label={v('tags')}
                  options={tagOptions}
                  selected={pendingTags}
                  multiple
                  onChange={setPendingTags}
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
            {draft.file ? (
              <div className="vault-row">
                {detailLabel}
                <FileInfo file={draft.file} />
                <Button variant="secondary" onClick={() => {
                  const bytes = Uint8Array.from(atob(draft.value), (char) => char.charCodeAt(0));
                  downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), draft.file!.name);
                }}>
                  <Download size={16} />
                  {t('common.download')}
                </Button>
              </div>
            ) : (
              <div className="vault-row">
                {detailLabel}
                <code>{visible ? draft.value : '••••••••'}</code>
                <Action label={v(visible ? 'hide' : 'show')} onClick={() => setVisible(!visible)}>
                  {visible ? <EyeOff size={16} /> : <Eye size={16} />}
                </Action>
                <Action label={t('common.copy')} onClick={() => void run(() => copy(draft.value))}>
                  <Copy size={16} />
                </Action>
              </div>
            )}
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
            {!draft.revision && (
              <div className="vault-row vault-type">
                <strong>{v('valueType')}</strong>
                <ToggleGroup
                  label={v('valueType')}
                  value={fileMode ? 'file' : 'text'}
                  onValueChange={(value) => {
                    setNewFile(value === 'file');
                    setSelectedFile(null);
                    setError('');
                  }}
                  items={[
                    { value: 'text', label: <><Type size={15} />{v('text')}</> },
                    { value: 'file', label: <><FileText size={15} />{v('file')}</> },
                  ]}
                />
              </div>
            )}
            {fileMode ? (
              <FilePicker
                hint={v('fileLimit')}
                file={selectedFile}
                stored={draft.file}
                onChange={(file) => {
                  setSelectedFile(file);
                  setError(file && file.size > maxVaultFileBytes ? v('fileLimit') : '');
                }}
              />
            ) : (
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
            )}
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
            <footer className="utility-footer">
              <Button onClick={returnToList}>{t('common.cancel')}</Button>
              <Button
                type="submit"
                variant="primary"
                disabled={fileMode && (selectedFile ? selectedFile.size > maxVaultFileBytes : !draft.file)}
              >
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
      {page && <div key={tokenPage ? 'tokens' : 'entries'} className="scroll">{content(!inline)}</div>}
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
