import type { CategoryId, Range, Source } from '../shared/model.ts';

interface Category {
  label: string;
  color: string;
  /** What this kind of request looks like, for readers who do not know the term. */
  note: string;
}

/** The colours are defined once, in styles.css, and always belong to the same category. */
export const CATEGORIES: Record<CategoryId, Category> = {
  scan: { label: 'スキャン', color: 'var(--scan)', note: '入り口や、置き忘れたファイルを探しています。' },
  auth_attempt: { label: '認証試行', color: 'var(--auth)', note: 'IDとパスワードを試して、入ろうとしています。' },
  sqli: { label: 'SQLi風', color: 'var(--sqli)', note: 'データベースへの命令に似た文字が入っています。' },
  path_traversal: {
    label: 'パストラバーサル風',
    color: 'var(--traversal)',
    note: '公開していないファイルを読もうとする形です。',
  },
  code_injection: {
    label: 'コード注入風',
    color: 'var(--injection)',
    note: 'サーバーで動く命令に似た文字が入っています。',
  },
  other: { label: 'その他', color: 'var(--other)', note: 'どの手口の形にも当てはまりません。' },
};

export const SOURCE_LABELS: Record<Source, string> = { mock: '模擬ログ', live: '実ログ' };
export const RANGE_LABELS: Record<Range, string> = { '24h': '24時間', '7d': '7日', '30d': '30日', all: 'すべて' };

export const PROBLEM_LABELS: Record<string, string> = {
  'not-http': 'HTTPではないデータ',
  malformed: '書式が壊れたリクエスト',
  timeout: '時間切れ',
  'closed-early': '途中で切断',
  'header-too-large': 'ヘッダーが上限超え',
  'body-too-large': '本文が上限超え',
  'no-request': '接続だけ',
};

const number = new Intl.NumberFormat('ja-JP');
const percent = new Intl.NumberFormat('ja-JP', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const minute = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const second = new Intl.DateTimeFormat('ja-JP', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const clock = new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const formatCount = (value: number): string => number.format(value);
export const formatShare = (part: number, whole: number): string => percent.format(whole ? part / whole : 0);
export const formatMinute = (time: number): string => minute.format(time);
export const formatSecond = (time: number): string => second.format(time);
export const formatClock = (time: number): string => clock.format(time);

const SHORT: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
/** Control characters, line separators, zero-width characters and marks that reverse the reading direction. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;

/**
 * Prepare text written by an attacker for display. React already shows it as plain text; this also
 * makes invisible characters visible, so that what is on screen is what was really sent.
 */
export function visibleText(text: string): string {
  return text.replace(HIDDEN, (character) => {
    const code = character.charCodeAt(0).toString(16);
    return SHORT[character] ?? (code.length <= 2 ? `\\x${code.padStart(2, '0')}` : `\\u${code.padStart(4, '0')}`);
  });
}
