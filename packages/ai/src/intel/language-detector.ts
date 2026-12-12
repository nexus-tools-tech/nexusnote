/**
 * Dynamic response language resolution.
 * Rules:
 * 1. Explicit user language request (e.g. "英文回复", "reply in English", "用中文回答") takes absolute priority.
 * 2. Otherwise, match the language of the user prompt (English prompt -> English, Chinese prompt -> Chinese).
 * 3. Never let the reference document's language override the user prompt language.
 */

export type TargetLanguage = 'zh' | 'en' | 'ja';

export interface LanguageDecision {
  lang: TargetLanguage;
  explicit: boolean;
  instruction: string;
  headings: {
    summary: string;
    structure: string;
    keyPoints: string;
    improvements: string;
  };
}

const POSITIVE_ENGLISH_PATTERNS = [
  /(?:请?用|以|请以|使用|全|强调(?:使用|用)?|必须(?:使用|用)?|务必(?:使用|用)?|一定要(?:使用|用)?|只能(?:使用|用)?|换成|转为|全?部?用|输入|输出|写|作|讲)(?:英文|英语)/i,
  /(?:英文|英语)(?:回复|回答|输出|作答|总结|撰写|编写|解释|说明|版本?)/i,
  /(?:纯|全|只(?:要|用)?|仅(?:用)?)(?:英文|英语)/i,
  /(?:翻译|翻)(?:成|为|作)?(?:英文|英语)/i,
  /(?:reply|answer|respond|write|output|speak)\s+in\s+english/i,
  /\bin\s+english\b/i,
  /translate\s+(?:in)?to\s+english/i,
  /\buse\s+english\b/i,
  /english\s+(?:reply|response|version|only)\b/i,
];

const POSITIVE_CHINESE_PATTERNS = [
  /(?:请?用|以|请以|使用|全|强调(?:使用|用)?|必须(?:使用|用)?|务必(?:使用|用)?|一定要(?:使用|用)?|只能(?:使用|用)?|换成|转为|全?部?用|换回|说|讲|写|作)(?:中文|汉语|普通话)/i,
  /(?:中文|汉语|普通话)(?:回复|回答|输出|作答|总结|撰写|编写|解释|说明|版本?)/i,
  /(?:纯|全|只(?:要|用)?|仅(?:用)?)(?:中文|汉语)/i,
  /(?:翻译|翻)(?:成|为|作)?(?:中文|汉语)/i,
  /(?:reply|answer|respond|write|output|speak)\s+in\s+chinese/i,
  /\bin\s+chinese\b/i,
  /translate\s+(?:in)?to\s+chinese/i,
  /\buse\s+chinese\b/i,
  /chinese\s+(?:reply|response|version|only)\b/i,
];

const POSITIVE_JAPANESE_PATTERNS = [
  /(?:请?用|以|请以|使用|强调(?:使用|用)?|必须(?:使用|用)?)(?:日文|日语)/i,
  /(?:日文|日语)(?:回复|回答|输出|作答|总结)/i,
  /(?:reply|answer|respond|write|output)\s+in\s+japanese/i,
  /\bin\s+japanese\b/i,
];

const COMPLAINT_ENGLISH_PATTERN =
  /(?:为什么|为何|怎么|是不是|为何老是|怎么又|不要|别|不用|非要|免|刚才|它也|它还|老是|写死了?)[^，。！？\n]*(?:英文|英语|english)/i;

const COMPLAINT_CHINESE_PATTERN =
  /(?:为什么|为何|怎么|是不是|为何老是|怎么又|不要|别|不用|非要|免|刚才|它也|它还|老是|写死了?)[^，。！？\n]*(?:中文|汉语|chinese)/i;

export function detectTargetLanguage(
  userText: string,
  userPref?: string,
): LanguageDecision {
  const text = userText.trim();
  const clauses = text.split(/[,，.。!?！？\n\t;；]+/);

  let wantsEnglish = false;
  let wantsChinese = false;
  let wantsJapanese = false;

  for (const clause of clauses) {
    const isEnComplaint = COMPLAINT_ENGLISH_PATTERN.test(clause);
    const isZhComplaint = COMPLAINT_CHINESE_PATTERN.test(clause);

    if (!isEnComplaint && POSITIVE_ENGLISH_PATTERNS.some((p) => p.test(clause))) {
      wantsEnglish = true;
    }
    if (!isZhComplaint && POSITIVE_CHINESE_PATTERNS.some((p) => p.test(clause))) {
      wantsChinese = true;
    }
    if (POSITIVE_JAPANESE_PATTERNS.some((p) => p.test(clause))) {
      wantsJapanese = true;
    }
  }

  // If conflicting requests, whichever appears later in text wins
  if (wantsEnglish && wantsChinese) {
    const lastEn = Math.max(...POSITIVE_ENGLISH_PATTERNS.map((p) => text.search(p)));
    const lastZh = Math.max(...POSITIVE_CHINESE_PATTERNS.map((p) => text.search(p)));
    if (lastEn > lastZh) {
      wantsChinese = false;
    } else {
      wantsEnglish = false;
    }
  }

  if (wantsEnglish) {
    return {
      lang: 'en',
      explicit: true,
      instruction:
        'CRITICAL LANGUAGE DIRECTIVE: The user explicitly demanded an English response. You MUST write your entire response, all headings, and all explanations strictly in English. Do NOT output Chinese.',
      headings: {
        summary: 'Executive Summary',
        structure: 'Structure & Hierarchy',
        keyPoints: 'Key Arguments & Steps',
        improvements: 'Potential Improvements (if applicable)',
      },
    };
  }

  if (wantsChinese) {
    return {
      lang: 'zh',
      explicit: true,
      instruction:
        '回复语言要求：用户明确要求使用中文回复。你的全部回复内容、所有小标题与正文必须严格全部使用简体中文输出。',
      headings: {
        summary: '内容摘要',
        structure: '结构与层次',
        keyPoints: '关键论点或步骤',
        improvements: '可改进之处（如适用）',
      },
    };
  }

  if (wantsJapanese) {
    return {
      lang: 'ja',
      explicit: true,
      instruction:
        '言語指示：ユーザーは日本語での回答を明示的に要求しました。回答全体、見出し、説明をすべて日本語で記述してください。',
      headings: {
        summary: '内容要約',
        structure: '構造と階層',
        keyPoints: '主な論点または手順',
        improvements: '改善点（該当する場合）',
      },
    };
  }

  // 3. No explicit language instruction — determine by user prompt's own language
  const hasChinese = /[\u4e00-\u9fa5]/.test(text);
  const hasJapaneseKana = /[\u3040-\u30ff]/.test(text);
  const hasLatin = /[a-zA-Z]{2,}/.test(text);

  if (hasJapaneseKana) {
    return {
      lang: 'ja',
      explicit: false,
      instruction: 'ユーザーの質問言語（日本語）に合わせて、回答全体を日本語で記述してください。',
      headings: {
        summary: '内容要約',
        structure: '構造と階層',
        keyPoints: '主な論点または手順',
        improvements: '改善点（該当する場合）',
      },
    };
  }

  if (hasChinese) {
    return {
      lang: 'zh',
      explicit: false,
      instruction: '用户使用中文提问，请全程使用简体中文回答（包括所有小标题与正文说明）。',
      headings: {
        summary: '内容摘要',
        structure: '结构与层次',
        keyPoints: '关键论点或步骤',
        improvements: '可改进之处（如适用）',
      },
    };
  }

  if (hasLatin && !hasChinese) {
    return {
      lang: 'en',
      explicit: false,
      instruction:
        'CRITICAL LANGUAGE DIRECTIVE: The user prompt is in English. Even if the reference document or prior history is in Chinese, you MUST reply entirely in English. All headings, summaries, and explanations must be written in English. Do NOT output Chinese.',
      headings: {
        summary: 'Executive Summary',
        structure: 'Structure & Hierarchy',
        keyPoints: 'Key Arguments & Steps',
        improvements: 'Potential Improvements (if applicable)',
      },
    };
  }

  // 4. Default fallback based on settings
  if (userPref === 'en') {
    return {
      lang: 'en',
      explicit: false,
      instruction: 'Please respond in English as per user preference.',
      headings: {
        summary: 'Executive Summary',
        structure: 'Structure & Hierarchy',
        keyPoints: 'Key Arguments & Steps',
        improvements: 'Potential Improvements (if applicable)',
      },
    };
  }

  return {
    lang: 'zh',
    explicit: false,
    instruction: '请使用简体中文回答。',
    headings: {
      summary: '内容摘要',
      structure: '结构与层次',
      keyPoints: '关键论点或步骤',
      improvements: '可改进之处（如适用）',
    },
  };
}
