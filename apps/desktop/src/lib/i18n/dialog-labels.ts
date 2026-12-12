import { t } from '@nexus-note/i18n';
import type { DocumentDialogFilterLabels } from '@nexus-note/document-core';

export function getDocumentDialogFilterLabels(): DocumentDialogFilterLabels {
  return {
    allDocuments: t('dialog.filter.allDocuments'),
    markdown: t('dialog.filter.markdown'),
    plainText: t('dialog.filter.plainText'),
    code: t('dialog.filter.code'),
    pdf: t('dialog.filter.pdf'),
    images: t('dialog.filter.images'),
  };
}

export function getMarkdownSaveDialogFilters(): Array<{ name: string; extensions: string[] }> {
  return [{ name: t('dialog.filter.markdown'), extensions: ['md', 'markdown', 'mdx', 'txt'] }];
}
