import { describe, expect, it, vi } from 'vitest';
import { Crepe } from '@milkdown/crepe';
import { buildFeatureConfigs } from '../create-editor';
import { buildCrepeLocaleStrings } from '../locale-strings';

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('buildFeatureConfigs', () => {
  it('mermaid renderPreview renders via mermaid host only for mermaid blocks', async () => {
    const renderMermaid = vi.fn(async (code: string) => `<svg data-code="${code}"/>`);
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
      renderMermaid,
    });
    const cm = configs[Crepe.Feature.CodeMirror] as {
      renderPreview: (language: string, content: string) => HTMLElement | null;
      previewOnlyByDefault?: (language: string) => boolean;
    };

    // Upstream default applies (`previewOnlyByDefault ?? readonly`):
    // editable blocks stay editable with an Edit/Hide preview toggle.
    expect(cm.previewOnlyByDefault).toBeUndefined();

    const host = cm.renderPreview('mermaid', 'graph TD; A-->B');
    expect(host).toBeInstanceOf(HTMLElement);
    expect(host!.className).toBe('md-mermaid-preview');
    await flushMicrotasks();
    expect(host!.innerHTML).toContain('data-code="graph TD; A-->B"');

    // non-mermaid and empty content → null, host not invoked
    expect(cm.renderPreview('ts', 'const x = 1')).toBeNull();
    expect(cm.renderPreview('mermaid', '   ')).toBeNull();
    expect(renderMermaid).toHaveBeenCalledTimes(1);
  });

  it('renders a failure placeholder when the mermaid host rejects', async () => {
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
      renderMermaid: async () => null,
    });
    const cm = configs[Crepe.Feature.CodeMirror] as {
      renderPreview: (language: string, content: string) => HTMLElement | null;
    };
    const host = cm.renderPreview('mermaid', 'graph TD; A-->B')!;
    await flushMicrotasks();
    expect(host.textContent).toBe('Mermaid render failed');
  });

  it('passes katexOptions through when Latex is enabled and omits it otherwise', () => {
    const katexOptions = { throwOnError: false, macros: { '\\R': '\\mathbb{R}' } };
    const enabled = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
      katexOptions,
    });
    expect((enabled[Crepe.Feature.Latex] as { katexOptions: unknown }).katexOptions).toBe(
      katexOptions,
    );

    const disabled = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
      katexOptions,
      enableLatex: false,
    });
    expect(disabled[Crepe.Feature.Latex]).toBeUndefined();
  });

  it('ImageBlock onUpload resolves through the host uploader with blob fallback', async () => {
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
      uploadImage: async (file: File) => (file.name === 'ok.png' ? '/assets/ok.png' : null),
    });
    const image = configs[Crepe.Feature.ImageBlock] as {
      onUpload: (file: File) => Promise<string>;
    };
    const file = (name: string) => new File(['x'], name, { type: 'image/png' });
    expect(await image.onUpload(file('ok.png'))).toBe('/assets/ok.png');
    const fallback = await image.onUpload(file('fail.png'));
    expect(fallback.startsWith('blob:')).toBe(true);
  });

  it('ImageBlock proxies relative sources through resolveImageSrc', async () => {
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
      resolveImageSrc: (src: string) => `converted:${src}`,
    });
    const image = configs[Crepe.Feature.ImageBlock] as {
      proxyDomURL: (url: string) => string | Promise<string>;
    };
    expect(typeof image.proxyDomURL).toBe('function');
    expect(await image.proxyDomURL('./assets/pic.png')).toBe('converted:./assets/pic.png');
  });

  it('ImageBlock combines onUpload with proxyDomURL when both are set', async () => {
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
      uploadImage: async () => '/assets/ok.png',
      resolveImageSrc: (src: string) => `converted:${src}`,
    });
    const image = configs[Crepe.Feature.ImageBlock] as {
      onUpload: (file: File) => Promise<string>;
      proxyDomURL: (url: string) => string | Promise<string>;
    };
    expect(await image.onUpload(new File(['x'], 'a.png', { type: 'image/png' }))).toBe(
      '/assets/ok.png',
    );
    expect(await image.proxyDomURL('a.png')).toBe('converted:a.png');
  });

  it('CodeMirror always carries the language list and the upstream oneDark theme', () => {
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
    });
    const cm = configs[Crepe.Feature.CodeMirror] as {
      languages: unknown[];
      theme?: unknown;
    };
    expect(Array.isArray(cm.languages)).toBe(true);
    expect(cm.languages.length).toBeGreaterThan(50);
    // Upstream library default (crepe defaultConfig) is unconditionally
    // oneDark — independent of the light/dark palette, so no rebuild is
    // needed on scheme flip.
    expect(cm.theme).toBeDefined();
  });

  it('localized strings override Crepe chrome labels without touching behavior', async () => {
    const strings = buildCrepeLocaleStrings((key) => `<${key}>`);
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '',
      getSelectionFragment: () => null,
      uploadImage: async () => '/assets/ok.png',
      resolveImageSrc: (src: string) => `converted:${src}`,
      strings,
    });

    const cm = configs[Crepe.Feature.CodeMirror] as {
      searchPlaceholder: string;
      noResultText: string;
      copyText: string;
      previewLabel: string;
      previewToggleText: (previewOnly: boolean) => string;
      languages: unknown[];
    };
    expect(cm.searchPlaceholder).toBe('<editor.crepe.searchLanguage>');
    expect(cm.noResultText).toBe('<editor.crepe.noResult>');
    expect(cm.copyText).toBe('<editor.crepe.copy>');
    expect(cm.previewLabel).toBe('<editor.crepe.preview>');
    expect(cm.previewToggleText(true)).toBe('<editor.crepe.edit>');
    expect(cm.previewToggleText(false)).toBe('<editor.crepe.hide>');
    // Languages/theme wiring survives alongside labels.
    expect(cm.languages.length).toBeGreaterThan(50);

    const blockEdit = configs[Crepe.Feature.BlockEdit] as {
      textGroup: { label: string; h1: { label: string } };
      listGroup: { label: string; taskList: { label: string } };
      advancedGroup: { label: string; table: { label: string } };
    };
    expect(blockEdit.textGroup.label).toBe('<editor.crepe.groupText>');
    expect(blockEdit.textGroup.h1.label).toBe('<editor.crepe.h1>');
    expect(blockEdit.listGroup.taskList.label).toBe('<editor.crepe.taskList>');
    expect(blockEdit.advancedGroup.table.label).toBe('<editor.crepe.table>');

    const image = configs[Crepe.Feature.ImageBlock] as {
      onUpload: (file: File) => Promise<string>;
      blockUploadButton: string;
      blockCaptionPlaceholderText: string;
    };
    // Uploader wiring coexists with labels in the same config object.
    expect(await image.onUpload(new File(['x'], 'a.png'))).toBe('/assets/ok.png');
    expect(image.blockUploadButton).toBe('<editor.crepe.uploadFile>');
    expect(image.blockCaptionPlaceholderText).toBe('<editor.crepe.imageCaption>');

    const tooltip = configs[Crepe.Feature.LinkTooltip] as { inputPlaceholder: string };
    expect(tooltip.inputPlaceholder).toBe('<editor.crepe.pasteLinkInput>');

    const placeholder = configs[Crepe.Feature.Placeholder] as { text: string };
    expect(placeholder.text).toBe('<editor.crepe.placeholder>');

    const toolbar = configs[Crepe.Feature.Toolbar] as { boldLabel: string; aiLabel: string };
    expect(toolbar.boldLabel).toBe('<editor.crepe.bold>');
    expect(toolbar.aiLabel).toBe('<editor.crepe.ai>');
  });

  it('AI buildContext enriches the prompt context with precise selection info', () => {
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '# Doc\n\nsome **bold text** here',
      getSelectionFragment: () => ({
        markdown: '**bold text**',
        text: 'bold text',
        pmFrom: 11,
        pmTo: 23,
      }),
      aiProvider: async function* () {
        /* unused */
      },
    });
    const ai = configs[Crepe.Feature.AI] as {
      buildContext: (ctx: unknown, instruction: string) => Record<string, unknown>;
    };
    const ctx = ai.buildContext(null, 'make it shorter');
    expect(ctx.document).toBe('# Doc\n\nsome **bold text** here');
    expect(ctx.selection).toBe('**bold text**');
    expect(ctx.instruction).toBe('make it shorter');
    expect(ctx.pmFrom).toBe(11);
    expect(ctx.pmTo).toBe(23);
    // '**bold text**' lives on line 3 of the serialized body.
    expect(ctx.startLine).toBe(3);
    expect(ctx.endLine).toBe(3);
  });

  it('AI buildContext degrades gracefully without a selection', () => {
    const configs = buildFeatureConfigs({
      getBodyMarkdown: () => '# Doc',
      getSelectionFragment: () => null,
      aiProvider: async function* () {
        /* unused */
      },
    });
    const ai = configs[Crepe.Feature.AI] as {
      buildContext: (ctx: unknown, instruction: string) => Record<string, unknown>;
    };
    const ctx = ai.buildContext(null, 'continue');
    expect(ctx.document).toBe('# Doc');
    expect(ctx.selection).toBe('');
    expect(ctx.startLine).toBe(1);
    expect(ctx.endLine).toBe(1);
  });
});
