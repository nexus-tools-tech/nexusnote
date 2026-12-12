/**
 * Machine-translate locale JSON files from English (or zh-CN for zh-TW).
 *
 * Usage:
 *   I18N_TRANSLATE_API_KEY=<key> npx tsx scripts/translate-locales.ts
 *   npx tsx scripts/translate-locales.ts --locale ja
 *   npx tsx scripts/translate-locales.ts --dry-run
 *
 * Env:
 *   I18N_TRANSLATE_API_KEY — OpenAI API key (required unless --bootstrap-only)
 *   I18N_TRANSLATE_MODEL   — default gpt-4o-mini
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const I18N_DIR = path.resolve(__dirname, '..', 'packages', 'i18n', 'src', 'locales');

const TARGET_LOCALES = ['zh-TW', 'ja', 'ko', 'de', 'fr', 'es', 'pt-BR', 'ru'] as const;

const LOCALE_NAMES: Record<string, string> = {
  'zh-TW': 'Traditional Chinese (繁體中文)',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  de: 'German (Deutsch)',
  fr: 'French (Français)',
  es: 'Spanish (Español)',
  'pt-BR': 'Brazilian Portuguese (Português do Brasil)',
  ru: 'Russian (Русский)',
};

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

function sortKeys(data: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(data).sort().map((k) => [k, data[k]]));
}

async function translateBatch(
  entries: Array<{ key: string; value: string }>,
  targetLang: string,
  sourceLang: string,
  apiKey: string,
  model: string,
): Promise<Record<string, string>> {
  const payload = entries.map(({ key, value }) => {
    const { masked, tokens } = maskPlaceholders(value);
    return { key, masked, tokens };
  });

  const prompt = `Translate the following UI strings from ${sourceLang} to ${targetLang}.
Rules:
- Return ONLY valid JSON: an object mapping each "key" to the translated string.
- Preserve __PH_N__ tokens exactly (they are placeholders like {name}).
- Keep technical terms (Markdown, PDF, LaTeX, NexusNote) as appropriate for ${targetLang}.
- Be concise; this is app UI copy.

Input:
${JSON.stringify(
    Object.fromEntries(payload.map((p) => [p.key, p.masked])),
    null,
    2,
  )}`;

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'You are a professional software localization translator. Output JSON only.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI API error ${response.status}: ${body.slice(0, 500)}`);
  }

  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error('Empty translation response');

  const parsed = JSON.parse(content) as Record<string, string>;
  const result: Record<string, string> = {};

  for (const item of payload) {
    const translated = parsed[item.key] ?? item.masked;
    result[item.key] = unmaskPlaceholders(translated, item.tokens);
  }

  return result;
}

function bootstrapFromEnglish(): void {
  const enPath = path.join(I18N_DIR, 'en.json');
  const en = JSON.parse(fs.readFileSync(enPath, 'utf-8')) as Record<string, string>;
  const zhPath = path.join(I18N_DIR, 'zh-CN.json');

  for (const locale of TARGET_LOCALES) {
    const outPath = path.join(I18N_DIR, `${locale}.json`);
    if (fs.existsSync(outPath)) {
      console.log(`  skip ${locale}.json (already exists)`);
      continue;
    }
    const source = locale === 'zh-TW' && fs.existsSync(zhPath) ? zhPath : enPath;
    const data = JSON.parse(fs.readFileSync(source, 'utf-8')) as Record<string, string>;
    fs.writeFileSync(outPath, JSON.stringify(sortKeys(data), null, 2) + '\n', 'utf-8');
    console.log(`  created ${locale}.json from ${path.basename(source)}`);
  }
}

async function translateLocale(
  locale: string,
  apiKey: string,
  model: string,
  dryRun: boolean,
): Promise<void> {
  const enPath = path.join(I18N_DIR, 'en.json');
  const zhPath = path.join(I18N_DIR, 'zh-CN.json');
  const outPath = path.join(I18N_DIR, `${locale}.json`);

  const useZhSource = locale === 'zh-TW' && fs.existsSync(zhPath);
  const source = JSON.parse(
    fs.readFileSync(useZhSource ? zhPath : enPath, 'utf-8'),
  ) as Record<string, string>;
  const sourceLang = useZhSource ? 'Simplified Chinese' : 'English';

  let existing: Record<string, string> = {};
  if (fs.existsSync(outPath)) {
    existing = JSON.parse(fs.readFileSync(outPath, 'utf-8')) as Record<string, string>;
  }

  const toTranslate = Object.entries(source).filter(([key, value]) => {
    if (!existing[key]) return true;
    return existing[key] === source[key];
  });

  if (toTranslate.length === 0) {
    console.log(`✅ ${locale}: nothing to translate`);
    return;
  }

  console.log(`🌐 ${locale}: translating ${toTranslate.length} keys from ${sourceLang}...`);

  const BATCH = 40;
  const merged = { ...existing };

  for (let i = 0; i < toTranslate.length; i += BATCH) {
    const batch = toTranslate.slice(i, i + BATCH).map(([key, value]) => ({ key, value }));
    if (dryRun) {
      console.log(`  [dry-run] batch ${i / BATCH + 1}: ${batch.length} keys`);
      continue;
    }
    const translated = await translateBatch(batch, LOCALE_NAMES[locale] ?? locale, sourceLang, apiKey, model);
    Object.assign(merged, translated);
    process.stdout.write(`  batch ${Math.floor(i / BATCH) + 1}/${Math.ceil(toTranslate.length / BATCH)}\r`);
  }

  if (!dryRun) {
    fs.writeFileSync(outPath, JSON.stringify(sortKeys(merged), null, 2) + '\n', 'utf-8');
    console.log(`\n✅ ${locale}: wrote ${outPath}`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const bootstrapOnly = args.includes('--bootstrap-only');
  const localeArg = args.find((a) => a.startsWith('--locale='))?.split('=')[1]
    ?? (args.includes('--locale') ? args[args.indexOf('--locale') + 1] : undefined);

  const locales = localeArg ? [localeArg] : [...TARGET_LOCALES];

  if (bootstrapOnly || !process.env.I18N_TRANSLATE_API_KEY) {
    console.log('Bootstrapping missing locale files...');
    bootstrapFromEnglish();
    if (!process.env.I18N_TRANSLATE_API_KEY) {
      console.log('\nSet I18N_TRANSLATE_API_KEY to run machine translation.');
      return;
    }
  }

  const apiKey = process.env.I18N_TRANSLATE_API_KEY!;
  const model = process.env.I18N_TRANSLATE_MODEL ?? 'gpt-4o-mini';

  for (const locale of locales) {
    if (!TARGET_LOCALES.includes(locale as (typeof TARGET_LOCALES)[number])) {
      console.warn(`Skipping unknown locale: ${locale}`);
      continue;
    }
    await translateLocale(locale, apiKey, model, dryRun);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
