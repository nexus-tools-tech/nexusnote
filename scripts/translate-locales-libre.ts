/**
 * Fallback machine translation via public LibreTranslate instances.
 * Use when I18N_TRANSLATE_API_KEY is unavailable.
 *
 * Usage: npx tsx scripts/translate-locales-libre.ts --locale ja
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const I18N_DIR = path.resolve(__dirname, '..', 'packages', 'i18n', 'src', 'locales');

const TARGETS: Record<string, string> = {
  ja: 'ja',
  ko: 'ko',
  de: 'de',
  fr: 'fr',
  es: 'es',
  'pt-BR': 'pt',
  ru: 'ru',
};

const ENDPOINTS = [
  'https://libretranslate.com/translate',
  'https://translate.argosopentech.com/translate',
];

const PLACEHOLDER_RE = /\{[a-zA-Z0-9_]+\}/g;

function maskPlaceholders(text: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  const masked = text.replace(PLACEHOLDER_RE, (match) => {
    const token = `__PH_${tokens.length}__`;
    tokens.push(match);
    return token;
  });
  return { masked, tokens };
}

function unmaskPlaceholders(text: string, tokens: string[]): string {
  let result = text;
  for (let i = 0; i < tokens.length; i++) {
    result = result.replaceAll(`__PH_${i}__`, tokens[i]);
  }
  return result;
}

async function translateBatch(texts: string[], target: string): Promise<string[]> {
  const maskedItems = texts.map((text) => maskPlaceholders(text));
  const payload = maskedItems.map((item) => item.masked);

  for (const endpoint of ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: payload, source: 'en', target, format: 'text' }),
      });
      if (!response.ok) continue;
      const json = (await response.json()) as { translatedText?: string | string[] };
      const translated = json.translatedText;
      if (!translated) continue;
      const list = Array.isArray(translated) ? translated : [translated];
      if (list.length !== texts.length) continue;
      return list.map((value, i) => unmaskPlaceholders(value, maskedItems[i].tokens));
    } catch {
      // try next endpoint
    }
  }

  return texts;
}

function sortKeys(data: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(data).sort().map((k) => [k, data[k]]));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const localeArg = args.find((a) => a.startsWith('--locale='))?.split('=')[1]
    ?? (args.includes('--locale') ? args[args.indexOf('--locale') + 1] : undefined);

  const locales = localeArg ? [localeArg] : Object.keys(TARGETS);
  const en = JSON.parse(
    fs.readFileSync(path.join(I18N_DIR, 'en.json'), 'utf-8'),
  ) as Record<string, string>;

  for (const locale of locales) {
    const target = TARGETS[locale];
    if (!target) {
      console.error(`Unsupported locale: ${locale}`);
      process.exit(1);
    }

    const outPath = path.join(I18N_DIR, `${locale}.json`);
    const existing = fs.existsSync(outPath)
      ? (JSON.parse(fs.readFileSync(outPath, 'utf-8')) as Record<string, string>)
      : { ...en };

    const keys = Object.keys(en).filter((key) => existing[key] === en[key]);
    console.log(`🌐 ${locale}: ${keys.length} keys to translate`);

    let done = 0;
    const BATCH = 25;
    for (let i = 0; i < keys.length; i += BATCH) {
      const batchKeys = keys.slice(i, i + BATCH);
      const translated = await translateBatch(batchKeys.map((key) => en[key]), target);
      for (let j = 0; j < batchKeys.length; j++) {
        existing[batchKeys[j]] = translated[j];
      }
      done += batchKeys.length;
      process.stdout.write(`  ${done}/${keys.length}\r`);
      await new Promise((r) => setTimeout(r, 250));
    }

    fs.writeFileSync(outPath, JSON.stringify(sortKeys(existing), null, 2) + '\n', 'utf-8');
    console.log(`\n✅ ${locale}: wrote ${outPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
