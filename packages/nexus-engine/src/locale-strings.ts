/**
 * Localized Crepe feature labels.
 *
 * Every user-facing string inside the Milkdown Crepe chrome (slash menu,
 * image block, link tooltip, code-block picker, toolbar a11y names,
 * placeholder) defaults to English upstream. This module builds the
 * per-feature config fragments from the host i18n function so the editor
 * follows the NexusNote UI language. Configs are construction-time only —
 * a locale switch rebuilds the editor (see MarkdownViewer mountedLocale).
 */

export interface CrepeLocaleStrings {
  placeholderText: string;
  textGroup: {
    label: string;
    text: string;
    h1: string;
    h2: string;
    h3: string;
    h4: string;
    h5: string;
    h6: string;
    quote: string;
    divider: string;
  };
  listGroup: {
    label: string;
    bulletList: string;
    orderedList: string;
    taskList: string;
  };
  advancedGroup: {
    label: string;
    image: string;
    codeBlock: string;
    table: string;
    math: string;
  };
  imageBlock: {
    uploadButton: string;
    uploadInlineButton: string;
    uploadPlaceholder: string;
    captionPlaceholder: string;
    confirmButton: string;
  };
  linkPlaceholder: string;
  codeMirror: {
    searchPlaceholder: string;
    noResultText: string;
    copyText: string;
    previewLabel: string;
    previewToggleEdit: string;
    previewToggleHide: string;
  };
  toolbar: {
    bold: string;
    italic: string;
    strikethrough: string;
    code: string;
    link: string;
    latex: string;
    ai: string;
  };
  slashAi: {
    prompt: string;
    promptShortcut: string;
    complete: string;
    completeShortcut: string;
  };
}

export function buildCrepeLocaleStrings(t: (key: string) => string): CrepeLocaleStrings {
  return {
    placeholderText: t('editor.crepe.placeholder'),
    textGroup: {
      label: t('editor.crepe.groupText'),
      text: t('editor.crepe.text'),
      h1: t('editor.crepe.h1'),
      h2: t('editor.crepe.h2'),
      h3: t('editor.crepe.h3'),
      h4: t('editor.crepe.h4'),
      h5: t('editor.crepe.h5'),
      h6: t('editor.crepe.h6'),
      quote: t('editor.crepe.quote'),
      divider: t('editor.crepe.divider'),
    },
    listGroup: {
      label: t('editor.crepe.groupList'),
      bulletList: t('editor.crepe.bulletList'),
      orderedList: t('editor.crepe.orderedList'),
      taskList: t('editor.crepe.taskList'),
    },
    advancedGroup: {
      label: t('editor.crepe.groupAdvanced'),
      image: t('editor.crepe.image'),
      codeBlock: t('editor.crepe.codeBlock'),
      table: t('editor.crepe.table'),
      math: t('editor.crepe.math'),
    },
    imageBlock: {
      uploadButton: t('editor.crepe.uploadFile'),
      uploadInlineButton: t('editor.crepe.upload'),
      uploadPlaceholder: t('editor.crepe.pasteLink'),
      captionPlaceholder: t('editor.crepe.imageCaption'),
      confirmButton: t('editor.crepe.confirm'),
    },
    linkPlaceholder: t('editor.crepe.pasteLinkInput'),
    codeMirror: {
      searchPlaceholder: t('editor.crepe.searchLanguage'),
      noResultText: t('editor.crepe.noResult'),
      copyText: t('editor.crepe.copy'),
      previewLabel: t('editor.crepe.preview'),
      previewToggleEdit: t('editor.crepe.edit'),
      previewToggleHide: t('editor.crepe.hide'),
    },
    toolbar: {
      bold: t('editor.crepe.bold'),
      italic: t('editor.crepe.italic'),
      strikethrough: t('editor.crepe.strikethrough'),
      code: t('editor.crepe.inlineCode'),
      link: t('editor.crepe.link'),
      latex: t('editor.crepe.latex'),
      ai: t('editor.crepe.ai'),
    },
    slashAi: {
      prompt: t('editor.crepe.slashAiPrompt'),
      promptShortcut: t('editor.crepe.slashAiPromptShortcut'),
      complete: t('editor.crepe.slashAiComplete'),
      completeShortcut: t('editor.crepe.slashAiCompleteShortcut'),
    },
  };
}
