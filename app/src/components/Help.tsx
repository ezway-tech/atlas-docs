'use client';

import {useEffect, useState} from 'react';
import Link from 'next/link';
import {ArrowLeft} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSlug from 'rehype-slug';
import GithubSlugger from 'github-slugger';
import docs from '@/generated/help.json';
import {readUiTheme} from '@/lib/ui-theme';
import AppHeader from './AppHeader';
import AppBrand from './AppBrand';
import ThemeToggle from './ThemeToggle';
import AppearanceDialog from './AppearanceDialog';
import {Input} from './ui/controls';
import {Collapsible} from './ui/patterns';
import './help.css';

function sections(body: string) {
  const slugger = new GithubSlugger();
  let fence = false;
  return body.split('\n').flatMap(line => {
    if (/^```/.test(line)) {
      fence = !fence;
      return [];
    }
    const m = !fence && /^(#{1,3}) (.+)$/.exec(line);
    return m ? [{title: m[2], id: slugger.slug(m[2]), level: m[1].length}] : [];
  });
}

function href(url: string, file: string) {
  if (url.startsWith('#') || /^(https?:|mailto:|\/)/.test(url)) return url;
  const [raw, hash] = url.split('#');
  const parts = file.split('/').slice(0, -1);
  for (const part of raw.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  const target = parts.join('/');
  if (target.startsWith('guides/assets/')) return '/help-assets/' + target.slice(14);
  const doc = docs.find(d => d.file === target);
  return doc ? '/help/' + doc.slug + (hash ? '#' + hash : '') : url;
}

export default function Help({slug}: {slug?: string}) {
  const [query, setQuery] = useState('');
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(true);
  const [tocOpen, setTocOpen] = useState(true);

  useEffect(() => {
    void readUiTheme({useSettings: document.documentElement.hasAttribute('data-project-theme')});
  }, []);

  useEffect(() => {
    if (window.matchMedia('(max-width:700px)').matches) {
      setNavOpen(false);
      setTocOpen(false);
    }
  }, []);

  const article = docs.find(d => d.slug === slug);
  const headings = article ? sections(article.body) : [];
  const needle = query.trim().toLowerCase();
  const results = needle
    ? docs.flatMap(d =>
        d.body.split(/(?=^## )/m).flatMap((body, i) => {
          if (!body.toLowerCase().includes(needle)) return [];
          const title = /^## (.+)/.exec(body)?.[1] || d.title;
          const section = sections(d.body).find(h => h.title === title);
          return [
            {
              key: d.slug + i,
              title,
              book: d.title,
              url: '/help/' + d.slug + (section ? '#' + section.id : ''),
              snippet: body
                .replace(/[#*`\[\]]/g, '')
                .replace(/\s+/g, ' ')
                .slice(0, 180),
            },
          ];
        }),
      )
    : [];

  return (
    <div className="help-shell" lang="en">
      <AppHeader
        lead={<AppBrand subtitle="Help" />}
        trail={
          <>
            <Link className="top-help" href="/workspace">
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to library</span>
            </Link>
            <ThemeToggle onOpen={() => setAppearanceOpen(true)} />
          </>
        }
      />
      {appearanceOpen && (
        <AppearanceDialog
          persistSettings={typeof document !== 'undefined' && document.documentElement.hasAttribute('data-project-theme')}
          onClose={() => setAppearanceOpen(false)}
        />
      )}
      <div className="help-grid">
        <aside className="help-nav">
          <Collapsible open={navOpen} onOpenChange={setNavOpen} summary="Browse guides">
            <nav aria-label="Help guides">
              <Link href="/help">Help home</Link>
              {docs.map(d => (
                <Link key={d.slug} href={'/help/' + d.slug} aria-current={slug === d.slug ? 'page' : undefined}>
                  {d.title}
                </Link>
              ))}
            </nav>
          </Collapsible>
        </aside>
        <main className="help-main">
          <label className="help-search">
            Search help
            <Input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search a feature or task…"
            />
          </label>
          {needle ? (
            <section aria-live="polite">
              <h1>Search results</h1>
              <p>
                {results.length} results for “{query}”
              </p>
              {!results.length && <p>No results. Try “backup”, “image”, or “document”.</p>}
              {results.map(r => (
                <Link className="help-result" href={r.url} key={r.key} onClick={() => setQuery('')}>
                  <small>{r.book}</small>
                  <h2>{r.title}</h2>
                  <p>{r.snippet}</p>
                </Link>
              ))}
            </section>
          ) : article ? (
            <article className="help-article">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                rehypePlugins={[rehypeSlug]}
                components={{
                  a: ({href: url = '', children}) => <a href={href(url, article.file)}>{children}</a>,
                  img: ({src = '', alt = ''}) => (
                    <a href={href(String(src), article.file)}>
                      <img src={href(String(src), article.file)} alt={alt} loading="lazy" />
                    </a>
                  ),
                }}
              >
                {article.body}
              </ReactMarkdown>
            </article>
          ) : (
            <section>
              <p className="help-eyebrow">YOUR LOCAL KNOWLEDGE LIBRARY</p>
              <h1>Make yourself at home.</h1>
              <p className="help-intro">Learn how to write, organize, and protect your documentation with Atlas Docs.</p>
              <Link className="help-start" href="/help/user-guide#create-your-first-document">
                Get started →
              </Link>
              <div className="help-cards">
                {docs.slice(0, 4).map((d, i) => (
                  <Link href={'/help/' + d.slug} key={d.slug}>
                    <span>0{i + 1}</span>
                    <h2>{d.title}</h2>
                    <p>
                      {
                        [
                          'Read, write, organize, and work with images.',
                          'Connect your project and document it with an agent.',
                          'Understand the source and data flow.',
                          'Install, update, back up, and recover.',
                        ][i]
                      }
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </main>
        <aside className="help-toc">
          {article && (
            <Collapsible open={tocOpen} onOpenChange={setTocOpen} summary="On this page">
              <nav>
                {headings
                  .filter(h => h.level > 1)
                  .map(h => (
                    <a key={h.id} href={'#' + h.id}>
                      {h.title}
                    </a>
                  ))}
              </nav>
            </Collapsible>
          )}
        </aside>
      </div>
    </div>
  );
}
