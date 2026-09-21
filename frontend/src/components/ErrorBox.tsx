/**
 * データを取れなかったときの表示。
 *
 * 訪問者に見せるのは、一時的な不具合だという説明だけ。
 * エラーの中身（DBの接続先やSQLの文など）は、外から見えてはいけないので出さない。
 * 詳しい内容は、取得に失敗した時点でサーバーの記録（Vercel の Logs）に残している
 * （lib/api.ts の attempt）。
 */
export function ErrorBox({ error }: { error?: string }) {
  // error は受け取るが表示しない（呼び出し側を変えずに済ませるため）
  void error;
  return (
    <div className="notice">
      <h3>データを取得できませんでした</h3>
      <p style={{ margin: 0 }}>
        一時的に表示できない状態です。しばらくしてから、もう一度お試しください。
      </p>
    </div>
  );
}

export function EmptyBox({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}
