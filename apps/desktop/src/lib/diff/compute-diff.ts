export interface DiffLine {
  type: 'same' | 'add' | 'remove';
  localText: string;
  externalText: string;
}

export interface DiffStats {
  added: number;
  removed: number;
}

export function computeLineDiff(before: string, after: string): DiffLine[] {
  return computeSplitDiff(before, after);
}

/** Side-by-side diff using LCS so unchanged lines stay aligned after edits. */
export function computeSplitDiff(before: string, after: string): DiffLine[] {
  const aLines = before.split('\n');
  const bLines = after.split('\n');
  const n = aLines.length;
  const m = bLines.length;

  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (aLines[i] === bLines[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (aLines[i] === bLines[j]) {
      result.push({ type: 'same', localText: aLines[i], externalText: bLines[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'remove', localText: aLines[i], externalText: '' });
      i++;
    } else {
      result.push({ type: 'add', localText: '', externalText: bLines[j] });
      j++;
    }
  }

  while (i < n) {
    result.push({ type: 'remove', localText: aLines[i], externalText: '' });
    i++;
  }
  while (j < m) {
    result.push({ type: 'add', localText: '', externalText: bLines[j] });
    j++;
  }

  return result;
}

export function countDiffStats(before: string, after: string): DiffStats {
  const lines = computeSplitDiff(before, after);
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.type === 'add') added++;
    else if (line.type === 'remove') removed++;
  }
  return { added, removed };
}
