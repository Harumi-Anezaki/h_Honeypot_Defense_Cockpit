import type { ReactNode } from 'react';
import type { DashboardData, Source } from '../../shared/model.ts';
import { formatCount } from '../format.ts';

interface NoticesProps {
  data: DashboardData | null;
  source: Source;
  failed: boolean;
}

function collect({ data, source, failed }: NoticesProps): ReactNode[] {
  const notices: ReactNode[] = [];
  if (failed) {
    notices.push('ログを読み込めませんでした。dashboard を起動したターミナルのメッセージを確認してください。5秒ごとに再試行します。');
  }
  if (!data || data.source !== source) return notices;

  if (data.from === null) {
    notices.push(
      source === 'mock' ? (
        <>
          模擬ログがまだありません。リポジトリ直下で <code>py tools/generate_mock_logs.py</code> を実行すると作れます。
        </>
      ) : (
        <>
          実ログがまだありません。<code>dashboard/data/live</code> に <code>events.jsonl</code> ができると表示されます。
        </>
      ),
    );
  } else if (source === 'mock') {
    notices.push(
      <>
        <strong>模擬データ</strong>
        を表示しています。送信元は予約済みのIPアドレスで、国は仮に割り当てたものです。
      </>,
    );
  } else if (data.simulated > 0) {
    notices.push(
      <>
        <strong>{formatCount(data.simulated)}件はローカル検証のデータ</strong>
        です。送信元はこのPCで、国は仮に割り当てたものです。
      </>,
    );
  }

  if (source === 'live' && !data.geoData && data.total > data.simulated) {
    notices.push(
      <>
        国を判定するデータがありません。<code>npm.cmd --prefix dashboard run geoip</code> で取得し、起動し直してください。
      </>,
    );
  }
  const { suppressed, refused, unreadableLines, unreadableFiles, skippedFiles } = data.missing;
  if (suppressed > 0) {
    notices.push(`ログの上限に達したか、書き込めなかったため、${formatCount(suppressed)}件は記録されていません。`);
  }
  if (refused > 0) notices.push(`同時接続の上限を超えたため、${formatCount(refused)}件の接続を断りました。`);
  if (unreadableLines > 0) notices.push(`読み取れない行が${formatCount(unreadableLines)}行あり、集計に含めていません。`);
  if (unreadableFiles > 0) {
    notices.push(`開けないログファイルが${formatCount(unreadableFiles)}個あり、集計に含めていません。転送中か、壊れています。`);
  }
  if (skippedFiles > 0) notices.push(`件数の上限を超えたため、古いログファイル${formatCount(skippedFiles)}個を読み込んでいません。`);
  return notices;
}

export function Notices(props: NoticesProps) {
  const notices = collect(props);
  return (
    <div className="notices" role="status">
      {notices.map((notice, index) => (
        <p key={index}>{notice}</p>
      ))}
    </div>
  );
}
