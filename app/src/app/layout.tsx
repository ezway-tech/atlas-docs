import {isManagerMode} from '@/lib/library-capabilities';
import {readDB} from '@/lib/store';
import type {Metadata} from 'next';
import {cookies,headers} from 'next/headers';
import './globals.css';
import './extras.css';
import './ui.css';
import './appearance.css';
import '../components/ui/utility-modal.css';
import '../components/expandable-table.css';
import '../components/smart-table.css';
import '@xyflow/react/dist/style.css';
import '../components/erd.css';
import '../components/secrets.css';
import '../components/help.css';
import '../components/ui/file-picker.css';
import Shell from '@/components/Shell';
import {localeFromCookie,normalizeLanguageTag} from '@/lib/i18n/detect';
import {DEFAULT_LOCALE,LOCALE_COOKIE,type Locale} from '@/lib/i18n/locales';
import {translate} from '@/lib/i18n/translate';
import {appearanceFromLegacyTheme,buildAppearanceHeadScript,resolveAppearance,sanitizeAppearance} from '@/lib/ui-appearance-tokens';

const LOCALE_HEADER='x-atlas-locale';

async function readLocale():Promise<Locale>{
 const jar=await cookies();
 const fromCookie=localeFromCookie(jar.get(LOCALE_COOKIE)?.value);
 if(fromCookie)return fromCookie;
 const h=await headers();
 const fromHeader=normalizeLanguageTag(h.get(LOCALE_HEADER)||'');
 if(fromHeader)return fromHeader;
 return DEFAULT_LOCALE;
}

export async function generateMetadata():Promise<Metadata>{
 const locale=await readLocale();
 return {
  title:'Atlas Docs',
  description:translate(locale,'meta.description'),
  icons:{icon:[{url:'/favicon.svg',type:'image/svg+xml'}]},
 };
}

export default async function RootLayout({children}:{children:React.ReactNode}){
 const locale=await readLocale();
 const manager = isManagerMode();
 const settings = !manager ? await readDB().then(db => db.settings).catch(() => null) : null;
 const libraryAppearance = sanitizeAppearance(settings?.appearance);
 const libraryTheme = settings?.theme === 'light' || settings?.theme === 'dark' ? settings.theme : undefined;
 const initial = libraryAppearance || appearanceFromLegacyTheme(libraryTheme);
 const resolved = initial ? resolveAppearance(initial, false) : null;
 return <html
  className={resolved?.isDark ? 'dark' : undefined}
  data-ui-size={resolved?.appearance.size}
  data-ui-mode={resolved?.appearance.mode}
  data-ui-palette={resolved?.paletteId}
  data-project-theme={manager ? undefined : 'true'}
  data-library-theme={libraryTheme}
  data-library-appearance={libraryAppearance ? JSON.stringify(libraryAppearance) : undefined}
  lang={locale}
  suppressHydrationWarning
 >
  <head><script dangerouslySetInnerHTML={{__html: buildAppearanceHeadScript()}}/></head><body><Shell initialLocale={locale}>{children}</Shell></body></html>;
}
