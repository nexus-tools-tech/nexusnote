import { describe, it, expect } from 'vitest';
import { inferStyleSuffix } from '../../src/inline/style';

describe('inferStyleSuffix multilingual detection', () => {
  it('detects Japanese text and instructs to write in Japanese', () => {
    const prefix = 'これはサンプルの日本語ドキュメントです。\nユーザー体験を向上させるためのガイドライン。';
    const result = inferStyleSuffix(prefix);
    expect(result).toContain('Write in Japanese.');
    expect(result).not.toContain('Write in Chinese.');
  });

  it('detects Korean text and instructs to write in Korean', () => {
    const prefix = '이것은 한국어 문서의 샘플입니다。\n시스템 디자인과 아키텍처에 대한 설명입니다。';
    const result = inferStyleSuffix(prefix);
    expect(result).toContain('Write in Korean.');
    expect(result).not.toContain('Write in Chinese.');
  });

  it('detects Russian text and instructs to write in Russian', () => {
    const prefix = 'Это пример документации на русском языке。\nАрхитектура системы и основные компоненты。';
    const result = inferStyleSuffix(prefix);
    expect(result).toContain('Write in Russian.');
    expect(result).not.toContain('Write in English.');
  });

  it('detects Chinese text and instructs to write in Chinese', () => {
    const prefix = '这是一份系统架构设计文档，用于指导团队进行模块重构与功能交付。';
    const result = inferStyleSuffix(prefix);
    expect(result).toContain('Write in Chinese.');
    expect(result).not.toContain('Write in Japanese.');
  });

  it('detects English text and instructs to write in English', () => {
    const prefix = 'NexusNote is a high-performance markdown live preview editor built with Tauri and Svelte.';
    const result = inferStyleSuffix(prefix);
    expect(result).toContain('Write in English.');
  });

  it('detects accented European text and preserves document language', () => {
    const prefix = 'Documentation détaillée avec des fonctionnalités avancées et une interface élégante.';
    const result = inferStyleSuffix(prefix);
    expect(result).toContain('Write in the surrounding document language.');
  });
});
